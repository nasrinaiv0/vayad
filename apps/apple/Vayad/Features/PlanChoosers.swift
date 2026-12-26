import SwiftUI

/// What to put at a plus. Each choice already knows its day, and says why when there is no room.
struct StepChooser: View {
    let studio: PlanStudio
    let plan: PlanDraft
    let place: Int
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let options = PlanDraft.StepKind.allCases.map { Option(kind: $0, outcome: plan.inserting($0, at: place), place: place) }
        let usual = options.first { $0.kind == .wait }
        SheetForm {
            if options.allSatisfy({ $0.problem != nil }), let problem = usual?.problem {
                Text(verbatim: problem).vayadFont(.body)
            } else {
                if let day = usual?.day {
                    Text("\(day.full) · \(day.local_time)").vayadFont(.subheadline, .medium)
                    Text("You can change this afterwards.").vayadFont(.subheadline).foregroundStyle(Look.muted)
                }
                VStack(spacing: 4) {
                    ForEach(options) { option in
                        PlanChoice(icon: option.kind.icon, label: option.kind.label, hint: option.hint(usual?.day)) {
                            studio.apply(option.outcome)
                            dismiss()
                        }
                        .disabled(option.problem != nil)
                    }
                }
            }
        }
        .navigationTitle("Add a step")
    }

    private struct Option: Identifiable {
        let kind: PlanDraft.StepKind
        let outcome: PlanDraft.Outcome
        let place: Int
        var id: PlanDraft.StepKind { kind }
        var problem: String? { if case .failure(let problem) = outcome { problem.words } else { nil } }
        var day: AutomationRule.Schedule? {
            guard case .success(let change) = outcome, let index = change.key.flatMap(change.plan.index) else { return nil }
            return change.plan.rule.steps[index].schedule
        }

        /// A message may need another day than the rest, and then says which.
        func hint(_ usual: AutomationRule.Schedule?) -> String {
            if let problem { return problem }
            guard let day, day.offset_days != usual?.offset_days else { return kind.hint }
            return kind.hint + "\n" + day.full
        }
    }
}

private extension PlanDraft.StepKind {
    var icon: VayadIcon.Name {
        switch self {
        case .reminder: .mailClock
        case .wait: .calendar
        case .condition: .branch
        case .tell: .bellRing
        case .review: .messageQuestion
        case .stop: .stopCircle
        }
    }
}

/// Payment ends the reminders, so only a thank-you can follow it.
struct AfterPaid: View {
    let studio: PlanStudio
    let plan: PlanDraft
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let thanks = plan.rule.policy.acknowledge_payment
        SheetForm {
            Text("Reminders stop once an invoice is paid in full.").vayadFont(.subheadline).foregroundStyle(Look.muted)
            if thanks {
                PlanChoice(icon: .close, label: String(localized: "Remove the thank-you"), hint: String(localized: "The client gets nothing after paying")) { set(false) }
            } else {
                PlanChoice(icon: .care, label: String(localized: "Thank the client"), hint: String(localized: "One short email when the payment is confirmed")) { set(true) }
            }
        }
        .navigationTitle("After full payment")
    }

    private func set(_ thanks: Bool) {
        var next = plan
        next.rule.policy.acknowledge_payment = thanks
        studio.change(next)
        dismiss()
    }
}

/// An answer holds the reminders, and one more thing can happen then.
struct AfterAnswer: View {
    let studio: PlanStudio
    let plan: PlanDraft
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        SheetForm {
            Text("A reply, a dispute, a payment on its way or a receipt holds the reminders. What should happen then?").vayadFont(.subheadline).foregroundStyle(Look.muted)
            VStack(spacing: 4) {
                choice(.notify, .bellRing, String(localized: "Tell me"), String(localized: "A note for you at the next step"))
                choice(.review, .messageQuestion, String(localized: "Ask me to review"), String(localized: "You decide what happens next"))
                choice(.stop, .stopCircle, String(localized: "Stop"), String(localized: "End the plan for this invoice"))
                if plan.answer != nil {
                    PlanChoice(icon: .close, label: String(localized: "Only hold the reminders"), hint: String(localized: "Nothing else happens")) { set(nil) }
                }
            }
        }
        .navigationTitle("When a client answers")
    }

    private func choice(_ action: AutomationRule.Action, _ icon: VayadIcon.Name, _ label: String, _ hint: String) -> some View {
        PlanChoice(icon: icon, label: label, hint: hint, current: plan.answer == action) { set(action) }
    }

    private func set(_ action: AutomationRule.Action?) {
        studio.apply(plan.answering(action))
        dismiss()
    }
}

/// Four ready-made flows, each with its days on one line so they can be compared at a glance.
struct StarterChooser: View {
    let studio: PlanStudio
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let current = studio.starter?.id
        SheetForm {
            Text("Start from one and change anything. You can undo it. Days count from the due date.").vayadFont(.subheadline).foregroundStyle(Look.muted)
            ForEach(studio.starters) { starter in
                Button {
                    studio.use(starter)
                    dismiss()
                } label: { row(starter, current: starter.id == current) }
                .buttonStyle(.plain).accessibilityAddTraits(starter.id == current ? .isSelected : [])
            }
        }
        .navigationTitle("Ready-made flows")
    }

    private func row(_ starter: PlanStarter, current: Bool) -> some View {
        HStack(spacing: Look.gap) {
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: starter.id.label).vayadFont(.body, .semibold)
                Text(verbatim: starter.id.hint).vayadFont(.subheadline).foregroundStyle(Look.muted)
                HStack(spacing: 6) {
                    ForEach(Array(starter.rule.steps.enumerated()), id: \.offset) { _, step in
                        Text(verbatim: step.schedule.offset_days.formatted(.number.sign(strategy: .always(includingZero: false))))
                            .vayadFont(.caption, .semibold).monospacedDigit().foregroundStyle(Look.link).lineLimit(1).fixedSize()
                            .padding(.horizontal, 7).padding(.vertical, 3).background(Look.surface, in: Capsule())
                    }
                }
                .dynamicTypeSize(...DynamicTypeSize.xxLarge).accessibilityHidden(true)
            }
            .frame(maxWidth: .infinity, alignment: .leading).multilineTextAlignment(.leading)
            if current { VayadIcon(.check, size: 20).foregroundStyle(Look.link) }
        }
        .padding(14).background(Look.raised, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .contentShape(Rectangle())
    }
}
