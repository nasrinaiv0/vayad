import Foundation
import XCTest
@testable import Vayad

@MainActor
final class TestShop: AppleCheckoutClient {
    let owner = UUID()
    var valid = true
    var mode: AppleStoreMode = .test
    var purchasable = true
    var premium = false
    var refreshed: Bool? = true
    var invalidateDuringRefresh = false
    var duringBuy: (() async -> Void)?
    var events: [String] = []
    var priceRequests = 0
    var approved = true
    var connected = true
    var price = "₱50.00"
    var currency = "PHP"
    var monthly: AppleOffer {
        AppleOffer(term: .monthly, product: "month", price: price, currency: currency)
    }
    var result = AppleOrderResult.pending
    var history: [AppleOrder] = []
    var syncs = 0
    var attempts = 0
    var lookups = 0
    var finished = 0
    var canVerify = true
    var invalidateDuringCheck = false
    var receipt = AppleReceipt(mode: .test, plan: .monthly, state: "ACTIVE", active: true)

    func catalog() async throws -> ApplePlans? {
        if !connected { throw URLError(.notConnectedToInternet) }
        return approved ? ApplePlans(account: owner, group: "42", monthly: "month", annual: "year", mode: mode, purchasable: purchasable) : nil
    }

    func offers(_ plans: ApplePlans) async throws -> [AppleOffer] {
        priceRequests += 1
        return [monthly, AppleOffer(term: .annual, product: plans.annual, price: "₱500.00", currency: currency)]
    }

    func order(_ buyer: UUID? = nil, product: String = "month", sandbox: Bool = true) -> AppleOrder {
        AppleOrder(account: buyer ?? owner, product: product, original: "1", transaction: "2",
                   group: "42", mode: sandbox ? .test : .live) { self.events.append("finish"); self.finished += 1 }
    }

    func buy(_ offer: AppleOffer, account: UUID) async throws -> AppleOrderResult {
        XCTAssertEqual(account, owner)
        XCTAssertEqual(offer.product, "month")
        attempts += 1
        await duringBuy?()
        return result
    }

    func purchases(sync: Bool) async throws -> [AppleOrder] {
        if sync { syncs += 1 }
        return history
    }

    func verify(_ order: AppleOrder) async throws -> AppleReceipt {
        XCTAssertEqual(order.original, "1")
        XCTAssertEqual(order.transaction, "2")
        lookups += 1
        events.append("verify")
        if !canVerify { throw URLError(.networkConnectionLost) }
        if invalidateDuringCheck { valid = false }
        return receipt
    }

    func refreshPlan() async throws -> Bool {
        events.append("refresh")
        guard let refreshed else { throw URLError(.notConnectedToInternet) }
        if invalidateDuringRefresh { valid = false }
        premium = refreshed
        return refreshed
    }

    func production() {
        mode = .live
        receipt = AppleReceipt(mode: .live, plan: .monthly, state: "ACTIVE", active: true)
    }
}

@MainActor final class AppleCheckoutTests: XCTestCase {
    func testHiddenWithoutApprovalAndBeforeLoadingTheNextLogin() async {
        let checkout = AppleCheckout(), client = TestShop()
        client.approved = false
        await checkout.load(client)
        XCTAssertEqual(checkout.status, .hidden)
        XCTAssertTrue(checkout.offers.isEmpty)
        await checkout.buy(client.monthly, selectionID: checkout.selectionID)
        XCTAssertEqual(client.attempts, 0)
        client.approved = true
        await checkout.load(client)
        XCTAssertEqual(checkout.offers.first?.price, "₱50.00")
        client.approved = false
        await checkout.buy(client.monthly, selectionID: checkout.selectionID)
        XCTAssertEqual(client.attempts, 0)
        XCTAssertEqual(checkout.status, .hidden)
    }

    func testCancelPendingAndChangedPriceNeverFinish() async {
        let checkout = AppleCheckout(), client = TestShop()
        await checkout.load(client)
        client.result = .cancelled
        await checkout.buy(client.monthly, selectionID: checkout.selectionID)
        XCTAssertEqual(checkout.status, .cancelled)
        let initial = client.monthly
        client.price = "₱60.00"
        await checkout.buy(initial, selectionID: checkout.selectionID)
        XCTAssertEqual(checkout.status, .changed)
        XCTAssertEqual(client.attempts, 1)
        client.result = .pending
        await checkout.buy(client.monthly, selectionID: checkout.selectionID)
        XCTAssertEqual(checkout.status, .pending)
        XCTAssertEqual(client.attempts, 2)
        await checkout.buy(client.monthly, selectionID: checkout.selectionID)
        XCTAssertEqual(client.attempts, 2)
        XCTAssertEqual(client.lookups, 0)
        XCTAssertEqual(client.finished, 0)
    }

