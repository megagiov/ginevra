import SwiftUI
import WatchKit

/// Tre pagine, si passa scorrendo: battito, comandi, musica.
struct WatchRoot: View {
    @EnvironmentObject var workout: WorkoutManager

    var body: some View {
        TabView {
            HeartPage()
            ControlsPage()
            NowPlayingView()
        }
        .tabViewStyle(.verticalPage)
        .onAppear { workout.setup() }
    }
}

struct HeartPage: View {
    @EnvironmentObject var workout: WorkoutManager

    var body: some View {
        VStack(spacing: 6) {
            if workout.running {
                TimelineView(.periodic(from: .now, by: 1)) { ctx in
                    Text(elapsed(at: ctx.date))
                        .font(.system(.title3, design: .rounded).monospacedDigit())
                        .foregroundStyle(.yellow)
                }
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(workout.bpm.map { "\($0)" } ?? "--")
                        .font(.system(size: 64, weight: .bold, design: .rounded).monospacedDigit())
                    Image(systemName: "heart.fill").foregroundStyle(.red).font(.title2)
                }
                if let end = workout.restEnd {
                    HStack(spacing: 6) {
                        Text("Recupero")
                        Text(timerInterval: Date()...max(Date(), end), countsDown: true)
                            .monospacedDigit()
                    }
                    .font(.headline)
                    .foregroundStyle(.orange)
                } else {
                    Text("\(workout.calories) kcal").foregroundStyle(.secondary)
                }
            } else {
                Image(systemName: "dumbbell.fill").font(.largeTitle).foregroundStyle(.orange)
                Text(workout.problem ?? "Si avvia da solo quando apri un allenamento sull'iPhone.")
                    .multilineTextAlignment(.center)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Button("Avvia ora") { workout.start() }
                    .tint(.orange)
            }
        }
        .padding(.horizontal, 4)
    }

    private func elapsed(at now: Date) -> String {
        guard let start = workout.startDate else { return "0:00" }
        let s = max(0, Int(now.timeIntervalSince(start)))
        let h = s / 3600, m = (s % 3600) / 60, sec = s % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, sec) : String(format: "%d:%02d", m, sec)
    }
}

struct ControlsPage: View {
    @EnvironmentObject var workout: WorkoutManager
    @State private var confirm = false

    var body: some View {
        VStack(spacing: 10) {
            if workout.running {
                Button(role: .destructive) { confirm = true } label: {
                    Label("Termina", systemImage: "xmark")
                        .font(.title3.weight(.semibold))
                        .frame(maxWidth: .infinity)
                }
                Text("Chiude l'allenamento sul Watch e lo salva in Salute. Sull'iPhone lo chiudi da Palestra.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            } else {
                Text("Nessun allenamento in corso").foregroundStyle(.secondary)
            }
        }
        .confirmationDialog("Terminare l'allenamento sul Watch?", isPresented: $confirm) {
            Button("Termina", role: .destructive) { workout.end() }
        }
    }
}
