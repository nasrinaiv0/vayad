import Foundation
import Observation

/// What the saved drafts of one period add up to. The service adds them up. Nothing here was issued or paid.
struct DraftTotals: Decodable, Equatable, Sendable {
    enum Period: String, CaseIterable, Identifiable, Sendable {
        case week = "7d", month = "30d", quarter = "90d"
        var id: Self { self }
    }
    struct Amount: Decodable, Equatable, Sendable {
        let currency: String
        /// Drafts with a client, dates and a total.
        let complete_count: Int
        /// Very old drafts that hold prices only. They are not in the total.
        let legacy_count: Int
        let provisional_total: String?
    }
    let currencies: [Amount]
    let personal_client_count: Int

    /// The service's answer, or nil when it can't be right. A wrong total is worse than none.
    static func read(_ data: Data) -> DraftTotals? {
        guard let totals = try? JSONDecoder().decode(DraftTotals.self, from: data),
              (0...10_000).contains(totals.personal_client_count),
              Set(totals.currencies.map(\.currency)).count == totals.currencies.count,
              totals.currencies.allSatisfy(\.addsUp) else { return nil }
        return totals
    }
}

private extension DraftTotals.Amount {
    var addsUp: Bool {
        guard let digits = Money.minorDigits[currency], complete_count >= 0, legacy_count >= 0,
              complete_count + legacy_count > 0 else { return false }
        guard complete_count > 0 else { return provisional_total == nil }
        guard let total = provisional_total, !total.hasPrefix("-"), Money.decimal(string: total, digits: digits) != nil else { return false }
        let parts = total.split(separator: ".")
        return (parts.count == 2 ? parts[1].count : 0) == digits
    }
}

/// One of the last saved drafts, with the words that tell it apart in a list.
struct RecentDraft: Identifiable, Equatable, Sendable {
    let id: UUID
    let currency: String
    let savedAt: String
    let items: Int
    /// Nil for a very old draft that holds prices only.
    var summary: Summary?

    struct Summary: Equatable, Sendable {
        let client, number, total: String
    }
}

/// Home's own figures. What is owed and what needs a look come from `NativeAccount`, as in the bell.
@MainActor @Observable
final class HomeFigures {
    enum Problem: Equatable, Sendable { case signIn, tooMany, unavailable }
    enum Totals: Equatable, Sendable {
        case loading, ready(DraftTotals), failed(Problem)
    }
    enum Drafts: Equatable, Sendable {
        case loading, ready([RecentDraft]), failed
    }
    /// The cards appear together, so nothing moves while a slower answer arrives.
    enum Shape: Equatable, Sendable { case waiting, start, work }

    static let recentCount = 4
    private(set) var totals = Totals.loading
    private(set) var drafts = Drafts.loading
    /// True once the service said that there is no business profile yet.
    private(set) var needsSetup = false
    private(set) var shape = Shape.waiting
    /// Totals of the last period never stand under the name of the new one.
    var period = DraftTotals.Period.month { didSet { if oldValue != period { totals = .loading } } }
    @ObservationIgnored private var asked = UUID()

    /// Everything on Home. The first answer decides whether the page starts someone off or shows their work.
    func load(_ service: AccountService, _ grant: AccountService.Grant) async {
        async let missing = missesProfile(service, grant)
        async let drafts: Void = loadDrafts(service, grant)
        async let totals: Void = loadTotals(service, grant)
        let answer = await missing
        _ = await (drafts, totals)
        guard !Task.isCancelled else { return }
        needsSetup = answer
        shape = isNew ? .start : .work
    }

    func loadTotals(_ service: AccountService, _ grant: AccountService.Grant) async {
        let request = UUID(), wanted = period
        asked = request
        if case .failed = totals { totals = .loading }
        let answer: Totals
        do {
            let data = try await service.bytes("/api/v1/personal/summary?period=" + wanted.rawValue, grant: grant)
            answer = DraftTotals.read(data).map(Totals.ready) ?? .failed(.unavailable)
        } catch {
            answer = .failed(Self.problem(error))
        }
        guard !Task.isCancelled, asked == request else { return }
        totals = answer
    }

