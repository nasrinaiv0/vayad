import Foundation
import Observation

/// The person's reminder plans. The service answers every change with all of them, so nothing is worked out here.
@MainActor @Observable
final class MessageDesk {
    enum Shape: Equatable, Sendable { case loading, failed(String), ready }
    enum Change: String, Sendable { case pause, `continue`, remove }
    private(set) var shape = Shape.loading
    private(set) var plans: [MessagePlan] = []
    private(set) var sender = MessageSender()
    private(set) var isBusy = false
    /// Counts the changes that worked, so a list that was asked for before one of them is not shown after it.
    @ObservationIgnored private var changes = 0

    /// The messages to send now.
    var ready: [MessagePlan] { MessagePlan.ready(among: plans) }
    /// Plans that still have something to send, or that wait for the person.
    var open: [MessagePlan] { plans.filter { $0.state != .finished } }

    /// The reminders of an invoice. They follow its first save. The invoice that was just sent knows only its newest
    /// one, so there its number and its client tell.
    func plan(for invoice: ClientProfile.Estimate, of client: UUID) -> MessagePlan? {
        if let root = invoice.root_id { return open.first { $0.estimate_id == root } }
        let number = invoice.number ?? ""
        return open.first { $0.estimate_id == invoice.id || (!number.isEmpty && $0.number == number && $0.client?.id == client) }
    }
    /// The reminders of an invoice that was saved again since. They know its first save, so its number and due date tell too.
    func plan(forSaved id: UUID, number: String, due: String) -> MessagePlan? {
        plans.first { [.running, .paused].contains($0.state) && ($0.estimate_id == id || (!number.isEmpty && $0.number == number && $0.due_date == due)) }
    }
    func plan(_ id: UUID) -> MessagePlan? { plans.first { $0.id == id } }

    func load(_ service: AccountService, _ grant: AccountService.Grant) async {
        if case .failed = shape { shape = .loading }
        let known = changes
        // The name and the payment details are part of every message, so a list without them would show a wrong one.
        async let list = service.messagePlans(grant)
        async let profile = service.businessProfile(grant)
        do {
            let (found, business) = try await (list, profile)
            guard !Task.isCancelled else { return }
            if known == changes { plans = found }
            sender = MessageSender(name: business?.name ?? "", payments: business?.paymentMethods ?? [])
            shape = .ready
        } catch {
            if !Task.isCancelled, shape == .loading { shape = .failed(error.localizedDescription) }
        }
    }

    /// The answer for one of several invoices, so the caller can say which one failed and why.
    func begin(_ plan: NewMessagePlan, _ service: AccountService, _ grant: AccountService.Grant) async throws {
        plans = try await service.startPlan(plan, grant: grant)
        changes += 1
    }

    /// A second look just before a message goes out. Nil when the service can't be asked.
    func check(_ plan: MessagePlan, _ service: AccountService, _ grant: AccountService.Grant) async -> ReadyCheck? {
        guard !isBusy else { return nil }
        isBusy = true
        defer { isBusy = false }
        guard let now = try? await service.messagePlans(grant) else { return nil }
        plans = now
        changes += 1
        return ReadyCheck(plan, among: now)
    }

    // MARK: Changes. Nil when it worked, otherwise the sentence to show.

    func start(_ plan: NewMessagePlan, _ service: AccountService, _ grant: AccountService.Grant) async -> String? {
        await ask { try await service.startPlan(plan, grant: grant) }
    }

    func settle(_ step: MessagePlan.Step, of plan: MessagePlan, in app: MessagePlan.App, sent: Bool,
                _ service: AccountService, _ grant: AccountService.Grant) async -> String? {
        await ask { try await service.settle(step, of: plan.id, in: app, sent: sent, grant: grant) }
    }

    func change(_ plan: MessagePlan, _ change: Change, _ service: AccountService, _ grant: AccountService.Grant) async -> String? {
        await ask { try await service.changePlan(plan.id, change.rawValue, grant: grant) }
    }

    /// Reminders that were just removed start again on the same days. Paused ones stay paused.
    func bringBack(_ plan: MessagePlan, _ service: AccountService, _ grant: AccountService.Grant) async -> String? {
        let new = plan.again()
        if let problem = await start(new, service, grant) { return problem }
        guard plan.state == .paused, let started = self.plan(new.id) else { return nil }
        return await change(started, .pause, service, grant)
    }

    private func ask(_ work: () async throws -> [MessagePlan]) async -> String? {
        // A second tap while the first one is on its way.
        guard !isBusy else { return String(localized: "Vayad is still saving your last change.") }
        isBusy = true
        defer { isBusy = false }
        do {
            plans = try await work()
            changes += 1
            return nil
        } catch { return error.localizedDescription }
    }
}
