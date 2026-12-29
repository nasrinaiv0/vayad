import Foundation
import Observation

/// What a person asked about their own data, as the service keeps it. It sets the dates and decides what may change.
struct PrivacyRequest: Decodable, Hashable, Identifiable, Sendable {
    let id: UUID
    let kind: PrivacyKind
    let status: PrivacyRecord.Status
    let created_at: String
    /// A day such as "2027-01-25".
    let due_on: String
    let on_hold: Bool

    var isOpen: Bool { status == .received || status == .reviewing }
    /// A person hasn't started on it yet.
    var canBeCancelled: Bool { status == .received }

    var received: Date? { PrivacyRecord.moment(created_at) }
    var due: Date? { Self.day(due_on) }

    /// The promised day has passed where the person is.
    func isLate(now: Date = Date(), calendar: Calendar = .current) -> Bool {
        guard isOpen, let due = Self.day(due_on, calendar) else { return false }
        return calendar.startOfDay(for: now) > due
    }

    private static func day(_ text: String, _ calendar: Calendar = .current) -> Date? {
        let parts = text.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        var gregorian = Calendar(identifier: .gregorian)
        gregorian.timeZone = calendar.timeZone
        return gregorian.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    }

    /// Where the request stands and when it should be done, in whole sentences.
    func progress(email: String?, now: Date = Date()) -> [String] {
        func shown(_ date: Date?) -> String { date?.formatted(date: .long, time: .omitted) ?? "" }
        var words = [String(localized: "We received it on \(shown(received)).")]
        words.append(isLate(now: now) ? String(localized: "We wanted to finish by \(shown(due)), and it is taking longer.") : String(localized: "We aim to finish by \(shown(due))."))
        if let email { words.append(String(localized: "We will email \(email) when it is done.")) } else { words.append(String(localized: "We will email you when it is done.")) }
        if on_hold {
            words.append(String(localized: "It is on hold, so we can’t finish it yet. That happens when we must check who you are, when a dispute or a legal duty is open, or when a shared business needs another owner. We will email you the reason."))
        }
        words.append(canBeCancelled ? String(localized: "A person looks at it first. You can cancel it until they start.")
            : String(localized: "A person is working on it. To change or stop it now, email us."))
        return words
    }

    var badge: String { isOpen && on_hold ? String(localized: "On hold") : status.title }
}

extension PrivacyKind {
    /// What a person can ask besides deleting the account.
    static let questions = [PrivacyKind.access, .rectification, .erasure]

    var purpose: String {
        switch self {
        case .access: String(localized: "Ask what we hold about you")
        case .rectification: String(localized: "Ask us to change something that is wrong")
        case .erasure: String(localized: "Remove a part and keep your account")
        case .deletion: String(localized: "Ask us to erase your account")
        }
    }

    var explanation: String {
        switch self {
        case .access: String(localized: "You can download your own records in Data & storage at any time. Send this for anything else we hold about you, or to ask how we use it.")
        case .rectification: String(localized: "You can change your invoices, clients and business details yourself. For anything else, send this and we will email you to ask what is wrong.")
        case .erasure: String(localized: "Send this to have a part of your data removed, or to stop us using it. We will email you to ask which part. Some records must stay, such as issued invoices.")
        case .deletion: String(localized: "A person checks your request first, so nothing is deleted yet. You can cancel until they start.")
        }
    }
}

extension AccountService {
    /// Every request of this person, the open ones too. The service sends at most 50.
    func privacyRequests(_ grant: Grant) async throws -> [PrivacyRequest] {
        try await database(.post, "/rest/v1/rpc/read_privacy_requests", grant: grant, body: [String: String]())
    }

    /// Everything saved to the account, as the service wrote it.
    func personalRecords(_ grant: Grant) async throws -> Data {
        do {
            let reply = try await send(grant) {
                try databaseRequest(.post, "/rest/v1/rpc/export_personal_records", token: $0.access_token, body: Self.json([String: String]()))
            }
            return try PersonalRecords.file(reply.data)
        } catch let error as APIError where error.status == 413 {
            guard try await capabilities(grant).draftPrivacy else { throw error }
            return try await recordsInParts(grant)
        }
    }
}

