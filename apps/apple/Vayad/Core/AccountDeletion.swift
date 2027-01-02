import Foundation
import Observation

/// The service owns the deadline and decides whether this sign-in is new enough to reactivate.
enum AccountDeletion: Equatable, Decodable, Sendable {
    case active(ready: Bool)
    case pending(request: UUID, deadline: Date, canReactivate: Bool)
    case processing

    private enum Field: String, CodingKey { case status, request_id, delete_at, can_reactivate, ready }

    init(from decoder: any Decoder) throws {
        let row = try decoder.container(keyedBy: Field.self)
        let status = try row.decode(String.self, forKey: .status)
        let ready = try row.decode(Bool.self, forKey: .ready)
        let allowed = try row.decode(Bool.self, forKey: .can_reactivate)
        let id = try row.decode(UUID?.self, forKey: .request_id)
        let text = try row.decode(String?.self, forKey: .delete_at)
        switch status {
        case "active" where id == nil && text == nil && !allowed:
            self = .active(ready: ready)
        case "pending":
            guard let id, let text, let deadline = Self.date(text) else { throw APIError.decoding }
            self = .pending(request: id, deadline: deadline, canReactivate: allowed)
        case "processing" where !allowed:
            self = .processing
        default:
            throw APIError.decoding
        }
    }

    private static func date(_ text: String) -> Date? {
        guard text.hasSuffix("Z") || text.hasSuffix("+00:00") else { return nil }
        return try? Date(text, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: text.contains(".")))
    }

    static func shown(_ deadline: Date) -> String {
        deadline.formatted(.dateTime.year().month(.wide).day().hour().minute().second().timeZone(.specificName(.short)))
    }
}

/// Short-lived authorization held only on the deletion screen. The service
/// separately checks Apple's subject and ownership of the scheduled request.
struct AppleDeletionApproval: Sendable {
    private let login: UUID
    private let person: UUID
    private let issued: Date
    private let bytes: Data

    init?(_ data: Data?, for grant: AccountService.Grant, now: Date = Date()) {
        guard grant.user.usesApple, let login = grant.login, let data, !data.isEmpty, data.count <= 2_048,
              String(data: data, encoding: .utf8) != nil else { return nil }
        self.login = login
        person = grant.user.id
        bytes = data
        issued = now
    }

    func code(for grant: AccountService.Grant, now: Date = Date()) -> Data? {
        guard grant.login == login, grant.user.id == person, grant.user.usesApple,
              (0..<240).contains(now.timeIntervalSince(issued)) else { return nil }
        return bytes
    }
}

extension AccountService {
    func deletionStatus(_ grant: Grant) async throws -> AccountDeletion {
        try await database(.post, "/rest/v1/rpc/account_deletion_status", grant: grant, body: [String: String]())
    }

    func scheduleDeletion(_ grant: Grant) async throws -> (request: UUID, deadline: Date) {
        let result: AccountDeletion = try await database(.post, "/rest/v1/rpc/schedule_account_deletion",
                                                          grant: grant, body: [String: String]())
        guard case .pending(let request, let deadline, _) = result else { throw APIError.decoding }
        return (request, deadline)
    }

    func reactivateAccount(_ request: UUID, grant: Grant) async throws {
        let done: Bool = try await database(.post, "/rest/v1/rpc/reactivate_account", grant: grant,
                                            body: ["p_request": request.uuidString.lowercased()])
        guard done else { throw APIError.decoding }
    }
}

/// Only the deletion page reads this status. Older manual cases still have their own progress and cancellation.
@MainActor @Observable
final class DeletionDesk {
    private(set) var status: AccountDeletion?
    private(set) var manual: PrivacyRequest?
    private(set) var failed = false
    private(set) var isBusy = false
    private(set) var answer: PrivacyDesk.Said?
    private var login: UUID?

    func load(_ account: NativeAccount, _ original: AccountService.Grant) async {
        guard !isBusy, let grant = account.deletionSession(for: original) else { return }
        isBusy = true
        defer { isBusy = false }
        answer = nil
        await read(account, grant)
    }

    private func read(_ account: NativeAccount, _ grant: AccountService.Grant) async {
        status = nil
        manual = nil
        failed = false
        login = grant.login
        do {
            let result = try await account.service.deletionStatus(grant)
            guard !Task.isCancelled, let current = account.deletionSession(for: grant) else { return }
            if case .active = result {
                if !account.suspended {
                    let history = try await account.service.privacyRequests(current)
                    guard !Task.isCancelled, account.deletionSession(for: grant) != nil else { return }
                    manual = history.first { $0.kind == .deletion && $0.isOpen }
                }
            } else {
                account.suspendForDeletion(current)
            }
            status = result
        } catch {
            failed = true
        }
    }

    func schedule(_ account: NativeAccount, _ original: AccountService.Grant, apple: AppleDeletionApproval? = nil) async {
        guard status == .active(ready: true), manual == nil, !account.suspended else { return }
        await change(account, original) { grant in
            let scheduled = try await account.service.scheduleDeletion(grant)
            let finish = account.deletionScheduled(scheduled.deadline, for: grant, request: scheduled.request, apple: apple)
            await finish?.value
        }
    }

    func reactivate(_ account: NativeAccount, _ original: AccountService.Grant) async {
        guard case .pending(let request, _, true) = status, account.deletionOnly else { return }
        await change(account, original) { grant in
            try await account.service.reactivateAccount(request, grant: grant)
            account.reactivated(grant)
        }
    }

    func cancelManual(_ account: NativeAccount, _ original: AccountService.Grant) async {
        guard case .active = status, !account.suspended, let manual, manual.canBeCancelled else { return }
        await change(account, original) { grant in
            guard case .active = try await account.service.deletionStatus(grant),
                  let current = account.deletionSession(for: grant) else { throw APIError.decoding }
            _ = try await account.service.privacyRecords(.cancel(manual.id), grant: current)
            answer = .init(words: String(localized: "Your request is canceled."))
        }
    }

    /// A lost answer can mean that a change went through. Read again before offering another action.
    private func change(_ account: NativeAccount, _ original: AccountService.Grant,
                        perform: (AccountService.Grant) async throws -> Void) async {
        guard !isBusy, login == original.login, let grant = account.deletionSession(for: original) else { return }
        isBusy = true
        answer = nil
        defer { isBusy = false }
        do {
            try await perform(grant)
        } catch {
            answer = .init(words: String(localized: "We couldn’t confirm that change. Check your account status before trying again."), isProblem: true)
        }
        if let current = account.deletionSession(for: grant) { await read(account, current) }
    }
}
