import HealthKit

/// Salute sull'iPhone: avvia l'allenamento sul Watch e legge il battito.
final class HealthManager {
    let store = HKHealthStore()
    private let heartRateType = HKQuantityType(.heartRate)
    private let bpmUnit = HKUnit.count().unitDivided(by: .minute())

    func requestAuthorization() {
        guard HKHealthStore.isHealthDataAvailable() else { return }
        let share: Set<HKSampleType> = [HKObjectType.workoutType()]
        let read: Set<HKObjectType> = [heartRateType, HKObjectType.workoutType()]
        store.requestAuthorization(toShare: share, read: read) { _, _ in }
    }

    /// Apre l'app Palestra sul Watch e le fa partire un allenamento di forza.
    func startWatchApp(completion: @escaping (Bool) -> Void) {
        let config = HKWorkoutConfiguration()
        config.activityType = .traditionalStrengthTraining
        config.locationType = .indoor
        store.startWatchApp(with: config) { ok, _ in completion(ok) }
    }

    /// Tutti i battiti fra due orari, come [[millisecondi, bpm]].
    func heartRate(from: Date, to: Date) async -> [[Double]] {
        guard HKHealthStore.isHealthDataAvailable() else { return [] }
        let predicate = HKQuery.predicateForSamples(withStart: from, end: to, options: [])
        let sort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
        let unit = bpmUnit
        return await withCheckedContinuation { continuation in
            let query = HKSampleQuery(sampleType: heartRateType, predicate: predicate,
                                      limit: HKObjectQueryNoLimit, sortDescriptors: [sort]) { _, results, _ in
                let rows: [[Double]] = (results as? [HKQuantitySample] ?? []).map {
                    [($0.startDate.timeIntervalSince1970 * 1000).rounded(), $0.quantity.doubleValue(for: unit).rounded()]
                }
                continuation.resume(returning: rows)
            }
            store.execute(query)
        }
    }
}
