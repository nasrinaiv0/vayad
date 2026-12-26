import SwiftUI

/// If, else if, else: the first check that is true decides, and only that one.
struct StepChecks: View {
    @Binding var clauses: [AutomationRule.Clause]
    @Binding var otherwise: AutomationRule.Action
    /// Checks the whole plan can still take.
    let room: Int
    /// The balance that counts as large, in the person's currency.
    let large: String
    /// What happens when the client answered, if the plan says so for every message.
    let answered: AutomationRule.Action?

    private var full: Bool { clauses.count >= AutomationRule.clauseLimit }
    private var free: PlanCheck? { PlanCheck.allCases.first { check in check.condition.checks <= room && !clauses.contains { $0.when == check.condition } } }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text("What it checks").vayadFont(.headline).accessibilityAddTraits(.isHeader)
                Text("The first one that is true decides. A paid invoice never gets a reminder.").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
            ForEach(Array(clauses.enumerated()), id: \.offset) { index, clause in check(index, clause) }
            Button { if let free { clauses.append(.init(when: free.condition, then: .review)) } } label: {
                Label("Add a check", icon: .plus, size: 18).frame(maxWidth: .infinity)
            }
            .buttonStyle(.vayadQuiet).disabled(full || free == nil)
            if full {
                Text("A step can hold up to \(AutomationRule.clauseLimit) checks. Remove one to add another.").vayadFont(.footnote).foregroundStyle(Look.muted)
            } else if free == nil {
                Text("This plan holds up to \(AutomationRule.checkLimit) checks. Remove one to add another.").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
            last
            if let answered { StepHint(words: String(localized: "When the client answered: \(answered.label). Change this under Needs review.")) }
        }
    }

    private func check(_ index: Int, _ clause: AutomationRule.Clause) -> some View {
        let current = PlanCheck(clause.when)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 0) {
                word(index == 0 ? "If" : "Else if")
                Spacer()
                if index > 0 { IconButton("Move this check up", icon: .arrowUp) { clauses.swapAt(index, index - 1) } }
                IconButton("Remove this check", icon: .trash) { clauses.remove(at: index) }
            }
            // A check made elsewhere stays exactly as it was approved until another one is chosen.
            ChoiceField(name: "What to check", showsName: false, choices: PlanCheck.allCases, current: current, words: clause.when.words(large: large),
                        label: { $0.label(large: large) }, allowed: { fits($0, instead: clause) }) { clauses[index].when = $0.condition }
            action("What happens then", clause.then) { clauses[index].then = $0 }
            if let hint = PlanCheck.hint(for: clauses, at: index) { StepHint(words: hint.words(large: large)) }
        }
        .padding(12).background(Look.canvas, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .accessibilityElement(children: .contain).accessibilityLabel(Text("Check \(index + 1)"))
    }

    private var last: some View {
        VStack(alignment: .leading, spacing: 8) {
            word(clauses.isEmpty ? "Always" : "Else")
            action(clauses.isEmpty ? "Every time" : "If nothing matches", otherwise) { otherwise = $0 }
        }
        .padding(12).background(Look.canvas, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .accessibilityElement(children: .contain)
    }

    private func word(_ words: LocalizedStringKey) -> some View {
        Text(words).vayadFont(.caption, .semibold).foregroundStyle(Look.link)
            .padding(.horizontal, 9).padding(.vertical, 3).background(Look.link.opacity(0.13), in: Capsule())
    }

    private func action(_ name: LocalizedStringKey, _ current: AutomationRule.Action, choose: @escaping (AutomationRule.Action) -> Void) -> some View {
        ChoiceField(name: name, showsName: false, choices: AutomationRule.Action.allCases, current: current, label: \.label, choose: choose)
    }

    private func fits(_ check: PlanCheck, instead clause: AutomationRule.Clause) -> Bool {
        !clauses.contains { $0.when == check.condition } && check.condition.checks <= room + clause.when.checks
    }
}
