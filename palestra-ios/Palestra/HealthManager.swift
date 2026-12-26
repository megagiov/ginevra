import HealthKit

/// Salute sull'iPhone: avvia l'allenamento sul Watch e legge il battito.
final class HealthManager {
    let store = HKHealthStore()
    private let heartRateType = HKQuantityType(.heartRate)
    private let bpmUnit = HKUnit.count().unitDivided(by: .minute())

    func requestAuthorization() {
        guard HKHealthStore.isHealthDataAvailable() else { return }
        // Gli stessi permessi dell'app sul Watch.
        let energy = HKQuantityType(.activeEnergyBurned)
        let share: Set<HKSampleType> = [HKObjectType.workoutType(), heartRateType, energy]
        let read: Set<HKObjectType> = [heartRateType, energy, HKObjectType.workoutType()]
        store.requestAuthorization(toShare: share, read: read) { _, _ in }
    }

    /// Apre l'app Palestra sul Watch e le fa partire un allenamento di forza.
    func startWatchApp(completion: @escaping (Bool, String) -> Void) {
        let config = HKWorkoutConfiguration()
        config.activityType = .traditionalStrengthTraining
        config.locationType = .indoor
        store.startWatchApp(with: config) { ok, error in
            completion(ok, error?.localizedDescription ?? "")
        }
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

    // MARK: - pagina Salute

    /// Una misura di Salute: chiave per la pagina, tipo, unita', moltiplicatore,
    /// somma del giorno (passi) o media (battito a riposo), giorni da leggere.
    private struct Metric {
        let key: String
        let type: HKQuantityType
        let unit: HKUnit
        var scale = 1.0
        var sum = false
        var days = 30
    }

    private var metrics: [Metric] {
        let perMinute = HKUnit.count().unitDivided(by: .minute())
        return [
            Metric(key: "riposo", type: HKQuantityType(.restingHeartRate), unit: perMinute),
            Metric(key: "hrv", type: HKQuantityType(.heartRateVariabilitySDNN), unit: .secondUnit(with: .milli)),
            Metric(key: "vo2", type: HKQuantityType(.vo2Max), unit: HKUnit(from: "ml/kg*min"), days: 365),
            Metric(key: "recupero", type: HKQuantityType(.heartRateRecoveryOneMinute), unit: perMinute, days: 90),
            Metric(key: "peso", type: HKQuantityType(.bodyMass), unit: .gramUnit(with: .kilo), days: 365),
            Metric(key: "grasso", type: HKQuantityType(.bodyFatPercentage), unit: .percent(), scale: 100, days: 365),
            Metric(key: "magra", type: HKQuantityType(.leanBodyMass), unit: .gramUnit(with: .kilo), days: 365),
            Metric(key: "vita", type: HKQuantityType(.waistCircumference), unit: .meterUnit(with: .centi), days: 365),
            Metric(key: "passi", type: HKQuantityType(.stepCount), unit: .count(), sum: true),
            Metric(key: "kcal", type: HKQuantityType(.activeEnergyBurned), unit: .kilocalorie(), sum: true),
            Metric(key: "esercizio", type: HKQuantityType(.appleExerciseTime), unit: .minute(), sum: true),
            Metric(key: "distanza", type: HKQuantityType(.distanceWalkingRunning), unit: .meterUnit(with: .kilo), sum: true),
            Metric(key: "ossigeno", type: HKQuantityType(.oxygenSaturation), unit: .percent(), scale: 100),
            Metric(key: "respiro", type: HKQuantityType(.respiratoryRate), unit: perMinute)
        ]
    }

    /// Tutto quello che mostra la pagina Salute. Sola lettura: chiede i
    /// permessi la prima volta, poi legge e basta.
    func summary() async -> [String: Any] {
        guard HKHealthStore.isHealthDataAvailable() else { return ["serie": [String: Any]()] }
        let all = metrics
        var read = Set<HKObjectType>(all.map { $0.type })
        read.insert(HKCategoryType(.sleepAnalysis))
        read.insert(HKCharacteristicType(.dateOfBirth))
        try? await store.requestAuthorization(toShare: [], read: read)

        var series: [String: Any] = [:]
        for m in all {
            let rows = await daily(m)
            if !rows.isEmpty { series[m.key] = rows }
        }
        let sleep = await sleepHours(days: 30)
        if !sleep.isEmpty { series["sonno"] = sleep }

        var out: [String: Any] = ["serie": series]
        if let birth = try? store.dateOfBirthComponents(), let date = Calendar.current.date(from: birth),
           let age = Calendar.current.dateComponents([.year], from: date, to: Date()).year, age > 0 {
            out["eta"] = age
        }
        return out
    }

    /// Un valore al giorno, come [[millisecondi, valore]].
    private func daily(_ m: Metric) async -> [[Double]] {
        let cal = Calendar.current
        let now = Date()
        let start = cal.startOfDay(for: cal.date(byAdding: .day, value: -m.days, to: now) ?? now)
        let predicate = HKQuery.predicateForSamples(withStart: start, end: now, options: [])
        return await withCheckedContinuation { continuation in
            let query = HKStatisticsCollectionQuery(quantityType: m.type, quantitySamplePredicate: predicate,
                                                    options: m.sum ? .cumulativeSum : .discreteAverage,
                                                    anchorDate: start, intervalComponents: DateComponents(day: 1))
            query.initialResultsHandler = { _, results, _ in
                var rows: [[Double]] = []
                results?.enumerateStatistics(from: start, to: now) { stat, _ in
                    guard let q = m.sum ? stat.sumQuantity() : stat.averageQuantity() else { return }
                    let value = (q.doubleValue(for: m.unit) * m.scale * 100).rounded() / 100
                    rows.append([(stat.startDate.timeIntervalSince1970 * 1000).rounded(), value])
                }
                continuation.resume(returning: rows)
            }
            store.execute(query)
        }
    }

    /// Ore dormite per notte (sul giorno del risveglio). iPhone e Watch possono
    /// registrare la stessa notte: i tratti sovrapposti contano una volta sola.
    private func sleepHours(days: Int) async -> [[Double]] {
        let cal = Calendar.current
        let now = Date()
        let start = cal.startOfDay(for: cal.date(byAdding: .day, value: -days, to: now) ?? now)
        let predicate = HKQuery.predicateForSamples(withStart: start, end: now, options: [])
        let sort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
        let asleep = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map { $0.rawValue })
        return await withCheckedContinuation { continuation in
            let query = HKSampleQuery(sampleType: HKCategoryType(.sleepAnalysis), predicate: predicate,
                                      limit: HKObjectQueryNoLimit, sortDescriptors: [sort]) { _, results, _ in
                var spans: [(from: Date, to: Date)] = []
                for s in (results as? [HKCategorySample] ?? []) where asleep.contains(s.value) {
                    if let last = spans.last, s.startDate <= last.to {
                        spans[spans.count - 1].to = max(last.to, s.endDate)
                    } else {
                        spans.append((from: s.startDate, to: s.endDate))
                    }
                }
                // Dopo le 18 si conta gia' per la notte che finisce domani.
                var nights: [Date: Double] = [:]
                for s in spans {
                    let day = cal.startOfDay(for: s.to.addingTimeInterval(6 * 3600))
                    nights[day, default: 0] += s.to.timeIntervalSince(s.from) / 3600
                }
                let rows = nights.keys.sorted().map { day in
                    [(day.timeIntervalSince1970 * 1000).rounded(), ((nights[day] ?? 0) * 100).rounded() / 100]
                }
                continuation.resume(returning: rows)
            }
            store.execute(query)
        }
    }
}
