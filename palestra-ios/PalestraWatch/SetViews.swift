import SwiftUI

extension SetLog {
    /// "2/4 · 130 kg × 10": la serie che tocca adesso.
    func target(_ e: PlanExercise) -> String {
        let n = done(e) + 1
        return (e.sets > 0 ? "\(n)/\(e.sets)" : "Serie \(n)") + " · " + load(e)
    }

    func load(_ e: PlanExercise) -> String {
        let r = Int(reps.rounded())
        switch e.unit {
        case "time": return "\(r) s"
        case "bw": return weight > 0 ? "+\(number(weight)) kg × \(r)" : "× \(r)"
        default: return "\(number(weight)) kg × \(r)"
        }
    }

    func number(_ v: Double) -> String {
        v.formatted(.number.precision(.fractionLength(0...2)).grouping(.never))
    }
}

/// La riga della serie: un tocco sul verde e' registrata, un tocco sul testo
/// apre peso e ripetizioni. Finite le serie propone il prossimo esercizio.
struct SetRow: View {
    @EnvironmentObject var log: SetLog
    let exercise: PlanExercise
    @State private var editing = false

    var body: some View {
        HStack(spacing: 6) {
            if log.finished(exercise) {
                if let next = log.following {
                    wide("Prossimo", next.name, color: .orange) { log.choose(next.id) }
                } else {
                    wide("Scheda finita", "Tocca per un'altra serie", color: .green) { editing = true }
                }
            } else {
                Button { editing = true } label: { text(exercise.name, log.target(exercise)) }
                    .buttonStyle(.plain)
                Button { log.log() } label: {
                    Image(systemName: "checkmark")
                        .font(.system(size: 20, weight: .bold))
                        .foregroundStyle(.black)
                        .frame(width: 48, height: 38)
                        .background(Capsule().fill(Color.green))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Registra serie")
            }
        }
        .padding(.horizontal, 6)
        .frame(height: 38)
        .sheet(isPresented: $editing) { SetEditor() }
    }

    private func text(_ top: String, _ bottom: String) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(top).font(.system(size: 13)).foregroundStyle(.secondary)
            Text(bottom).font(.system(size: 18, weight: .bold, design: .rounded))
        }
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }

    private func wide(_ top: String, _ bottom: String, color: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            text(top, bottom)
                .padding(.horizontal, 10)
                .frame(height: 38)
                .background(RoundedRectangle(cornerRadius: 12).fill(color.opacity(0.35)))
        }
        .buttonStyle(.plain)
    }
}

/// Peso e ripetizioni: con − e +, oppure tocchi il numero e giri la corona.
struct SetEditor: View {
    private enum Field: Hashable { case weight, reps }

    @EnvironmentObject var log: SetLog
    @Environment(\.dismiss) private var dismiss
    @FocusState private var focus: Field?
    @State private var choosing = false

    var body: some View {
        NavigationStack {
            if let e = log.exercise {
                VStack(spacing: 6) {
                    Text(e.name).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                    if e.unit != "time" {
                        row($log.weight, unit: "kg", step: e.sw, max: 600, field: .weight)
                    }
                    row($log.reps, unit: e.unit == "time" ? "s" : "rip", step: e.sr,
                        max: e.unit == "time" ? 3600 : 200, field: .reps)
                    Button {
                        log.log()
                        dismiss()
                    } label: {
                        Text("Registra").font(.headline).frame(maxWidth: .infinity)
                    }
                    .tint(.green)
                }
                .padding(.horizontal, 4)
                .onAppear { focus = e.unit == "time" ? .reps : .weight }
                .toolbar {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { choosing = true } label: { Image(systemName: "list.bullet") }
                            .accessibilityLabel("Cambia esercizio")
                    }
                }
                .navigationDestination(isPresented: $choosing) { ExercisePicker(shown: $choosing) }
            } else {
                Text("Nessun esercizio in programma")
            }
        }
    }

    private func row(_ value: Binding<Double>, unit: String, step: Double, max: Double, field: Field) -> some View {
        HStack(spacing: 4) {
            stepButton("minus") { value.wrappedValue = Swift.max(0, value.wrappedValue - step) }
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text(log.number(value.wrappedValue))
                    .font(.system(size: 28, weight: .bold, design: .rounded).monospacedDigit())
                Text(unit).font(.caption2).foregroundStyle(.secondary)
            }
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .frame(maxWidth: .infinity, minHeight: 40)
            .background(RoundedRectangle(cornerRadius: 10)
                .stroke(focus == field ? Color.orange : Color.gray.opacity(0.4), lineWidth: 2))
            .contentShape(Rectangle())
            .focusable()
            .focused($focus, equals: field)
            .digitalCrownRotation(value, from: 0, through: max, by: step, sensitivity: .low,
                                  isContinuous: false, isHapticFeedbackEnabled: true)
            .onTapGesture { focus = field }
            stepButton("plus") { value.wrappedValue = Swift.min(max, value.wrappedValue + step) }
        }
    }

    private func stepButton(_ symbol: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 17, weight: .bold))
                .frame(width: 40, height: 40)
                .background(Circle().fill(Color.gray.opacity(0.3)))
        }
        .buttonStyle(.plain)
    }
}

struct ExercisePicker: View {
    @EnvironmentObject var log: SetLog
    @Binding var shown: Bool

    var body: some View {
        List(log.plan?.ex ?? []) { e in
            Button {
                log.choose(e.id)
                shown = false
            } label: {
                HStack {
                    VStack(alignment: .leading) {
                        Text(e.name).lineLimit(2)
                        Text(e.sets > 0 ? "\(log.done(e)) di \(e.sets) serie" : "\(log.done(e)) serie")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 0)
                    if log.finished(e) {
                        Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
                    } else if e.id == log.currentId {
                        Image(systemName: "arrow.right.circle.fill").foregroundStyle(.orange)
                    }
                }
            }
        }
        .navigationTitle("Esercizi")
    }
}

/// Prima di cominciare: si sceglie la scheda e si parte, senza telefono.
struct StartPage: View {
    @EnvironmentObject var workout: WorkoutManager
    @EnvironmentObject var log: SetLog

    var body: some View {
        List {
            if let problem = workout.problem {
                Text(problem).font(.footnote).foregroundStyle(.orange)
            }
            if log.plan != nil {
                Button { workout.start() } label: {
                    Label("Continua l'allenamento", systemImage: "play.fill").foregroundStyle(.green)
                }
            } else if log.routines.isEmpty {
                Text("Apri Palestra una volta sull'iPhone: qui arrivano le tue schede.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            } else {
                ForEach(log.routines) { r in
                    Button { log.start(r) } label: {
                        VStack(alignment: .leading) {
                            Text(r.name).font(.headline).lineLimit(2)
                            Text(r.ex.count == 1 ? "1 esercizio" : "\(r.ex.count) esercizi")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }
            Button { workout.start() } label: {
                Label("Solo battito", systemImage: "heart.fill").foregroundStyle(.red)
            }
        }
    }
}
