import XCTest
@testable import Vayad

final class DraftArchiveTests: XCTestCase {
    private let draftID = UUID()
    private let owner = UUID()
    private let service = AccountService(key:"sb_publishable_test")
    private var grant: AccountService.Grant {
        .init(access_token:"session", expiresAt:Date().addingTimeInterval(300), user:.init(id:owner, email:nil, factors:nil))
    }

    func testFolderFilterRunsBeforeTheRevisionLimit() {
        for folder in [DraftFolder.active, .archived] {
            let path = folder.listPath(owner:owner)
            XCTAssertTrue(path.hasPrefix("/rest/v1/invoice_drafts?"))
            XCTAssertTrue(path.contains("archive:invoice_draft_archive(draft_id)"))
            XCTAssertTrue(path.contains("&owner_id=eq." + owner.uuidString.lowercased()))
            XCTAssertTrue(path.contains(folder == .active ? "&archive=is.null&" : "&archive=not.is.null&"))
            XCTAssertTrue(path.hasSuffix("order=created_at.desc,id.desc&limit=51"))
        }
    }

    func testOlderRevisionsKeepOwnerAndFolder() {
        let path = DraftFolder.archived.listPath(owner:owner, offset:50)
        XCTAssertTrue(path.contains("owner_id=eq." + owner.uuidString.lowercased()))
        XCTAssertTrue(path.contains("&archive=not.is.null&"))
        XCTAssertTrue(path.hasSuffix("&limit=51&offset=50"))
    }

    func testArchivingWritesOnlyTheRevisionIdentifier() throws {
        let request = try service.archiveRequest(id:draftID, destination:.archived, grant:grant)
        XCTAssertEqual(request.url?.path, "/rest/v1/invoice_draft_archive")
        XCTAssertEqual(request.url?.query, "select=draft_id")
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.value(forHTTPHeaderField:"Authorization"), "Bearer session")
        XCTAssertEqual(request.value(forHTTPHeaderField:"Prefer"), "return=representation")
        let body = try JSONDecoder().decode([String:String].self, from:XCTUnwrap(request.httpBody))
        XCTAssertEqual(body, ["draft_id":draftID.uuidString.lowercased()])
    }

    func testRestoreCanOnlyRemoveOneOwnersMembership() throws {
        let request = try service.archiveRequest(id:draftID, destination:.active, grant:grant)
        XCTAssertEqual(request.url?.path, "/rest/v1/invoice_draft_archive")
        XCTAssertEqual(request.httpMethod, "DELETE")
        XCTAssertNil(request.httpBody)
        XCTAssertEqual(request.url?.query,
                       "select=draft_id&owner_id=eq." + owner.uuidString.lowercased() + "&draft_id=eq." + draftID.uuidString.lowercased())
        XCTAssertEqual(request.value(forHTTPHeaderField:"Prefer"), "return=representation")
    }

    func testMissingMismatchedAndDuplicateAcknowledgementsFail() throws {
        let row = #"{"draft_id":"\#(draftID.uuidString)"}"#
        try AccountService.confirmMove(id:draftID, data:Data("[\(row)]".utf8))
        for result in ["[]", "{}", "[{}]", "[\(row),\(row)]", #"[{"draft_id":"\#(UUID().uuidString)"}]"#] {
            XCTAssertThrowsError(try AccountService.confirmMove(id:draftID, data:Data(result.utf8)))
        }
    }
}
