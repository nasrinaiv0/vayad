import Foundation

/// Only explicit preview facts leave the device. Client details and the
/// invoice draft are never part of a schedule request.
struct ReminderTrial: Equatable, Sendable {
    enum Situation: String, CaseIterable, Sendable {
        case unpaid = "Unpaid", paid = "Paid in full", reply = "Replied"
        case dispute = "Disputed", proof = "Proof pending"
    }
    let situation: Situation
    let balance: Int

    var reviewChoice: Situation { expectedRoute == .review ? situation : .reply }

    init?(_ situation: Situation, amount: String, currency: String,
          locale: Locale = Locale(identifier: "en_US_POSIX")) {
        self.situation = situation
        guard let digits = Money.minorDigits[currency] else { return nil }
        if situation == .paid { balance = 0; return }
        // Accept the decimal pad's digits and separator only. NumberFormatter
        // can accept a prefix or interpret a misplaced separator as grouping.
        guard amount.unicodeScalars.count <= 19 else { return nil }
        let separator = locale.decimalSeparator ?? "."
        var canonical = ""
        for scalar in amount.unicodeScalars {
            if String(scalar) == separator, digits > 0 {
                canonical.append(".")
            } else if scalar.properties.numericType == .decimal, let n = Character(scalar).wholeNumberValue {
                canonical += String(n)
            } else {
                return nil
            }
        }
        // Assemble the minor units directly. A two-decimal money parser loses
        // the smallest valid balance for three- and four-place currencies.
        let parts = canonical.split(separator:".", omittingEmptySubsequences:false)
        guard (1...2).contains(parts.count), (1...16).contains(parts[0].count),
              parts.count == 1 || !parts[1].isEmpty else { return nil }
        let fraction = parts.count == 2 ? String(parts[1]) : ""
        guard fraction.count <= digits else { return nil }
        let padded = String(parts[0]) + fraction + String(repeating:"0", count:digits - fraction.count)
        guard let minor = Int(padded), (1...1_000_000_000_000_000).contains(minor) else { return nil }
        balance = minor
    }

    fileprivate var facts: [String: Any] {
        ["payment_status": situation == .paid ? "paid" : "unpaid",
         "outstanding_minor": balance, "overdue": false, "days_past_due": 0,
         "reply_observed": situation == .reply, "disputed": situation == .dispute,
         "proof_pending": situation == .proof]
    }

    fileprivate var expectedRoute: ReminderPlan.Route {
        switch situation {
        case .unpaid: .outstanding
        case .paid: .paid
        case .reply, .dispute, .proof: .review
        }
    }
}

/// A local, editable copy of the four group-collection occurrences.
/// Scheduling, quiet hours, settlement and all action decisions stay on the server.
struct ReminderPlan: Sendable, Equatable {
    enum Route: String, Codable, Sendable { case paid, review, outstanding }
    enum Action: String, Codable, CaseIterable, Sendable {
        case invoice = "send_invoice", reminder = "send_reminder"
        case due = "send_due_notice", finalNotice = "send_final_notice"
        case notify = "notify_owner", review = "request_review", note = "record_activity", stop
        var sendsEmail: Bool { rawValue.hasPrefix("send_") }
    }
    private struct Template: Decodable {
        struct Policy: Decodable { let max_sends: Int; let business_days_only: Bool }
        let timezone: String
        let policy: Policy
        let steps: [Step]
    }
    private struct Step: Decodable, Equatable, Sendable {
        struct Schedule: Decodable, Equatable, Sendable {
            let anchor: String
            let offset_days: Int
            let local_time: String
        }
        struct Clause: Decodable, Equatable, Sendable { let then: Action }
        let name: String
        let schedule: Schedule
        let profile_checkpoint: Int?
        let clauses: [Clause]?
        let otherwise: Action

        func action(for branch: String) -> Action? {
            if branch == "else" { return otherwise }
            let choices = clauses ?? []
            if branch == "if" { return choices.first?.then }
            return choices.indices.dropFirst().first { branch == "else-if-\($0)" }.map { choices[$0].then }
        }
    }

    private let source: Data
    private let steps: [Step]
    var zone: String
    var times: [String]
    var maxSends: Int
    var businessDays: Bool
    var names: [String] { steps.map(\.name) }

