import Foundation
import WatchConnectivity

/// Il filo fra iPhone e Watch (lato iPhone).
///
/// Dal Watch arrivano:  ["bpm": 132, "t": millisecondi]
///                      ["batch": [[t, bpm], ...]]   battiti arretrati
///                      ["state": "attivo" | "finito"]
///                      (o "permesso" | "errore" se non e' partito)
///                      ["restUntil": millisecondi]   recupero allungato (+30)
///                      ["userEnded": true]   "Termina" toccato sul polso
///                      ["wrist": {id, session, ex, w, r, t}]  serie dal polso
///                      ["wrist": {id, session, t, end}]       fine dal polso
///                      ["wrist": {id, session, routine, name, t, start}]  scheda
///                                                  avviata dal polso
/// Al Watch vanno:      ["cmd": "start" | "end" | "buzz" | "rest" | "restStop",
///                       "sent": millisecondi, "until": fine del recupero]
///                      ["plan": testo JSON, "rev": millisecondi]  programma
///                      ["routines": testo JSON]  le schede (solo nel contesto)
final class WatchLink: NSObject, WCSessionDelegate {
    private weak var model: AppModel?
    private var lastPlan: [String: Any]?
    private var lastRoutines: String?

    init(model: AppModel) {
        self.model = model
        super.init()
        if WCSession.isSupported() {
            WCSession.default.delegate = self
            WCSession.default.activate()
        }
    }

    /// Perche' il Watch non puo' rispondere, se si sa gia'. nil = tutto a posto.
    var obstacle: String? {
        guard WCSession.isSupported() else { return "non abbinato" }
        let s = WCSession.default
        guard s.activationState == .activated else { return nil }
        if !s.isPaired { return "non abbinato" }
        if !s.isWatchAppInstalled { return "non installata" }
        return nil
    }

    /// Il programma di oggi. Col "contesto" arriva anche se il Watch dorme, e
    /// vale solo l'ultimo; il messaggio lo fa arrivare subito.
    func send(plan: String) {
        lastPlan = ["plan": plan, "rev": (Date().timeIntervalSince1970 * 1000).rounded()]
        deliverPlan()
    }

    func send(routines: String) {
        lastRoutines = routines
        deliverContext()
    }

    /// Il contesto e' uno solo e si sostituisce intero: programma e schede
    /// vanno insieme.
    private func deliverContext() {
        guard WCSession.isSupported() else { return }
        let s = WCSession.default
        guard s.activationState == .activated, s.isPaired, s.isWatchAppInstalled else { return }
        var context = lastPlan ?? [:]
        if let lastRoutines { context["routines"] = lastRoutines }
        guard !context.isEmpty else { return }
        try? s.updateApplicationContext(context)
    }

    private func deliverPlan() {
        deliverContext()
        guard let lastPlan, WCSession.isSupported() else { return }
        let s = WCSession.default
        guard s.activationState == .activated, s.isPaired, s.isWatchAppInstalled else { return }
        if s.isReachable { s.sendMessage(lastPlan, replyHandler: nil, errorHandler: nil) }
    }

    func send(_ command: [String: Any]) {
        var message = command
        message["sent"] = (Date().timeIntervalSince1970 * 1000).rounded()
        send(stamped: message)
    }

    private func send(stamped message: [String: Any]) {
        guard WCSession.isSupported() else { return }
        let s = WCSession.default
        guard s.activationState == .activated, s.isPaired, s.isWatchAppInstalled else { return }
        if s.isReachable {
            s.sendMessage(message, replyHandler: nil) { _ in
                // non raggiungibile all'ultimo: lo accodo, arrivera' appena possibile
                if message["cmd"] as? String == "end" { s.transferUserInfo(message) }
            }
        } else if message["cmd"] as? String == "end" {
            s.transferUserInfo(message)
        }
    }

    private func handle(_ message: [String: Any]) {
        Task { @MainActor in
            guard let model = self.model else { return }
            if let bpm = message["bpm"] as? Double {
                let t = message["t"] as? Double ?? Date().timeIntervalSince1970 * 1000
                model.received(bpm: bpm, at: t)
            }
            if let batch = message["batch"] as? [[Double]] {
                model.received(batch: batch)
            }
            if let item = message["wrist"] as? [String: Any] {
                model.received(wrist: item)
            }
            if let until = message["restUntil"] as? Double {
                model.watchExtendedRest(until: until)
            }
            if message["userEnded"] as? Bool == true {
                model.watchEndedWorkout()
            }
            if let state = message["state"] as? String {
                model.watchSays(state: state)
            }
        }
    }

    // MARK: WCSessionDelegate

    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        Task { @MainActor in self.deliverPlan() }
    }
    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) { WCSession.default.activate() }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any]) { handle(message) }
    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) { handle(userInfo) }
}
