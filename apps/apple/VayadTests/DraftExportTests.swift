import CoreTransferable
import XCTest
@testable import Vayad

private final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0
    var value: Int { lock.withLock { count } }
    func add() { lock.withLock { count += 1 } }
}

final class DraftExportTests: XCTestCase {
    @MainActor func testEveryCurrencyCanReachTheDraftInputWithoutRounding() {
        let draft = DraftStore(grant:.init(access_token:"fixture", expiresAt:.distantPast,
                                           user:.init(id:UUID(), email:nil, factors:nil)))
        defer { draft.cancel() }
        XCTAssertEqual(DraftDefaults.currencies.count, 165)
        for currency in DraftDefaults.currencies {
            draft.currency = currency
            XCTAssertTrue(draft.isBlank)
            XCTAssertEqual(draft.content.invoice.currency, currency)
            XCTAssertEqual(draft.content.invoice.items.first?.unit_price, Money.zero(currency:currency))
        }
        draft.currency = "CLF"
        draft.lines[0].unitPrice = "1234567890.1234"
        XCTAssertTrue(draft.exceedsSavedPriceLimit)
        draft.lines[0].unitPrice = "123456789.1234"
        XCTAssertFalse(draft.exceedsSavedPriceLimit)
        XCTAssertEqual(draft.content.invoice.items[0].unit_price, "123456789.1234")
        draft.lines[0].unitPrice = "1234567.1234"
        XCTAssertFalse(draft.exceedsSavedPriceLimit)
        draft.currency = "JPY"
        XCTAssertEqual(draft.content.invoice.items[0].unit_price, "1234567.1234")
        draft.lines[0].unitPrice = "29.000"
        XCTAssertEqual(draft.content.invoice.items[0].unit_price, "29")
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
    @MainActor func testAFilePickerCannotReleasePersonalRecordsAfterSuspension() throws {
        let draft = activeDraft()
        defer { draft.cancel() }
        let data = Data("{}".utf8)
        let file = RecordsFile(data: data, permit: draft.exportPermit)
        XCTAssertEqual(try file.checkedFile().regularFileContents, data)
        draft.suspend()
        XCTAssertThrowsError(try file.checkedFile())
    }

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

    @MainActor private func activeDraft() -> DraftStore {
        DraftStore(grant:.init(access_token:"test", expiresAt:Date().addingTimeInterval(300),
                               user:.init(id:UUID(), email:nil, factors:nil)))
    }

    private func refused(_ share: EstimateShare, _ note: String) async {
        do {
            _ = try await share.released()
            XCTFail(note)
        } catch {}
    }

    @MainActor func testSharedTextIsReleasedOnlyAfterAFreshCheck() async throws {
        let draft = activeDraft()
        defer { draft.cancel() }
        let checks = Counter()
        let share = EstimateShare(text:"Draft total", permit:draft.exportPermit) { checks.add() }
        XCTAssertEqual(checks.value, 0)
        let first = try await share.released()
        XCTAssertEqual(first, "Draft total")
        _ = try await share.released()
        XCTAssertEqual(checks.value, 2, "Every release needs its own check")
        await refused(EstimateShare(text:"Draft total", permit:draft.exportPermit) { throw APIError.server(403) },
                      "A refused plan released the draft")
        await refused(EstimateShare(text:"Draft total", permit:draft.exportPermit) { throw APIError.offline },
                      "An unfinished check released the draft")
    }

    @MainActor func testSharedTextStopsWhenTheDraftOrAccountChanges() async throws {
        let draft = activeDraft()
        defer { draft.cancel() }
        let checks = Counter()
        let stale = EstimateShare(text:"Old total", permit:draft.exportPermit) { checks.add() }
        draft.lines[0].unitPrice = "25.00"
        await refused(stale, "An edited draft released its old text")
        XCTAssertEqual(checks.value, 0, "A stale sheet needs no request")
        // The change lands while the account check is still running.
        await refused(EstimateShare(text:"Old total", permit:draft.exportPermit) { await draft.reset() },
                      "A draft replaced during the check was released")
        await refused(EstimateShare(text:"Old total", permit:draft.exportPermit) { await draft.cancel() },
                      "A sign-out during the check released the draft")
    }

    @MainActor func testShareSheetReceivesPlainTextThroughTheSameCheck() async throws {
        let draft = activeDraft()
        defer { draft.cancel() }
        func load(_ share: EstimateShare) async -> Data? {
            let provider = NSItemProvider()
            provider.register(share)
            XCTAssertTrue(provider.hasItemConformingToTypeIdentifier("public.utf8-plain-text"))
            return await withCheckedContinuation { result in
                _ = provider.loadDataRepresentation(forTypeIdentifier:"public.utf8-plain-text") { data, _ in
                    result.resume(returning:data)
                }
            }
        }
        let allowed = await load(EstimateShare(text:"Draft total", permit:draft.exportPermit) {})
        XCTAssertEqual(allowed, Data("Draft total".utf8))
        let blocked = await load(EstimateShare(text:"Draft total", permit:draft.exportPermit) { throw APIError.server(401) })
        XCTAssertNil(blocked)
    }
    #endif
}
