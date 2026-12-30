import Foundation
import Observation

/// Reminders that Vayad sends from the person's own mailbox. It reads the answer and adjusts. They start in Vayad on
/// the web, where the mailbox is connected. Here they can be read, paused, continued and removed.
struct FollowUps: Decodable, Equatable, Sendable {
    struct Item: Decodable, Identifiable, Equatable, Sendable {
        enum Status: String, Decodable, Sendable { case active, paused, ended }
        enum Reason: String, Decodable, Sendable { case person, paid, question, stop, unclear, refused, finished }
        enum Problem: String, Decodable, Sendable { case check_failed, send_failed, unknown }
        let id: UUID
        let mailbox, client, label, amount, due_date: String
        let status: Status
        let reason: Reason?
        let problem: Problem?
        let checked_at, more_time_at, pay_on, next_on, last_sent_on: String?
    }
    /// The page a person accepted before Vayad may read a client's emails.
    let version: String
    let paused: Bool
    let providers: [String]
    let items: [Item]
}

/// A mailbox that belongs to the person.
struct ConnectedMailbox: Decodable, Identifiable, Equatable, Sendable {
    let id: UUID
    let provider, address: String
    /// False when the provider refused the access. The person has to connect it again.
    let ready: Bool
    let reads_version: String?

    /// The person agreed to the current page for this mailbox, and it still works.
    func canFollowUp(_ data: FollowUps) -> Bool {
        ready && reads_version == data.version && data.providers.contains(provider)
    }
}

extension FollowUps.Item {
    enum Mood: Equatable, Sendable { case quiet, good, attention }

    /// One line for the list: what the person most needs to know.
    var summary: (words: String, mood: Mood) {
        if status == .ended, problem == .unknown { return (String(localized: "Follow-up ended. Check your Sent folder"), .attention) }
        if status == .paused, let problem, reason == .unclear || (reason == .person && problem == .unknown) {
            return (problem.pausedWords, .attention)
        }
        if let reason { return reason.summary }
        if let problem { return (problem.words, .attention) }
        let next = next_on.map(Dates.short)
        if let pay_on { return (String(localized: "Will pay \(Dates.short(pay_on))"), .good) }
        if more_time_at != nil {
            return (next.map { String(localized: "Asked for more time. Next \($0)") } ?? String(localized: "Asked for more time"), .quiet)
        }
        return (next.map { String(localized: "Next reminder \($0)") } ?? String(localized: "Waiting"), .quiet)
    }

    var beforeContinuing: String? {
        guard status == .paused else { return nil }
        if reason == .stop { return String(localized: "They don’t want reminders. Continue only if they told you they changed their mind.") }
        if reason == .refused { return String(localized: "Check the client’s address and your mailbox before continuing. Vayad will only check new replies.") }
        if problem != nil || reason == .paid { return String(localized: "Check the invoice and any replies before continuing. Vayad will only check new replies.") }
        return reason == .person ? nil : String(localized: "Read their email first. Continuing ignores everything they sent until now.")
    }

    /// Everything known about it, in the order of the page. A date that isn't known is left out.
    var facts: [(name: String, value: String)] {
        let days: [(String, String?)] = [
            (String(localized: "Due"), due_date),
            (String(localized: "Next reminder"), status == .active ? next_on : nil),
            (String(localized: "Last sent"), last_sent_on),
            (String(localized: "Asked for more time"), more_time_at),
            (String(localized: "Chose to pay"), pay_on),
            (String(localized: "Last checked"), checked_at)
        ]
        return [(String(localized: "Client"), client), (String(localized: "From"), mailbox), (String(localized: "Amount"), amount)]
            + days.compactMap { name, day in day.map { (name, Dates.long(String($0.prefix(10)))) } }
    }
}

