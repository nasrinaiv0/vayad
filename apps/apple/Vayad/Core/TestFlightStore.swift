#if os(iOS)
import Foundation
import StoreKit

/// There is one StoreKit listener across scenes, bound to one authenticated login.
@MainActor final class TestFlightSession {
    let checkout = AppleCheckout()
    private var observing: Task<Void, Never>?
    private var login: UUID?

    func start(_ account: NativeAccount, retry: Bool = false) {
        guard let current = account.grant?.login else { return }
        if login == current && (!retry || checkout.busy) { return }
        reset()
        login = current
        let shop = TestFlightStore(account, login: current)
        observing = Task { [checkout] in
            guard !Task.isCancelled, shop.valid else { return }
            await checkout.load(shop)
            guard !Task.isCancelled, shop.valid, checkout.status != .hidden else { return }
            for await result in StoreKit.Transaction.updates {
                guard !Task.isCancelled, shop.valid else { return }
                guard case .verified(let transaction) = result else { continue }
                await checkout.updated(shop.order(transaction), from: shop)
            }
        }
    }

    func reset() {
        observing?.cancel()
        observing = nil
        login = nil
        checkout.reset()
    }
}

@MainActor private final class TestFlightStore: AppleCheckoutClient {
    private weak var account: NativeAccount?
    private let login: UUID
    private var products = [String: Product]()
    private var approved: ApplePlans?
    private static let bundle = "com.nasrinai.vayad"

    init(_ account: NativeAccount, login: UUID) {
        self.account = account
        self.login = login
    }

    var valid: Bool { account?.grant?.login == login }

    private struct Catalog: Decodable {
        let mode: String
        let account: UUID?
        let store, monthly, annual, group: String?
    }

    func catalog() async throws -> ApplePlans? {
        guard let account, let grant = account.grant, grant.login == login else { return nil }
        let reply: Catalog = try await account.service.vayad(.post, "/api/v1/store/catalog", grant: grant,
                                                              body: ["store": "apple"])
        guard valid, !Task.isCancelled, reply.mode == "test", reply.store == "apple",
              let owner = reply.account, let group = reply.group, !group.isEmpty,
              let monthly = reply.monthly, let annual = reply.annual,
              !monthly.isEmpty, !annual.isEmpty, monthly != annual else { return nil }

        // A server flag alone cannot enable a sale in an App Store installation.
        guard case .verified(let app) = try await AppTransaction.shared, app.environment == .sandbox,
              app.bundleID == Self.bundle, valid, !Task.isCancelled else { return nil }
        let plans = ApplePlans(account: owner, group: group, monthly: monthly, annual: annual)
        approved = plans
        return plans
    }

    func offers(_ plans: ApplePlans) async throws -> [AppleOffer] {
        guard approved == plans, valid else { return [] }
        let found = try await Product.products(for: [plans.monthly, plans.annual])
        guard valid, !Task.isCancelled else { return [] }
        products.removeAll()
        var choices = [AppleOffer]()
        for product in found {
            guard let term = plans.term(for: product.id), product.type == .autoRenewable,
                  let subscription = product.subscription, subscription.subscriptionGroupID == plans.group,
                  subscription.introductoryOffer == nil, product.price > 0, !product.displayPrice.isEmpty,
                  subscription.subscriptionPeriod.value == 1,
                  subscription.subscriptionPeriod.unit == (term == .annual ? .year : .month) else { continue }
            products[product.id] = product
            choices.append(AppleOffer(term: term, product: product.id, price: product.displayPrice))
        }
        return choices.sorted { $0.term == .annual && $1.term == .monthly }
    }

    func buy(_ offer: AppleOffer, account token: UUID) async throws -> AppleOrderResult {
        guard !Task.isCancelled, valid, approved?.account == token,
              approved?.term(for: offer.product) == offer.term,
              let product = products[offer.product], product.displayPrice == offer.price else {
            throw APIError.decoding
        }
        switch try await product.purchase(options: [.appAccountToken(token)]) {
        case .success(.verified(let transaction)): return .purchased(order(transaction))
        case .pending: return .pending
        case .userCancelled: return .cancelled
        case .success(.unverified(_, _)): throw APIError.decoding
        @unknown default: throw APIError.decoding
        }
    }

    func order(_ transaction: StoreKit.Transaction) -> AppleOrder {
        AppleOrder(account: transaction.appAccountToken, product: transaction.productID,
                   original: String(transaction.originalID), transaction: String(transaction.id),
                   sandbox: transaction.environment == .sandbox && transaction.appBundleID == Self.bundle) {
            await transaction.finish()
        }
    }

    func purchases(sync: Bool) async throws -> [AppleOrder] {
        guard valid, let approved else { throw APIError.decoding }
        if sync { try await AppStore.sync() }
        var found = [UInt64: StoreKit.Transaction]()
        for await result in StoreKit.Transaction.unfinished {
            guard valid, !Task.isCancelled else { throw CancellationError() }
            guard case .verified(let transaction) = result, approved.term(for: transaction.productID) != nil else { continue }
            found[transaction.id] = transaction
        }
        for await result in StoreKit.Transaction.currentEntitlements {
            guard valid, !Task.isCancelled else { throw CancellationError() }
            guard case .verified(let transaction) = result, approved.term(for: transaction.productID) != nil else { continue }
            found[transaction.id] = transaction
        }
        return found.values.sorted { $0.purchaseDate < $1.purchaseDate }.map { order($0) }
    }

    func verify(_ order: AppleOrder) async throws -> AppleTestReceipt {
        guard let account, let grant = account.grant, grant.login == login, order.sandbox,
              let approved, approved.account == order.account, approved.term(for: order.product) != nil
        else { throw APIError.decoding }
        return try await account.service.vayad(.post, "/api/v1/store/verify", grant: grant, body: [
            "store": "apple", "original_id": order.original, "transaction_id": order.transaction
        ], wait: 30)
    }
}
#endif
