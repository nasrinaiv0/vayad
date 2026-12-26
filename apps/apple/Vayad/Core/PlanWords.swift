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
        case .standard: String(localized: "Four messages over a month. One comes before the due date.")
        case .firm: String(localized: "Six messages, closer together.")
        case .deposit: String(localized: "Starts two weeks early and checks if part was paid.")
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
        case .noFreeDay: String(localized: "There is no free day between these two reminders. Move one of them first.")
        case .firstStep: String(localized: "This is the first reminder.")
        case .lastStep: String(localized: "This is the last reminder.")
        case .checkKeepsItsDay(let day): String(localized: "The day \(day) check stays on its day. The client’s page shows it.")
        case .onlyReminder: String(localized: "Keep at least one reminder.")
        case .dayTaken: String(localized: "There is already a reminder on this day. Choose another day.")
        case .tooClose: String(localized: "A client gets at most 3 messages in 7 days. Choose another day.")
        case .checkStays(let day): String(localized: "The day \(day) check has to stay. The client’s page shows it, and it sends nothing.")
        }
    }
}

extension PlanStudio.Note {
    var words: String {
        switch self {
        case .changed(let kind): String(localized: "Changed to \(kind.label).")
        case .added: String(localized: "Added a reminder.")
        case .copied: String(localized: "Copied the reminder.")
        case .earlier: String(localized: "Moved the message earlier.")
        case .later: String(localized: "Moved the message later.")
        case .removed: String(localized: "Removed the reminder.")
        case .refused(let problem): problem.words
        }
    }
}

extension PlanTest {
    var label: String {
        switch self {
        case .unpaid: String(localized: "Unpaid")
        case .partial: String(localized: "Partly paid")
        case .paid: String(localized: "Paid")
        case .reply: String(localized: "Replied")
        }
    }
    /// What becomes of every message, in a few words.
    var badge: String {
        switch self {
        case .unpaid, .partial: String(localized: "Ready to send")
        case .paid: String(localized: "Not needed")
        case .reply: String(localized: "You decide")
        }
    }
    var words: String {
        switch self {
        case .unpaid: String(localized: "Each message is ready on its day.")
        case .partial: String(localized: "Each message asks only for the rest.")
        case .paid: String(localized: "The invoice is paid, so the reminders stop.")
        case .reply: String(localized: "Read the answer first. Then send, skip or pause.")
        }
    }
}

// MARK: - Starting reminders

extension ReminderOffer {
    /// The number, what is left to pay, and when it was due.
    func facts(_ today: String = Dates.today()) -> String {
        let day = Dates.short(invoice.due)
        return [number, Money.format(string: invoice.balance, currency: invoice.currency),
                invoice.due < today ? String(localized: "was due \(day)") : String(localized: "due \(day)")].joined(separator: " · ")
    }

    /// The days its messages come.
    func dayWords(_ today: String = Dates.today()) -> String {
        steps.map { $0.send_on == today ? String(localized: "Today") : Dates.short($0.send_on) }.joined(separator: " · ")
    }

    var passedWords: String? {
        guard case .ready(_, let passed) = status, passed > 0 else { return nil }
        return passed == 1 ? String(localized: "1 date has passed and is left out.") : String(localized: "\(passed) dates have passed and are left out.")
    }

    /// Why an invoice can't start, in one sentence.
    var reason: String? {
        switch status {
        case .ready: nil
        case .started: String(localized: "Reminders are on already.")
        case .optedOut: String(localized: "This client asked for no reminders.")
        case .nameless: String(localized: "This invoice has no client yet.")
        case .unknown: String(localized: "This client isn’t in your list yet.")
        case .passed: String(localized: "Every date of this plan has passed.")
        case .far: String(localized: "It’s due more than two years from now.")
        case .missing(.email): String(localized: "No email address yet.")
        case .missing(.phone): String(localized: "No phone number yet.")
        case .missing(.messenger): String(localized: "No Messenger username yet.")
        case .missing(.instagram): String(localized: "No Instagram username yet.")
        case .missing(.telegram): String(localized: "No Telegram username yet.")
        }
    }
}

extension ReminderStart {
    var buttonWords: String {
        if case .starting(let number, let count) = work {
            return changes ? String(localized: "Changing \(number) of \(count)…") : String(localized: "Starting \(number) of \(count)…")
        }
        switch chosen.count {
        case 0: return String(localized: "Choose an invoice")
        case 1: return changes ? String(localized: "Use for 1 invoice") : String(localized: "Start for 1 invoice")
        case let count: return changes ? String(localized: "Use for \(count) invoices") : String(localized: "Start for \(count) invoices")
        }
    }

    var doneWords: String {
        switch started.count {
        case 0: return changes ? String(localized: "Nothing changed") : String(localized: "Nothing started")
        case 1: return changes ? String(localized: "Changed for 1 invoice") : String(localized: "Reminders are on for 1 invoice")
        case let count: return changes ? String(localized: "Changed for \(count) invoices") : String(localized: "Reminders are on for \(count) invoices")
        }
    }
}
