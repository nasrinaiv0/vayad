import Foundation
@testable import Vayad

/// The two automation answers of the service, made up here for a client who hasn't paid yet.
enum PlanWorld {
    static func template() throws -> String { String(decoding: try JSONEncoder().encode(PlanTests.template()), as: UTF8.self) }

    /// Runs the plan of a preview request the way the service does for an unpaid invoice. Only email can send.
    static func preview(_ body: Data) throws -> String {
        struct Question: Decodable { let rule: AutomationRule, due_date: String }
        let question = try JSONDecoder().decode(Question.self, from: body)
        let due = Dates.day(question.due_date) ?? Date()
        var occurrences: [[String: Any]] = [], simulation: [[String: Any]] = []
        for (index, step) in question.rule.steps.enumerated() {
            let clock = step.schedule.local_time.split(separator: ":").compactMap { Double($0) }
            // The made-up plan lives in Manila, eight hours ahead.
            let local = due.addingTimeInterval(Double(step.schedule.offset_days) * 86_400 + clock[0] * 3600 + clock[1] * 60)
            let clause = step.clauses.firstIndex { $0.when == .open || $0.when == .owed }
            let action = clause.map { step.clauses[$0].then } ?? step.otherwise
            occurrences.append(["step_index": index, "step_name": step.name, "note": "", "local": local.ISO8601Format().dropLast() + "+08:00",
                                "utc": local.addingTimeInterval(-8 * 3600).ISO8601Format()])
            let block: Any = action.sendsEmail && step.channel != .email ? "channel not available yet" : NSNull()
            simulation.append(["step_index": index, "step": step.name, "branch": clause.map { $0 == 0 ? "if" : "else-if-\($0)" } ?? "else",
                               "action": action.rawValue, "path": "outstanding", "blocked_by_safety": block])
        }
        let check: [String: Any] = ["problems": [], "messages": messages, "channels": AutomationRule.Channel.allCases.map { ["channel": $0.rawValue, "ready": $0 == .email] as [String: Any] }]
        let answer: [String: Any] = ["occurrences": occurrences, "simulation": simulation, "check": check]
        return String(decoding: try JSONSerialization.data(withJSONObject: answer), as: UTF8.self)
    }

    private static let messages: [[String: String]] = [
        ["action": "send_invoice", "subject": "Invoice {{invoice_number}} from {{business_name}}",
         "text": "Hello {{client_name}},\n\nPlease find invoice {{invoice_number}} for {{amount_due}}, due {{due_date}}."],
        ["action": "send_reminder", "subject": "Reminder: invoice {{invoice_number}}",
         "text": "Hello {{client_name}},\n\nThis is a friendly reminder that {{amount_due}} remains outstanding on invoice {{invoice_number}}, due {{due_date}}."],
        ["action": "send_due_notice", "subject": "Invoice {{invoice_number}} is due today",
         "text": "Hello {{client_name}},\n\nInvoice {{invoice_number}} for {{amount_due}} is due today."],
        ["action": "send_final_notice", "subject": "Final reminder: invoice {{invoice_number}}",
         "text": "Hello {{client_name}},\n\nOur records show {{amount_due}} remains outstanding on invoice {{invoice_number}}. Please contact us if you have questions."],
    ]
}
