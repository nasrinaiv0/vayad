import Foundation
import XCTest
@testable import Vayad

@MainActor
private final class TestShop: AppleCheckoutClient {
    let owner = UUID()
    var valid = true
    var approved = true
    var connected = true
    var price = "₱50.00"
    var result = AppleOrderResult.pending
    var history: [AppleOrder] = []
    var syncs = 0
    var attempts = 0
    var lookups = 0
    var finished = 0
    var canVerify = true
    var invalidateDuringCheck = false
    var receipt = AppleTestReceipt(mode: "test", plan: .monthly, state: "ACTIVE", active: true)

    func catalog() async throws -> ApplePlans? {
        if !connected { throw URLError(.notConnectedToInternet) }
        return approved ? ApplePlans(account: owner, group: "42", monthly: "month", annual: "year") : nil
    }

    func offers(_ plans: ApplePlans) async throws -> [AppleOffer] {
        [AppleOffer(term: .monthly, product: plans.monthly, price: price),
         AppleOffer(term: .annual, product: plans.annual, price: "₱500.00")]
    }

    func order(_ buyer: UUID? = nil, product: String = "month", sandbox: Bool = true) -> AppleOrder {
        AppleOrder(account: buyer ?? owner, product: product, original: "1", transaction: "2",
                   sandbox: sandbox) { self.finished += 1 }
    }

    func buy(_ offer: AppleOffer, account: UUID) async throws -> AppleOrderResult {
        XCTAssertEqual(account, owner)
        XCTAssertEqual(offer.product, "month")
        attempts += 1
        return result
    }

    func purchases(sync: Bool) async throws -> [AppleOrder] {
        if sync { syncs += 1 }
        return history
    }

    func verify(_ order: AppleOrder) async throws -> AppleTestReceipt {
        XCTAssertEqual(order.original, "1")
        XCTAssertEqual(order.transaction, "2")
        lookups += 1
        if !canVerify { throw URLError(.networkConnectionLost) }
        if invalidateDuringCheck { valid = false }
        return receipt
    }
}

@MainActor final class AppleCheckoutTests: XCTestCase {
    func testHiddenWithoutApprovalAndBeforeLoadingTheNextLogin() async {
        let checkout = AppleCheckout(), client = TestShop()
        client.approved = false
        await checkout.load(client)
        XCTAssertEqual(checkout.status, .hidden)
        XCTAssertTrue(checkout.offers.isEmpty)
        await checkout.buy(.monthly)
        XCTAssertEqual(client.attempts, 0)
        client.approved = true
        await checkout.load(client)
        XCTAssertEqual(checkout.offers.first?.price, "₱50.00")
        client.approved = false
        await checkout.buy(.monthly)
        XCTAssertEqual(client.attempts, 0)
        XCTAssertEqual(checkout.status, .hidden)
    }

    func testCancelPendingAndChangedPriceNeverFinish() async {
        let checkout = AppleCheckout(), client = TestShop()
        await checkout.load(client)
        client.result = .cancelled
        await checkout.buy(.monthly)
        XCTAssertEqual(checkout.status, .cancelled)
        client.price = "₱60.00"
        await checkout.buy(.monthly)
        XCTAssertEqual(checkout.status, .changed)
        XCTAssertEqual(client.attempts, 1)
        client.result = .pending
        await checkout.buy(.monthly)
        XCTAssertEqual(checkout.status, .pending)
        XCTAssertEqual(client.attempts, 2)
        await checkout.buy(.monthly)
        XCTAssertEqual(client.attempts, 2)
        XCTAssertEqual(client.lookups, 0)
        XCTAssertEqual(client.finished, 0)
    }

    func testServerConfirmationBeforeFinishingAndRestoreAfterInterruption() async {
        let checkout = AppleCheckout(), client = TestShop()
        await checkout.load(client)
        client.canVerify = false
        client.result = .purchased(client.order())
        await checkout.buy(.monthly)
        XCTAssertEqual(checkout.status, .retry)
        XCTAssertEqual(client.finished, 0)
        client.history = [client.order()]
        client.canVerify = true
        await checkout.restore()
        XCTAssertEqual(checkout.status, .verified(.monthly))
        XCTAssertEqual(client.syncs, 1)
        XCTAssertEqual(client.finished, 1)
        await checkout.buy(.monthly)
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
        client.receipt = AppleTestReceipt(mode: "test", plan: .monthly, state: "REVOKED", active: false)
        await checkout.restore()
        XCTAssertEqual(checkout.status, .inactive)
        client.receipt = AppleTestReceipt(mode: "test", plan: .annual, state: "ACTIVE", active: true)
        await checkout.restore()
        XCTAssertEqual(checkout.status, .retry)
        client.history = []
        await checkout.restore()
        XCTAssertEqual(checkout.status, .empty)
    }

    func testAnUnreachableGateDoesNotAdvertiseAStoreOrPermitCheckout() async {
        let checkout = AppleCheckout(), client = TestShop()
        client.connected = false
        await checkout.load(client)
        XCTAssertEqual(checkout.status, .hidden)
        XCTAssertFalse(checkout.canBuy)
        await checkout.restore()
        XCTAssertEqual(client.syncs, 0)
    }

    func testRestoreChecksTheSwitchBeforeAskingForStoreCredentials() async {
        let checkout = AppleCheckout(), client = TestShop()
        await checkout.load(client)
        client.approved = false
        await checkout.restore()
        XCTAssertEqual(client.syncs, 0)
        XCTAssertEqual(checkout.status, .hidden)
        XCTAssertTrue(checkout.offers.isEmpty)
    }

    func testAPendingOrderCanFinishOnceThroughStoreUpdates() async {
        let checkout = AppleCheckout(), client = TestShop()
        await checkout.load(client)
        await checkout.buy(.monthly)
        XCTAssertEqual(checkout.status, .pending)
        await checkout.updated(client.order(), from: client)
        await checkout.updated(client.order(), from: client)
        XCTAssertEqual(client.finished, 1)
        XCTAssertEqual(checkout.status, .verified(.monthly))
        XCTAssertFalse(checkout.canBuy)
    }
}
