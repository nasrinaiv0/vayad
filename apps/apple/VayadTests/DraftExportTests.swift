import XCTest
@testable import Vayad

final class DraftExportTests: XCTestCase {
    @MainActor func testEditsResetAndLogoutRevokeOutstandingExports() async throws {
        let grant = AccountService.Grant(access_token:"test", expires_in:300,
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
        let draft = DraftStore(grant:.init(access_token:"test", expires_in:300,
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
