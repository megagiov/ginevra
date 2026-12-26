import SwiftUI
import WatchKit

/// Pagina principale: battito, tempo, serie da registrare, musica e il pulsante
/// rosso per pausa e fine. Scorrendo di lato: musica a tutto schermo. La corona regola il volume.
struct WatchRoot: View {
    @EnvironmentObject var workout: WorkoutManager

    var body: some View {
        TabView {
            WorkoutPage()
            NowPlayingView()
        }
        .tabViewStyle(.page)
        .onAppear { workout.setup() }
    }
}

struct WorkoutPage: View {
    @EnvironmentObject var workout: WorkoutManager
    @EnvironmentObject var log: SetLog
    // vero col polso abbassato: lo schermo resta acceso ma attenuato
    @Environment(\.isLuminanceReduced) private var dimmed

    @State private var asking = false

    /// Fin dove arriva la copertina nella vista di sistema della musica, in
    /// parte dell'altezza dello schermo (misurato su Ultra). Sotto restano
    /// titolo e tasti.
    private let coverEnd = 0.575

    var body: some View {
        if workout.running {
            ZStack(alignment: .top) {
                // La vista di sistema non si rimpicciolisce: se le si da' poco
                // spazio taglia i tasti. Le lascio tutto lo schermo e copro la
                // copertina con i dati dell'allenamento.
                NowPlayingView()
                    .opacity(dimmed ? 0 : 1)
                GeometryReader { geo in
                    Color.black.frame(height: geo.size.height * (dimmed ? 1 : coverEnd))
                }
                .ignoresSafeArea()
                if dimmed {
                    TimelineView(.periodic(from: .now, by: 1)) { ctx in big(at: ctx.date) }
                } else {
                    panel
                }
            }
            .confirmationDialog(workout.paused ? "In pausa" : "Allenamento", isPresented: $asking) {
                Button("Termina e salva", role: .destructive) { workout.endFromWrist() }
                Button(workout.paused ? "Riprendi" : "Pausa") { workout.togglePause() }
                Button("Continua", role: .cancel) {}
            }
        } else {
            VStack(spacing: 6) {
                Image(systemName: "dumbbell.fill").font(.largeTitle).foregroundStyle(.orange)
                Text(workout.problem ?? "Apri una scheda sull'iPhone e premi Allenati: qui registri le serie.")
                    .multilineTextAlignment(.center)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Button("Solo battito") { workout.start() }
                    .tint(.orange)
            }
            .padding(.horizontal, 4)
        }
    }

    private var panel: some View {
        VStack(spacing: 4) {
            TimelineView(.periodic(from: .now, by: 1)) { ctx in strip(at: ctx.date) }
                .frame(height: 38)
            HeartBar(bpm: workout.bpm, low: workout.minBpm, high: workout.maxBpm, hrMax: workout.hrMax)
                .padding(.horizontal, 8)
            if let e = log.exercise {
                SetRow(exercise: e)
            } else {
                Text("Per le serie apri una scheda sull'iPhone")
                    .font(.system(size: 13))
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
                    .frame(height: 34)
            }
        }
    }

    /// Riga in alto: pausa o fine, battito, recupero (o durata) e +30 secondi.
    private func strip(at now: Date) -> some View {
        HStack(spacing: 6) {
            Button { asking = true } label: {
                Image(systemName: workout.paused ? "pause.fill" : "stop.fill")
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(workout.paused ? .yellow : .red)
                    .frame(width: 38, height: 38)
                    .background(Circle().fill(Color.gray.opacity(0.3)))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Pausa o termina")
            HStack(spacing: 2) {
                Image(systemName: "heart.fill").font(.caption2).foregroundStyle(.red)
                Text(bpmText)
                    .font(.system(size: 28, weight: .bold, design: .rounded).monospacedDigit())
            }
            Spacer(minLength: 0)
            Text(clock(at: now))
                .font(.system(size: 28, weight: .bold, design: .rounded).monospacedDigit())
                .foregroundStyle(resting(at: now) ? Color.orange : Color.yellow)
            Button { workout.addRest(seconds: 30) } label: {
                Text("+30")
                    .font(.system(size: 16, weight: .bold, design: .rounded))
                    .frame(width: 38, height: 38)
                    .background(Circle().fill(Color.orange.opacity(0.35)))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Aggiungi 30 secondi di recupero")
        }
        .lineLimit(1)
        .minimumScaleFactor(0.5)
        .padding(.horizontal, 6)
    }

    /// Polso abbassato: solo tempo e battito, grandi.
    private func big(at now: Date) -> some View {
        VStack(spacing: 2) {
            Text(workout.paused ? "In pausa" : resting(at: now) ? "Recupero" : "Allenamento")
                .font(.footnote)
                .foregroundStyle(.secondary)
            Text(clock(at: now))
                .font(.system(size: 58, weight: .bold, design: .rounded).monospacedDigit())
                .foregroundStyle(resting(at: now) ? Color.orange : Color.yellow)
            HStack(spacing: 4) {
                Image(systemName: "heart.fill").foregroundStyle(.red)
                Text(bpmText).font(.system(size: 40, weight: .bold, design: .rounded).monospacedDigit())
            }
            HeartBar(bpm: workout.bpm, low: workout.minBpm, high: workout.maxBpm, hrMax: workout.hrMax)
                .padding(.horizontal, 10)
            if let e = log.exercise {
                Text(log.finished(e) ? "Prossimo: \(log.following?.name ?? "fine")" : log.target(e))
                    .font(.footnote.weight(.semibold))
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
        return format(max(0, Int(workout.elapsed(at: now))))
    }

    private func format(_ s: Int) -> String {
        let h = s / 3600, m = (s % 3600) / 60, sec = s % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, sec) : String(format: "%d:%02d", m, sec)
    }
}

/// Barra dello sforzo, da verde (riposo) a rosso (battito massimo per l'eta').
/// Pallino bianco = battito di adesso; ai lati minimo e massimo raggiunti.
struct HeartBar: View {
    let bpm: Int?
    let low: Int?
    let high: Int?
    let hrMax: Double

    private let floorBpm = 60.0

    var body: some View {
        HStack(spacing: 6) {
            label(low)
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule()
                        .fill(LinearGradient(colors: [.green, .yellow, .orange, .red],
                                             startPoint: .leading, endPoint: .trailing))
                        .frame(height: 8)
                    if let bpm {
                        Circle()
                            .fill(Color.white)
                            .overlay(Circle().stroke(Color.black, lineWidth: 2))
                            .frame(width: 14, height: 14)
                            .offset(x: position(bpm) * max(0, geo.size.width - 14))
                            .animation(.easeOut(duration: 0.4), value: bpm)
                    }
                }
                .frame(height: geo.size.height)
            }
            .frame(height: 14)
            label(high)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Battito \(bpm ?? 0), minimo \(low ?? 0), massimo \(high ?? 0)")
    }

    private func label(_ v: Int?) -> some View {
        Text(v.map { "\($0)" } ?? "--")
            .font(.system(size: 13, weight: .semibold, design: .rounded).monospacedDigit())
            .foregroundStyle(.secondary)
            .fixedSize()
    }

    private func position(_ v: Int) -> CGFloat {
        CGFloat(min(1, max(0, (Double(v) - floorBpm) / max(1, hrMax - floorBpm))))
    }
}
