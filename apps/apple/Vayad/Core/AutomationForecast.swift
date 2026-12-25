import Foundation

/// One dry run of a plan. Only the plan, two dates and made-up facts leave the device. Nothing is sent or saved.
struct AutomationTrial: Encodable, Equatable, Sendable {
    /// What the person wants to test. The service works out how late the invoice is on each date.
    struct Facts: Encodable, Hashable, Sendable {
        var payment_status = AutomationRule.PaymentStatus.unpaid
        /// In minor units. Zero belongs to a paid invoice, and only to that.
        var outstanding_minor: Int
        var overdue = false
        var days_past_due = 0
        var reply_observed = false
        var disputed = false
        var payment_pending = false
        var proof_pending = false

        init(_ trial: ReminderTrial) {
            payment_status = trial.situation == .paid ? .paid : .unpaid
            outstanding_minor = trial.balance
            reply_observed = trial.situation == .reply
            disputed = trial.situation == .dispute
            proof_pending = trial.situation == .proof
        }
    }

    let rule: AutomationRule
    /// Calendar days, such as "2026-12-25".
    let issue_date, due_date: String
    let approved_at: String
    let facts: Facts

    init(_ rule: AutomationRule, issued: String, due: String, approved: Date = Date(), facts: Facts) {
        self.rule = rule
        issue_date = issued
        due_date = due
        approved_at = approved.ISO8601Format()
        self.facts = facts
    }
}

/// When each step would run and what it would do. The service decides both.
struct AutomationForecast: Equatable, Sendable {
    struct Row: Identifiable, Equatable, Sendable {
        /// The step's place in the plan. Rows are in date order.
        let id: Int
        let name: String
        let date: Date
        /// Why the time moved, such as quiet hours. Empty when it didn't.
        let note: String
        /// "if", "else-if-1" to "else-if-5", "else", or "stopped".
        let branch: String
        let action: AutomationRule.Action
        let route: ReminderPlan.Route
        /// Why the action would not happen, in the service's words.
        let block: String?

        var wouldSend: Bool { action.sendsEmail && block == nil }
    }
    /// Something to change before the plan can be saved. Without a step it is about the whole plan.
    struct Problem: Decodable, Hashable, Sendable {
        let step_index: Int?
        let message: String
    }
    /// The words of a message, with places such as {{client_name}}.
    struct Message: Decodable, Hashable, Sendable {
        let action: AutomationRule.Action
        let subject, text: String
    }

    let rows: [Row]
    let problems: [Problem]
    let messages: [Message]
    private let ready: Set<String>

    /// Whether a plan can send through this app now. Every other app can be planned, and its steps wait.
    func isReady(_ channel: AutomationRule.Channel) -> Bool { ready.contains(channel.rawValue) }
}

// MARK: - The service's answer

private struct ForecastAnswer: Decodable {
    struct Occurrence: Decodable {
        let step_index: Int
        let step_name, local, utc, note: String
    }
    struct Result: Decodable {
        let step_index: Int
        let step, branch: String
        let action: AutomationRule.Action
        let path: ReminderPlan.Route
        let blocked_by_safety: String?

        private enum CodingKeys: CodingKey { case step_index, step, branch, action, path, blocked_by_safety }

        init(from decoder: any Decoder) throws {
            let row = try decoder.container(keyedBy: CodingKeys.self)
            step_index = try row.decode(Int.self, forKey: .step_index)
            step = try row.decode(String.self, forKey: .step)
            branch = try row.decode(String.self, forKey: .branch)
            action = try row.decode(AutomationRule.Action.self, forKey: .action)
            path = try row.decode(ReminderPlan.Route.self, forKey: .path)
            // The service writes an explicit null. A missing hold must never look like a message that would go out.
            blocked_by_safety = try row.decode(String?.self, forKey: .blocked_by_safety)
        }
    }
    struct Check: Decodable {
        struct Channel: Decodable { let channel: String, ready: Bool }
        let problems: [AutomationForecast.Problem]
        let messages: [AutomationForecast.Message]
        let channels: [Channel]
    }
    let occurrences: [Occurrence]
    let simulation: [Result]
    let check: Check?
}

extension AutomationForecast {
    /// Reads an answer about exactly this plan. An answer that doesn't fit it is refused as a whole.
    fileprivate init(_ answer: ForecastAnswer, for rule: AutomationRule) throws {
        guard answer.occurrences.count == rule.steps.count, answer.simulation.count == rule.steps.count,
              Set(answer.occurrences.map(\.step_index)).count == rule.steps.count else { throw APIError.decoding }
        var rows: [Row] = []
        for (when, result) in zip(answer.occurrences, answer.simulation) {
            guard rule.steps.indices.contains(when.step_index), when.step_index == result.step_index,
                  let date = try? Date(when.utc, strategy: .iso8601), date == (try? Date(when.local, strategy: .iso8601)),
                  date > rows.last?.date ?? .distantPast else { throw APIError.decoding }
            let step = rule.steps[when.step_index]
            let row = Row(id: when.step_index, name: step.name, date: date, note: when.note, branch: result.branch,
                          action: result.action, route: result.path, block: result.blocked_by_safety)
            guard step.name == when.step_name, step.name == result.step, row.agrees(with: step, after: rows.last)
            else { throw APIError.decoding }
            rows.append(row)
        }
        guard answer.check?.problems.allSatisfy({ $0.step_index.map(rule.steps.indices.contains) ?? true }) != false
        else { throw APIError.decoding }
        self.rows = rows
        // A service that doesn't check plans yet leaves this part out. Email is then the one way to send.
        problems = answer.check?.problems ?? []
        messages = answer.check?.messages ?? []
        ready = answer.check.map { Set($0.channels.filter(\.ready).map(\.channel)) } ?? [AutomationRule.Channel.email.rawValue]
    }
}

private extension AutomationForecast.Row {
    func agrees(with step: AutomationRule.Step, after previous: Self?) -> Bool {
        guard block?.isEmpty != true, previous.map({ $0.route == route }) != false,
              !wouldSend || route == .outstanding else { return false }
        // A stop that was missed never ran. Only one that ran closes the later steps.
        if let previous, previous.branch == "stopped" || (previous.action == .stop && previous.block == nil) {
            return branch == "stopped" && action == .stop && block != nil
        }
        if branch == "else" { return action == step.otherwise }
        if branch == "if" { return action == step.clauses.first?.then }
        return step.clauses.indices.dropFirst().contains { branch == "else-if-\($0)" && step.clauses[$0].then == action }
    }
}

extension AccountService {
    /// The plan Vayad starts with. Nothing in it runs until the owner approves it.
    func starterRule(_ grant: Grant) async throws -> AutomationRule {
        try await vayad(.get, "/api/v1/automation/group-collection/template", grant: grant)
    }

    func tryOut(_ trial: AutomationTrial, grant: Grant) async throws -> AutomationForecast {
        let answer: ForecastAnswer = try await vayad(.post, "/api/v1/automation/preview", grant: grant, body: trial)
        return try AutomationForecast(answer, for: trial.rule)
    }
}