    private func validate() throws {
        let offsets = [-3, 0, 7, 30]
        let checkpoints: [Int?] = [nil, nil, 7, 30]
        guard TimeZone(identifier: zone) != nil, (1...10).contains(maxSends),
              steps.count == 4, times.count == steps.count else { throw APIError.decoding }
        for (index, step) in steps.enumerated() {
            guard step.schedule.anchor == "due_date", step.schedule.offset_days == offsets[index],
                  step.profile_checkpoint == checkpoints[index], !step.name.isEmpty,
                  times[index].count == 5,
                  times[index].range(of: #"^([01][0-9]|2[0-3]):[0-5][0-9]$"#, options: .regularExpression) != nil
            else { throw APIError.decoding }
        }
    }

    init(template: Data) throws {
        let definition = try JSONDecoder().decode(Template.self, from: template)
        source = template
        steps = definition.steps
        zone = definition.timezone
        times = steps.map(\.schedule.local_time)
        maxSends = definition.policy.max_sends
        businessDays = definition.policy.business_days_only
        try validate()
    }

    /// Patch only the controls exposed here, retaining every server condition,
    /// fallback, checkpoint and contact setting in the original JSON.
    private func editedRule() throws -> [String: Any] {
        try validate()
        guard var rule = try JSONSerialization.jsonObject(with: source) as? [String: Any],
              var rows = rule["steps"] as? [[String: Any]], rows.count == steps.count,
              var policy = rule["policy"] as? [String: Any] else { throw APIError.decoding }
        for i in rows.indices {
            guard var schedule = rows[i]["schedule"] as? [String: Any] else { throw APIError.decoding }
            schedule["local_time"] = times[i]
            rows[i]["schedule"] = schedule
        }
        policy["max_sends"] = maxSends
        policy["business_days_only"] = businessDays
        rule["policy"] = policy
        rule["timezone"] = zone
        rule["steps"] = rows
        return rule
    }

    func request(issue: Date, due: Date, approved: Date = Date(), deviceZone: TimeZone = .current,
                 trial: ReminderTrial?) throws -> Data {
        let day = DateFormatter()
        day.locale = Locale(identifier: "en_US_POSIX")
        day.calendar = Calendar(identifier: .gregorian)
        day.timeZone = deviceZone
        day.dateFormat = "yyyy-MM-dd"
        let first = day.string(from: issue), last = day.string(from: due)
        guard first <= last else { throw APIError.validation("Choose a due date on or after the issue date.") }
        var body: [String: Any] = ["rule": try editedRule(), "issue_date": first, "due_date": last,
                                   "approved_at": approved.ISO8601Format()]
        if let trial { body["facts"] = trial.facts }
        return try JSONSerialization.data(withJSONObject: body)
    }

    struct Forecast: Sendable {
        struct Row: Identifiable, Sendable {
            let id: Int
            let name, local, utc, note: String
            let action: Action?
            let block: String?

            // Dates alone, activity records, stops and safety holds are never email paths.
            var wouldSend: Bool { block == nil && action?.sendsEmail == true }
        }
        let rows: [Row]
        let route: Route?
    }
    private struct Preview: Decodable {
        struct Occurrence: Decodable {
            let step_index: Int
            let step_name, local, utc, note: String
        }
        struct Result: Decodable {
            let step_index: Int
            let step, branch: String
            let action: Action
            let path: Route
            let blocked_by_safety: String?
            let profile_checkpoint: Int?

            private enum CodingKeys: CodingKey {
                case step_index, step, branch, action, path, blocked_by_safety, profile_checkpoint
            }

            init(from decoder: Decoder) throws {
                let row = try decoder.container(keyedBy: CodingKeys.self)
                step_index = try row.decode(Int.self, forKey: .step_index)
                step = try row.decode(String.self, forKey: .step)
                branch = try row.decode(String.self, forKey: .branch)
                action = try row.decode(Action.self, forKey: .action)
                path = try row.decode(Route.self, forKey: .path)
                // The service sends explicit nulls. A missing safety decision
                // must never turn a held reminder into a possible email.
                blocked_by_safety = try row.decode(String?.self, forKey: .blocked_by_safety)
                profile_checkpoint = try row.decode(Int?.self, forKey: .profile_checkpoint)
            }
        }
        let digest: String
        let occurrences: [Occurrence]
        let simulation: [Result]?
    }

    func read(_ data: Data, trial: ReminderTrial?) throws -> Forecast {
        let preview = try JSONDecoder().decode(Preview.self, from: data)
        guard preview.digest.utf8.count == 64, preview.digest.allSatisfy({ $0.isASCII && $0.isHexDigit }),
              preview.occurrences.count == steps.count,
              (trial == nil ? preview.simulation == nil : preview.simulation?.count == steps.count)
        else { throw APIError.decoding }
        var rows: [Forecast.Row] = []
        var previous = Date.distantPast
        var stopped = false
        var sends = 0
        for (i, item) in preview.occurrences.enumerated() {
            let step = steps[i]
            guard item.step_index == i, item.step_name == step.name,
                  item.utc.hasSuffix("Z") || item.utc.hasSuffix("+00:00"),
                  let utc = try? Date(item.utc, strategy: .iso8601),
                  let local = try? Date(item.local, strategy: .iso8601),
                  utc == local, utc > previous else { throw APIError.decoding }
            previous = utc
            let result = preview.simulation?[i]
            if let result {
                let checkpoint = !stopped && result.path == .outstanding ? step.profile_checkpoint : nil
                guard result.step_index == i, result.step == item.step_name, result.path == trial?.expectedRoute,
                      result.profile_checkpoint == checkpoint,
                      result.blocked_by_safety?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty != true
                else { throw APIError.decoding }
                if result.action.sendsEmail && result.blocked_by_safety == nil {
                    guard result.path == .outstanding, sends < maxSends else { throw APIError.decoding }
                    sends += 1
                }
                if stopped {
                    guard result.branch == "stopped", result.action == .stop,
                          result.blocked_by_safety == "workflow stopped earlier" else { throw APIError.decoding }
                } else {
                    guard step.action(for: result.branch) == result.action else { throw APIError.decoding }
                    stopped = result.action == .stop && result.blocked_by_safety == nil
                }
            }
            rows.append(.init(id: i, name: item.step_name, local: item.local, utc: item.utc, note: item.note,
                              action: result?.action, block: result?.blocked_by_safety))
        }
        return Forecast(rows: rows, route: preview.simulation?.first?.path)
    }
}
