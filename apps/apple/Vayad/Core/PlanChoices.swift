import Foundation

/// The checks a person can choose, in the web app's order.
enum PlanCheck: String, CaseIterable, Sendable {
    case unpaid, disputed, partial, overdue, reply, proof, extending, open, answered, large
    static let largeBalance = 1_000_000

    var condition: AutomationRule.Condition {
        switch self {
        case .unpaid: .owed
        case .disputed: .fact(.disputed, is: true)
        case .partial: .payment([.partially_paid])
        case .overdue: .fact(.overdue, is: true)
        case .reply: .fact(.reply_observed, is: true)
        case .proof: .fact(.proof_pending, is: true)
        case .extending: .fact(.extension_requested, is: true)
        case .open: .open
        case .answered: .answered
        case .large: .measure(.outstanding_minor, .gt, Self.largeBalance)
        }
    }

    init?(_ condition: AutomationRule.Condition) {
        guard let found = Self.allCases.first(where: { $0.condition == condition }) else { return nil }
        self = found
    }

    /// Why a check may not do what it seems to.
    enum Hint: Hashable, Sendable { case holds(PlanCheck), comesAfter(PlanCheck) }

    static func hint(for clauses: [AutomationRule.Clause], at index: Int) -> Hint? {
        let check = PlanCheck(clauses[index].when)
        // These answers hold every message. One planned for them would never go out.
        if let check, [.disputed, .reply, .proof, .answered].contains(check), clauses[index].then.sendsEmail { return .holds(check) }
        let covered: [PlanCheck] = [.partial, .overdue, .large, .extending, .unpaid]
        let first = clauses[..<index].compactMap { PlanCheck($0.when) }
            .first { $0 == .unpaid || ($0 == .open && check.map(covered.contains) == true) }
        return first.map(Hint.comesAfter)
    }
}

extension AutomationRule.Condition {
    /// Money is owed and the client can get a message.
    static let owed = Self.all([.payment([.unpaid, .partially_paid]), .fact(.recipient_valid, is: true)])
}

/// Ready-made flows. Each one starts from the service's own plan, so only the steps and the limit differ.
struct PlanStarter: Identifiable, Hashable, Sendable {
    enum Kind: CaseIterable, Sendable { case gentle, standard, firm, deposit }
    let id: Kind
    let rule: AutomationRule

    static func all(from template: AutomationRule) -> [PlanStarter] {
        func plan(_ kind: Kind, _ name: String, _ steps: [AutomationRule.Step]) -> PlanStarter {
            var rule = template
            rule.name = name
            rule.steps = steps
            rule.policy.max_sends = steps.filter(\.sendsMessage).count
            return PlanStarter(id: kind, rule: rule)
        }
        var partPaid = step("Check the deposit", -7, .reminder)
        partPaid.clauses.insert(.init(when: .payment([.partially_paid]), then: .note), at: 0)
        return [
            plan(.gentle, "Gentle reminders", [step("Due today", 0, .due), step("Friendly reminder", 7, .reminder), step("Second reminder", 30, .reminder)]),
            PlanStarter(id: .standard, rule: template),
            plan(.firm, "Firm collection", [step("Courtesy reminder", -3, .invoice), step("Due today", 0, .due), step("First reminder", 3, .reminder),
                                            step("Second reminder", 7, .reminder), step("Third reminder", 14, .reminder), step("Final notice", 30, .finalNotice)]),
            plan(.deposit, "Deposit first", [step("Ask for the deposit", -14, .invoice), partPaid, step("Rest due today", 0, .due),
                                             step("Reminder", 7, .reminder), step("Final notice", 30, .finalNotice)]),
        ]
    }

    private static func step(_ name: String, _ day: Int, _ action: AutomationRule.Action) -> AutomationRule.Step {
        var step = AutomationRule.Step(name: name, schedule: .init(offset_days: day), clauses: [.init(when: .open, then: action)])
        if PlanDraft.checkDays.contains(day) { step.profile_checkpoint = day }
        return step
    }

    /// Which ready-made flow a plan still is. A new name or time zone doesn't make it another flow.
    static func matching(_ rule: AutomationRule, in starters: [PlanStarter]) -> PlanStarter? {
        func same(_ one: AutomationRule.Step, _ other: AutomationRule.Step) -> Bool {
            one.name == other.name && one.schedule == other.schedule && one.clauses == other.clauses
                && one.otherwise == other.otherwise && one.channel == other.channel
        }
        return starters.first { starter in
            starter.rule.policy.max_sends == rule.policy.max_sends && starter.rule.steps.count == rule.steps.count
                && zip(starter.rule.steps, rule.steps).allSatisfy(same)
        }
    }

    /// The steps of this flow. The owner's own name, time zone and other choices stay as they are.
    func applied(to rule: AutomationRule, in starters: [PlanStarter]) -> AutomationRule {
        var next = rule
        if starters.contains(where: { $0.rule.name == rule.name }) { next.name = self.rule.name }
        next.steps = self.rule.steps
        next.policy.max_sends = self.rule.policy.max_sends
        return next
    }
}

/// What a dry run pretends about the invoice. Only the preview changes: a pretended payment never touches a real one.
enum PlanScenario: CaseIterable, Sendable {
    case unpaid, partial, paid, reply, disputed, pending, proof, extending, optedOut, disconnected
    static let common = Array(allCases.prefix(4)), others = Array(allCases.dropFirst(4))
    /// Every reason that holds the reminders until someone looked.
    static let reviews = allCases.filter { ![.unpaid, .paid, .partial].contains($0) }

    var facts: AutomationTrial.Facts {
        var facts = AutomationTrial.Facts()
        switch self {
        case .unpaid: break
        case .partial: (facts.payment_status, facts.outstanding_minor) = (.partially_paid, 1_500_000)
        case .paid: (facts.payment_status, facts.outstanding_minor) = (.paid, 0)
        case .reply: facts.reply_observed = true
        case .disputed: facts.disputed = true
        case .pending: facts.payment_pending = true
        case .proof: facts.proof_pending = true
        case .extending: facts.extension_requested = true
        case .optedOut: facts.recipient_valid = false
        case .disconnected: facts.connection_healthy = false
        }
        return facts
    }
}
