import SwiftUI

/// An icon in a circle. The circle fills while the light of a test run rests on it.
struct FillCircle: View {
    let icon: VayadIcon.Name
    var tone = Look.link
    var side: CGFloat = 32
    let full: Bool

    var body: some View {
        VayadIcon(icon, size: side * 0.58)
            .foregroundStyle(full ? Look.surface : tone)
            .frame(width: side, height: side)
            .background {
                ZStack {
                    Circle().fill(tone.opacity(0.13))
                    Circle().fill(tone).scaleEffect(full ? 1 : 0.001)
                }
            }
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    }
}

/// A card of the map. All of them are buttons that open a sheet.
struct MapCard: ButtonStyle {
    var ring: Color?

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .multilineTextAlignment(.center).foregroundStyle(Look.ink)
            .background(configuration.isPressed ? Look.pressed : Look.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay { if let ring { RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(ring, lineWidth: 1.5) } }
            .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.15), value: configuration.isPressed)
    }
}

/// The two wide cards: where the invoices come from, and the check in the middle.
struct MapBar: View {
    private let title: LocalizedStringKey
    private let icon: VayadIcon.Name
    private let full: Bool
    private let action: () -> Void

    init(_ title: LocalizedStringKey, icon: VayadIcon.Name, full: Bool, action: @escaping () -> Void) {
        self.title = title
        self.icon = icon
        self.full = full
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                FillCircle(icon: icon, full: full)
                Text(title).vayadFont(.subheadline, .semibold)
            }
            .padding(.leading, 10).padding(.trailing, 16).padding(.vertical, 8)
        }
        .buttonStyle(MapCard())
    }
}

/// The round plus between two cards. It is easy to hit although it looks small.
struct MapPlus: View {
    private let name: String
    private let box: MapBox?
    private let action: () -> Void

    init(_ name: LocalizedStringResource, box: MapBox? = nil, action: @escaping () -> Void) {
        self.name = String(localized: name)
        self.box = box
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            VayadIcon(.plus, size: 15).foregroundStyle(Look.link)
                .frame(width: 24, height: 24).background(Look.surface, in: Circle())
                .mapBox(box)
                .frame(width: Look.control, height: Look.control).contentShape(Circle())
        }
        .buttonStyle(.plain).dynamicTypeSize(...DynamicTypeSize.large)
        .accessibilityLabel(Text(verbatim: name)).help(Text(verbatim: name))
    }
}

/// One step: when it runs, and what it does when that isn't "send an email".
struct StepCard: View {
    let item: PlanShape.Item
    let answer: AutomationRule.Action?
    let problem: Bool
    let full: Bool
    let open: (PlanSheet) -> Void
    let run: (PlanStudio.Command, Int) -> Void

    var body: some View {
        let look = item.look(answer)
        Button { open(.step(item.id)) } label: {
            VStack(spacing: 4) {
                FillCircle(icon: problem ? .alertTriangle : look.icon, tone: problem ? Look.late : look.tone, full: full)
                Text(verbatim: item.step.schedule.short).vayadFont(.footnote, .semibold)
                Text(verbatim: item.step.schedule.local_time).vayadFont(.caption).monospacedDigit().foregroundStyle(Look.muted)
                if let does = item.does(answer) { MapPill(words: does) }
            }
            .padding(.horizontal, 4).padding(.vertical, 10).frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .buttonStyle(MapCard(ring: problem ? Look.late : nil))
        .mapBox(.step(item.id)).padding(.horizontal, 4)
        .contextMenu { StepCommands { run($0, item.id) } }
        .accessibilityLabel(Text(verbatim: item.spoken(answer))).accessibilityValue(problem ? Text("Needs a change") : Text(verbatim: ""))
    }
}

struct MapPill: View {
    let words: String
    var tone: Tone = .neutral

    var body: some View {
        Text(verbatim: words).vayadFont(.caption2, .semibold).foregroundStyle(tone.ink)
            .padding(.horizontal, 8).padding(.vertical, 2).background(tone.fill, in: Capsule())
    }
}

/// Move, copy and remove, the same in the menu of a card, a row and a sheet.
struct StepCommands: View {
    var first = false
    var last = false
    let run: (PlanStudio.Command) -> Void

    var body: some View {
        Button { run(.earlier) } label: { Label("Move earlier", systemSized: .arrowUp) }.disabled(first)
        Button { run(.later) } label: { Label("Move later", systemSized: .arrowDown) }.disabled(last)
        Button { run(.copy) } label: { Label("Copy", systemSized: .copy) }
        Button(role: .destructive) { run(.remove) } label: { Label("Remove", systemSized: .trash) }
    }
}

extension PlanShape.Item {
    func look(_ answer: AutomationRule.Action?) -> (icon: VayadIcon.Name, tone: Color) {
        if !branches.isEmpty { return (.branch, Look.link) }
        switch step.mainAction(answer) {
        case .notify: return (.bellRing, Look.link)
        case .review: return (.messageQuestion, Look.due)
        case .stop: return (.stopCircle, Look.muted)
        case .note: return (.checklist, Look.muted)
        case .invoice, .reminder, .due, .finalNotice:
            let day = step.schedule.offset_days
            if step.schedule.anchor == .due_date, day == 0 { return (.calendarCheck, Look.link) }
            return day < 0 ? (.calendar, Look.sent) : (.clock, Look.due)
        }
    }

    /// What a step does when that isn't "send an email", which is what every other card does.
    func does(_ answer: AutomationRule.Action?) -> String? {
        if step.sendsMessage, step.channel != .email { return step.channel.label }
        let action = step.mainAction(answer)
        if !branches.isEmpty || action.sendsEmail { return nil }
        return action == .note ? String(localized: "Check only") : action.short
    }

    /// The card as VoiceOver reads it.
    func spoken(_ answer: AutomationRule.Action?) -> String {
        [step.schedule.short, step.schedule.local_time, step.name, does(answer)].compactMap { $0 }.joined(separator: ", ")
    }
}
