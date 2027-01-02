import Foundation
import Observation

struct AppleOffer: Equatable, Sendable {
    let term: AppleTerm
    let product, price, currency: String
}

enum AppleOrderResult { case purchased(AppleOrder), pending, cancelled }

/// One client per verified login. StoreKit owns the payment sheet. Only the server confirms access.
@MainActor protocol AppleCheckoutClient: AnyObject {
    var valid: Bool { get }
    var premium: Bool { get }
    func catalog() async throws -> ApplePlans?
    func offers(_ plans: ApplePlans) async throws -> [AppleOffer]
    func buy(_ offer: AppleOffer, account: UUID) async throws -> AppleOrderResult
    func purchases(sync: Bool) async throws -> [AppleOrder]
    func verify(_ order: AppleOrder) async throws -> AppleReceipt
    func refreshPlan() async throws -> Bool
}

@Observable @MainActor final class AppleCheckout {
    enum Status: Equatable {
        case hidden, loading, ready, changed, unavailable, purchasing, restoring, pending
        case cancelled, verified(AppleTerm), inactive, empty, retry, wrongAccount
    }
    private(set) var selectionID = UUID()
    private(set) var status: Status = .hidden
    private(set) var offers: [AppleOffer] = []
    private(set) var busy = false
    private var plans: ApplePlans?
    private var pendingProduct: String?
    @ObservationIgnored private var client: (any AppleCheckoutClient)?
    @ObservationIgnored private var updates: [AppleOrder] = []
    @ObservationIgnored private var completed = Set<String>()

    var mode: AppleStoreMode? { plans?.mode }
    var restoreOnly: Bool { plans?.purchasable != true || client?.premium != false }
    var canBuy: Bool {
        guard !busy, !restoreOnly, client?.valid == true, pendingProduct == nil, !offers.isEmpty else { return false }
        switch status {
        case .ready, .changed, .cancelled, .inactive, .empty: return true
        default: return false
        }
    }

    func reset() {
        selectionID = UUID()
        status = .hidden
        offers = []
        plans = nil
        pendingProduct = nil
        busy = false
        client = nil
        updates.removeAll()
        completed.removeAll()
    }

    private func current(_ shop: any AppleCheckoutClient) -> Bool {
        client === shop && shop.valid && !Task.isCancelled
    }

    /// StoreKit can publish the result while the sheet is still open. Drain those changes last,
    /// including revocations for an already finished transaction, without carrying them to another login.
    private func perform(_ shop: any AppleCheckoutClient, _ action: () async throws -> Void) async {
        guard !busy, current(shop) else { return }
        busy = true
        defer { if client === shop { busy = false } }
        do { try await action() }
        catch { if current(shop) { status = .retry } }
        while current(shop), !updates.isEmpty {
            await verify(updates.removeFirst(), from: shop)
        }
    }

    func load(_ shop: any AppleCheckoutClient) async {
        reset()
        client = shop
        await perform(shop) {
            guard let catalog = try? await shop.catalog(), current(shop) else { return }
            plans = catalog
            status = .loading
            if !restoreOnly {
                let choices = try? await shop.offers(catalog)
                guard current(shop) else { return }
                offers = choices ?? []
            }
            try await recover(shop, sync: false)
            if current(shop), status == .loading {
                status = !restoreOnly && offers.isEmpty ? .unavailable : .ready
            }
        }
    }

    /// Sales may close without blocking a restore. A different account, product or environment
    /// invalidates everything on the sheet, including the earlier consent.
    private func recheck(_ shop: any AppleCheckoutClient) async throws -> ApplePlans? {
        let latest = try await shop.catalog()
        guard current(shop) else { return nil }
        guard let latest, let plans, latest.account == plans.account, latest.mode == plans.mode,
              latest.group == plans.group, latest.monthly == plans.monthly, latest.annual == plans.annual else {
            reset()
            return nil
        }
        self.plans = latest
        if restoreOnly { offers = [] }
        return latest
    }

