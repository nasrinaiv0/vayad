import Foundation
import Observation

/// The schedules that repeat a saved draft, and the drafts that can still get one.
@MainActor @Observable
final class RecurringDesk {
    enum Shape: Equatable, Sendable { case loading, failed, ready }
    enum Drafts: Equatable, Sendable { case loading, failed, ready }
    private(set) var shape = Shape.loading
    private(set) var rules: [RecurringRule] = []
    /// Whose draft each schedule copies.
    private(set) var sources: [UUID: RecentDraft.Summary] = [:]
    /// The service's job that makes the copies ran lately.
    private(set) var runnerWorks = false
    /// New schedules need whole saved drafts. Without them, the old ones can still be paused or cancelled.
    private(set) var takesNew = false
    private(set) var drafts = Drafts.loading
    private(set) var hasOlder = false
    private(set) var isBusy = false
    private var rows: [RecentDraft] = []
    private var page = 0
    private static let mostPages = 10

    /// Whole drafts without a schedule.
    var free: [RecentDraft] {
        let used = Set(rules.map(\.source_draft_id))
        return rows.filter { $0.summary != nil && !used.contains($0.id) }
    }

    /// `source` is the invoice that the person came from. Older pages are read until it is there.
    func load(_ service: AccountService, _ grant: AccountService.Grant, for source: UUID? = nil) async {
        if shape == .failed { shape = .loading }
        await refresh(service, grant)
        guard shape == .ready, takesNew, drafts != .ready else { return }
        await older(service, grant)
        guard let source, !rules.contains(where: { $0.source_draft_id == source }) else { return }
        while hasOlder, page < Self.mostPages, !rows.contains(where: { $0.id == source }), !Task.isCancelled {
            let last = page
            await older(service, grant)
            if page == last { return }
        }
    }

    /// The schedules as they are now. Rows that are already there stay when the service can't be asked.
    private func refresh(_ service: AccountService, _ grant: AccountService.Grant) async {
        do {
            async let list = service.recurringRules(grant)
            async let works = service.recurringRunnerWorks(grant)
            async let can = service.capabilities(grant)
            let (found, running, now) = try await (list, works, can)
            // A name is a help, not a reason to hide the schedules.
            let names = (try? await service.summaries(of: found.map(\.source_draft_id), grant: grant)) ?? sources
            guard !Task.isCancelled else { return }
            (rules, runnerWorks, takesNew, sources, shape) = (found, running, now.completeDrafts, names, .ready)
        } catch {
            if !Task.isCancelled, shape == .loading { shape = .failed }
        }
    }

    /// The next page of saved drafts, or the first one.
    func older(_ service: AccountService, _ grant: AccountService.Grant) async {
        if drafts == .failed { drafts = .loading }
        let next = drafts == .ready ? page + 1 : 0
        do {
            let found = try await service.recurringSources(page: next, grant: grant)
            guard !Task.isCancelled else { return }
            let known = Set(rows.map(\.id))
            rows += found.drafts.filter { !known.contains($0.id) }
            (page, hasOlder, drafts) = (next, found.hasMore, .ready)
        } catch {
            if !Task.isCancelled, drafts == .loading { drafts = .failed }
        }
    }

    // MARK: Changes. Nil when another change is still on its way.

    func save(_ rule: NewRecurringRule, _ service: AccountService, _ grant: AccountService.Grant) async -> RecurringAnswer? {
        await change(service, grant) {
            do {
                try await service.schedule(rule, grant: grant)
                return .saved
            } catch { return .problem(error) }
        }
    }

    func pauseOrResume(_ rule: RecurringRule, _ service: AccountService, _ grant: AccountService.Grant) async -> RecurringAnswer? {
        guard rule.enabled || takesNew else { return nil }
        return await change(service, grant) {
            do {
                try await service.setRecurring(rule, enabled: !rule.enabled, grant: grant)
                return rule.enabled ? .paused : .resumed
            } catch { return RecurringAnswer.problem(error) == .unknown ? .unknown : .changed }
        }
    }

    func cancel(_ rule: RecurringRule, _ service: AccountService, _ grant: AccountService.Grant) async -> RecurringAnswer? {
        await change(service, grant) {
            do {
                try await service.cancelRecurring(rule, grant: grant)
                return .cancelled
            } catch { return RecurringAnswer.problem(error) == .unknown ? .unknown : .changed }
        }
    }

    /// Reads the schedules again after every change, also after one that failed.
    private func change(_ service: AccountService, _ grant: AccountService.Grant,
                        _ work: () async -> RecurringAnswer) async -> RecurringAnswer? {
        guard !isBusy else { return nil }
        isBusy = true
        defer { isBusy = false }
        let answer = await work()
        await refresh(service, grant)
        return answer
    }
}

extension AccountService {
    private static let rules = "/rest/v1/recurring_draft_rules"

    func recurringRules(_ grant: Grant) async throws -> [RecurringRule] {
        let own = grant.user.id.uuidString.lowercased()
        return try await database(.get, Self.rules + "?select=id,source_draft_id,cadence,timezone,next_run_at,last_generated_at,enabled"
            + "&owner_id=eq.\(own)&order=created_at.desc&limit=100", grant: grant)
    }

    func recurringRunnerWorks(_ grant: Grant) async throws -> Bool {
        try await database(.post, "/rest/v1/rpc/recurring_drafts_worker_available", grant: grant, body: [String: String]())
    }

    /// The last 30 copies that schedules made, newest first.
    func recurringRuns(_ grant: Grant) async throws -> [RecurringRun] {
        let own = grant.user.id.uuidString.lowercased()
        return try await database(.get, "/rest/v1/recurring_draft_runs?select=draft_id,timezone,scheduled_at,generated_at"
            + "&owner_id=eq.\(own)&order=generated_at.desc,draft_id&limit=30", grant: grant)
    }

    /// Saved drafts that can be repeated: whole ones, and only the newest copy of each.
    func recurringSources(page: Int, grant: Grant) async throws -> (drafts: [RecentDraft], hasMore: Bool) {
        let found = try await savedDrafts(.active, page: page, grant: grant)
        let whole = found.drafts.filter { $0.complete && !$0.earlier }
        return (try await recent(whole, grant: grant), found.hasMore)
    }

    func schedule(_ rule: NewRecurringRule, grant: Grant) async throws {
        try await database(.post, Self.rules, grant: grant, body: rule)
    }

    func setRecurring(_ rule: RecurringRule, enabled: Bool, grant: Grant) async throws {
        try await changed(.patch, rule, grant: grant, body: ["enabled": enabled])
    }

    func cancelRecurring(_ rule: RecurringRule, grant: Grant) async throws {
        try await changed(.delete, rule, grant: grant, body: nil)
    }

    /// Changes the schedule only while it is as the person saw it.
    private func changed(_ method: HTTPMethod, _ rule: RecurringRule, grant: Grant, body: [String: Bool]?) async throws {
        let path = Self.rules + "?id=eq.\(rule.id.uuidString.lowercased())&enabled=eq.\(rule.enabled)&select=id"
        let rows: [[String: UUID]] = try await database(method, path, grant: grant, body: body, prefer: "return=representation")
        guard rows.count == 1 else { throw APIError.server(409) }
    }
}