    /// An older list is still true enough to show. Only a first try that fails is an error.
    func loadDrafts(_ service: AccountService, _ grant: AccountService.Grant) async {
        if case .failed = drafts { drafts = .loading }
        let answer = try? await service.recentDrafts(Self.recentCount, grant: grant)
        guard !Task.isCancelled else { return }
        if let answer { drafts = .ready(answer) }
        if case .loading = drafts { drafts = .failed }
    }

    /// True only when the service said so. When it can't be asked, nobody is told to set up what they may have.
    private func missesProfile(_ service: AccountService, _ grant: AccountService.Grant) async -> Bool {
        do { return try await service.businessProfile(grant) == nil } catch { return false }
    }

    private var isNew: Bool {
        guard case .ready(let rows) = drafts, case .ready(let report) = totals else { return false }
        return rows.isEmpty && report.currencies.isEmpty
    }

    private static func problem(_ error: any Error) -> Problem {
        switch (error as? APIError)?.status {
        case 401, 403: .signIn
        case 422: .tooMany
        default: .unavailable
        }
    }
}

extension AccountService {
    /// An answer's bytes, for a type that checks them itself.
    func bytes(_ path: String, grant: Grant) async throws -> Data {
        let reply = try await send(grant) { try Self.vayadRequest(.get, path, token: $0.access_token) }
        guard reply.type == "application/json" else { throw APIError.decoding }
        return reply.data
    }

    /// The newest copies of the last saved drafts. An earlier revision of a draft is left out.
    func recentDrafts(_ count: Int, grant: Grant) async throws -> [RecentDraft] {
        try await recent(savedDrafts(.active, grant: grant).drafts.filter { !$0.earlier }.prefix(count), grant: grant)
    }

    /// Saved drafts with the words that tell them apart.
    func recent(_ rows: some Collection<SavedDraft>, grant: Grant) async throws -> [RecentDraft] {
        let found = try await summaries(of: rows.filter(\.complete).map(\.id), grant: grant)
        return rows.map {
            RecentDraft(id: $0.id, currency: $0.currency, savedAt: $0.created_at, items: $0.items.count, summary: found[$0.id])
        }
    }

    /// Whose draft each one is, its number and its total. Only these three values: a whole draft can hold a picture.
    func summaries(of drafts: [UUID], grant: Grant) async throws -> [UUID: RecentDraft.Summary] {
        guard !drafts.isEmpty else { return [:] }
        let own = grant.user.id.uuidString.lowercased(), ids = drafts.map { $0.uuidString.lowercased() }.joined(separator: ",")
        let found: [DraftWords] = try await database(
            .get, "/rest/v1/invoice_draft_snapshots?select=draft_id,client:snapshot-%3Econtent-%3E%3Eclient_name,"
                + "number:snapshot-%3Econtent-%3E%3Edraft_number,total:snapshot-%3Etotals-%3E%3Etotal"
                + "&owner_id=eq.\(own)&draft_id=in.(\(ids))", grant: grant)
        var summaries: [UUID: RecentDraft.Summary] = [:]
        for words in found { summaries[words.draft_id] = words.summary }
        return summaries
    }
}

extension Dates {
    /// A moment from the service or the database. They write the parts of a second in different ways.
    static func moment(_ iso: String) -> Date? {
        try? Date(iso.replacing(#/\.\d+/#, with: ""), strategy: .iso8601)
    }
}

private struct DraftWords: Decodable {
    let draft_id: UUID
    let client, number, total: String?

    var summary: RecentDraft.Summary? {
        guard let total, Money.decimal(string: total, digits: 4) != nil, !total.hasPrefix("-") else { return nil }
        return .init(client: client?.trimmingCharacters(in: .whitespaces) ?? "",
                     number: number?.trimmingCharacters(in: .whitespaces) ?? "", total: total)
    }
}
