import Foundation

/// The reminders of the map, and the clients they are for.
struct OwnPlan: Equatable, Sendable {
    enum People: Equatable, Sendable {
        case all, chosen([UUID])
        var isEmpty: Bool { self == .chosen([]) }

        func includes(_ client: UUID?) -> Bool {
            switch self {
            case .all: true
            case .chosen(let ids): client.map(ids.contains) ?? false
            }
        }
    }
    var plan: PlanDraft
    var people: People

    /// What everyone starts with.
    static var first: OwnPlan { OwnPlan(plan: .own(.standard), people: .chosen([])) }
}

/// One reminder of the map: how far from the due date it comes, in which app, and what it says.
struct OwnReminder: Identifiable, Equatable, Sendable {
    let id, day: Int
    let app: AutomationRule.Channel
    let words: String
}

/// A person's own plan. The web app has the same rules in features/automation/own/ownFlows.ts.
extension PlanDraft {
    /// The service keeps 500 letters, and the greeting with a long name needs its part of them.
    static let longestWords = 360
    static let mostReminders = 10
    /// The same three plans as "Start reminders" on a client’s page.
    static let flows = ReminderDraft.ready

    /// One reminder a person sends themselves. The hour is only the place it takes in the plan.
    static func reminder(on day: Int, in app: AutomationRule.Channel) -> Step {
        Step(name: "Reminder", schedule: .init(offset_days: day), clauses: [Clause(when: .open, then: .reminder)], channel: app)
    }

    static func own(_ steps: [Step], words: [String?] = []) -> PlanDraft {
        var policy = AutomationRule.Policy()
        policy.max_sends = steps.count
        var plan = PlanDraft(Rule(name: "Payment reminders", timezone: TimeZone.current.identifier, steps: steps, policy: policy))
        plan.words = [:]
        for (key, own) in zip(plan.keys, words) { if let own { plan.words?[key] = own } }
        return plan
    }
    static func own(_ flow: PlanStarter.Kind) -> PlanDraft { own(flow.days.map { reminder(on: $0, in: .email) }) }

    var reminders: [OwnReminder] {
        zip(keys, rule.steps).map { key, step in
            let day = step.schedule.offset_days
            return OwnReminder(id: key, day: day, app: step.channel, words: words?[key] ?? ReminderWords.usual(on: day))
        }
    }

    /// The app of every reminder, when they all use the same one.
    var onlyApp: AutomationRule.Channel? {
        let apps = Set(rule.steps.map(\.channel))
        return apps.count == 1 ? apps.first : nil
    }

    /// Which ready-made flow this still is. Another app doesn't make it another flow.
    var flow: PlanStarter.Kind? {
        let days = rule.steps.map(\.schedule.offset_days)
        return Self.flows.first { $0.days == days }
    }

    /// The days of a ready-made flow, with new numbers so the map brings them in. An app that every reminder used stays.
    func using(_ flow: PlanStarter.Kind) -> PlanDraft {
        let app = onlyApp ?? .email
        var next = replacing(with: Self.own(flow.days.map { Self.reminder(on: $0, in: app) }).rule)
        next.words = [:]
        return next
    }

    /// Another day, app or text for one reminder. `everywhere` gives its app to the others as well.
    func changing(_ index: Int, day: Int, app: AutomationRule.Channel, words own: String, everywhere: Bool) -> Outcome {
        var next = self
        if everywhere { for step in next.rule.steps.indices { next.rule.steps[step].channel = app } }
        next.words?[keys[index]] = own == ReminderWords.usual(on: day) ? nil : own
        return next.saving(Self.reminder(on: day, in: app), at: index)
    }
}

/// The plan as this device keeps it for one account. Someone can change what is on their device, so a plan that Vayad
/// couldn't have made isn't used.
struct SavedPlan: Codable, Equatable, Sendable {
    struct Step: Codable, Equatable, Sendable {
        let day: Int
        let app: AutomationRule.Channel
        /// Nil where Vayad's words stay.
        let words: String?
    }
    let steps: [Step]
    /// Nil for all clients.
    let clients: [UUID]?

    init(_ own: OwnPlan) {
        steps = zip(own.plan.keys, own.plan.rule.steps).map { Step(day: $1.schedule.offset_days, app: $1.channel, words: own.plan.words?[$0]) }
        clients = if case .chosen(let ids) = own.people { ids } else { nil }
    }

    var plan: OwnPlan? {
        let days = steps.map(\.day)
        guard !steps.isEmpty, steps.count <= PlanDraft.mostReminders, zip(days, days.dropFirst()).allSatisfy({ $0 < $1 }),
              steps.allSatisfy({ (-60...120).contains($0.day) && Self.fits($0.words) }) else { return nil }
        let plan = PlanDraft.own(steps.map { PlanDraft.reminder(on: $0.day, in: $0.app) }, words: steps.map(\.words))
        // Saving a reminder as it is checks the days against each other.
        guard case .success = plan.saving(plan.rule.steps[0], at: 0) else { return nil }
        return OwnPlan(plan: plan, people: clients.map { .chosen($0) } ?? .all)
    }

    private static func fits(_ words: String?) -> Bool {
        words.map { !$0.trimmed.isEmpty && $0.unicodeScalars.count <= PlanDraft.longestWords } ?? true
    }
}
