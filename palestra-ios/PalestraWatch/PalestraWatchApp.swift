import SwiftUI
import WatchKit
import HealthKit

// App Palestra per Apple Watch.
//
// Parte da sola quando sull'iPhone apri un allenamento: fa girare un
// allenamento di forza (come l'app Allenamento), misura il battito ogni
// pochi secondi, lo manda al telefono e salva tutto in Salute.
@main
struct PalestraWatchApp: App {
    @WKApplicationDelegateAdaptor(WatchDelegate.self) var delegate
    @StateObject private var workout = WorkoutManager.shared
    @StateObject private var log = SetLog.shared

    var body: some Scene {
        WindowGroup {
            WatchRoot()
                .environmentObject(workout)
                .environmentObject(log)
        }
    }
}

final class WatchDelegate: NSObject, WKApplicationDelegate {
    func applicationDidFinishLaunching() {
        Task { @MainActor in WorkoutManager.shared.setup() }
    }

    // L'iPhone ha chiesto di far partire l'allenamento (startWatchApp).
    func handle(_ workoutConfiguration: HKWorkoutConfiguration) {
        Task { @MainActor in WorkoutManager.shared.start(configuration: workoutConfiguration) }
    }

    // Se l'app viene riaperta durante un allenamento, lo riprende.
    func handleActiveWorkoutRecovery() {
        Task { @MainActor in WorkoutManager.shared.recover() }
    }
}
