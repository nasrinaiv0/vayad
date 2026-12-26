import Foundation
import Observation

/// One invoice that needs a look. The service decides what is overdue.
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
    var title: String { client_name ?? number.map { String(localized: "Invoice \($0)") } ?? String(localized: "Invoice") }
    var detail: String {
        let due = switch kind {
        case .overdue: String(localized: "Was due \(Dates.short(due_date))")
        case .due_today: String(localized: "Due today")
        case .due_soon: String(localized: "Due \(Dates.short(due_date))")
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

/// What a client answered to a follow-up, or what went wrong with it. One that is on its way is not news.
struct ReplyNotice: Equatable, Identifiable, Sendable {
    let id, client, detail: String

    init?(_ item: FollowUps.Item) {
        guard let event = item.reason?.rawValue ?? item.problem?.rawValue, item.summary.mood != .quiet else { return nil }
        id = ["follow-up", item.id.uuidString.lowercased(), event].joined(separator: ":")
        client = item.client
        detail = [item.label, item.summary.words].filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

/// A second look at a reminder just before it goes out. A payment may have arrived on another device since the list was read.
enum ReadyCheck: Equatable, Sendable {
    case due(MessagePlan), changed, notNeeded

    init(_ plan: MessagePlan, among plans: [MessagePlan]) {
        guard let now = plans.first(where: { $0.id == plan.id }), now.readyStep != nil else { self = .notNeeded; return }
        self = now.ready == plan.ready && now.balance == plan.balance && now.due_date == plan.due_date ? .due(now) : .changed
    }
}

/// Loads what the bell shows, and remembers on this device what the person has seen.
@MainActor @Observable
final class NoticeStore {
    /// The switches of the bell. They belong to this device, so they stay when someone signs out.
    enum Choice: String, CaseIterable, Sendable {
        case all = "vayad.alerts", overdue = "vayad.alerts.overdue", soon = "vayad.alerts.soon"
    }
    private static let seenKey = "vayad.seenNotices", ownerKey = "vayad.seenNotices.owner"
    private static let kept = 400
    private(set) var state: LoadState<OwedAlerts> = .loading
    private(set) var seen: Set<String>
    private var off: Set<Choice>
    /// The reminders that the person sends themselves. The bell and its page share this list.
    private(set) var messages = MessageDesk()
    private(set) var replies: [ReplyNotice] = []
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
        off = Set(Choice.allCases.filter { defaults.object(forKey: $0.rawValue) as? Bool == false })
    }

    /// The other two wait for the first one.
    func isOn(_ choice: Choice) -> Bool { !off.contains(.all) && !off.contains(choice) }

    func change(_ choice: Choice, to on: Bool) {
        if on { off.remove(choice) } else { off.insert(choice) }
        defaults.set(on, forKey: choice.rawValue)
    }

    private var report: OwedAlerts? { if case .ready(let report) = state { report } else { nil } }
    var late: [OwedAlert] { isOn(.overdue) ? report?.overdue ?? [] : [] }
    var soon: [OwedAlert] { isOn(.soon) ? report?.upcoming ?? [] : [] }
    /// Payments that the service left out of the list.
    var more: Int { isOn(.all) ? report?.more ?? 0 : 0 }

    /// The reminders to send now, the oldest payment first. Someone with two open invoices gets one reminder at a time.
    var reminders: [MessagePlan] {
        var served = Set<UUID>()
        return messages.ready.sorted { $0.due_date < $1.due_date }.filter { served.insert($0.client?.id ?? $0.id).inserted }
    }

    /// Everything that can be new, the most useful first. Seeing it doesn't change it, so the page can wait for it.
    var ids: [String] {
        guard isOn(.all) else { return [] }
        let ready = reminders.map { ["ready", $0.id.uuidString.lowercased(), String($0.ready ?? 0)].joined(separator: ":") }
        return ready + (late + soon).map(\.id) + replies.map(\.id)
    }
    /// How many the person has not seen yet. The bell shows a badge while there are any.
    var news: Int { ids.count { !seen.contains($0) } }
    /// Vayad looked, and there is nothing to do.
    var isClear: Bool { report != nil && ids.isEmpty && more == 0 && !missedMessages }
    /// Only the reminders couldn't be checked. When nothing could, one message says it for everything.
    var missedMessages: Bool { if case .failed = messages.shape { report != nil } else { false } }

    /// The payments to look at in a few words, or that there are none. Empty unless Vayad has really looked.
    var today: String {
        guard let report, isOn(.all) else { return "" }
        let late = late.count, soon = soon.count
        if late > 0 { return report.more > 0 ? String(localized: "\(late)+ overdue") : String(localized: "\(late) overdue") }
        if soon > 0 { return report.more > 0 ? String(localized: "\(soon)+ due soon") : String(localized: "\(soon) due soon") }
        // With a switch off, payments can be hidden, so then nothing is said about there being none.
        return isOn(.overdue) && isOn(.soon) ? String(localized: "All caught up") : ""
    }

    func load(_ grant: AccountService.Grant, premium: Bool) async {
        meet(grant)
        guard premium else {
            messages = MessageDesk()
            replies = []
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
            state = .failed(String(localized: "Vayad couldn’t check what’s overdue. Check your connection."))
        }
    }

    /// The reminders that are ready and the answers to follow-ups. It asks only for what this account really has.
    func look(_ service: AccountService, _ grant: AccountService.Grant, can: Capabilities?) async {
        guard let can, isOn(.all) else { return }
        meet(grant)
        let asked = session, desk = messages
        async let plans: Void = can.completeDrafts ? desk.load(service, grant) : ()
        async let answers = can.followUps ? try? service.followUps(grant) : nil
        let found = await (plans, answers).1
        guard session == asked, let found, !Task.isCancelled else { return }
        replies = found.items.compactMap { ReplyNotice($0) }
    }

    /// Another person starts with nothing of the last one.
    private func meet(_ grant: AccountService.Grant) {
        let person = grant.user.id.uuidString
        guard owner != person else { return }
        forget()
        owner = person
    }

    func markSeen() {
        let ids = ids
        guard let owner, !seen.isSuperset(of: ids) else { return }
        // The ones on screen come first, so the oldest marks are the ones that fall off.
        let marks = Array((ids + seen.subtracting(ids).sorted()).prefix(Self.kept))
        seen = Set(marks)
        defaults.set(marks, forKey: Self.seenKey)
        defaults.set(owner, forKey: Self.ownerKey)
    }

    /// The account locked. A late reply is ignored.
    func close() {
        session = UUID()
        state = .loading
        messages = MessageDesk()
        replies = []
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

extension NativeAccount {
    /// The part of the bell that needs to know what the service offers this account.
    func refreshMessages(_ can: Capabilities?) async {
        guard premium, let grant else { return }
        await notices.look(service, grant, can: can)
    }
}