enum PersonalRecords {
    static let name = "vayad-personal-records"

    /// The answer as a file that a person can read, or an error when it isn't a complete copy.
    static func file(_ data: Data) throws -> Data {
        guard let record = try JSONSerialization.jsonObject(with: data) as? [String: Any], record["version"] as? Int == 1,
              record["exported_at"] is String,
              ["drafts", "clients", "recurring_drafts", "recurring_runs", "privacy_requests"].allSatisfy({ record[$0] is [Any] }) else { throw APIError.decoding }
        return try JSONSerialization.data(withJSONObject: record, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])
    }

    static func problem(_ error: any Error) -> String {
        switch (error as? APIError)?.status {
        case 413: String(localized: "Your records are too large to download here. Email dpo@nasrinai.com and we will send you a copy.")
        case 401, 403: String(localized: "Sign in again, then try once more.")
        default: String(localized: "Your records couldn’t be prepared. Check your connection and try again.")
        }
    }
}

/// The requests on screen. They always come from the service, also after a change that was just made here.
@MainActor @Observable
final class PrivacyDesk {
    enum Phase: Equatable { case loading, failed, ready }
    struct Said: Equatable {
        let words: String
        var isProblem = false
    }

    private(set) var phase = Phase.loading
    /// New requests can be sent in the app.
    private(set) var isTaking = false
    private(set) var requests: [PrivacyRequest] = []
    private(set) var isBusy = false
    private(set) var said: Said?

    func open(_ kind: PrivacyKind) -> PrivacyRequest? { requests.first { $0.kind == kind && $0.isOpen } }
    var earlier: [PrivacyRequest] { requests.filter { !$0.isOpen } }

    func load(_ service: AccountService, _ grant: AccountService.Grant) async {
        if phase == .failed { phase = .loading }
        do {
            async let taking = service.privacyAvailable(grant: grant)
            async let listed = service.privacyRequests(grant)
            let (open, rows) = try await (taking, listed)
            guard !Task.isCancelled else { return }
            isTaking = open
            requests = rows
            phase = .ready
        } catch {
            if !Task.isCancelled { phase = .failed }
        }
    }

    func send(_ kind: PrivacyKind, _ service: AccountService, _ grant: AccountService.Grant) async {
        guard kind != .deletion, isTaking, open(kind) == nil else { return }
        await change(service, grant) {
            _ = try await service.privacyRecords(.submit(kind), grant: grant)
            return Said(words: String(localized: "We have your request."))
        } refused: { error in
            switch error.status {
            case 409: Said(words: String(localized: "You already have an open request of this kind."), isProblem: true)
            case 401, 403: Said(words: String(localized: "Your request wasn’t sent. Sign in again, then try once more."), isProblem: true)
            default: nil
            }
        }
    }

    func cancel(_ request: PrivacyRequest, _ service: AccountService, _ grant: AccountService.Grant) async {
        guard request.kind != .deletion, request.canBeCancelled else { return }
        await change(service, grant) {
            _ = try await service.privacyRecords(.cancel(request.id), grant: grant)
            return Said(words: String(localized: "Your request is canceled."))
        } refused: { error in
            // The service changed nothing, because the request is no longer waiting.
            error == .decoding ? Said(words: String(localized: "It can’t be canceled any more. A person has started on it."), isProblem: true) : nil
        }
    }

    private func change(_ service: AccountService, _ grant: AccountService.Grant, _ act: () async throws -> Said, refused: (APIError) -> Said?) async {
        guard !isBusy else { return }
        isBusy = true
        said = nil
        defer { isBusy = false }
        let answer: Said
        do { answer = try await act() } catch {
            answer = (error as? APIError).flatMap(refused)
                ?? Said(words: String(localized: "We couldn’t reach Vayad. Check the status here before you try again."), isProblem: true)
        }
        await load(service, grant)
        said = answer
    }
}