    func testServerConfirmationBeforeFinishingAndRestoreAfterInterruption() async {
        let checkout = AppleCheckout(), client = TestShop()
        await checkout.load(client)
        client.canVerify = false
        client.result = .purchased(client.order())
        await checkout.buy(client.monthly, selectionID: checkout.selectionID)
        XCTAssertEqual(checkout.status, .retry)
        XCTAssertEqual(client.finished, 0)
        client.history = [client.order()]
        client.canVerify = true
        await checkout.restore(selectionID: checkout.selectionID)
        XCTAssertEqual(checkout.status, .verified(.monthly))
        XCTAssertEqual(client.syncs, 1)
        XCTAssertEqual(client.finished, 1)
        await checkout.buy(client.monthly, selectionID: checkout.selectionID)
        XCTAssertEqual(client.attempts, 1)
    }

    func testWrongAccountProductOrEnvironmentAndStaleLoginNeverFinish() async {
        let checkout = AppleCheckout(), client = TestShop()
        await checkout.load(client)
        for order in [client.order(UUID()), client.order(product: "unknown"), client.order(sandbox: false)] {
            await checkout.updated(order, from: client)
        }
        XCTAssertEqual(client.lookups, 0)
        client.invalidateDuringCheck = true
        await checkout.updated(client.order(), from: client)
        XCTAssertEqual(client.lookups, 1)
        XCTAssertEqual(client.finished, 0)
        checkout.reset()
        XCTAssertTrue(checkout.offers.isEmpty)
        let next = TestShop()
        await checkout.load(next)
        await checkout.updated(client.order(), from: client)
        XCTAssertEqual(next.lookups, 0)
        XCTAssertEqual(checkout.status, .ready)
    }

    func testRestoreOnlyOnRequestAndRefreshLapsedOrMismatchedEvidence() async {
        let checkout = AppleCheckout(), client = TestShop()
        client.history = [client.order()]
        await checkout.load(client)
        XCTAssertEqual(client.syncs, 0)
        XCTAssertEqual(checkout.status, .verified(.monthly))
        client.receipt = AppleReceipt(mode: .test, plan: .monthly, state: "REVOKED", active: false)
        await checkout.restore(selectionID: checkout.selectionID)
        XCTAssertEqual(checkout.status, .inactive)
        client.receipt = AppleReceipt(mode: .test, plan: .annual, state: "ACTIVE", active: true)
        await checkout.restore(selectionID: checkout.selectionID)
        XCTAssertEqual(checkout.status, .retry)
        client.history = []
        await checkout.restore(selectionID: checkout.selectionID)
        XCTAssertEqual(checkout.status, .empty)
    }

    func testAnUnreachableGateDoesNotAdvertiseAStoreOrPermitCheckout() async {
        let checkout = AppleCheckout(), client = TestShop()
        client.connected = false
        await checkout.load(client)
        XCTAssertEqual(checkout.status, .hidden)
        XCTAssertFalse(checkout.canBuy)
        await checkout.restore(selectionID: checkout.selectionID)
        XCTAssertEqual(client.syncs, 0)
    }

    func testRestoreChecksTheSwitchBeforeAskingForStoreCredentials() async {
        let checkout = AppleCheckout(), client = TestShop()
        await checkout.load(client)
        client.approved = false
        await checkout.restore(selectionID: checkout.selectionID)
        XCTAssertEqual(client.syncs, 0)
        XCTAssertEqual(checkout.status, .hidden)
        XCTAssertTrue(checkout.offers.isEmpty)
    }

    func testAPendingOrderCanFinishOnceThroughStoreUpdates() async {
        let checkout = AppleCheckout(), client = TestShop()
        await checkout.load(client)
        await checkout.buy(client.monthly, selectionID: checkout.selectionID)
        XCTAssertEqual(checkout.status, .pending)
        await checkout.updated(client.order(), from: client)
        await checkout.updated(client.order(), from: client)
        XCTAssertEqual(client.finished, 1)
        XCTAssertEqual(checkout.status, .verified(.monthly))
        XCTAssertFalse(checkout.canBuy)
    }

