import SwiftUI

struct ReminderMap: View {
    static let labels = ["3 days before", "Due date", "7 days late", "30 days late"]
    @Environment(\.colorScheme) private var scheme
    @Environment(\.dynamicTypeSize) private var textSize
    let setup: ReminderSetup
    let forecast: ReminderPlan.Forecast?
    let open: (ReminderSheet) -> Void

    private var stacked: Bool { textSize.isAccessibilitySize }
    private var accent: Color { scheme == .dark ? Color("AccentColor") : Color(red: 0.36, green: 0.29, blue: 0) }
    private var surface: Color { scheme == .dark ? Color(white: 0.065) : .white }

    var body: some View {
        let branches = stacked ? AnyLayout(VStackLayout(spacing: 6)) : AnyLayout(HStackLayout(spacing: 0))
        let sends = forecast?.rows.map(\.wouldSend) ?? [false, false, false, false]
        let dates = Array(sends.prefix(3))
        let route = forecast?.route
        VStack(spacing: 0) {
            ViewThatFits {
                HStack { title; Spacer(); settings }
                VStack(alignment: .leading) { title; settings }
            }
            .padding(.bottom, 10)
            control("Invoice dates", "folder", setup.due.formatted(date: .abbreviated, time: .omitted), .dates)
            wires(0, dates)
            branches {
                ForEach(0..<3, id: \.self) { i in
                    node(Self.labels[i], symbol: ["calendar.badge.clock", "calendar", "clock"][i],
                         detail: setup.plan.times[i], selected: false, sheet: .time(i))
                }
            }
            wires(1, dates)
            control("Check payment & replies", "arrow.triangle.branch",
                    setup.trial?.situation.rawValue ?? "Choose a situation", .scenario(nil))
            wires(2, [route == .paid, route == .review, route == .outstanding])
            branches {
                node("Paid", symbol: "checkmark.circle", detail: "Stop", selected: route == .paid, sheet: .scenario(.paid))
                node("Review", symbol: "bubble.left", detail: "Hold", selected: route == .review,
                     sheet: .scenario(setup.trial?.reviewChoice ?? .reply))
                node("Still due", symbol: "envelope.badge.clock", detail: "Test", selected: route == .outstanding,
                     sheet: .scenario(.unpaid))
            }
            // Only the still-due outcome can lead to a final email.
            wires(3, [false, false, route == .outstanding && sends.last == true])
            control(Self.labels[3], "calendar.badge.clock", setup.plan.times[3], .time(3))
            Text("Preview only. No messages are sent.")
                .font(.caption).foregroundStyle(.secondary).padding(.top, 12)
        }
        .padding(12)
        .background {
            Canvas { context, size in
                for y in stride(from: CGFloat(8), to: size.height, by: 16) {
                    for x in stride(from: CGFloat(8), to: size.width, by: 16) {
                        let dot = CGRect(x: x, y: y, width: 1.5, height: 1.5)
                        context.fill(Path(ellipseIn: dot), with: .color(.primary.opacity(0.15)))
                    }
                }
            }
            .background(Color.primary.opacity(0.065))
            .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
        }
    }

    private var title: some View {
        Text("Group collection").font(.headline).fixedSize(horizontal: false, vertical: true)
    }

    private var settings: some View {
        Button { open(.limits) } label: {
            Label("Settings", systemImage: "slider.horizontal.3")
                .font(.subheadline).foregroundStyle(accent).frame(minHeight: 44)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Reminder settings")
    }

    private func control(_ name: String, _ symbol: String, _ detail: String, _ sheet: ReminderSheet) -> some View {
        Button { open(sheet) } label: {
            HStack(spacing: 10) {
                Image(systemName: symbol).foregroundStyle(accent).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(name).font(.subheadline.bold())
                    Text(detail).font(.caption).foregroundStyle(.secondary)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .padding(.vertical, 7).padding(.horizontal, 14).frame(minHeight: 44)
            .background(surface, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
        }
        .buttonStyle(.plain)
    }

    private func node(_ name: String, symbol: String, detail: String, selected: Bool, sheet: ReminderSheet) -> some View {
        Button { open(sheet) } label: {
            VStack(spacing: 5) {
                Image(systemName: symbol).font(.body).foregroundStyle(accent).accessibilityHidden(true)
                Text(name).font(.caption.bold())
                Text(detail).font(.caption).monospacedDigit().foregroundStyle(.secondary)
            }
            .fixedSize(horizontal: false, vertical: true)
            .multilineTextAlignment(.center)
            .padding(.vertical, 9).padding(.horizontal, 3).frame(maxWidth: .infinity, minHeight: 84)
            .background(selected ? accent.opacity(0.13) : surface, in: RoundedRectangle(cornerRadius: 14))
            .shadow(color: selected ? accent.opacity(0.22) : .clear, radius: 8)
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 3)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func wires(_ stage: Int, _ active: [Bool]) -> some View {
        ReminderWires(stage: stage, active: stacked ? [active.contains(true)] : active, accent: accent)
            .frame(height: 22)
            .accessibilityHidden(true)
    }
}

/// Each section draws only its own connectors. A common clock carries one
/// pulse through the four stages without re-rendering the map or form.
private struct ReminderWires: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage("vayad.reduceMotion") private var lessMotion = false
    @Environment(\.scenePhase) private var phase
    let stage: Int
    let active: [Bool]
    let accent: Color

    var body: some View {
        let still = reduceMotion || lessMotion || phase != .active || !active.contains(true)
        TimelineView(.animation(minimumInterval: 1.0 / 24, paused: still)) { tick in
            let elapsed = tick.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 5.6)
            let progress = CGFloat(elapsed / 1.3 - Double(stage))
            Canvas { context, size in
                for index in active.indices {
                    if stage == 3 && index != active.count - 1 { continue }
                    let center = size.width / 2
                    let x = size.width * (CGFloat(index) + 0.5) / CGFloat(active.count)
                    let from = stage.isMultiple(of: 2) ? center : x
                    let to = stage.isMultiple(of: 2) ? x : center
                    let bend: CGFloat = from < to ? 6 : -6
                    var path = Path()
                    path.move(to: CGPoint(x: from, y: 0))
                    if from != to {
                        path.addLine(to: CGPoint(x: from, y: 5))
                        path.addQuadCurve(to: CGPoint(x: from + bend, y: 11), control: CGPoint(x: from, y: 11))
                        path.addLine(to: CGPoint(x: to - bend, y: 11))
                        path.addQuadCurve(to: CGPoint(x: to, y: 17), control: CGPoint(x: to, y: 11))
                    }
                    path.addLine(to: CGPoint(x: to, y: size.height))
                    let color = active[index] && still ? accent : Color.secondary.opacity(0.4)
                    context.stroke(path, with: .color(color), lineWidth: 1)
                    if active[index], !still, progress > 0, progress < 1.18 {
                        let segment = path.trimmedPath(from: max(0, progress - 0.18), to: min(progress, 1))
                        context.drawLayer { layer in
                            layer.addFilter(.shadow(color: accent.opacity(0.8), radius: 2))
                            layer.stroke(segment, with: .color(accent), lineWidth: 1.5)
                        }
                    }
                }
            }
        }
    }
}
