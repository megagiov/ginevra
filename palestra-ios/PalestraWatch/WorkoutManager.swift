import Foundation
import HealthKit
import WatchConnectivity
import WatchKit

/// L'allenamento sul Watch: battito in diretta, invio al telefono, Salute.
@MainActor
final class WorkoutManager: NSObject, ObservableObject {
    static let shared = WorkoutManager()

    @Published var bpm: Int?
    @Published var running = false
    @Published var startDate: Date?
    @Published var paused = false
    @Published var calories: Int = 0
    @Published var minBpm: Int?                 // minimo e massimo dell'allenamento
    @Published var maxBpm: Int?
    /// Battito massimo teorico (220 - eta'), lo manda l'iPhone: e' il fondo
    /// rosso della barra. Resta salvato per quando il telefono e' lontano.
    @Published var hrMax = UserDefaults.standard.object(forKey: "hrMax") as? Double ?? 190
    @Published var problem: String?             // perche' non parte, in parole semplici
    @Published var restEnd: Date?               // fine del recupero in corso

    private let store = HKHealthStore()
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var pending: [[Double]] = []        // battiti non ancora arrivati al telefono
    private var safetyTimer: Timer?
    private var didSetup = false
    private var starting = false                // sto chiedendo i permessi
    private var restartAfterEnd = false         // "start" arrivato mentre chiudevo quello prima
    private var ending = false
    private var restTimer: Timer?
    private var lastBuzz = Date.distantPast
    private var lastSampleDate = Date.distantPast

    private let heartRateType = HKQuantityType(.heartRate)
    private let energyType = HKQuantityType(.activeEnergyBurned)
    private let bpmUnit = HKUnit.count().unitDivided(by: .minute())

    func setup() {
        guard !didSetup else { return }
        didSetup = true
        if WCSession.isSupported() {
            WCSession.default.delegate = self
            WCSession.default.activate()
        }
    }

    /// Chiede i permessi e aspetta la risposta: un allenamento avviato prima
    /// del permesso non misura il battito.
    private func authorize() async -> Bool {
        let share: Set<HKSampleType> = [HKObjectType.workoutType(), heartRateType, energyType]
        let read: Set<HKObjectType> = [heartRateType, energyType, HKObjectType.workoutType()]
        try? await store.requestAuthorization(toShare: share, read: read)
        return store.authorizationStatus(for: HKObjectType.workoutType()) == .sharingAuthorized
    }

    // MARK: - avvio e fine

    func start(configuration: HKWorkoutConfiguration? = nil) {
        setup()
        if configuration != nil { SetLog.shared.reload() }
        if session != nil {
            if ending { restartAfterEnd = true } else { tell(["state": "attivo"]) }
            return
        }
        guard !starting else { return }
        starting = true
        problem = nil
        Task {
            let allowed = await authorize()
            starting = false
            guard session == nil else { return }
            if allowed {
                begin(configuration: configuration)
            } else {
                problem = "Manca il permesso di Salute. Sul Watch: Impostazioni > Salute > App > Palestra."
                tell(["state": "permesso"])
            }
        }
    }

