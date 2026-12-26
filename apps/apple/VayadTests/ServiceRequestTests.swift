import XCTest
@testable import Vayad

final class ServiceRequestTests: XCTestCase {
    private struct Note: Codable, Equatable { var text: String }
    private let owner = UUID()
    private var grant: AccountService.Grant {
        .init(access_token: "session", expiresAt: Date().addingTimeInterval(300), user: .init(id: owner, email: nil, factors: nil))
    }

    func testEveryMethodSendsOneSignedRequest() async throws {
        let service = ServiceStub.service { _ in .init(body: #"{"text":"done"}"#) }
        for method in [HTTPMethod.get, .post, .put, .patch, .delete] {
            let body = method == .get || method == .delete ? nil : Note(text: "a/b")
            let answer: Note = try await service.vayad(method, "/api/v1/notes/1?today=2026-12-25", grant: grant, body: body)
            XCTAssertEqual(answer, Note(text: "done"))
            let sent = try XCTUnwrap(ServiceStub.requests.last)
            XCTAssertEqual(sent.request.httpMethod, method.rawValue)
            XCTAssertEqual(sent.request.url?.absoluteString, "https://vayad.nasrinai.com/api/v1/notes/1?today=2026-12-25")
            XCTAssertEqual(sent.token, "Bearer session")
            XCTAssertEqual(sent.request.value(forHTTPHeaderField: "X-Vayad-Workspace"), "personal")
            XCTAssertEqual(sent.request.value(forHTTPHeaderField: "Accept"), "application/json")
            // The service refuses a missing content type and two of them alike.
            XCTAssertEqual(sent.request.value(forHTTPHeaderField: "Content-Type"), body == nil ? nil : "application/json")
            XCTAssertEqual(String(decoding: sent.body, as: UTF8.self), body == nil ? "" : #"{"text":"a/b"}"#)
        }
        XCTAssertEqual(ServiceStub.requests.count, 5)
        try await service.vayad(.post, "/api/v1/notes", grant: grant)
        XCTAssertEqual(ServiceStub.requests.last?.request.value(forHTTPHeaderField: "Content-Type"), "application/json")
    }

    func testAnswersWithAndWithoutSomethingToRead() async throws {
        let created: Note = try await ServiceStub.service { _ in .init(status: 201, body: #"{"text":"new"}"#) }
            .vayad(.post, "/api/v1/notes", grant: grant, body: Note(text: ""))
        XCTAssertEqual(created.text, "new")
        try await ServiceStub.service { _ in .init(status: 204, type: "text/plain") }.vayad(.delete, "/api/v1/notes/1", grant: grant)
        for wrong in [ServiceStub.Answer(body: "<html>", type: "text/html"), .init(body: #"{"words":1}"#), .init(status: 204)] {
            await expect(.decoding) {
                let _: Note = try await ServiceStub.service { _ in wrong }.vayad(.get, "/api/v1/notes", grant: grant)
            }
        }
        await expect(.server(302)) { try await ServiceStub.service { _ in .init(status: 302) }.vayad(.get, "/api/v1/notes", grant: grant) }
    }

    func testTheServicesOwnWordsAreShown() async {
        let words = "That is more than the balance left to pay"
        await expect(.server(409), says: words) {
            try await ServiceStub.service { _ in .init(status: 409, body: #"{"detail":"\#(words)"}"#) }
                .vayad(.post, "/api/v1/notes", grant: grant, body: Note(text: ""))
        }
        // Texts for developers, lists of field errors and pages of HTML become plain words.
        for body in [#"{"detail":"Invalid draft input"}"#, #"{"detail":"Complete draft storage is unavailable"}"#, #"{"detail":[{"msg":"no"}]}"#, "<html>", "", #"{"detail":" "}"#] {
            await expect(.server(422), says: "Check what you entered and try again.") {
                try await ServiceStub.service { _ in .init(status: 422, body: body) }.vayad(.post, "/api/v1/notes", grant: grant)
            }
        }
        await expect(.server(503), says: "Vayad can’t do this right now. Try again in a moment.") {
            try await ServiceStub.service { _ in .init(status: 503) }.vayad(.get, "/api/v1/notes", grant: grant)
        }
    }

    func testALargeRequestStopsBeforeItIsSent() async throws {
        let paths: [(HTTPMethod, String, Int)] = [
            (.post, "/api/v1/notes", 16_384), (.post, "/api/v1/draft/invoice-totals", 131_072),
            (.post, "/api/v1/personal/drafts/1?x=1", 465_536), (.post, "/api/v1/templates/VAY-001/draft.pdf", 465_536),
            (.post, "/api/v1/personal/clients/1/design", 161_536), (.post, "/api/v1/draft/email", 473_728),
            (.post, "/api/v1/personal/messages", 65_536),
            (.put, "/api/v1/automation/group-collection/workflows/1", 49_152),
            (.post, "/api/v1/automation/group-collection/workflows/1", 16_384),
        ]
        let service = ServiceStub.service { _ in .init(status: 204) }
        for (method, path, limit) in paths {
            // {"text":"…"} adds eleven bytes.
            try await service.vayad(method, path, grant: grant, body: Note(text: String(repeating: "/", count: limit - 11)))
            XCTAssertEqual(ServiceStub.requests.last?.body.count, limit, path)
            let sent = ServiceStub.requests.count
            await expect(.server(413), says: "This is too large to send. Use a smaller picture or less text.") {
                try await service.vayad(method, path, grant: grant, body: Note(text: String(repeating: "/", count: limit - 10)))
            }
            XCTAssertEqual(ServiceStub.requests.count, sent, path)
        }
    }

    func testConnectionProblemsNeverRepeatTheAddress() async {
        let secret = "/api/v1/notes?client=River%20Lane"
        for (code, reason) in [(URLError.Code.notConnectedToInternet, APIError.offline), (.networkConnectionLost, .offline),
                               (.timedOut, .server(0)), (.cannotFindHost, .server(0))] {
            await expect(reason) {
                try await ServiceStub.service { seen in
                    throw URLError(code, userInfo: [NSURLErrorFailingURLStringErrorKey: seen.request.url?.absoluteString ?? ""])
                }.vayad(.get, secret, grant: grant)
            } then: { XCTAssertFalse("\($0)".contains("River")) }
        }
        do {
            try await ServiceStub.service { _ in throw URLError(.cancelled) }.vayad(.get, secret, grant: grant)
            XCTFail("A cancelled request has no answer")
        } catch { XCTAssertTrue(error is CancellationError) }
    }

    func testLeavingAScreenCancelsItsRequest() async {
        let service = ServiceStub.service { _ in .init(status: 0) }
        let grant = grant
        let work = Task { try await service.vayad(.get, "/api/v1/notes", grant: grant) }
        try? await Task.sleep(for: .milliseconds(100))
        work.cancel()
        do {
            try await work.value
            XCTFail("The request was cancelled")
        } catch { XCTAssertTrue(error is CancellationError, "\(error)") }
    }

    func testNothingLeavesWithoutACurrentSignInOrAKnownAddress() async {
        let service = ServiceStub.service { _ in .init(status: 204) }
        let ended = AccountService.Grant(access_token: "old", expiresAt: Date().addingTimeInterval(-1), user: grant.user)
        await expect(.server(401)) { try await service.vayad(.get, "/api/v1/notes", grant: ended) }
        for path in ["/api/v2/notes", "https://example.test/api/v1/notes", ".example.test/api/v1/notes", "@example.test/api/v1/"] {
            await expect(.offline) { try await service.vayad(.get, path, grant: grant) }
        }
        for path in ["/auth/v1/user", "https://example.test/rest/v1/notes", "//example.test/rest/v1/notes"] {
            await expect(.offline) { try await service.database(.get, path, grant: grant) }
        }
        XCTAssertTrue(ServiceStub.requests.isEmpty)
    }

    func testTheAccountDatabase() async throws {
        let service = ServiceStub.service { _ in .init(status: 201, body: #"[{"text":"kept"}]"#) }
        let rows: [Note] = try await service.database(.post, "/rest/v1/notes?select=text", grant: grant, body: Note(text: "kept"),
                                                      prefer: "return=representation")
        XCTAssertEqual(rows, [Note(text: "kept")])
        let sent = try XCTUnwrap(ServiceStub.requests.first)
        XCTAssertEqual(sent.request.url?.absoluteString, "https://zeuvupohuhhmlwhcomnb.supabase.co/rest/v1/notes?select=text")
        XCTAssertEqual(sent.request.value(forHTTPHeaderField: "apikey"), "sb_publishable_test")
        XCTAssertEqual(sent.request.value(forHTTPHeaderField: "Prefer"), "return=representation")
        XCTAssertEqual(sent.request.value(forHTTPHeaderField: "Content-Type"), "application/json")
        XCTAssertEqual(sent.token, "Bearer session")
        XCTAssertNil(sent.request.value(forHTTPHeaderField: "X-Vayad-Workspace"))
        // The database explains itself to developers. People get our words.
        await expect(.server(403), says: "Your plan or sign-in doesn’t allow this.") {
            try await ServiceStub.service { _ in .init(status: 403, body: #"{"code":"42501","message":"new row violates policy"}"#) }
                .database(.patch, "/rest/v1/notes", grant: grant, body: Note(text: ""))
        }
    }

    private func expect(_ reason: APIError, says words: String? = nil, file: StaticString = #filePath, line: UInt = #line,
                        _ work: () async throws -> Void, then check: (any Error) -> Void = { _ in }) async {
        do {
            try await work()
            XCTFail("Expected \(reason)", file: file, line: line)
        } catch {
            XCTAssertEqual(error as? APIError, reason, "\(error)", file: file, line: line)
            if let words { XCTAssertEqual(error.localizedDescription, words, file: file, line: line) }
            check(error)
        }
    }

    #if canImport(Darwin)
    /// A page that an earlier test left open may still ask for something.
    func testALateRequestOfAnEarlierTestStaysOutOfTheNextOne() async throws {
        let earlier = ServiceStub.service { _ in .init(body: #"{"text":"earlier"}"#) }
        let now = ServiceStub.service { _ in .init(body: #"{"text":"now"}"#) }
        let late: Note = try await earlier.vayad(.post, "/api/v1/notes", grant: grant)
        XCTAssertEqual(late.text, "earlier")
        XCTAssertTrue(ServiceStub.requests.isEmpty)
        let own: Note = try await now.vayad(.get, "/api/v1/notes", grant: grant)
        XCTAssertEqual(own.text, "now")
        XCTAssertEqual(ServiceStub.requests.map(\.request.httpMethod), ["GET"])
        XCTAssertEqual(ServiceStub.requests.first?.request.allHTTPHeaderFields?.keys.filter { $0.hasPrefix("X-Test") }, [])
    }
    #endif
}