    func testLiveOrderRequiresTheCurrentServerPlanBeforeItCanFinish() async {
        let checkout = AppleCheckout(), client = TestShop()
        client.production()
        await checkout.load(client)
        client.result = .purchased(client.order(sandbox: false))
        client.refreshed = false
        await checkout.buy(client.monthly, selectionID: checkout.selectionID)
        XCTAssertEqual(client.events, ["verify", "refresh"])
        XCTAssertEqual(checkout.status, .retry)
        XCTAssertFalse(checkout.canBuy)
        client.history = [client.order(sandbox: false)]
        client.refreshed = nil
        await checkout.restore(selectionID: checkout.selectionID)
        XCTAssertEqual(checkout.status, .retry)
        XCTAssertEqual(client.finished, 0)
        client.refreshed = true
        await checkout.restore(selectionID: checkout.selectionID)
        XCTAssertEqual(client.events, ["verify", "refresh", "verify", "refresh", "verify", "refresh", "finish"])
        XCTAssertEqual(checkout.status, .verified(.monthly))
        XCTAssertFalse(checkout.canBuy)
        client.receipt = AppleReceipt(mode: .live, plan: .monthly, state: "REVOKED", active: false)
        client.refreshed = false
        await checkout.updated(client.order(sandbox: false), from: client)
        XCTAssertEqual(checkout.status, .inactive)
        XCTAssertEqual(client.events.suffix(2), ["verify", "refresh"])
        XCTAssertEqual(client.finished, 1)
    }

    func testRestoreRemainsAvailableWithTheSalesSwitchOffOrAnExistingPlan() async {
        for paid in [true, false] {
            let checkout = AppleCheckout(), client = TestShop()
            client.production()
            client.premium = paid
            client.purchasable = paid
            await checkout.load(client)
            XCTAssertFalse(checkout.canBuy)
            XCTAssertTrue(checkout.offers.isEmpty)
            XCTAssertEqual(client.priceRequests, 0)
            await checkout.buy(client.monthly, selectionID: checkout.selectionID)
            XCTAssertEqual(client.attempts, 0)
            client.history = [client.order(sandbox: false)]
            await checkout.restore(selectionID: checkout.selectionID)
            XCTAssertEqual(client.syncs, 1)
            XCTAssertEqual(checkout.status, .verified(.monthly))
            XCTAssertEqual(client.finished, 1)
        }
    }

    func testReturningAfterExpiryOnAnotherDeviceReloadsPricesOnly() async {
        let checkout = AppleCheckout(), client = TestShop()
        client.production()
        client.premium = true
        client.purchasable = false
        await checkout.load(client)
        await checkout.refreshAvailablePlans()
        XCTAssertTrue(checkout.offers.isEmpty)
        client.premium = false
        await checkout.refreshAvailablePlans()
        XCTAssertFalse(checkout.canBuy)
        client.purchasable = true
        await checkout.refreshAvailablePlans()
        XCTAssertTrue(checkout.canBuy)
        XCTAssertEqual(client.priceRequests, 1)
        XCTAssertEqual(client.syncs, 0)
        XCTAssertEqual(client.lookups, 0)
        XCTAssertEqual(client.attempts, 0)
    }

    func testAnExpiredRestoreReloadsAvailablePlansWithoutRepeatingThePurchase() async {
        for selling in [true, false] {
            let checkout = AppleCheckout(), client = TestShop()
            client.production()
            client.premium = true
            client.purchasable = false
            await checkout.load(client)
            XCTAssertTrue(checkout.offers.isEmpty)
            client.history = [client.order(sandbox: false)]
            client.refreshed = false
            client.receipt = AppleReceipt(mode: .live, plan: .monthly, state: "EXPIRED", active: false)
            client.purchasable = selling
            client.price = "₱62.00"
            await checkout.restore(selectionID: checkout.selectionID)
            XCTAssertEqual(client.events, ["verify", "refresh", "finish"])
            XCTAssertEqual(client.syncs, 1)
            XCTAssertEqual(client.attempts, 0)
            XCTAssertEqual(checkout.status, .inactive)
            XCTAssertEqual(checkout.canBuy, selling)
            XCTAssertEqual(client.priceRequests, selling ? 1 : 0)
            XCTAssertEqual(checkout.offers.first?.price, selling ? "₱62.00" : nil)
        }
    }

    func testDisablingSalesDuringConsentKeepsRestoreWithoutOpeningTheSheet() async {
        let checkout = AppleCheckout(), client = TestShop()
        client.production()
        await checkout.load(client)
        XCTAssertTrue(checkout.canBuy)
        client.purchasable = false
        await checkout.buy(client.monthly, selectionID: checkout.selectionID)
        XCTAssertFalse(checkout.canBuy)
        XCTAssertEqual(client.attempts, 0)
        await checkout.restore(selectionID: checkout.selectionID)
        XCTAssertEqual(client.syncs, 1)
        XCTAssertEqual(checkout.status, .empty)
    }