    func buy(_ selected: AppleOffer, selectionID: UUID) async {
        guard selectionID == self.selectionID, canBuy, let shop = client, offers.contains(selected) else { return }
        await perform(shop) {
            status = .purchasing
            guard let plans = try await recheck(shop) else { return }
            guard !restoreOnly else { status = .ready; return }
            let choices = try await shop.offers(plans)
            guard current(shop) else { return }
            guard !restoreOnly else { offers = []; status = .ready; return }
            offers = choices
            guard choices.contains(selected) else {
                status = choices.isEmpty ? .unavailable : .changed
                return
            }
            let result = try await shop.buy(selected, account: plans.account)
            guard current(shop) else { return }
            switch result {
            case .cancelled: status = .cancelled
            case .pending:
                pendingProduct = selected.product
                status = .pending
            case .purchased(let order): await verify(order, from: shop)
            }
        }
    }

    func restore(selectionID: UUID) async {
        guard selectionID == self.selectionID, let shop = client, plans != nil else { return }
        await perform(shop) {
            status = .restoring
            guard try await recheck(shop) != nil else { return }
            try await recover(shop, sync: true)
        }
    }

    private func recover(_ shop: any AppleCheckoutClient, sync: Bool) async throws {
        let orders = try await shop.purchases(sync: sync)
        guard current(shop) else { return }
        if orders.isEmpty && sync { status = pendingProduct == nil ? .empty : .pending }
        for order in orders where current(shop) { await verify(order, from: shop) }
    }

    func updated(_ order: AppleOrder, from shop: any AppleCheckoutClient) async {
        guard current(shop), plans != nil else { return }
        if busy { updates.append(order); return }
        await perform(shop) { await verify(order, from: shop) }
    }

    /// Expiry on another device can leave a restore-only catalog open. Do not
    /// disturb pending orders, a failed verification or an outstanding purchase.
    func refreshAvailablePlans() async {
        guard let shop = client, mode == .live, !shop.premium,
              pendingProduct == nil, offers.isEmpty else { return }
        switch status {
        case .ready, .empty, .verified, .inactive, .unavailable:
            await perform(shop) {
                if status != .inactive { status = .ready }
                await refreshPrices(shop)
            }
        default: break
        }
    }

    /// A catalog loaded while Premium was active can be restore-only. Ask for current
    /// prices after an expired receipt without another StoreKit sync or verification.
    private func refreshPrices(_ shop: any AppleCheckoutClient) async {
        offers = []
        do {
            guard let latest = try await recheck(shop), !restoreOnly else { return }
            let prices = try await shop.offers(latest)
            guard current(shop), !restoreOnly else { return }
            offers = prices
            if prices.isEmpty { status = .unavailable }
        } catch {
            if current(shop) { status = .unavailable }
        }
    }

    private func verify(_ order: AppleOrder, from shop: any AppleCheckoutClient) async {
        guard current(shop), let plans else { return }
        guard order.account == plans.account else { status = .wrongAccount; return }
        guard plans.lookup(order) != nil, let term = plans.term(for: order.product) else { status = .retry; return }
        do {
            let receipt = try await shop.verify(order)
            guard current(shop) else { return }
            guard receipt.mode == plans.mode, receipt.plan == term, receipt.consistent else { status = .retry; return }
            if plans.mode == .live {
                let paid = try await shop.refreshPlan()
                guard current(shop) else { return }
                // An inactive Apple subscription can coexist with a separate grant.
                guard !receipt.active || paid else { status = .retry; return }
                if paid { offers = [] }
            }
            if completed.insert(order.transaction).inserted { await order.finish() }
            guard current(shop) else { return }
            if pendingProduct == order.product { pendingProduct = nil }
            status = receipt.active ? .verified(term) : .inactive
            if !receipt.active, plans.mode == .live, !shop.premium {
                await refreshPrices(shop)
            }
        } catch {
            // Leave it unfinished. StoreKit replays it after a restart or a restore.
            if current(shop) { status = .retry }
        }
    }
}
