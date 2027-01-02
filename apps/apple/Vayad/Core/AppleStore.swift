#if os(iOS)
import Foundation
import StoreKit

/// One listener per login. Start listening before initial recovery so approval can arrive at any time.
@MainActor final class AppleStoreSession {
    let checkout = AppleCheckout()
    private var loading: Task<Void, Never>?
    private var observing: Task<Void, Never>?
    private var login: UUID?

    func start(_ account: NativeAccount, retry: Bool = false) {
        guard let current = account.grant?.login else { return }
        if login == current && (!retry || checkout.busy) { return }
        reset()
        login = current
        let shop = AppleStoreClient(account, login: current)
        let startup = Task { [checkout] in
            guard !Task.isCancelled, shop.valid else { return }
            await checkout.load(shop)
        }
        loading = startup
        observing = Task { [checkout] in
            for await result in StoreKit.Transaction.updates {
                guard case .verified(let transaction) = result else { continue }
                await startup.value
                guard !Task.isCancelled, shop.valid else { return }
                guard let order = shop.order(transaction) else { continue }
                await checkout.updated(order, from: shop)
            }
        }
    }

    func reset() {
        loading?.cancel()
        loading = nil
        observing?.cancel()
        observing = nil
        login = nil
        checkout.reset()
    }
}

@MainActor private final class AppleStoreClient: AppleCheckoutClient {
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
    var premium: Bool { account?.premium == true }

    func catalog() async throws -> ApplePlans? {
        guard let account, let grant = account.grant, grant.login == login else { return nil }
        let reply = try await account.service.appleCatalog(grant)
        guard valid, !Task.isCancelled, reply.track != nil,
              case .verified(let app) = try await AppTransaction.shared,
              app.bundleID == Self.bundle, valid, !Task.isCancelled else { return nil }
        let mode: AppleStoreMode?
        if app.environment == .sandbox { mode = .test }
        else if app.environment == .production { mode = .live }
        else { mode = nil }
        approved = reply.plans(for: mode)
        return approved
    }

    func offers(_ plans: ApplePlans) async throws -> [AppleOffer] {
        guard approved == plans, valid, plans.purchasable, !premium else { return [] }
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
            choices.append(AppleOffer(term: term, product: product.id, price: product.displayPrice,
                                      currency: product.priceFormatStyle.currencyCode))
        }
        return choices.sorted { $0.term == .annual && $1.term == .monthly }
    }

    func buy(_ offer: AppleOffer, account token: UUID) async throws -> AppleOrderResult {
        guard !Task.isCancelled, valid, !premium, account?.foreground == true,
              let approved, approved.purchasable, approved.account == token,
              approved.term(for: offer.product) == offer.term,
              let product = products[offer.product], product.displayPrice == offer.price,
              product.priceFormatStyle.currencyCode == offer.currency else { throw APIError.decoding }
        switch try await product.purchase(options: [.appAccountToken(token)]) {
        case .success(.verified(let transaction)):
            guard let order = order(transaction), order.product == offer.product else { throw APIError.decoding }
            return .purchased(order)
        case .pending: return .pending
        case .userCancelled: return .cancelled
        case .success(.unverified(_, _)): throw APIError.decoding
        @unknown default: throw APIError.decoding
        }
    }

    /// Called only with StoreKit-verified transactions. Xcode and unknown environments are never production.
    func order(_ transaction: StoreKit.Transaction) -> AppleOrder? {
        guard valid, let approved, transaction.appBundleID == Self.bundle,
              transaction.productType == .autoRenewable, transaction.ownershipType == .purchased,
              let group = transaction.subscriptionGroupID, group == approved.group,
              approved.term(for: transaction.productID) != nil else { return nil }
        let mode: AppleStoreMode
        if transaction.environment == .sandbox { mode = .test }
        else if transaction.environment == .production { mode = .live }
        else { return nil }
        guard mode == approved.mode else { return nil }
        return AppleOrder(account: transaction.appAccountToken, product: transaction.productID,
                          original: String(transaction.originalID), transaction: String(transaction.id),
                          group: group, mode: mode) {
            await transaction.finish()
        }
    }

    func purchases(sync: Bool) async throws -> [AppleOrder] {
        guard valid, let approved else { throw APIError.decoding }
        if sync {
            guard account?.foreground == true else { throw CancellationError() }
            try await AppStore.sync()
        }
        guard valid, !Task.isCancelled else { throw CancellationError() }
        var found = [UInt64: StoreKit.Transaction]()
        var failed = false
        for source in [StoreKit.Transaction.unfinished, StoreKit.Transaction.currentEntitlements] {
            for await result in source {
                guard valid, !Task.isCancelled else { throw CancellationError() }
                guard case .verified(let transaction) = result else { failed = true; continue }
                guard approved.term(for: transaction.productID) != nil else { continue }
                found[transaction.id] = transaction
            }
        }
        let purchases = found.values.sorted { $0.purchaseDate < $1.purchaseDate }.compactMap { order($0) }
        if purchases.isEmpty && (failed || !found.isEmpty) { throw APIError.decoding }
        return purchases
    }

    func verify(_ order: AppleOrder) async throws -> AppleReceipt {
        guard let account, let grant = account.grant, grant.login == login, let approved else { throw APIError.decoding }
        return try await account.service.verifyApple(order, plans: approved, grant: grant)
    }

    func refreshPlan() async throws -> Bool {
        guard let account, let paid = await account.refreshStorePlan(for: login) else { throw APIError.offline }
        return paid
    }
}
#endif
