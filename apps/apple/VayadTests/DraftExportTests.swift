import XCTest
@testable import Vayad

final class DraftExportTests: XCTestCase {
    @MainActor func testEveryCurrencyCanReachTheDraftInputWithoutRounding() {
        let draft = DraftStore(grant:.init(access_token:"fixture", expiresAt:.distantPast,
                                           user:.init(id:UUID(), email:nil, factors:nil)))
        defer { draft.cancel() }
        XCTAssertEqual(DraftDefaults.currencies.count, 165)
        for currency in DraftDefaults.currencies {
            draft.currency = currency
            XCTAssertTrue(draft.isBlank)
            XCTAssertEqual(draft.input.currency, currency)
            XCTAssertEqual(draft.input.items.first?.unit_price, Money.zero(currency:currency))
        }
        draft.currency = "CLF"
        draft.lines[0].unitPrice = "123456789.1234"
        XCTAssertTrue(draft.exceedsSavedPriceLimit)
        XCTAssertEqual(draft.input.items[0].unit_price, "123456789.1234")
        draft.lines[0].unitPrice = "1234567.1234"
        XCTAssertFalse(draft.exceedsSavedPriceLimit)
        draft.currency = "JPY"
        XCTAssertEqual(draft.input.items[0].unit_price, "1234567.1234")
        draft.lines[0].unitPrice = "29.000"
        XCTAssertEqual(draft.input.items[0].unit_price, "29")
    }

    @MainActor func testExpiredAccountCannotSerializeEvenBeforeLogoutRuns() async {
        let draft = DraftStore(grant:.init(access_token:"test", expiresAt:.distantPast,
                                           user:.init(id:UUID(), email:nil, factors:nil)))
        defer { draft.cancel() }
        let permit = draft.exportPermit
        XCTAssertFalse(permit.isValid)
        XCTAssertThrowsError(try permit.whileValid { Data("expired".utf8) })
        draft.senderName = "Late edit"
        XCTAssertFalse(draft.exportPermit.isValid)
        XCTAssertThrowsError(try draft.exportPermit.whileValid { 1 })
    }

    @MainActor func testEditsResetAndLogoutRevokeOutstandingExports() async throws {
        let grant = AccountService.Grant(access_token:"test", expiresAt:Date().addingTimeInterval(300),
                                         user:.init(id:UUID(), email:nil, factors:nil))
        let draft = DraftStore(grant:grant)
        defer { draft.cancel() }
        let original = draft.exportPermit
        XCTAssertTrue(original.isValid)
        draft.senderName = "New sender"
        XCTAssertFalse(original.isValid)
        let updated = draft.exportPermit
        draft.lines[0].description = "New service"
        XCTAssertFalse(updated.isValid)
        let current = draft.exportPermit
        XCTAssertTrue(current.isValid)
        draft.reset()
        XCTAssertFalse(current.isValid)
        let replacement = draft.exportPermit
        XCTAssertTrue(replacement.isValid)
        draft.cancel()
        XCTAssertFalse(replacement.isValid)
        // An outgoing Mac window may still hold a binding after sign-out.
        draft.clientName = "Late edit"
        XCTAssertFalse(draft.exportPermit.isValid)
    }

    #if canImport(SwiftUI)
    @MainActor func testQueuedDocumentChecksAtSerialization() async throws {
        let draft = DraftStore(grant:.init(access_token:"test", expiresAt:Date().addingTimeInterval(300),
                                           user:.init(id:UUID(), email:nil, factors:nil)))
        defer { draft.cancel() }
        let data = Data("test".utf8)
        let doc = InvoicePDF(data, permit:draft.exportPermit)
        XCTAssertEqual(try doc.checkedFile().regularFileContents, data)
        draft.reset()
        XCTAssertThrowsError(try doc.checkedFile()) { error in
            XCTAssertEqual((error as? CocoaError)?.code, .userCancelled)
        }
        let replacement = InvoicePDF(data, permit:draft.exportPermit)
        draft.cancel()
        XCTAssertThrowsError(try replacement.checkedFile())
    }
    #endif
}
