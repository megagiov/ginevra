import Foundation
import WatchConnectivity
import WatchKit

/// Il programma di oggi, preparato dalla pagina sull'iPhone.
struct WorkoutPlan: Codable, Equatable {
    var session: String
    var cur: String             // l'esercizio su cui sei
    var ids: [String]           // serie del polso gia' scritte sull'iPhone
    var ex: [PlanExercise]
}

struct PlanExercise: Codable, Equatable, Identifiable {
    var id: String
    var name: String
    var unit: String            // kg, bw (corpo libero), time (secondi)
    var sets: Int               // serie previste, 0 = fuori programma
    var done: Int
    var rest: Double            // recupero in secondi, 0 = nessuno
    var sw: Double              // scatto del peso
    var sr: Double              // scatto delle ripetizioni
    var next: [[Double]]        // [peso, ripetizioni] delle prossime serie
}

/// Una scheda, per partire dal Watch.
struct Routine: Codable, Equatable, Identifiable {
    var id: String
    var name: String
    var ex: [PlanExercise]
}

struct WristSet: Codable, Equatable {
    var id: String
    var ex: String
    var weight: Double
    var reps: Int
}

/// Registra le serie dal polso. Funziona anche col telefono bloccato o
/// lontano: la serie resta in coda e il conto va avanti qui.
@MainActor
final class SetLog: ObservableObject {
    static let shared = SetLog()

    @Published private(set) var plan: WorkoutPlan?
    @Published private(set) var routines: [Routine] = []
    @Published private(set) var currentId: String?
    @Published private(set) var pending: [WristSet] = []   // non ancora scritte sull'iPhone
    @Published var weight: Double = 0
    @Published var reps: Double = 0

    private var rev: Double = 0
    private var endedSession: String?       // chiuso dal polso: il suo programma non vale piu'
    private var pickedAt = Date.distantPast // esercizio scelto a mano qui
    private var loggedAt = Date.distantPast
    private var proposal = ""
    /// Allenamento nato qui e non ancora arrivato all'iPhone: finche' non lo
    /// conosce, i suoi programmi (vuoti o di prima) non contano.
    private var localSession: String?

    // MARK: - memoria (se watchOS chiude l'app durante l'allenamento)

    private struct Saved: Codable {
        var plan: WorkoutPlan
        var currentId: String?
        var pending: [WristSet]
        var rev: Double
        var localSession: String?
    }

    private init() {
        let d = UserDefaults.standard
        if let data = d.data(forKey: "routines"), let r = try? JSONDecoder().decode([Routine].self, from: data) {
            routines = r
        }
        if let data = d.data(forKey: "setlog"), let s = try? JSONDecoder().decode(Saved.self, from: data) {
            plan = s.plan
            currentId = s.currentId
            pending = s.pending
            rev = s.rev
            localSession = s.localSession
            propose()
        }
    }

    private func save() {
        let d = UserDefaults.standard
        guard let plan else {
            d.removeObject(forKey: "setlog")
            return
        }
        let s = Saved(plan: plan, currentId: currentId, pending: pending, rev: rev, localSession: localSession)
        if let data = try? JSONEncoder().encode(s) { d.set(data, forKey: "setlog") }
    }

    // MARK: - schede

    func receive(routines text: String) {
        let data = Data(text.utf8)
        guard let r = try? JSONDecoder().decode([Routine].self, from: data), r != routines else { return }
        routines = r
        UserDefaults.standard.set(data, forKey: "routines")
    }

    /// Scheda scelta sul polso: si parte subito, l'iPhone lo sapra' appena
    /// puo' (la richiesta va in coda come le serie).
    func start(_ r: Routine) {
        guard let first = r.ex.first else { return }
        let now = (Date().timeIntervalSince1970 * 1000).rounded()
        let id = "polso-" + UUID().uuidString
        localSession = id
        rev = max(rev, now)
        pending = []
        plan = WorkoutPlan(session: id, cur: first.id, ids: [], ex: r.ex)
        currentId = first.id
        pickedAt = .distantPast
        propose()
        save()
        send(["id": "avvio-" + UUID().uuidString, "session": id, "start": true,
              "routine": r.id, "name": r.name, "t": now])
        WorkoutManager.shared.start()
    }

    // MARK: - programma

