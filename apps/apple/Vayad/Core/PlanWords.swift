import Foundation

// The words of a plan, the same as in the web app. Every text is one whole sentence or name, so it can be translated.

extension AutomationRule.Action {
    var label: String {
        switch self {
        case .invoice: String(localized: "Send the invoice")
        case .reminder: String(localized: "Send a reminder")
        case .due: String(localized: "Send a due notice")
        case .finalNotice: String(localized: "Send a final notice")
        case .notify: String(localized: "Let me know")
        case .review: String(localized: "Ask me to review")
        case .note: String(localized: "Make a note")
        case .stop: String(localized: "Stop here")
        }
    }

    /// The few words a small card has room for.
    var short: String {
        switch self {
        case .invoice: String(localized: "Send")
        case .reminder, .due, .finalNotice: String(localized: "Remind")
        case .notify: String(localized: "Tell me")
        case .review: String(localized: "Ask me")
        case .note: String(localized: "Note")
        case .stop: String(localized: "Stop")
        }
    }
}

extension AutomationRule.Schedule {
    private var days: Int { abs(offset_days) }

    /// The short words the map uses.
    var short: String {
        switch anchor {
        case .due_date where offset_days == 0: String(localized: "Due today")
        case .due_date where offset_days == -1: String(localized: "1 day before")
        case .due_date where offset_days < 0: String(localized: "\(days) days before")
        case .due_date where offset_days == 1: String(localized: "1 day overdue")
        case .due_date: String(localized: "\(days) days overdue")
        case .issue_date, .approval: full
        }
    }

    /// The day in full, for sheets and lists.
    var full: String {
        switch anchor {
        case .due_date:
            if offset_days == 0 { return String(localized: "On the due date") }
            if offset_days == -1 { return String(localized: "1 day before the due date") }
            if offset_days == 1 { return String(localized: "1 day after the due date") }
            return offset_days < 0 ? String(localized: "\(days) days before the due date") : String(localized: "\(days) days after the due date")
        case .issue_date:
            if offset_days == 0 { return String(localized: "On the issue date") }
            if offset_days == -1 { return String(localized: "1 day before the issue date") }
            if offset_days == 1 { return String(localized: "1 day after the issue date") }
            return offset_days < 0 ? String(localized: "\(days) days before the issue date") : String(localized: "\(days) days after the issue date")
        case .approval:
            if offset_days == 0 { return String(localized: "On approval") }
            if offset_days == -1 { return String(localized: "1 day before approval") }
            if offset_days == 1 { return String(localized: "1 day after approval") }
            return offset_days < 0 ? String(localized: "\(days) days before approval") : String(localized: "\(days) days after approval")
        }
    }
}

extension PlanCheck {
    /// `large` is the balance that counts as large, in the person's own currency.
    func label(large: String) -> String {
        switch self {
        case .unpaid: String(localized: "Money is still owed")
        case .disputed: String(localized: "A payment is disputed")
        case .partial: String(localized: "Part was paid")
        case .overdue: String(localized: "The invoice is late")
        case .reply: String(localized: "The client replied")
        case .proof: String(localized: "Proof needs a check")
        case .extending: String(localized: "The client needs more time")
        case .open: String(localized: "Money is owed and nobody answered")
        case .answered: String(localized: "The client answered or paid something to check")
        case .large: String(localized: "More than \(large) is due")
        }
    }

    var short: String {
        switch self {
        case .unpaid, .open: String(localized: "Still owed")
        case .disputed: String(localized: "Disputed")
        case .partial: String(localized: "Part paid")
        case .overdue: String(localized: "Late")
        case .reply: String(localized: "They replied")
        case .proof: String(localized: "Proof sent")
        case .extending: String(localized: "Needs time")
        case .answered: String(localized: "They answered")
        case .large: String(localized: "Large balance")
        }
    }
}

extension PlanCheck.Hint {
    func words(large: String) -> String {
        switch self {
        case .holds(.disputed): String(localized: "A dispute holds every message, so this one won’t go out.")
        case .holds(.reply): String(localized: "A reply holds every message, so this one won’t go out.")
        case .holds(.proof): String(localized: "A payment proof to check holds every message, so this one won’t go out.")
        case .holds: String(localized: "An answer to check holds every message, so this one won’t go out.")
        case .comesAfter(let first): String(localized: "“\(first.label(large: large))” can match first. Move this up to check it earlier.")
        }
    }
}

extension AutomationRule.Condition {
    /// A check someone made elsewhere, described part by part instead of by the nearest usual one.
    func words(large: String) -> String {
        if let check = PlanCheck(self) { return check.label(large: large) }
        switch self {
        case .fact(let fact, true): return fact.yes
        case .fact(let fact, false): return fact.no
        case .payment(let states): return String(localized: "Payment is one of these: \(states.map(\.label).joined(separator: ", "))")
        case .measure(let measure, let sign, let value): return measure.label + " " + sign.symbol + " " + String(value)
        case .all(let parts): return String(localized: "All of these: \(parts.map { $0.words(large: large) }.joined(separator: ", "))")
        case .any(let parts): return String(localized: "Any of these: \(parts.map { $0.words(large: large) }.joined(separator: ", "))")
        case .not(let part): return String(localized: "Not this: \(part.words(large: large))")
        case .other: return String(localized: "A check this version can’t show")
        }
    }

