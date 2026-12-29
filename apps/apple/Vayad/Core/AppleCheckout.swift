import Foundation
import Observation

enum AppleTerm: String, Codable, Sendable { case monthly, annual }

struct ApplePlans: Equatable, Sendable {
    let account: UUID
    let group, monthly, annual: String

    func term(for product: String) -> AppleTerm? {
        if product == monthly { return .monthly }
        if product == annual { return .annual }
        return nil
    }
}

struct AppleOffer: Equatable, Sendable {
    let term: AppleTerm
    let product, price: String
}

struct AppleOrder {
    let account: UUID?
    let product, original, transaction: String
    let sandbox: Bool
    let finish: @MainActor () async -> Void
}

enum AppleOrderResult { case purchased(AppleOrder), pending, cancelled }

struct AppleTestReceipt: Decodable {
    let mode: String
    let plan: AppleTerm
    let state: String
    let active: Bool
}

/// One client per verified login. The native store owns the sheet. Only the server confirms an order.
@MainActor protocol AppleCheckoutClient: AnyObject {
    var valid: Bool { get }
    func catalog() async throws -> ApplePlans?
    func offers(_ plans: ApplePlans) async throws -> [AppleOffer]
    func buy(_ offer: AppleOffer, account: UUID) async throws -> AppleOrderResult
    func purchases(sync: Bool) async throws -> [AppleOrder]
    func verify(_ order: AppleOrder) async throws -> AppleTestReceipt
}

@Observable @MainActor final class AppleCheckout {
    enum Status: Equatable {
        case hidden, loading, ready, changed, unavailable, purchasing, restoring, pending
        case cancelled, verified(AppleTerm), inactive, empty, retry, wrongAccount
    }
    private(set) var status: Status = .hidden
    private(set) var offers: [AppleOffer] = []
    private var plans: ApplePlans?
    @ObservationIgnored private var client: (any AppleCheckoutClient)?
    @ObservationIgnored private var checking = Set<String>()
    @ObservationIgnored private var completed = Set<String>()

    var busy: Bool { status == .purchasing || status == .restoring || status == .loading }
    var canBuy: Bool {
        guard !busy, !offers.isEmpty else { return false }
        switch status {
        case .verified, .pending, .retry, .wrongAccount, .hidden, .unavailable: return false
        default: return true
        }
    }

    func reset() {
        status = .hidden
        offers = []
        plans = nil
        client = nil
        checking.removeAll()
        completed.removeAll()
    }

    private func current(_ shop: any AppleCheckoutClient) -> Bool {
        client === shop && shop.valid && !Task.isCancelled
    }

    func load(_ shop: any AppleCheckoutClient) async {
        reset()
        client = shop
        do {
            guard let catalog = try await shop.catalog(), current(shop) else { return }
            plans = catalog
            status = .loading
            let choices = try await shop.offers(catalog)
            guard current(shop) else { return }
            offers = choices
        } catch {
            guard current(shop), plans != nil else { return }
        }
        await recover(shop, sync: false)
        if current(shop), status == .loading { status = offers.isEmpty ? .unavailable : .ready }
    }

    func buy(_ term: AppleTerm) async {
        guard canBuy, let shop = client, current(shop), let plans,
              let selected = offers.first(where: { $0.term == term }) else { return }
        status = .purchasing
        do {
            // Check the switch, account and displayed price again just before opening the sheet.
            let latest = try await shop.catalog()
            guard current(shop) else { return }
            guard latest == plans else { reset(); return }
            let choices = try await shop.offers(plans)
            guard current(shop) else { return }
            offers = choices
            guard choices.contains(selected) else {
                status = choices.isEmpty ? .unavailable : .changed
                return
            }
            let result = try await shop.buy(selected, account: plans.account)
            guard current(shop) else { return }
            switch result {
            case .cancelled: status = .cancelled
            case .pending: status = .pending
            case .purchased(let order): await updated(order, from: shop)
            }
        } catch {
            if current(shop) { status = .retry }
        }
    }

    func restore() async {
        guard !busy, let shop = client, current(shop), let plans else { return }
        let pending = status == .pending
        status = .restoring
        do {
            let latest = try await shop.catalog()
            guard current(shop) else { return }
            guard latest == plans else { reset(); return }
            await recover(shop, sync: true)
            if pending, current(shop), status == .empty { status = .pending }
        } catch {
            if current(shop) { status = .retry }
        }
    }

    private func recover(_ shop: any AppleCheckoutClient, sync: Bool) async {
        do {
            let orders = try await shop.purchases(sync: sync)
            guard current(shop) else { return }
            if orders.isEmpty && sync { status = .empty }
            for order in orders where current(shop) { await updated(order, from: shop) }
        } catch {
            if current(shop) { status = .retry }
        }
    }

    func updated(_ order: AppleOrder, from shop: any AppleCheckoutClient) async {
        guard current(shop), let plans else { return }
        guard order.sandbox, let term = plans.term(for: order.product) else {
            if busy { status = .retry }
            return
        }
        guard order.account == plans.account else { status = .wrongAccount; return }
        guard checking.insert(order.transaction).inserted else { return }
        defer { if client === shop { checking.remove(order.transaction) } }
        do {
            let receipt = try await shop.verify(order)
            guard current(shop) else { return }
            guard receipt.mode == "test", receipt.plan == term else { status = .retry; return }
            if completed.insert(order.transaction).inserted { await order.finish() }
            guard current(shop) else { return }
            status = receipt.active ? .verified(term) : .inactive
        } catch {
            // Leave it unfinished. StoreKit replays it after a restart or a restore.
            if current(shop) { status = .retry }
        }
    }
}
