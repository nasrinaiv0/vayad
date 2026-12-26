import Foundation
import Observation

/// One saved estimate that needs a look. The service decides what is overdue.
struct OwedAlert: Decodable, Equatable, Identifiable, Sendable {
    enum Kind: String, Decodable, Sendable { case overdue, due_today, due_soon }
    let estimate_id: UUID
    let kind: Kind
    let client_id: UUID?
    let client_name: String?
    let number: String?
    let currency: String
    let balance: String
    let due_date: String

    /// Stays the same while the event is the same, so a seen alert stays seen.
    var id: String { [estimate_id.uuidString.lowercased(), kind.rawValue, due_date].joined(separator: ":") }
    var title: String { client_name ?? number.map { "Estimate \($0)" } ?? "Saved estimate" }
    var detail: String {
        let due = switch kind {
        case .overdue: "Was due \(Dates.short(due_date))"
        case .due_today: "Due today"
        case .due_soon: "Due \(Dates.short(due_date))"
        }
        return [client_name == nil ? nil : number, due].compactMap { $0 }.joined(separator: " · ")
    }
}

struct OwedAlerts: Decodable, Equatable, Sendable {
    let alerts: [OwedAlert]
    /// How many are left out of the list.
    let more: Int
    var overdue: [OwedAlert] { alerts.filter { $0.kind == .overdue } }
    var upcoming: [OwedAlert] { alerts.filter { $0.kind != .overdue } }
}

/// Loads what the bell shows, and remembers on this device what the person has seen.
@MainActor @Observable
final class NoticeStore {
    private static let seenKey = "vayad.seenNotices", ownerKey = "vayad.seenNotices.owner"
    private static let kept = 400
    private(set) var state: LoadState<OwedAlerts> = .loading
    private(set) var seen: Set<String>
    @ObservationIgnored private var owner: String?
    @ObservationIgnored private var session = UUID()
    private let defaults: UserDefaults
    private let fetch: @Sendable (AccountService.Grant) async throws -> Data

    init(defaults: UserDefaults = .standard,
         fetch: @escaping @Sendable (AccountService.Grant) async throws -> Data = {
             try await AccountService.workspace("/api/v1/personal/receivables/alerts?today=" + Dates.today(), grant: $0)
         }) {
        self.defaults = defaults
        self.fetch = fetch
        owner = defaults.string(forKey: Self.ownerKey)
        seen = Set(defaults.stringArray(forKey: Self.seenKey) ?? [])
    }

    private var alerts: [OwedAlert] { if case .ready(let report) = state { report.alerts } else { [] } }
    /// How many the person has not seen yet. The bell shows a badge while there are any.
    var news: Int { alerts.count { !seen.contains($0.id) } }

    /// The payments to look at in a few words, or that there are none. Empty unless Vayad has really looked.
    var today: String {
        guard case .ready(let report) = state else { return "" }
        let late = report.overdue.count, soon = report.upcoming.count
        if late > 0 { return report.more > 0 ? String(localized: "\(late)+ overdue") : String(localized: "\(late) overdue") }
        if soon > 0 { return report.more > 0 ? String(localized: "\(soon)+ due soon") : String(localized: "\(soon) due soon") }
        return String(localized: "All caught up")
    }

    func load(_ grant: AccountService.Grant, premium: Bool) async {
        let person = grant.user.id.uuidString
        if owner != person {
            forget()
            owner = person
        }
        guard premium else {
            state = .empty
            return
        }
        let asked = session
        do {
            let report = try JSONDecoder().decode(OwedAlerts.self, from: await fetch(grant))
            guard session == asked, !Task.isCancelled else { return }
            state = .ready(report)
        } catch {
            guard session == asked, !Task.isCancelled else { return }
            if case .ready = state { return }
            state = .failed("Vayad couldn’t check what’s overdue. Check your connection.")
        }
    }

    func markSeen() {
        let ids = alerts.map(\.id)
        guard let owner, !seen.isSuperset(of: ids) else { return }
        // The alerts on screen come first, so the oldest marks are the ones that fall off.
        let marks = Array((ids + seen.subtracting(ids).sorted()).prefix(Self.kept))
        seen = Set(marks)
        defaults.set(marks, forKey: Self.seenKey)
        defaults.set(owner, forKey: Self.ownerKey)
    }

    /// The account locked. A late reply is ignored.
    func close() {
        session = UUID()
        state = .loading
    }

    /// Signed out. Nothing about this account stays.
    func forget() {
        close()
        owner = nil
        seen = []
        defaults.removeObject(forKey: Self.seenKey)
        defaults.removeObject(forKey: Self.ownerKey)
    }
}