    private func begin(configuration: HKWorkoutConfiguration?) {
        let config = configuration ?? {
            let c = HKWorkoutConfiguration()
            c.activityType = .traditionalStrengthTraining
            c.locationType = .indoor
            return c
        }()
        do {
            let s = try HKWorkoutSession(healthStore: store, configuration: config)
            let b = s.associatedWorkoutBuilder()
            b.dataSource = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: config)
            s.delegate = self
            b.delegate = self
            session = s
            builder = b
            let now = Date()
            startDate = now
            calories = 0
            minBpm = nil
            maxBpm = nil
            pending = []
            ending = false
            lastSampleDate = .distantPast
            s.startActivity(with: now)
            b.beginCollection(withStart: now) { _, _ in }
            running = true
            tell(["state": "attivo"])
            // Sicurezza: se nessuno lo chiude, dopo 3 ore si chiude da solo.
            safetyTimer?.invalidate()
            safetyTimer = Timer.scheduledTimer(withTimeInterval: 3 * 3600, repeats: false) { _ in
                Task { @MainActor in WorkoutManager.shared.end() }
            }
        } catch {
            running = false
            problem = "Il Watch non ha avviato l'allenamento. Chiudi altri allenamenti aperti e riprova."
            tell(["state": "errore"])
        }
    }

    func recover() {
        setup()
        store.recoverActiveWorkoutSession { s, _ in
            Task { @MainActor in
                guard let s else { return }
                let b = s.associatedWorkoutBuilder()
                // Dopo un riavvio la sorgente dei dati va rimessa, se no il
                // battito non riparte.
                b.dataSource = HKLiveWorkoutDataSource(healthStore: self.store,
                                                       workoutConfiguration: s.workoutConfiguration)
                self.session = s
                self.builder = b
                s.delegate = self
                self.builder?.delegate = self
                self.startDate = s.startDate
                self.running = true
            }
        }
    }

    /// Tempo di allenamento senza le pause.
    func elapsed(at now: Date) -> TimeInterval {
        builder?.elapsedTime(at: now) ?? 0
    }

    func togglePause() {
        guard let s = session, !ending else { return }
        if paused { s.resume() } else { s.pause() }
    }

    /// "Termina" toccato sul polso: si chiude anche l'allenamento sull'iPhone.
    func endFromWrist() {
        if !SetLog.shared.end() { tell(["userEnded": true]) }
        end()
    }

    func end() {
        safetyTimer?.invalidate()
        safetyTimer = nil
        guard let s = session, !ending else { return }
        ending = true
        s.end()
    }

    private func finished(at date: Date) {
        guard session != nil else { return }
        let b = builder
        b?.endCollection(withEnd: date) { _, _ in
            b?.finishWorkout { _, _ in }
        }
        session = nil
        builder = nil
        running = false
        ending = false
        paused = false
        bpm = nil
        stopRest()
        flush()
        tell(["state": "finito"])
        if restartAfterEnd {
            restartAfterEnd = false
            start()
        }
    }

    // MARK: - dati in arrivo

    private func collected(_ types: Set<HKSampleType>) {
        guard let b = builder else { return }
        if types.contains(heartRateType),
           let stats = b.statistics(for: heartRateType),
           let q = stats.mostRecentQuantity() {
            let v = q.doubleValue(for: bpmUnit).rounded()
            bpm = Int(v)
            minBpm = stats.minimumQuantity().map { Int($0.doubleValue(for: bpmUnit).rounded()) }
            maxBpm = stats.maximumQuantity().map { Int($0.doubleValue(for: bpmUnit).rounded()) }
            // l'ora della misura, non quella in cui arriva qui
            let when = stats.mostRecentQuantityDateInterval()?.start ?? Date()
            if when > lastSampleDate {
                lastSampleDate = when
                send(bpm: v, at: when)
            }
        }
        if types.contains(energyType),
           let q = b.statistics(for: energyType)?.sumQuantity() {
            calories = Int(q.doubleValue(for: .kilocalorie()))
        }
    }

    // MARK: - telefono

    private func send(bpm v: Double, at date: Date) {
        let t = (date.timeIntervalSince1970 * 1000).rounded()
        let s = WCSession.default
        guard s.activationState == .activated, s.isReachable else {
            pending.append([t, v])
            if pending.count > 4000 { pending.removeFirst(pending.count - 4000) }
            return
        }
        flush()
        s.sendMessage(["bpm": v, "t": t], replyHandler: nil) { _ in
            Task { @MainActor in WorkoutManager.shared.pending.append([t, v]) }
        }
    }

    /// Manda i battiti rimasti indietro (telefono bloccato o lontano).
    private func flush() {
        guard !pending.isEmpty else { return }
        let s = WCSession.default
        guard s.activationState == .activated else { return }
        let batch = pending
        pending = []
        if s.isReachable {
            s.sendMessage(["batch": batch], replyHandler: nil) { _ in
                Task { @MainActor in WorkoutManager.shared.pending.insert(contentsOf: batch, at: 0) }
            }
        } else {
            s.transferUserInfo(["batch": batch])
        }
    }

    /// Lo stato vale solo adesso: se il telefono non sente non lo accodo,
    /// arriverebbe vecchio.
    private func tell(_ message: [String: Any]) {
        let s = WCSession.default
        guard s.activationState == .activated, s.isReachable else { return }
        s.sendMessage(message, replyHandler: nil, errorHandler: nil)
    }

    fileprivate func connected() {
        if running { tell(["state": "attivo"]) }
        received(WCSession.default.receivedApplicationContext)
        flush()
    }

    /// sent = quando il telefono ha mandato il comando; until = fine recupero.
    fileprivate func setHrMax(_ v: Double) {
        guard v >= 120, v <= 220 else { return }
        hrMax = v
        UserDefaults.standard.set(v, forKey: "hrMax")
    }

    fileprivate func command(_ cmd: String, sent: Date, until: Date?) {
        switch cmd {
        case "start":
            SetLog.shared.reload()
            start()
        case "end":
            // Un "termina" rimasto in coda non deve chiudere un allenamento
            // cominciato dopo.
            restartAfterEnd = false
            if let start = startDate, sent < start { return }
            end()
        case "rest":
            if let until { startRest(until: until) }
        case "restStop":
            stopRest()
        case "buzz":
            // Se qui ho allungato il recupero, l'avviso del telefono e' vecchio.
            if let end = restEnd, end.timeIntervalSinceNow > 3 { return }
            buzz()
        default:
            break
        }
    }

    // MARK: - recupero

    /// Il conto alla rovescia gira qui: il polso vibra anche se il telefono e'
    /// bloccato o se stai usando un'altra app.
    private func startRest(until: Date) {
        stopRest()
        let left = until.timeIntervalSinceNow
        guard running, left > 0 else { return }
        restEnd = until
        restTimer = Timer.scheduledTimer(withTimeInterval: left, repeats: false) { _ in
            Task { @MainActor in WorkoutManager.shared.buzz() }
        }
    }

    /// Serie registrata qui: il recupero parte subito, senza aspettare il
    /// telefono (che lo calcola uguale quando riceve la serie).
    func beginRest(seconds: TimeInterval) {
        startRest(until: Date().addingTimeInterval(seconds))
    }

    /// +30: allunga il recupero, o ne fa partire uno se era gia' finito.
    /// Lo dice anche al telefono, cosi' i due conti restano uguali.
    func addRest(seconds: TimeInterval) {
        guard running else { return }
        let from = max(restEnd ?? Date(), Date())
        let until = from.addingTimeInterval(seconds)
        startRest(until: until)
        WKInterfaceDevice.current().play(.click)
        tell(["restUntil": (until.timeIntervalSince1970 * 1000).rounded()])
    }

    private func stopRest() {
        restTimer?.invalidate()
        restTimer = nil
        restEnd = nil
    }

    /// Una vibrazione sola, anche se l'avviso arriva pure dal telefono.
    private func buzz() {
        stopRest()
        guard Date().timeIntervalSince(lastBuzz) > 5 else { return }
        lastBuzz = Date()
        WKInterfaceDevice.current().play(.notification)
    }
}

