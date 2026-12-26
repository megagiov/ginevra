import SwiftUI
import WebKit
import HealthKit
import UserNotifications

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
    private var watchDetail = ""
    private var hrMax: Double?          // 220 - eta', per la barra sul Watch
    /// Serie registrate dal polso che la pagina non ha ancora scritto.
    private var wrist: [[String: Any]] = []
    private var restUntil: Double?      // fine del recupero in corso, in millisecondi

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
            hrMax = msg["hrMax"] as? Double
            if id != workoutId {
                workoutId = id
                samples = []
                save()
            } else if !force && watchState == "attivo" {
                return
            }
            startOnWatch()

        case "plan":
            watch.send(plan: msg["plan"] as? String ?? "")

        case "routines":
            watch.send(routines: msg["routines"] as? String ?? "[]")

        case "wristAck":
            let ids = msg["ids"] as? [String] ?? []
            wrist.removeAll { ids.contains($0["id"] as? String ?? "") }
            saveWrist()

        case "end":
            workoutId = nil
            restUntil = nil
            save()
            watch.send(["cmd": "end"])
            cancelRestNotice()
            setWatchState("spento")

        case "sync":
            let from = msg["from"] as? Double ?? 0
            let rows = samples.filter { $0.t >= from - 60_000 }.map { [$0.t, $0.bpm] }
            call("HR.nativeSamples(\(json(rows)))")
            setWatchState(watchState, detail: watchDetail)

        case "rest":
            // Recupero cominciato (o allungato): lo conta anche il Watch.
            if let until = msg["until"] as? Double {
                restUntil = until
                watch.send(["cmd": "rest", "until": until])
                scheduleRestNotice(at: Date(timeIntervalSince1970: until / 1000))
            }

        case "restStop":
            restUntil = nil
            watch.send(["cmd": "restStop"])
            cancelRestNotice()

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
            } else if msg["what"] as? String == "wrist" {
                reply(id, ["sets": wrist])
            } else if msg["what"] as? String == "healthSummary" {
                Task {
                    let summary = await self.health.summary()
                    self.reply(id, summary)
                }
            } else {
                reply(id, ["error": "sconosciuto"])
            }

        default:
            break
        }
    }

    // MARK: - Watch

    private func startOnWatch() {
        if let obstacle = watch.obstacle {
            setWatchState(obstacle)
            return
        }
        setWatchState("in avvio")
        // Apre l'app sul Watch e le passa l'allenamento da far partire.
        health.startWatchApp { [weak self] ok, reason in
            Task { @MainActor in
                guard let self else { return }
                if !ok && self.watchState == "in avvio" {
                    self.setWatchState(self.watch.obstacle ?? "non raggiungibile", detail: reason)
                }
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

    /// +30 premuto sul Watch: aggiorno il conto alla rovescia della pagina.
    func watchExtendedRest(until: Double) {
        restUntil = until
        cancelRestNotice()
        call("Native.restUntil(\(Int64(until)))")
    }

    /// Serie (o fine) dal polso. La metto subito al sicuro: col telefono
    /// bloccato la pagina dorme, e la ritirera' quando si sveglia.
    func received(wrist item: [String: Any]) {
        guard let id = item["id"] as? String,
              !wrist.contains(where: { $0["id"] as? String == id }) else { return }
        wrist.append(item)
        saveWrist()
        call("Native.wrist()")
    }

    private func saveWrist() {
        UserDefaults.standard.set(wrist, forKey: "wrist")
    }

    /// "Termina" sul polso: la pagina chiude e salva il suo allenamento.
    func watchEndedWorkout() {
        call("Native.endFromWatch()")
    }

    func watchSays(state: String) {
        setWatchState(state == "finito" ? "spento" : state)
    }

    private func setWatchState(_ s: String, detail: String = "") {
        if s == "attivo", watchState != "attivo", let hrMax { watch.send(["hrMax": hrMax]) }
        // Alla prima serie il recupero comincia mentre il Watch si sta ancora
        // avviando: appena e' pronto glielo rimando.
        if s == "attivo", watchState != "attivo", let until = restUntil,
           until > Date().timeIntervalSince1970 * 1000 {
            watch.send(["cmd": "rest", "until": until])
            cancelRestNotice()
        }
        watchState = s
        watchDetail = detail
        call("Native.status({ watch: \(json(s)), detail: \(json(detail)) })")
    }

    // MARK: - fine recupero

    /// Senza Watch attivo, a fine recupero avvisa una notifica del telefono:
    /// si vede solo se Palestra non e' aperta davanti. Col Watch attivo vibra
    /// il polso, e la notifica sarebbe un doppione.
    private func scheduleRestNotice(at date: Date) {
        cancelRestNotice()
        let left = date.timeIntervalSinceNow
        guard watchState != "attivo", left > 1 else { return }
        Task {
            let center = UNUserNotificationCenter.current()
            guard (try? await center.requestAuthorization(options: [.alert, .sound])) == true else { return }
            let content = UNMutableNotificationContent()
            content.title = "Recupero finito"
            content.body = "Tocca a te: prossima serie."
            content.sound = .default
            let wait = date.timeIntervalSinceNow
            guard wait > 1 else { return }
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false)
            try? await center.add(UNNotificationRequest(identifier: "recupero", content: content, trigger: trigger))
        }
    }

    private func cancelRestNotice() {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ["recupero"])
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
        wrist = d.array(forKey: "wrist") as? [[String: Any]] ?? []
        let rows = d.array(forKey: "samples") as? [[Double]] ?? []
        samples = rows.compactMap { $0.count == 2 ? (t: $0[0], bpm: $0[1]) : nil }
    }
}
