import Foundation

/// The reminders a person is planning for one estimate, before they start. Days are written like "2027-01-14".
struct ReminderDraft: Equatable, Sendable {
    typealias App = AutomationRule.Channel
    static let most = 12, mostInAWeek = 3, longest = 500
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
        let start = max(due, today), late = due < today
        lines = kind.days.compactMap { offset in
            let day = Self.day(start, plus: offset)
            guard day >= today else { return nil }
            let words = kind != .gentle && offset == 30 ? ReminderWords.last : offset < 0 ? ReminderWords.early
                : offset == 0 && !late ? ReminderWords.due : ReminderWords.late
            return Line(day: day, app: app, words: ReminderWords.letter(to: client, words))
        }
    }

    /// All reminders go out in one app. Each line can still get its own.
    mutating func send(in app: App) { lines = lines.map { Line(id: $0.id, day: $0.day, app: app, words: $0.words) } }

    /// One more, a week after the last.
    mutating func add(today: String = Dates.today()) {
        guard lines.count < Self.most else { return }
        let last = lines.map(\.day).max() ?? Self.day(today, plus: -7)
        lines.append(Line(day: Self.day(last, plus: 7), app: lines.last?.app ?? .whatsapp, words: ReminderWords.letter(to: client, ReminderWords.late)))
    }

    // MARK: Checks

    enum Problem: Equatable, Sendable {
        case nothing, sameDay, sameWeek, empty, past, far
        var words: String {
            switch self {
            case .nothing: String(localized: "Add a reminder first.")
            case .sameDay: String(localized: "Send one message a day at most.")
            case .sameWeek: String(localized: "Send three messages a week at most.")
            case .empty: String(localized: "Write something in every reminder.")
            case .past: String(localized: "Choose days from today on.")
            case .far: String(localized: "Choose days within two years.")
            }
        }
    }

    func problem(today: String = Dates.today()) -> Problem? {
        if lines.isEmpty { return .nothing }
        let days = lines.map(\.day).sorted()
        if days[0] < today { return .past }
        if days[days.count - 1] > ReminderOffer.lastDay(today) { return .far }
        if Set(days).count != days.count { return .sameDay }
        if zip(days, days.dropFirst(Self.mostInAWeek)).contains(where: { $1 < Self.day($0, plus: 7) }) { return .sameWeek }
        return lines.contains { ReminderWords.sent($0.words).isEmpty } ? .empty : nil
    }

    func plan(zone: TimeZone = .current) -> NewMessagePlan {
        NewMessagePlan(id: id, estimate_id: estimate, time_zone: zone.identifier,
                       steps: lines.sorted { $0.day < $1.day }.map { .init(send_on: $0.day, channel: $0.app, words: ReminderWords.sent($0.words)) })
    }

    static func day(_ iso: String, plus days: Int) -> String {
        guard let date = Dates.day(iso) else { return iso }
        return Dates.today(date.addingTimeInterval(Double(days) * 86_400), in: .gmt)
    }
}

extension PlanStarter.Kind {
    /// The days of a plan a person sends, counted from the due date.
    var days: [Int] {
        switch self {
        case .gentle: [0, 7, 30]
        case .firm: [-3, 0, 3, 7, 14, 30]
        case .standard, .deposit: [-3, 0, 7, 30]
        }
    }
}

/// The first words of a reminder. The amount and the due date are added when a message is sent, so they are not
/// repeated here.
enum ReminderWords {
    static var early: String { String(localized: "A quick note that this one is due soon. Let me know if you have any questions.") }
    static var due: String { String(localized: "A friendly reminder about this one.") }
    static var late: String { String(localized: "I’m following up on this one. If it’s already settled, just let me know.") }
    static var last: String { String(localized: "This is my last reminder about this one. Please let me know when you can settle it.") }

    /// What a reminder says when the person wrote nothing for it.
    static func usual(on day: Int) -> String { day < 0 ? early : day == 0 ? due : day >= 30 ? last : late }

    static func letter(to client: String, _ words: String) -> String {
        let name = client.trimmed
        return (name.isEmpty ? String(localized: "Hello,") : String(localized: "Hi \(name),")) + "\n\n" + words
    }

    /// The service counts letters the same way, and refuses characters that nobody can see.
    static func sent(_ words: String, most: Int = ReminderDraft.longest) -> String {
        let kept = words.unicodeScalars.filter { $0 == "\n" || $0 == "\t" || !($0.value < 32 || $0.value == 127) }
        return String(String.UnicodeScalarView(kept.prefix(most))).trimmed
    }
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

    var opened: String { app.opened }
    var failed: String { app.failed }
    var paste: String { String(localized: "\(app.label) can’t take the text from Vayad. Copy it here, then paste it in the chat.") }
    var open: String { app.button(paste: true) }
}