// MARK: - HealthKit

extension WorkoutManager: HKWorkoutSessionDelegate, HKLiveWorkoutBuilderDelegate {
    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState,
                                    from fromState: HKWorkoutSessionState, date: Date) {
        Task { @MainActor in
            if toState == .ended { self.finished(at: date) }
            else { self.paused = toState == .paused }
        }
    }

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        Task { @MainActor in self.finished(at: Date()) }
    }

    nonisolated func workoutBuilder(_ workoutBuilder: HKLiveWorkoutBuilder, didCollectDataOf collectedTypes: Set<HKSampleType>) {
        Task { @MainActor in self.collected(collectedTypes) }
    }

    nonisolated func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}
}

// MARK: - WatchConnectivity

extension WorkoutManager: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        Task { @MainActor in self.connected() }
    }

    nonisolated private func received(_ m: [String: Any]) {
        if let v = m["hrMax"] as? Double { Task { @MainActor in self.setHrMax(v) } }
        if let plan = m["plan"] as? String, let rev = m["rev"] as? Double {
            Task { @MainActor in SetLog.shared.receive(plan: plan, rev: rev) }
        }
        if let routines = m["routines"] as? String {
            Task { @MainActor in SetLog.shared.receive(routines: routines) }
        }
        guard let cmd = m["cmd"] as? String else { return }
        let sent = (m["sent"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) } ?? Date()
        let until = (m["until"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) }
        Task { @MainActor in self.command(cmd, sent: sent, until: until) }
    }

    nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        received(message)
    }

    nonisolated func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        received(userInfo)
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) {
        received(context)
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        guard session.isReachable else { return }
        Task { @MainActor in self.connected() }
    }
}
