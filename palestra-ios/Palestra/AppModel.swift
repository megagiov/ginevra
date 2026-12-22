import SwiftUI
import WebKit
import HealthKit

/// Il centro dell'app: riceve i messaggi dalla pagina, parla col Watch e con
/// Salute, e rimanda alla pagina battiti e risposte.
@MainActor
final class AppModel: ObservableObject {
    @Published var showMusic = false
    @Published var shareItem: ShareItem?

    weak var webView: WKWebView?

    let health = HealthManager()
    private(set) var watch: WatchLink!

    /// Allenamento aperto nella pagina (il suo id) e battiti arrivati dal Watch.
    private var workoutId: String?
    private var samples: [(t: Double, bpm: Double)] = []
    private var watchState = "spento"

    init() {
        watch = WatchLink(model: self)
        health.requestAuthorization()
        restore()
    }

    // MARK: - messaggi dalla pagina

    func handle(_ msg: [String: Any]) {
        switch msg["type"] as? String ?? "" {
        case "start":
            let id = msg["id"] as? String ?? ""
            let force = msg["force"] as? Bool ?? false
            if id != workoutId {
                workoutId = id
                samples = []
                save()
            } else if !force && watchState == "attivo" {
                return
            }
            startOnWatch()

        case "end":
            workoutId = nil
            save()
            watch.send(["cmd": "end"])
            setWatchState("spento")

        case "sync":
            let from = msg["from"] as? Double ?? 0
            let rows = samples.filter { $0.t >= from - 60_000 }.map { [$0.t, $0.bpm] }
            call("HR.nativeSamples(\(json(rows)))")
            call("Native.status({ watch: \(json(watchState)) })")

        case "buzz":
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            watch.send(["cmd": "buzz"])

        case "awake":
            UIApplication.shared.isIdleTimerDisabled = msg["on"] as? Bool ?? true

        case "music":
            showMusic = true

        case "share":
            share(text: msg["text"] as? String ?? "", fileName: msg["name"] as? String)

        case "open":
            if let s = msg["url"] as? String, let url = URL(string: s) { UIApplication.shared.open(url) }

        case "request":
            let id = msg["id"] as? String ?? ""
            let payload = msg["payload"] as? [String: Any] ?? [:]
            if msg["what"] as? String == "heartRate" {
                let from = payload["from"] as? Double ?? 0
                let to = payload["to"] as? Double ?? Date().timeIntervalSince1970 * 1000
                Task { await self.answerHeartRate(id: id, from: from, to: to) }
            } else {
                reply(id, ["error": "sconosciuto"])
            }

        default:
            break
        }
    }

    // MARK: - Watch

    private func startOnWatch() {
        setWatchState("in avvio")
        // Apre l'app sul Watch e le passa l'allenamento da far partire.
        health.startWatchApp { [weak self] ok in
            Task { @MainActor in
                guard let self else { return }
                if !ok && self.watchState == "in avvio" { self.setWatchState("non raggiungibile") }
            }
        }
        // Se l'app sul Watch e' gia' aperta basta il messaggio.
        watch.send(["cmd": "start"])
    }

    /// Un battito in diretta dal Watch.
    func received(bpm: Double, at t: Double) {
        add(t: t, bpm: bpm)
        if watchState != "attivo" { setWatchState("attivo") }
        call("HR.nativeSample(\(bpm), \(Int64(t)))")
    }

    /// Battiti arretrati (il telefono era bloccato o lontano).
    func received(batch: [[Double]]) {
        batch.forEach { if $0.count == 2 { add(t: $0[0], bpm: $0[1]) } }
        call("HR.nativeSamples(\(json(batch)))")
    }

    func watchSays(state: String) {
        setWatchState(state == "attivo" ? "attivo" : "spento")
    }

    private func setWatchState(_ s: String) {
        watchState = s
        call("Native.status({ watch: \(json(s)) })")
    }

    private func add(t: Double, bpm: Double) {
        guard workoutId != nil, bpm > 25, bpm < 250 else { return }
        if let last = samples.last, abs(last.t - t) < 1000 { return }
        samples.append((t, bpm))
        if samples.count % 20 == 0 { save() }
    }

    // MARK: - Salute

    /// Battito fra due orari: quello salvato in Salute piu' quello arrivato in
    /// diretta (a fine allenamento Salute puo' non avere ancora gli ultimi
    /// minuti: il Watch li sincronizza con calma).
    private func answerHeartRate(id: String, from: Double, to: Double) async {
        let fromDate = Date(timeIntervalSince1970: from / 1000)
        let toDate = Date(timeIntervalSince1970: to / 1000)
        var all = await health.heartRate(from: fromDate, to: toDate)
        let live = samples.filter { $0.t >= from && $0.t <= to }.map { [$0.t, $0.bpm] }
        all.append(contentsOf: live)
        all.sort { $0[0] < $1[0] }
        var unici: [[Double]] = []
        for p in all {
            if let last = unici.last, p[0] - last[0] < 1000 { continue }
            unici.append(p)
        }
        reply(id, ["samples": unici])
    }

    // MARK: - condivisione

    private func share(text: String, fileName: String?) {
        if let name = fileName, !name.isEmpty {
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
            do {
                try text.data(using: .utf8)?.write(to: url, options: .atomic)
                shareItem = ShareItem(items: [url])
            } catch {
                shareItem = ShareItem(items: [text])
            }
        } else {
            shareItem = ShareItem(items: [text])
        }
    }

    // MARK: - verso la pagina

    func call(_ js: String) {
        // La pagina potrebbe non essere ancora pronta: se Native non esiste
        // ancora il comando si perde, e la pagina chiedera' "sync" appena pronta.
        webView?.evaluateJavaScript("try { \(js) } catch (e) {}", completionHandler: nil)
    }

    private func reply(_ id: String, _ data: [String: Any]) {
        call("Native.reply(\(json(id)), \(json(data)))")
    }

    private func json(_ value: Any) -> String {
        if let s = value as? String {
            let data = try? JSONSerialization.data(withJSONObject: [s], options: [])
            let text = data.flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
            return String(text.dropFirst().dropLast())
        }
        guard JSONSerialization.isValidJSONObject(value),
              let data = try? JSONSerialization.data(withJSONObject: value, options: []),
              let text = String(data: data, encoding: .utf8) else { return "null" }
        return text
    }

    // MARK: - memoria (se iOS chiude l'app durante l'allenamento)

    private func save() {
        let d = UserDefaults.standard
        d.set(workoutId, forKey: "workoutId")
        d.set(samples.suffix(5000).map { [$0.t, $0.bpm] }, forKey: "samples")
    }

    private func restore() {
        let d = UserDefaults.standard
        workoutId = d.string(forKey: "workoutId")
        let rows = d.array(forKey: "samples") as? [[Double]] ?? []
        samples = rows.compactMap { $0.count == 2 ? (t: $0[0], bpm: $0[1]) : nil }
    }
}
