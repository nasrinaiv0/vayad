import Foundation

/// A whole reminder plan in the service's own form (RuleDefinition in automation.py): the steps, what each one
/// checks, and the limits around them. The service checks every plan again and has the last word. What a newer
/// version added stays in `other` and goes back as it came, so a change made here can't quietly drop it.
struct AutomationRule: Hashable, Sendable {
    typealias Action = ReminderPlan.Action
    /// The most the service accepts in one plan.
    static let stepLimit = 12, clauseLimit = 6, checkLimit = 96

    enum Channel: String, Codable, CaseIterable, Sendable {
        case email, whatsapp, messenger, instagram, viber, telegram, line, sms

        var label: String {
            switch self {
            case .email: "Email"
            case .whatsapp: "WhatsApp"
            case .messenger: "Messenger"
            case .instagram: "Instagram"
            case .viber: "Viber"
            case .telegram: "Telegram"
            case .line: "LINE"
            case .sms: "Text message"
            }
        }
    }

    struct Schedule: Codable, Hashable, Sendable {
        enum Anchor: String, Codable, Sendable { case due_date, issue_date, approval }
        var anchor = Anchor.due_date
        /// Days before (negative) or after the anchor.
        var offset_days: Int
        /// The time where the plan lives, such as "09:00".
        var local_time = "09:00"
    }

    struct Clause: Codable, Hashable, Sendable {
        var when: Condition
        var then: Action
    }

    /// The first clause that fits decides what happens. When none fits, `otherwise` does.
    struct Step: Hashable, Sendable {
        var name: String
        var schedule: Schedule
        var clauses: [Clause] = []
        var otherwise = Action.note
        /// The day 7 and day 30 checks also fill the client's page.
        var profile_checkpoint: Int?
        /// Email unless the person chose another app. Only email can send today, see `AutomationForecast.isReady`.
        var channel = Channel.email
        fileprivate var other: [String: JSONValue] = [:]

        init(name: String, schedule: Schedule, clauses: [Clause] = [], otherwise: Action = .note, channel: Channel = .email) {
            self.name = name
            self.schedule = schedule
            self.clauses = clauses
            self.otherwise = otherwise
            self.channel = channel
        }

        var sendsMessage: Bool { otherwise.sendsEmail || clauses.contains { $0.then.sendsEmail } }
    }

    struct QuietHours: Codable, Hashable, Sendable {
        var start, end: String
    }

    /// The limits that protect the client. Every value starts where the service starts it.
    struct Policy: Hashable, Sendable {
        var max_sends = 5
        var min_spacing_hours = 20
        var quiet_hours: QuietHours?
        var business_days_only = false
        fileprivate var other: [String: JSONValue] = [:]
    }

    var name: String
    var timezone: String
    var steps: [Step]
    var policy = Policy()
    private var other: [String: JSONValue] = [:]

    init(name: String, timezone: String, steps: [Step], policy: Policy = Policy()) {
        self.name = name
        self.timezone = timezone
        self.steps = steps
        self.policy = policy
    }

    /// How many single checks the whole plan holds.
    var checks: Int { steps.flatMap(\.clauses).reduce(0) { $0 + $1.when.checks } }
}

// MARK: - The service's form

extension AutomationRule: Codable {
    private enum CodingKeys: String, CodingKey, CaseIterable { case name, timezone, steps, policy }

    init(from decoder: any Decoder) throws {
        let rule = try decoder.container(keyedBy: CodingKeys.self)
        name = try rule.decode(String.self, forKey: .name)
        timezone = try rule.decode(String.self, forKey: .timezone)
        steps = try rule.decode([Step].self, forKey: .steps)
        policy = try rule.decodeIfPresent(Policy.self, forKey: .policy) ?? Policy()
        other = try JSONValue.fields(of: decoder, except: CodingKeys.allCases)
    }

    func encode(to encoder: any Encoder) throws {
        try JSONValue.write(other, to: encoder)
        var rule = encoder.container(keyedBy: CodingKeys.self)
        try rule.encode(name, forKey: .name)
        try rule.encode(timezone, forKey: .timezone)
        try rule.encode(steps, forKey: .steps)
        try rule.encode(policy, forKey: .policy)
    }
}

extension AutomationRule.Step: Codable {
    private enum CodingKeys: String, CodingKey, CaseIterable { case name, schedule, clauses, otherwise, profile_checkpoint, channel }

    init(from decoder: any Decoder) throws {
        let step = try decoder.container(keyedBy: CodingKeys.self)
        name = try step.decode(String.self, forKey: .name)
        schedule = try step.decode(AutomationRule.Schedule.self, forKey: .schedule)
        clauses = try step.decodeIfPresent([AutomationRule.Clause].self, forKey: .clauses) ?? []
        otherwise = try step.decodeIfPresent(AutomationRule.Action.self, forKey: .otherwise) ?? .note
        profile_checkpoint = try step.decodeIfPresent(Int.self, forKey: .profile_checkpoint)
        channel = try step.decodeIfPresent(AutomationRule.Channel.self, forKey: .channel) ?? .email
        other = try JSONValue.fields(of: decoder, except: CodingKeys.allCases)
    }

    func encode(to encoder: any Encoder) throws {
        try JSONValue.write(other, to: encoder)
        var step = encoder.container(keyedBy: CodingKeys.self)
        try step.encode(name, forKey: .name)
        try step.encode(schedule, forKey: .schedule)
        try step.encode(clauses, forKey: .clauses)
        try step.encode(otherwise, forKey: .otherwise)
        try step.encodeIfPresent(profile_checkpoint, forKey: .profile_checkpoint)
        // Left out for email, so that a plan approved before channels existed is still the same plan.
        try step.encodeIfPresent(channel == .email ? nil : channel, forKey: .channel)
    }
}

extension AutomationRule.Policy: Codable {
    private enum CodingKeys: String, CodingKey, CaseIterable { case max_sends, min_spacing_hours, quiet_hours, business_days_only }

    init(from decoder: any Decoder) throws {
        let policy = try decoder.container(keyedBy: CodingKeys.self)
        max_sends = try policy.decodeIfPresent(Int.self, forKey: .max_sends) ?? max_sends
        min_spacing_hours = try policy.decodeIfPresent(Int.self, forKey: .min_spacing_hours) ?? min_spacing_hours
        quiet_hours = try policy.decodeIfPresent(AutomationRule.QuietHours.self, forKey: .quiet_hours)
        business_days_only = try policy.decodeIfPresent(Bool.self, forKey: .business_days_only) ?? false
        other = try JSONValue.fields(of: decoder, except: CodingKeys.allCases)
    }

    func encode(to encoder: any Encoder) throws {
        try JSONValue.write(other, to: encoder)
        var policy = encoder.container(keyedBy: CodingKeys.self)
        try policy.encode(max_sends, forKey: .max_sends)
        try policy.encode(min_spacing_hours, forKey: .min_spacing_hours)
        try policy.encode(quiet_hours, forKey: .quiet_hours)
        try policy.encode(business_days_only, forKey: .business_days_only)
    }
}
