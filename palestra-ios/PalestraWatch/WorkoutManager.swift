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
    @Published var calories: Int = 0

    private let store = HKHealthStore()
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var pending: [[Double]] = []        // battiti non ancora arrivati al telefono
    private var safetyTimer: Timer?
    private var didSetup = false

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
        requestAuthorization()
    }

    func requestAuthorization() {
        let share: Set<HKSampleType> = [HKObjectType.workoutType(), heartRateType, energyType]
        let read: Set<HKObjectType> = [heartRateType, energyType, HKObjectType.workoutType()]
        store.requestAuthorization(toShare: share, read: read) { _, _ in }
    }

    // MARK: - avvio e fine

    func start(configuration: HKWorkoutConfiguration? = nil) {
        setup()
        guard session == nil else { return }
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
            pending = []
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
        }
    }

    func recover() {
        setup()
        store.recoverActiveWorkoutSession { s, _ in
            Task { @MainActor in
                guard let s else { return }
                self.session = s
                self.builder = s.associatedWorkoutBuilder()
                s.delegate = self
                self.builder?.delegate = self
                self.startDate = s.startDate
                self.running = true
            }
        }
    }

    func end() {
        safetyTimer?.invalidate()
        safetyTimer = nil
        guard let s = session else { return }
        s.end()
    }

    private func finished(at date: Date) {
        let b = builder
        b?.endCollection(withEnd: date) { _, _ in
            b?.finishWorkout { _, _ in }
        }
        session = nil
        builder = nil
        running = false
        bpm = nil
        flush()
        tell(["state": "finito"])
    }

    // MARK: - dati in arrivo

    private func collected(_ types: Set<HKSampleType>) {
        guard let b = builder else { return }
        if types.contains(heartRateType),
           let q = b.statistics(for: heartRateType)?.mostRecentQuantity() {
            let v = q.doubleValue(for: bpmUnit).rounded()
            bpm = Int(v)
            send(bpm: v, at: Date())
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

    private func tell(_ message: [String: Any]) {
        let s = WCSession.default
        guard s.activationState == .activated else { return }
        if s.isReachable {
            s.sendMessage(message, replyHandler: nil, errorHandler: nil)
        } else {
            s.transferUserInfo(message)
        }
    }

    fileprivate func command(_ cmd: String) {
        switch cmd {
        case "start": start()
        case "end": end()
        case "buzz": WKInterfaceDevice.current().play(.notification)
        default: break
        }
    }
}

// MARK: - HealthKit

extension WorkoutManager: HKWorkoutSessionDelegate, HKLiveWorkoutBuilderDelegate {
    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState,
                                    from fromState: HKWorkoutSessionState, date: Date) {
        if toState == .ended {
            Task { @MainActor in self.finished(at: date) }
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
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {}

    nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        guard let cmd = message["cmd"] as? String else { return }
        Task { @MainActor in self.command(cmd) }
    }

    nonisolated func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        guard let cmd = userInfo["cmd"] as? String else { return }
        Task { @MainActor in self.command(cmd) }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        guard session.isReachable else { return }
        Task { @MainActor in self.flush() }
    }
}
