import SwiftUI

/// Everything one step holds: its name, its day, what it checks and what it sends with. A change waits for "Save changes".
struct StepForm: View {
    let studio: PlanStudio
    let plan: PlanDraft
    let index: Int
    let currency: String
    let example: MessageExample
    @State private var step: AutomationRule.Step
    /// Nil while the number of days isn't one the service accepts.
    @State private var days: Int?
    @State private var problem: String?
    @Environment(\.dismiss) private var dismiss

    init(studio: PlanStudio, plan: PlanDraft, index: Int, currency: String, example: MessageExample) {
        self.studio = studio
        self.plan = plan
        self.index = index
        self.currency = currency
        self.example = example
        let step = plan.rule.steps[index]
        _step = State(initialValue: step)
        _days = State(initialValue: abs(step.schedule.offset_days))
    }

    private var original: AutomationRule.Step { plan.rule.steps[index] }
    private var changed: Bool { step != original }
    private var name: String { step.name.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var ready: Bool { !name.isEmpty && days != nil }

    var body: some View {
        SheetForm {
            notes
            nameField
            StepTiming(schedule: $step.schedule, days: $days, zone: plan.rule.timezone)
            if original.isQuietCheck, let day = original.profile_checkpoint {
                StepHint(words: String(localized: "This check sends nothing. It fills the day \(day) part of the client’s page."))
            }
            checks
            if step.sendsMessage { message }
            if PlanShape(plan).due.index == index, !changed, studio.scenario != .unpaid { test }
            PlanSave(ready: ready, save: save)
        }
        .navigationTitle(Text(verbatim: original.name))
        .toolbar {
            ToolbarItem(placement: Self.menuPlace) {
                Menu {
                    StepCommands(first: index == 0, last: index == plan.rule.steps.count - 1, run: run)
                } label: { Label("Change this step", systemSized: .more).labelStyle(.iconOnly) }
            }
        }
        .onChange(of: step) { problem = nil }
    }

    /// Close stands at the end of the bar, so the menu gets the other side.
    private static var menuPlace: ToolbarItemPlacement {
        #if os(iOS)
        .topBarLeading
        #else
        .primaryAction
        #endif
    }

    // MARK: Parts

    @ViewBuilder private var notes: some View {
        let words = problem.map { [$0] } ?? (changed ? [] : studio.problems[index] ?? [])
        if !words.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                ForEach(words, id: \.self) { Text(verbatim: $0).vayadFont(.subheadline, .medium) }
            }
            .foregroundStyle(Look.late).frame(maxWidth: .infinity, alignment: .leading)
            .padding(14).background(Look.lateFill, in: RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous))
        }
    }

    private var nameField: some View {
        let title: LocalizedStringKey = step.sendsMessage ? "Reminder name" : "Step name"
        return NamedField(name: title, problem: name.isEmpty ? Text("Give this step a name.") : nil) {
            TextField(title, text: Binding(get: { step.name }, set: { step.name = String($0.prefix(80)) }))
        }
    }

    private var checks: some View {
        let answer = plan.answer
        let own = step.ownClauses(answer), hidden = step.clauses.count - own.count
        return StepChecks(
            clauses: Binding(get: { own }, set: { step.clauses = Array(step.clauses.prefix(hidden)) + $0 }),
            otherwise: $step.otherwise, room: room, large: Money.format(minor: PlanCheck.largeBalance, currency: currency, cents: false),
            answered: hidden > 0 ? answer : nil)
    }

    /// Checks the whole plan can still take, with this step as it is now.
    private var room: Int {
        var next = plan
        next.rule.steps[index] = step
        return next.room
    }

    @ViewBuilder private var message: some View {
        let ready = { (channel: AutomationRule.Channel) in studio.forecast?.isReady(channel) ?? (channel == .email) }
        ChoiceField(name: "Send with", choices: AutomationRule.Channel.allCases, current: step.channel,
                    label: { ready($0) ? $0.label : String(localized: "\($0.label) · Not available yet") }) { step.channel = $0 }
        if !ready(step.channel) {
            StepHint(words: String(localized: "Vayad can’t send with \(step.channel.label) yet. You can plan and preview this step, but nothing is sent."))
        }
        MessageWords(action: step.mainAction(plan.answer), messages: studio.forecast?.messages ?? [], example: example)
    }

    private var test: some View {
        Button {
            studio.scenario = .unpaid
            dismiss()
        } label: { Text("Test unpaid path").frame(maxWidth: .infinity) }
        .buttonStyle(.vayadQuiet)
    }

    // MARK: Changes

    private var outcome: PlanDraft.Outcome {
        var next = step
        next.name = name
        return plan.saving(next, at: index)
    }

    private func save() {
        guard ready else { return }
        if case .failure(let refused) = outcome { problem = refused.words } else {
            if changed { studio.apply(outcome) }
            dismiss()
        }
    }

    /// Moving or copying takes along what was typed. Removing doesn't need it.
    private func run(_ command: PlanStudio.Command) {
        let key = plan.keys[index]
        guard changed, command != .remove else {
            dismiss()
            return studio.run(command, on: key)
        }
        guard ready else { return }
        switch outcome {
        case .failure(let refused): problem = refused.words
        case .success(let change):
            dismiss()
            studio.run(command, on: key, of: change.plan)
        }
    }
}

