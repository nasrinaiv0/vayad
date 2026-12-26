import Foundation

/// The reminders a person is planning for one estimate, before they start. Days are written like "2027-01-14".
struct ReminderDraft: Equatable, Sendable {
    typealias App = AutomationRule.Channel
    static let most = 12, longest = 500
    static let ready: [PlanStarter.Kind] = [.gentle, .standard, .firm]

    struct Line: Identifiable, Hashable, Sendable {
        var id = UUID()
        var day: String
        var app: App
        var words: String
    }

    let estimate: UUID
    private let due: String, client: String
    /// Asking the service twice with the same number is safe. Other reminders are another plan.
    private(set) var id = UUID()
    var lines: [Line] = [] { didSet { if lines != oldValue { id = UUID() } } }

    init(estimate: UUID, due: String, client: String, app: App, today: String = Dates.today()) {
        self.estimate = estimate
        self.due = due
        self.client = client.trimmingCharacters(in: .whitespacesAndNewlines)
        use(.standard, in: app, today: today)
    }

    // MARK: Ready-made plans

    /// The days count from the due date, or from today when that is over. A day that has passed is left out.
    mutating func use(_ kind: PlanStarter.Kind, in app: App, today: String = Dates.today()) {
        let days = kind == .gentle ? [0, 7, 30] : kind == .firm ? [-3, 0, 3, 7, 14, 30] : [-3, 0, 7, 30]
        let start = max(due, today), late = due < today
        lines = days.compactMap { offset in
            let day = Self.day(start, plus: offset)
            guard day >= today else { return nil }
            let words = kind != .gentle && offset == 30 ? last : offset < 0 ? before : offset == 0 && !late ? now : after
            return Line(day: day, app: app, words: words)
        }
    }

    /// All reminders go out in one app. Each line can still get its own.
    mutating func send(in app: App) { lines = lines.map { Line(id: $0.id, day: $0.day, app: app, words: $0.words) } }

    /// One more, a week after the last.
    mutating func add(today: String = Dates.today()) {
        guard lines.count < Self.most else { return }
        let last = lines.map(\.day).max() ?? Self.day(today, plus: -7)
        lines.append(Line(day: Self.day(last, plus: 7), app: lines.last?.app ?? .whatsapp, words: after))
    }

    // MARK: Checks

    enum Problem: Equatable, Sendable {
        case nothing, sameDay, empty, past
        var words: String {
            switch self {
            case .nothing: String(localized: "Add a reminder first.")
            case .sameDay: String(localized: "Send one message a day at most.")
            case .empty: String(localized: "Write something in every reminder.")
            case .past: String(localized: "Choose days from today on.")
            }
        }
    }

    func problem(today: String = Dates.today()) -> Problem? {
        if lines.isEmpty { return .nothing }
        if lines.contains(where: { $0.day < today }) { return .past }
        if Set(lines.map(\.day)).count != lines.count { return .sameDay }
        return lines.contains { Self.sent($0.words).isEmpty } ? .empty : nil
    }

    func plan(zone: TimeZone = .current) -> NewMessagePlan {
        NewMessagePlan(id: id, estimate_id: estimate, time_zone: zone.identifier,
                       steps: lines.sorted { $0.day < $1.day }.map { .init(send_on: $0.day, channel: $0.app, words: Self.sent($0.words)) })
    }

    /// The service counts letters the same way, and refuses characters that nobody can see.
    private static func sent(_ words: String) -> String {
        let kept = words.unicodeScalars.filter { $0 == "\n" || $0 == "\t" || !($0.value < 32 || $0.value == 127) }
        return String(String.UnicodeScalarView(kept.prefix(longest))).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func day(_ iso: String, plus days: Int) -> String {
        guard let date = Dates.day(iso) else { return iso }
        return Dates.today(date.addingTimeInterval(Double(days) * 86_400), in: .gmt)
    }

    // MARK: First words. The amount and the due date are added when a message is sent, so they are not repeated here.

    private var hello: String { client.isEmpty ? String(localized: "Hello,") : String(localized: "Hi \(client),") }
    private func letter(_ words: String) -> String { hello + "\n\n" + words }
    private var before: String { letter(String(localized: "A quick note that this one is due soon. Let me know if you have any questions.")) }
    private var now: String { letter(String(localized: "A friendly reminder about this one.")) }
    private var after: String { letter(String(localized: "I’m following up on this one. If it’s already settled, just let me know.")) }
    private var last: String { letter(String(localized: "This is my last reminder about this one. Please let me know when you can settle it.")) }
}

extension SendWay.Missing {
    var words: String {
        switch self {
        case .email: String(localized: "This client has no email address yet. Add it on their page, or choose another app.")
        case .phone: String(localized: "This client has no phone number yet. Add it on their page, or choose another app.")
        case .messenger: String(localized: "This client has no Messenger username yet. Add it on their page, or choose another app.")
        case .instagram: String(localized: "This client has no Instagram username yet. Add it on their page, or choose another app.")
        case .telegram: String(localized: "This client has no Telegram username yet. Add it on their page, or choose another app.")
        }
    }
}

/// A reminder on its way to another app.
struct OutgoingReminder: Identifiable, Equatable, Sendable {
    let plan: MessagePlan
    let step: MessagePlan.Step
    let app: AutomationRule.Channel
    var id: String { "\(plan.id.uuidString):\(step.position):\(app.rawValue)" }

    var opened: String { String(localized: "Opened in \(app.label). Vayad can’t see what happens there.") }
    var failed: String { String(localized: "\(app.label) could not be opened. Choose another app.") }
    var paste: String { String(localized: "\(app.label) can’t take the text from Vayad. Copy it here, then paste it in the chat.") }
    var open: String { String(localized: "Copy and open \(app.label)") }
}
