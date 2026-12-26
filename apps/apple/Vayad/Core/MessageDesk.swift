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

    var ready: [MessagePlan] { plans.filter { $0.readyStep != nil } }
    /// Plans that still have something to send, or that wait for the person.
    var open: [MessagePlan] { plans.filter { $0.state != .finished } }

    /// The plan of an estimate on a client's page. A plan keeps the number of the first copy of its estimate and the
    /// page shows the newest one, so an estimate that was changed later is known by its facts.
    func plan(for estimate: ClientProfile.Estimate, of client: UUID) -> MessagePlan? {
        open.first { $0.estimate_id == estimate.id } ?? open.first {
            $0.client?.id == client && $0.number == estimate.number && $0.due_date == estimate.due_date
                && $0.currency == estimate.currency && $0.balance == estimate.balance
        }
    }
    /// The list of invoices knows the first copy too.
    func plan(for invoice: ListedInvoice, of client: UUID) -> MessagePlan? {
        open.first { $0.estimate_id == invoice.root_id } ?? plan(for: invoice.estimate, of: client)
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