/// A quiet sentence that explains something, with the icon for information.
struct StepHint: View {
    let words: String

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            VayadIcon(.info, size: 18)
            Text(verbatim: words).vayadFont(.footnote).frame(maxWidth: .infinity, alignment: .leading)
        }
        .foregroundStyle(Look.muted).accessibilityElement(children: .combine)
    }
}

/// When a step runs, read as one sentence: 7 days, after, the due date, at 09:00.
struct StepTiming: View {
    @Binding var schedule: AutomationRule.Schedule
    @Binding var days: Int?
    let zone: String
    @Environment(\.dynamicTypeSize) private var typeSize

    private enum Side: CaseIterable, Hashable { case before, on, after }
    private var side: Side { schedule.offset_days < 0 ? .before : schedule.offset_days > 0 ? .after : .on }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            pair {
                CountField(name: "Days", range: 0...(side == .before ? 60 : 120), value: $days)
                ChoiceField(name: "Before or after", choices: Side.allCases, current: side, label: words) { move(max(1, abs(schedule.offset_days)), $0) }
            }
            ChoiceField(name: "Which date", choices: AutomationRule.Schedule.Anchor.allCases, current: schedule.anchor, label: \.label) { schedule.anchor = $0 }
            ClockField(name: "Local time", clock: $schedule.local_time)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: [schedule.full, schedule.local_time, zone].joined(separator: " · "))
                Text("Full payment stops reminders.")
            }
            .vayadFont(.footnote).foregroundStyle(Look.muted)
        }
        .onChange(of: days) { if let days, days != abs(schedule.offset_days) { move(days, side == .on ? .after : side) } }
        .accessibilityElement(children: .contain).accessibilityLabel("When it runs")
    }

    @ViewBuilder private func pair(@ViewBuilder _ fields: () -> some View) -> some View {
        if typeSize.isAccessibilitySize { VStack(alignment: .leading, spacing: 12) { fields() } } else { HStack(alignment: .top, spacing: 12) { fields() } }
    }

    private func words(_ side: Side) -> String {
        switch side {
        case .before: String(localized: "Before")
        case .on: String(localized: "On the day")
        case .after: String(localized: "After")
        }
    }

    private func move(_ count: Int, _ side: Side) {
        switch side {
        case .before: schedule.offset_days = -min(60, count)
        case .on: schedule.offset_days = 0
        case .after: schedule.offset_days = min(120, count)
        }
        days = abs(schedule.offset_days)
    }
}

private extension AutomationRule.Schedule.Anchor {
    var label: String {
        switch self {
        case .due_date: String(localized: "Due date")
        case .issue_date: String(localized: "Issue date")
        case .approval: String(localized: "Approval")
        }
    }
}