    func testOrdersAndReceiptsCannotCrossTheProductionBoundary() async {
        for production in [true, false] {
            let checkout = AppleCheckout(), client = TestShop()
            if production { client.production() }
            await checkout.load(client)
            await checkout.updated(client.order(sandbox: production), from: client)
            XCTAssertTrue(client.events.isEmpty)
            client.receipt = AppleReceipt(mode: production ? .test : .live, plan: .monthly, state: "ACTIVE", active: true)
            await checkout.updated(client.order(sandbox: !production), from: client)
            XCTAssertEqual(client.events, ["verify"])
            XCTAssertEqual(checkout.status, .retry)
            XCTAssertFalse(checkout.canBuy)
        }
    }

    func testAnUpdateDuringAPendingPurchaseWinsOverTheSheetResult() async {
        let checkout = AppleCheckout(), client = TestShop()
        client.production()
        await checkout.load(client)
        client.duringBuy = {
            await checkout.updated(client.order(sandbox: false), from: client)
        }
        await checkout.buy(client.monthly, selectionID: checkout.selectionID)
        client.duringBuy = nil
        XCTAssertEqual(checkout.status, .verified(.monthly))
        XCTAssertEqual(client.events, ["verify", "refresh", "finish"])
    }

    func testAStaleLoginDuringPlanRefreshCannotFinishForAnotherAccount() async {
        let checkout = AppleCheckout(), client = TestShop()
        client.production()
        await checkout.load(client)
        client.invalidateDuringRefresh = true
        await checkout.updated(client.order(sandbox: false), from: client)
        XCTAssertEqual(client.finished, 0)
        let next = TestShop()
        await checkout.load(next)
        await checkout.updated(client.order(sandbox: false), from: client)
        XCTAssertEqual(checkout.status, .ready)
        XCTAssertTrue(next.events.isEmpty)
    }

    func testEmptyRestoreCannotLosePendingApprovalAfterNetworkFailure() async {
        let checkout = AppleCheckout(), client = TestShop()
        client.production()
        await checkout.load(client)
        await checkout.buy(client.monthly, selectionID: checkout.selectionID)
        client.connected = false
        await checkout.restore(selectionID: checkout.selectionID)
        XCTAssertEqual(checkout.status, .retry)
        client.connected = true
        await checkout.restore(selectionID: checkout.selectionID)
        XCTAssertEqual(checkout.status, .pending)
        XCTAssertFalse(checkout.canBuy)
        await checkout.updated(client.order(sandbox: false), from: client)
        XCTAssertEqual(checkout.status, .verified(.monthly))
    }

    func testCurrencyOrPriceChangesRequireNewConsentEvenWhenTheSymbolIsUnchanged() async {
        let checkout = AppleCheckout(), client = TestShop()
        client.production()
        client.price = "$4.99"
        client.currency = "USD"
        await checkout.load(client)
        let accepted = client.monthly
        client.currency = "CAD"
        await checkout.buy(accepted, selectionID: checkout.selectionID)
        XCTAssertEqual(checkout.status, .changed)
        XCTAssertEqual(client.attempts, 0)
        await checkout.buy(accepted, selectionID: checkout.selectionID)
        XCTAssertEqual(client.attempts, 0)
        await checkout.buy(client.monthly, selectionID: checkout.selectionID)
        XCTAssertEqual(client.attempts, 1)
    }

    func testMismatchedOrContradictoryVerificationDoesNotFinish() async {
        for state in ["REVOKED", "BILLING_RETRY", "EXPIRED", "UPGRADED", "UNKNOWN"] {
            let checkout = AppleCheckout(), client = TestShop()
            client.production()
            await checkout.load(client)
            client.receipt = AppleReceipt(mode: .live, plan: .monthly, state: state, active: true)
            await checkout.updated(client.order(sandbox: false), from: client)
            XCTAssertEqual(checkout.status, .retry, state)
            XCTAssertEqual(client.events, ["verify"], state)
        }
    }

    func testASandboxReceiptNeverRefreshesTheLivePlan() async {
        let checkout = AppleCheckout(), client = TestShop()
        await checkout.load(client)
        client.result = .purchased(client.order())
        await checkout.buy(client.monthly, selectionID: checkout.selectionID)
        XCTAssertEqual(client.events, ["verify", "finish"])
        XCTAssertEqual(checkout.status, .verified(.monthly))
    }

    func testTheCurrentLoginAndProductMustStillMatchWhenConsentIsUsed() async {
        let checkout = AppleCheckout(), first = TestShop(), next = TestShop()
        first.production()
        await checkout.load(first)
        let accepted = first.monthly
        let firstLogin = checkout.selectionID
        await checkout.load(next)
        await checkout.buy(accepted, selectionID: firstLogin)
        await checkout.restore(selectionID: firstLogin)
        XCTAssertEqual(next.syncs, 0)
        XCTAssertEqual(next.attempts, 0)
        XCTAssertEqual(checkout.status, .ready)
    }
}
