import SwiftUI

/// One reminder of the plan: its day, its app and what it says. A change waits for "Save changes".
struct StepForm: View {
    let studio: PlanStudio
    let plan: PlanDraft
    let index: Int
    @State private var day: Int
    /// Nil while the number of days isn't one the service accepts.
    @State private var count: Int?
    @State private var app: AutomationRule.Channel
    /// Nil until the person writes something. Until then the words follow the day.
    @State private var written: String?
    @State private var everywhere = false
    @State private var problem: String?
    @Environment(\.dismiss) private var dismiss

    init(studio: PlanStudio, plan: PlanDraft, index: Int) {
        self.studio = studio
        self.plan = plan
        self.index = index
        let reminder = plan.reminders[index]
        _day = State(initialValue: reminder.day)
        _count = State(initialValue: abs(reminder.day))
        _app = State(initialValue: reminder.app)
        _written = State(initialValue: studio.unsavedWords[plan.keys[index]] ?? plan.words?[reminder.id])
    }

    private var words: String { written ?? ReminderWords.usual(on: day) }
    private var others: Bool { plan.reminders.enumerated().contains { $0.offset != index && $0.element.app != app } }

    var body: some View {
        SheetForm {
            StepTiming(day: $day, count: $count)
            VStack(alignment: .leading, spacing: 8) {
                ChoiceField(name: "App", choices: AutomationRule.Channel.allCases, current: app, label: \.label) { app = $0 }
                if others { Toggle("Use this app for every message", isOn: $everywhere).tint(.green).vayadFont(.subheadline).frame(minHeight: Look.control) }
            }
            NamedField(name: "Message", note: Text("Vayad starts with the client’s name, and adds the amount, the due date and how to pay.")) {
                TextField("Message", text: text, prompt: Text(verbatim: ""), axis: .vertical).lineLimit(4...12).padding(.vertical, 12)
            }
            if studio.unsavedWords[plan.keys[index]] != nil { Text("You haven’t saved this yet.").vayadFont(.footnote).foregroundStyle(Look.muted) }
        }
        .selectsNumbers()
        .formFoot {
            if let problem { Text(verbatim: problem).vayadFont(.subheadline).foregroundStyle(Look.late) }
            Button(action: save) { Text("Save changes").frame(maxWidth: .infinity) }.buttonStyle(.vayadPrimary).disabled(count == nil)
        }
        .navigationTitle(Text(verbatim: plan.rule.steps[index].schedule.full))
        .toolbar {
            ToolbarItem(placement: Self.menuPlace) {
                Menu {
                    StepCommands(first: index == 0, last: index == plan.rule.steps.count - 1, run: run)
                } label: { Label("Change this reminder", systemSized: .more).labelStyle(.iconOnly) }
            }
        }
        .onChange(of: day) { problem = nil }
        .onChange(of: written) {
            problem = nil
            // Closing the sheet keeps the words, so looking something up loses nothing.
            studio.keep(unsaved: written == plan.words?[plan.reminders[index].id] ? nil : written, for: plan.keys[index])
        }
        .onChange(of: app) { problem = nil }
    }

    /// Close stands at the end of the bar, so the menu gets the other side.
    private static var menuPlace: ToolbarItemPlacement {
        #if os(iOS)
        .topBarLeading
        #else
        .automatic
        #endif
    }

    private var text: Binding<String> {
        Binding(get: { words }, set: { written = String(String.UnicodeScalarView($0.unicodeScalars.prefix(PlanDraft.longestWords))) })
    }

    private func run(_ command: PlanStudio.Command) {
        studio.run(command, on: plan.keys[index])
        dismiss()
    }

    private func save() {
        let own = ReminderWords.sent(words, most: PlanDraft.longestWords)
        if own.isEmpty { return problem = String(localized: "Write something in the message.") }
        switch plan.changing(index, day: day, app: app, words: own, everywhere: others && everywhere) {
        case .failure(let found): problem = found.words
        case .success(let change):
            studio.keep(unsaved: nil, for: plan.keys[index])
            studio.apply(.success(change))
            dismiss()
        }
    }
}

/// When a reminder comes, read as one sentence: 7 days, after the due date.
struct StepTiming: View {
    @Binding var day: Int
    @Binding var count: Int?
    @Environment(\.dynamicTypeSize) private var typeSize

    private enum Side: CaseIterable, Hashable { case before, on, after }
    private var side: Side { day < 0 ? .before : day > 0 ? .after : .on }

    var body: some View {
        pair {
            CountField(name: "Days", range: 0...(side == .before ? 60 : 120), value: $count)
            ChoiceField(name: "Before or after", choices: Side.allCases, current: side, label: words) { move(max(1, abs(day)), $0) }
        }
        .onChange(of: count) { if let count, count != abs(day) { move(count, side == .on ? .after : side) } }
        .accessibilityElement(children: .contain).accessibilityLabel("Day of the reminder")
    }

    @ViewBuilder private func pair(@ViewBuilder _ fields: () -> some View) -> some View {
        if typeSize.isAccessibilitySize { VStack(alignment: .leading, spacing: 12) { fields() } } else { HStack(alignment: .top, spacing: 12) { fields() } }
    }

    private func words(_ side: Side) -> String {
        switch side {
        case .before: String(localized: "Before the due date")
        case .on: String(localized: "On the due date")
        case .after: String(localized: "After the due date")
        }
    }

    private func move(_ days: Int, _ side: Side) {
        switch side {
        case .before: day = -min(60, days)
        case .on: day = 0
        case .after: day = min(120, days)
        }
        count = abs(day)
    }
}