    func receive(plan text: String, rev newRev: Double) {
        guard newRev > rev else { return }
        let decoded = try? JSONDecoder().decode(WorkoutPlan.self, from: Data(text.utf8))
        if let localSession, decoded?.session != localSession { return }
        rev = newRev
        localSession = nil
        guard let p = decoded, !p.ex.isEmpty else {
            clear()
            return
        }
        if p.session == endedSession { return }
        let old = plan
        if old?.session != p.session { pending = [] }
        plan = p
        pending.removeAll { p.ids.contains($0.id) }
        let known = p.ex.contains { $0.id == currentId }
        // Seguo il telefono quando cambia esercizio, tranne se ne ho appena
        // scelto uno qui o se deve ancora ricevere le mie serie.
        let follow = old?.session != p.session
            || (old?.cur != p.cur && pending.isEmpty && Date().timeIntervalSince(pickedAt) > 60)
        if !known || follow { currentId = p.cur }
        propose()
        save()
    }

    /// Allenamento avviato dall'iPhone: un programma messo da parte torna buono.
    func reload() {
        endedSession = nil
        guard plan == nil, WCSession.default.activationState == .activated else { return }
        let c = WCSession.default.receivedApplicationContext
        guard let text = c["plan"] as? String, let r = c["rev"] as? Double else { return }
        rev = 0
        receive(plan: text, rev: r)
    }

    private func clear() {
        plan = nil
        currentId = nil
        pending = []
        proposal = ""
        localSession = nil
        save()
    }

    // MARK: - esercizio di adesso

    var exercise: PlanExercise? { plan?.ex.first { $0.id == currentId } }

    func done(_ e: PlanExercise) -> Int { e.done + pending.filter { $0.ex == e.id }.count }

    func finished(_ e: PlanExercise) -> Bool { e.sets > 0 && done(e) >= e.sets }

    /// Il prossimo da fare; se dopo non c'e' niente, uno saltato prima.
    var following: PlanExercise? {
        guard let list = plan?.ex, let i = list.firstIndex(where: { $0.id == currentId }) else { return nil }
        let around = list[(i + 1)...] + list[..<i]
        return around.first { $0.sets > 0 && !finished($0) }
    }

    func choose(_ id: String) {
        currentId = id
        pickedAt = Date()
        propose()
        save()
        WKInterfaceDevice.current().play(.click)
    }

    /// Peso e ripetizioni proposti. Se li stai cambiando e la proposta e' la
    /// stessa di prima, restano i tuoi.
    private func propose() {
        guard let e = exercise else { return }
        let mine = pending.filter { $0.ex == e.id }
        let k = mine.count
        var w = 0.0, r = 0.0
        if k < e.next.count, e.next[k].count == 2 {
            w = e.next[k][0]
            r = e.next[k][1]
            // oggi piu' (o meno) peso del previsto: la differenza si mantiene
            if let last = mine.last, k > 0, e.next[k - 1].count == 2 {
                w = max(0, w + last.weight - e.next[k - 1][0])
            }
        } else if let last = mine.last {
            w = last.weight
            r = Double(last.reps)
        }
        let key = "\(e.id)|\(done(e))|\(w)|\(r)"
        guard key != proposal else { return }
        proposal = key
        weight = w
        reps = r
    }

    // MARK: - registrare

    func log() {
        // due tocchi di fila non fanno due serie
        guard let plan, let e = exercise, reps >= 1, Date().timeIntervalSince(loggedAt) > 2 else { return }
        let now = Date()
        loggedAt = now
        let set = WristSet(id: "polso-" + UUID().uuidString, ex: e.id, weight: weight, reps: Int(reps.rounded()))
        pending.append(set)
        send(["id": set.id, "session": plan.session, "ex": set.ex, "w": set.weight,
              "r": Double(set.reps), "t": (now.timeIntervalSince1970 * 1000).rounded()])
        WKInterfaceDevice.current().play(.success)
        if e.rest > 0 { WorkoutManager.shared.beginRest(seconds: e.rest) }
        propose()
        save()
    }

    /// "Termina" sul polso. false = l'iPhone non ha un allenamento da chiudere.
    func end() -> Bool {
        guard let plan else { return false }
        send(["id": "fine-" + UUID().uuidString, "session": plan.session, "end": true,
              "t": (Date().timeIntervalSince1970 * 1000).rounded()])
        endedSession = plan.session
        clear()
        return true
    }

    /// Subito se il telefono sente, se no in coda: arriva comunque.
    private func send(_ item: [String: Any]) {
        let s = WCSession.default
        let message: [String: Any] = ["wrist": item]
        guard s.activationState == .activated, s.isReachable else {
            s.transferUserInfo(message)
            return
        }
        s.sendMessage(message, replyHandler: nil) { _ in
            WCSession.default.transferUserInfo(message)
        }
    }
}