    var short: String { PlanCheck(self)?.short ?? String(localized: "Own check") }
}

private extension AutomationRule.PaymentStatus {
    var label: String {
        switch self {
        case .unpaid: String(localized: "Unpaid")
        case .partially_paid: String(localized: "Partly paid")
        case .paid: String(localized: "Paid")
        case .overpaid: String(localized: "Overpaid")
        }
    }
}

private extension AutomationRule.Condition.Fact {
    var yes: String {
        switch self {
        case .overdue: String(localized: "The invoice is late")
        case .disputed: String(localized: "A payment is disputed")
        case .extension_requested: String(localized: "The client needs more time")
        case .payment_pending: String(localized: "A payment is on its way")
        case .proof_pending: String(localized: "Proof needs a check")
        case .recipient_valid: String(localized: "The client can get messages")
        case .connection_healthy: String(localized: "Email is connected")
        case .reply_observed: String(localized: "The client replied")
        case .invoice_issued: String(localized: "The invoice was issued")
        }
    }
    var no: String {
        switch self {
        case .overdue: String(localized: "The invoice isn’t late")
        case .disputed: String(localized: "No payment is disputed")
        case .extension_requested: String(localized: "The client didn’t ask for more time")
        case .payment_pending: String(localized: "No payment is on its way")
        case .proof_pending: String(localized: "No proof needs a check")
        case .recipient_valid: String(localized: "The client can’t get messages")
        case .connection_healthy: String(localized: "Email isn’t connected")
        case .reply_observed: String(localized: "The client hasn’t replied")
        case .invoice_issued: String(localized: "The invoice wasn’t issued")
        }
    }
}

private extension AutomationRule.Condition.Measure {
    var label: String {
        switch self {
        case .outstanding_minor: String(localized: "Balance in the smallest unit")
        case .sends_so_far: String(localized: "Messages sent")
        case .days_past_due: String(localized: "Days late")
        }
    }
}

private extension AutomationRule.Condition.Comparison {
    var symbol: String {
        switch self {
        case .gt: ">"
        case .gte: "≥"
        case .lt: "<"
        case .lte: "≤"
        case .eq: "="
        }
    }
}

extension PlanStarter.Kind {
    var label: String {
        switch self {
        case .gentle: String(localized: "Gentle")
        case .standard: String(localized: "Standard")
        case .firm: String(localized: "Firm")
        case .deposit: String(localized: "Deposit first")
        }
    }
    var hint: String {
        switch self {
        case .gentle: String(localized: "Three friendly messages, and none before the due date.")
        case .standard: String(localized: "The plan Vayad starts with. Four messages over a month.")
        case .firm: String(localized: "Six messages, closer together, with a final notice on day 30.")
        case .deposit: String(localized: "Starts two weeks early and checks if part was paid.")
        }
    }
}

extension PlanDraft.StepKind {
    var label: String {
        switch self {
        case .reminder: String(localized: "Reminder")
        case .wait: String(localized: "Wait or date")
        case .condition: String(localized: "Check a condition")
        case .tell: String(localized: "Tell me")
        case .review: String(localized: "Ask me to review")
        case .stop: String(localized: "Stop")
        }
    }
    var hint: String {
        switch self {
        case .reminder: String(localized: "A message, only while money is owed")
        case .wait: String(localized: "Look again on a day you choose")
        case .condition: String(localized: "If this, do that. Otherwise something else")
        case .tell: String(localized: "A note for you. The client gets nothing")
        case .review: String(localized: "You decide what happens next")
        case .stop: String(localized: "End the plan here, or after a reply")
        }
    }
}

extension PlanDraft.Problem {
    var words: String {
        switch self {
        case .fullPlan: String(localized: "A plan can have up to \(AutomationRule.stepLimit) steps. Remove one to make room.")
        case .tooManyMessages: String(localized: "A plan sends up to 10 messages for one invoice. Remove one to add another.")
        case .tooManyChecks: String(localized: "This plan already holds \(AutomationRule.checkLimit) checks, the most it can. Remove one first.")
        case .fullStep: String(localized: "A step can hold up to \(AutomationRule.clauseLimit) checks, and one here is full. Remove a check first.")
        case .weekIsFull: String(localized: "A client gets at most 3 messages in 7 days, so there is no free day here. Move a reminder first.")
        case .noFreeDay: String(localized: "There is no free day between these two steps. Move one of them first.")
        case .firstStep: String(localized: "This is the first step.")
        case .lastStep: String(localized: "This is the last step.")
        case .checkKeepsItsDay(let day): String(localized: "The day \(day) check stays on its day. The client’s page shows it.")
        case .checkStays(let day): String(localized: "The day \(day) check has to stay. The client’s page shows it, and it sends nothing.")
        }
    }
}

