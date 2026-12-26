import Foundation

/// A saved draft that repeats. On each date the service makes a copy with new dates, and the person reviews it.
/// Nothing is sent.
struct RecurringRule: Decodable, Identifiable, Equatable, Sendable {
    enum Cadence: String, Codable, CaseIterable, Sendable {
        case daily, weekly, monthly
        var label: String {
            switch self {
            case .daily: String(localized: "Daily")
            case .weekly: String(localized: "Weekly")
            case .monthly: String(localized: "Monthly")
            }
        }
    }
    let id, source_draft_id: UUID
    let cadence: Cadence
    let timezone, next_run_at: String
    let last_generated_at: String?
    let enabled: Bool

    /// When the next copy comes. While the runner is offline a date can already be over, so it is only due.
    func next(runnerWorks: Bool) -> String {
        let when = Dates.moment(next_run_at, zone: timezone)
        if !enabled { return String(localized: "Paused") }
        return runnerWorks ? String(localized: "Next run \(when) · \(timezone)") : String(localized: "Due \(when) · \(timezone)")
    }

    var last: String? {
        last_generated_at.map { String(localized: "Last draft created \(Dates.moment($0, zone: timezone)).") }
    }
}

/// What a person chooses for a new schedule.
struct NewRecurringRule: Encodable, Equatable, Sendable {
    let source_draft_id: UUID
    let cadence: RecurringRule.Cadence
    let start_date, timezone: String

    /// The days the service accepts for a first run, seen from the schedule's own time zone.
    static func days(in zone: TimeZone, now: Date = Date()) -> ClosedRange<Date> {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let today = calendar.startOfDay(for: now)
        return today...(calendar.date(byAdding: .day, value: 730, to: today) ?? today)
    }
}

/// A copy that a schedule made.
struct RecurringRun: Decodable, Identifiable, Equatable, Sendable {
    let draft_id: UUID
    let timezone, scheduled_at, generated_at: String
    var id: UUID { draft_id }

    var created: String { Dates.moment(generated_at, zone: timezone) + " · " + timezone }
    var scheduled: String { String(localized: "Scheduled for \(Dates.moment(scheduled_at, zone: timezone))") }
}

/// What came of a change to the schedules.
enum RecurringAnswer: Equatable, Sendable {
    case saved, paused, resumed, cancelled
    /// The draft has a schedule already, or the date or time zone was refused.
    case taken, refused, failed
    /// The schedule changed in the meantime.
    case changed
    /// The answer got lost, so the change may have been made.
    case unknown

    var isProblem: Bool { ![.saved, .paused, .resumed, .cancelled].contains(self) }

    var words: String {
        switch self {
        case .saved: String(localized: "Schedule saved.")
        case .paused: String(localized: "Schedule paused.")
        case .resumed: String(localized: "Schedule resumed.")
        case .cancelled: String(localized: "Schedule cancelled.")
        case .taken: String(localized: "This draft already has a schedule.")
        case .refused: String(localized: "Check the time zone and choose a start date from today through the next two years.")
        case .failed: String(localized: "Could not save the schedule.")
        case .changed: String(localized: "The schedule could not be changed. Check its current status.")
        case .unknown: String(localized: "Could not reach the service. Check your schedules before retrying.")
        }
    }

    /// The account database names a second schedule for one draft with 409, and a date or zone it can't use with 400.
    static func problem(_ error: any Error) -> Self {
        switch error as? APIError {
        case .offline, .server(0, _): .unknown
        case .server(409, _): .taken
        case .server(400, _): .refused
        default: .failed
        }
    }
}

extension RecentDraft.Summary {
    /// One line that tells a draft apart, such as "Dirk · EST-104". Empty when it has neither a client nor a number.
    var line: String { [client, number].filter { !$0.isEmpty }.joined(separator: " · ") }
}

extension Dates {
    /// A moment as the clock shows it where the schedule lives.
    static func moment(_ iso: String, zone: String) -> String {
        guard let date = moment(iso) else { return iso }
        var style = Date.FormatStyle(date: .abbreviated, time: .shortened)
        style.timeZone = TimeZone(identifier: zone) ?? .gmt
        return date.formatted(style)
    }
}