private extension FollowUps.Item.Reason {
    var summary: (words: String, mood: FollowUps.Item.Mood) {
        switch self {
        case .person: (String(localized: "Paused by you"), .quiet)
        case .paid: (String(localized: "Reported as paid. Paused"), .good)
        case .question: (String(localized: "They have a question. Paused"), .attention)
        case .stop: (String(localized: "They asked to stop. Paused"), .attention)
        case .unclear: (String(localized: "Read their email. Paused"), .attention)
        case .refused: (String(localized: "Your mailbox refused a reminder. Paused"), .attention)
        case .finished: (String(localized: "Follow-up finished"), .quiet)
        }
    }
}

private extension FollowUps.Item.Problem {
    var pausedWords: String {
        switch self {
        case .check_failed: String(localized: "Couldn’t finish the check. Paused")
        case .send_failed: String(localized: "Couldn’t send. Paused")
        case .unknown: String(localized: "Paused. Check your Sent folder")
        }
    }

    var words: String {
        switch self {
        case .check_failed: String(localized: "Couldn’t check for their emails. Trying again")
        case .send_failed: String(localized: "Couldn’t send. Trying again")
        case .unknown: String(localized: "A reminder may not have arrived. Check your Sent folder")
        }
    }
}

/// The follow-ups of one person. The service answers every change with the whole list.
@MainActor @Observable
final class FollowUpDesk {
    enum Shape: Equatable, Sendable { case loading, failed(String), ready }
    enum Change: String, Sendable { case pause, `continue`, remove }
    private(set) var shape = Shape.loading
    private(set) var data: FollowUps?
    private(set) var mailboxes: [ConnectedMailbox] = []
    private(set) var isBusy = false

    var isOn: Bool { data.map { data in mailboxes.contains { $0.canFollowUp(data) } } ?? false }
    /// Mailboxes that hold their reminders back: they stopped working, or agreed to an older page.
    var stuck: [ConnectedMailbox] {
        guard let data else { return [] }
        return mailboxes.filter { box in !box.canFollowUp(data) && data.items.contains { $0.status == .active && $0.mailbox == box.address } }
    }

    func load(_ service: AccountService, _ grant: AccountService.Grant) async {
        if case .failed = shape { shape = .loading }
        do {
            async let list = service.followUps(grant)
            async let boxes = service.mailboxes(grant)
            let found = try await (list, boxes)
            guard !Task.isCancelled else { return }
            (data, mailboxes, shape) = (found.0, found.1, .ready)
        } catch {
            if !Task.isCancelled, shape == .loading { shape = .failed(error.localizedDescription) }
        }
    }

    /// Nil when it worked. Otherwise the sentence to show.
    func change(_ item: FollowUps.Item, _ change: Change, _ service: AccountService, _ grant: AccountService.Grant) async -> String? {
        await ask { try await service.changeFollowUp(item.id, change.rawValue, grant: grant) }
    }

    func pauseAll(_ paused: Bool, _ service: AccountService, _ grant: AccountService.Grant) async -> String? {
        await ask { try await service.pauseFollowUps(paused, grant: grant) }
    }

    private func ask(_ work: () async throws -> FollowUps) async -> String? {
        guard !isBusy else { return nil }
        isBusy = true
        defer { isBusy = false }
        do {
            data = try await work()
            return nil
        } catch { return error.localizedDescription }
    }
}

extension AccountService {
    private struct Mailboxes: Decodable { let items: [ConnectedMailbox] }
    private struct PauseAll: Encodable { let paused: Bool }

    func mailboxes(_ grant: Grant) async throws -> [ConnectedMailbox] {
        let answer: Mailboxes = try await vayad(.get, "/api/v1/mailboxes", grant: grant)
        return answer.items
    }

    func followUps(_ grant: Grant) async throws -> FollowUps { try await vayad(.get, "/api/v1/follow-ups", grant: grant) }

    func changeFollowUp(_ id: UUID, _ change: String, grant: Grant) async throws -> FollowUps {
        try await vayad(.post, "/api/v1/follow-ups/\(id.uuidString.lowercased())/\(change)", grant: grant, body: [String: String]())
    }

    func pauseFollowUps(_ paused: Bool, grant: Grant) async throws -> FollowUps {
        try await vayad(.post, "/api/v1/follow-ups/pause-all", grant: grant, body: PauseAll(paused: paused))
    }
}