extension PlanStudio.Note {
    var words: String {
        switch self {
        case .changed(let kind): String(localized: "Changed to \(kind.label).")
        case .copied(let name): String(localized: "Copied “\(name)”.")
        case .earlier(let name): String(localized: "Moved “\(name)” earlier.")
        case .later(let name): String(localized: "Moved “\(name)” later.")
        case .removed(let name): String(localized: "Removed “\(name)”.")
        case .kept(let days) where days.count == 1: String(localized: "The day \(days[0]) check stays, because the client’s page shows it. It sends nothing.")
        case .kept: String(localized: "The day 7 and day 30 checks stay, because the client’s page shows them. They send nothing.")
        case .refused(let problem): problem.words
        }
    }
}

extension PlanStudio.Failure {
    var words: String {
        switch self {
        case .dueFirst: String(localized: "Due date must be on or after the issue date.")
        case .input: String(localized: "Check the dates, times and number of conditions.")
        case .service(let words): words
        case .unavailable: String(localized: "Preview unavailable")
        }
    }
}

extension PlanScenario {
    var label: String {
        switch self {
        case .unpaid: String(localized: "Unpaid")
        case .partial: String(localized: "Partly paid")
        case .paid: String(localized: "Paid")
        case .reply: String(localized: "Replied")
        case .disputed: String(localized: "Disputed")
        case .pending: String(localized: "Payment pending")
        case .proof: String(localized: "Proof pending")
        case .extending: String(localized: "More time requested")
        case .optedOut: String(localized: "Opted out")
        case .disconnected: String(localized: "Email disconnected")
        }
    }
    var guidance: String {
        switch self {
        case .unpaid: String(localized: "Check the balance before each reminder.")
        case .partial: String(localized: "Reminders cover only the remaining balance.")
        case .paid: String(localized: "Payment is complete. No more collection reminders.")
        case .reply: String(localized: "Read the reply before following up.")
        case .disputed: String(localized: "Review the dispute before following up.")
        case .pending: String(localized: "Wait for the payment to clear.")
        case .proof: String(localized: "Check the proof of payment before following up.")
        case .extending: String(localized: "Review the new due date with your client.")
        case .optedOut: String(localized: "This client has opted out of email.")
        case .disconnected: String(localized: "Reconnect email before sending reminders.")
        }
    }
}

extension AutomationForecast.Row {
    /// Where the day falls against the due date, in the words people use. Both are days such as "2026-12-25".
    static func distance(_ day: String, due: String) -> String {
        guard let day = Dates.day(day), let due = Dates.day(due) else { return "" }
        let days = Int((day.timeIntervalSince(due) / 86_400).rounded())
        switch days {
        case 0: return String(localized: "On the due date")
        case -1: return String(localized: "1 day before due")
        case 1: return String(localized: "1 day overdue")
        case ..<0: return String(localized: "\(-days) days before due")
        default: return String(localized: "\(days) days overdue")
        }
    }

    /// Which check decided this step.
    var branchWords: String {
        if branch == "if" { return String(localized: "Condition 1") }
        if branch == "else" { return String(localized: "No match") }
        if let number = Int(branch.dropFirst("else-if-".count)), branch.hasPrefix("else-if-") { return String(localized: "Condition \(number + 1)") }
        return String(localized: "Stopped earlier")
    }

    /// Why nothing would go out. A reason this version doesn't know is shown in the service's words.
    var blockWords: String? {
        switch block {
        case nil: nil
        case "workflow stopped earlier": String(localized: "Stopped earlier")
        case "missed run": String(localized: "Missed")
        case "send limit reached": String(localized: "Limit met")
        case "channel not available yet": String(localized: "App not available yet")
        case "minimum spacing not reached": String(localized: "Too soon after the last message")
        case "invoice paid": String(localized: "Invoice paid")
        case "invoice disputed": String(localized: "Disputed")
        case "client replied": String(localized: "Replied")
        case "payment pending": String(localized: "Payment pending")
        case "payment proof pending review": String(localized: "Proof pending")
        case "extension requested": String(localized: "More time requested")
        case "email connection unavailable": String(localized: "Email disconnected")
        case "recipient invalid, opted out or suppressed": String(localized: "Opted out")
        case .some(let words): words
        }
    }
}

/// One made-up invoice, so a message can be read the way a client would read it.
struct MessageExample: Equatable, Sendable {
    var client = "Dirk", number = "INV-0044"
    let business, due, amount: String

    /// Fills the service's own wording. A word it doesn't know stays visible instead of disappearing.
    func filling(_ text: String) -> String {
        let values = [("client_name", client), ("invoice_number", number), ("due_date", due), ("amount_due", amount), ("business_name", business)]
        return values.reduce(text) { text, value in
            text.replacingOccurrences(of: #"\{\{\s*"# + value.0 + #"\s*\}\}"#, with: NSRegularExpression.escapedTemplate(for: value.1), options: .regularExpression)
        }
    }
}
