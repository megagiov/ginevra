import SwiftUI
import WatchKit

/// Pagina principale: battito, tempo e musica insieme. Scorrendo di lato:
/// Termina, e i comandi musica a tutto schermo. La corona regola il volume.
struct WatchRoot: View {
    @EnvironmentObject var workout: WorkoutManager

    var body: some View {
        TabView {
            WorkoutPage()
            ControlsPage()
            NowPlayingView()
        }
        .tabViewStyle(.page)
        .onAppear { workout.setup() }
    }
}

struct WorkoutPage: View {
    @EnvironmentObject var workout: WorkoutManager
    // vero col polso abbassato: lo schermo resta acceso ma attenuato
    @Environment(\.isLuminanceReduced) private var dimmed

    var body: some View {
        if workout.running {
            ZStack {
                VStack(spacing: 4) {
                    TimelineView(.periodic(from: .now, by: 1)) { ctx in strip(at: ctx.date) }
                        .frame(height: 44)
                    // Comandi di sistema: valgono per qualunque app.
                    NowPlayingView()
                }
                .opacity(dimmed ? 0 : 1)
                if dimmed {
                    TimelineView(.periodic(from: .now, by: 1)) { ctx in big(at: ctx.date) }
                }
            }
        } else {
            VStack(spacing: 6) {
                Image(systemName: "dumbbell.fill").font(.largeTitle).foregroundStyle(.orange)
                Text(workout.problem ?? "Si avvia da solo quando apri un allenamento sull'iPhone.")
                    .multilineTextAlignment(.center)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Button("Avvia ora") { workout.start() }
                    .tint(.orange)
            }
            .padding(.horizontal, 4)
        }
    }

    /// Riga in alto: battito, recupero (o durata) e +30 secondi.
    private func strip(at now: Date) -> some View {
        HStack(spacing: 6) {
            HStack(spacing: 2) {
                Image(systemName: "heart.fill").font(.caption2).foregroundStyle(.red)
                Text(bpmText)
                    .font(.system(size: 30, weight: .bold, design: .rounded).monospacedDigit())
            }
            Spacer(minLength: 0)
            Text(clock(at: now))
                .font(.system(size: 30, weight: .bold, design: .rounded).monospacedDigit())
                .foregroundStyle(resting(at: now) ? Color.orange : Color.yellow)
            Button { workout.addRest(seconds: 30) } label: {
                Text("+30")
                    .font(.system(size: 16, weight: .bold, design: .rounded))
                    .frame(width: 42, height: 42)
                    .background(Circle().fill(Color.orange.opacity(0.35)))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Aggiungi 30 secondi di recupero")
        }
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        .padding(.horizontal, 6)
    }

    /// Polso abbassato: solo tempo e battito, grandi.
    private func big(at now: Date) -> some View {
        VStack(spacing: 2) {
            Text(resting(at: now) ? "Recupero" : "Allenamento")
                .font(.footnote)
                .foregroundStyle(.secondary)
            Text(clock(at: now))
                .font(.system(size: 58, weight: .bold, design: .rounded).monospacedDigit())
                .foregroundStyle(resting(at: now) ? Color.orange : Color.yellow)
            HStack(spacing: 4) {
                Image(systemName: "heart.fill").foregroundStyle(.red)
                Text(bpmText).font(.system(size: 40, weight: .bold, design: .rounded).monospacedDigit())
            }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.5)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var bpmText: String { workout.bpm.map { "\($0)" } ?? "--" }

    private func resting(at now: Date) -> Bool {
        guard let end = workout.restEnd else { return false }
        return end > now
    }

    private func clock(at now: Date) -> String {
        if let end = workout.restEnd, end > now {
            return format(Int(end.timeIntervalSince(now).rounded(.up)))
        }
        guard let start = workout.startDate else { return "0:00" }
        return format(max(0, Int(now.timeIntervalSince(start))))
    }

    private func format(_ s: Int) -> String {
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
