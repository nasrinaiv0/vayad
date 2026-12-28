import Foundation
import XCTest
@testable import Vayad

@MainActor final class PrivacyDeskTests: XCTestCase {
    private let person = UUID(), request = UUID()
    private var grant: AccountService.Grant {
        .init(access_token: "fixture", expiresAt: Date().addingTimeInterval(300), user: .init(id: person, email: "dirk@nasrinai.example", factors: nil))
    }
    nonisolated private static func row(_ id: UUID, _ status: String, kind: String = "account_deletion", hold: Bool = false) -> String {
        "{\"id\":\"\(id)\",\"kind\":\"\(kind)\",\"status\":\"\(status)\",\"created_at\":\"2026-12-20T10:00:00.123456+00:00\",\"due_on\":\"2027-01-19\",\"on_hold\":\(hold)}"
    }
    nonisolated private static func saved(_ id: UUID, _ person: UUID, _ status: String) -> String {
        "[{\"id\":\"\(id)\",\"requester_id\":\"\(person)\",\"kind\":\"access\",\"status\":\"\(status)\",\"created_at\":\"2026-12-20T10:00:00Z\"}]"
    }

    /// A service that lists `rows` and answers a change with `change`.
    private func service(_ rows: [String], open: Bool = true, change: ServiceStub.Answer = .init()) -> AccountService {
        let list = "[" + rows.joined(separator: ",") + "]"
        return ServiceStub.service { seen in
            switch seen.request.url?.path {
            case "/rest/v1/rpc/read_privacy_requests": .init(body: list)
            case "/rest/v1/rpc/privacy_intake_available": .init(body: open ? "true" : "false")
            case "/rest/v1/privacy_requests": change
            default: .init(status: 404)
            }
        }
    }

    func testEveryStateIsShownWithItsWord() async {
        let states = ["received", "in_review", "completed", "closed", "cancelled", "withdrawn"]
        let desk = PrivacyDesk()
        await desk.load(service(states.map { Self.row(UUID(), $0) }), grant)
        XCTAssertEqual(desk.phase, .ready)
        XCTAssertEqual(desk.requests.map(\.badge), ["Received", "In review", "Done", "Closed", "Canceled", "Withdrawn"])
        XCTAssertEqual(desk.earlier.map(\.badge), ["Done", "Closed", "Canceled", "Withdrawn"])
        XCTAssertEqual(desk.requests.map(\.canBeCancelled), [true, false, false, false, false, false])
    }

    func testARequestIsShownOnlyAfterTheServiceListsIt() async {
        let desk = PrivacyDesk()
        await desk.load(service([]), grant)
        await desk.send(.access, service([], change: .init(body: Self.saved(request, person, "received"))), grant)
        XCTAssertEqual(desk.said, .init(words: "We have your request."))
        XCTAssertNil(desk.open(.access), "The list from the service has the last word")
        XCTAssertFalse(desk.isBusy)
    }

    func testARefusalAndALostAnswerAreNotTheSame() async {
        for (status, words) in [(409, "You already have an open request of this kind."), (403, "Your request wasn’t sent. Sign in again, then try once more."),
                                (503, "We couldn’t reach Vayad. Check the status here before you try again.")] {
            let desk = PrivacyDesk()
            await desk.load(service([]), grant)
            await desk.send(.access, service([], change: .init(status: status, body: "{}")), grant)
            XCTAssertEqual(desk.said, .init(words: words, isProblem: true))
        }
    }

    func testCancellingStopsWhenAPersonHasStarted() async throws {
        let desk = PrivacyDesk()
        await desk.load(service([Self.row(request, "received", kind: "access")]), grant)
        let open = try XCTUnwrap(desk.open(.access))
        await desk.cancel(open, service([Self.row(request, "in_review", kind: "access")], change: .init(body: "[]")), grant)
        XCTAssertEqual(desk.said, .init(words: "It can’t be canceled any more. A person has started on it.", isProblem: true))
        XCTAssertEqual(desk.open(.access)?.badge, "In review")
        await desk.cancel(open, service([Self.row(request, "cancelled", kind: "access")], change: .init(body: Self.saved(request, person, "cancelled"))), grant)
        XCTAssertEqual(desk.said, .init(words: "Your request is canceled."))
        XCTAssertNil(desk.open(.access))
    }

    func testGeneralPrivacyRequestsCannotCreateOrCancelAccountDeletion() async throws {
        let desk = PrivacyDesk()
        await desk.load(service([]), grant)
        let live = service([Self.row(request, "received")])
        await desk.send(.deletion, live, grant)
        XCTAssertNil(desk.said)
        await desk.load(live, grant)
        let open = try XCTUnwrap(desk.open(.deletion))
        await desk.cancel(open, live, grant)
        XCTAssertNil(desk.said)
        XCTAssertFalse(ServiceStub.requests.contains { $0.request.url?.path == "/rest/v1/privacy_requests" })
    }

    func testClosedIntakeAndAFailedReadOfferNothing() async {
        let desk = PrivacyDesk()
        await desk.load(service([], open: false), grant)
        XCTAssertFalse(desk.isTaking)
        await desk.send(.access, service([]), grant)
        XCTAssertNil(desk.said)
        await desk.load(ServiceStub.service { _ in .init(status: 500) }, grant)
        XCTAssertEqual(desk.phase, .failed)
    }

    func testADateThatPassedIsSaidPlainly() throws {
        let decoder = JSONDecoder()
        let open = try decoder.decode(PrivacyRequest.self, from: Data(Self.row(request, "received", hold: true).utf8))
        let early = try Date("2027-01-02T12:00:00Z", strategy: .iso8601), late = try Date("2027-01-22T12:00:00Z", strategy: .iso8601)
        XCTAssertEqual(open.received, try Date("2026-12-20T10:00:00Z", strategy: .iso8601))
        XCTAssertFalse(open.isLate(now: early))
        XCTAssertTrue(open.isLate(now: late))
        XCTAssertEqual(open.badge, "On hold")
        XCTAssertTrue(open.progress(email: nil, now: late).contains { $0.contains("taking longer") })
        XCTAssertTrue(open.progress(email: "dirk@nasrinai.example", now: early).contains("We will email dirk@nasrinai.example when it is done."))
        let done = try decoder.decode(PrivacyRequest.self, from: Data(Self.row(request, "completed", hold: true).utf8))
        XCTAssertFalse(done.isLate(now: late))
        XCTAssertEqual(done.badge, "Done")
    }

    func testOnlyACompleteCopyBecomesAFile() throws {
        let whole = "{\"version\":1,\"exported_at\":\"2026-12-26\",\"drafts\":[],\"clients\":[],\"recurring_drafts\":[],\"recurring_runs\":[],\"privacy_requests\":[],\"follow_ups\":[{\"a\":\"x/y\"}]}"
        let file = try PersonalRecords.file(Data(whole.utf8))
        XCTAssertTrue(String(decoding: file, as: UTF8.self).contains("x/y"), "Parts that a newer service adds are kept")
        for broken in ["{}", "[]", whole.replacingOccurrences(of: "\"clients\":[],", with: ""), whole.replacingOccurrences(of: "\"version\":1", with: "\"version\":2")] {
            XCTAssertThrowsError(try PersonalRecords.file(Data(broken.utf8)))
        }
        XCTAssertTrue(PersonalRecords.problem(APIError.server(413)).contains("dpo@nasrinai.com"))
    }

    /// A copy that is too large for one answer is read in parts, and holds the same things under the same names.
    func testALargeCopyIsReadInParts() async throws {
        let first = UUID(), second = UUID()
        func service(parts: Bool = true, wrong: Bool = false) -> AccountService {
            ServiceStub.service { seen in
                let url = try XCTUnwrap(seen.request.url), section = url.lastPathComponent
                func page(_ records: String, next: UUID? = nil) -> ServiceStub.Answer {
                    .init(body: "{\"version\":2,\"section\":\"\(section)\",\"records\":[\(records)],\"next_after\":\(next.map { "\"\($0.uuidString.lowercased())\"" } ?? "null")}")
                }
                switch url.path {
                case "/rest/v1/rpc/export_personal_records": return .init(status: 413, body: #"{"code":"54000"}"#)
                case "/api/v1/capabilities":
                    return .init(body: "{\"verified_identity\":true,\"premium_designs\":true,\"draft_privacy_configured\":\(parts)}")
                case "/api/v1/personal/records/clients":
                    guard url.query == nil else {
                        XCTAssertEqual(url.query, "after=\(first.uuidString.lowercased())")
                        return page("{\"section\":\"clients\",\"id\":\"\(second)\",\"name\":\"River Lane Studio\"}")
                    }
                    return page("{\"section\":\"\(wrong ? "drafts" : "clients")\",\"id\":\"\(first)\",\"name\":\"Dirk\"}", next: first)
                case "/api/v1/personal/records/recorded_payments":
                    return page(#"{"section":"recorded_payments","id":"1","record":{"amount":"500.00"}}"#)
                case "/api/v1/personal/records/account": return page(#"{"section":"account","id":"1","record":{"plan":{"premium":true}}}"#)
                default: return page("")
                }
            }
        }
        let file = try JSONDecoder().decode(JSONValue.self, from: await service().personalRecords(grant))
        let record = try XCTUnwrap(file.object)
        XCTAssertEqual(record["clients"]?.list?.compactMap { $0.object?["name"]?.text }, ["Dirk", "River Lane Studio"])
        XCTAssertEqual(record["recorded_payments"]?.list?.first?.object, ["amount": .text("500.00")])
        XCTAssertEqual(record["plan"]?.object, ["premium": .flag(true)])
        XCTAssertNil(record["account"])
        XCTAssertEqual(record["version"], .number(2))
        XCTAssertEqual(record["drafts"]?.list, [])
        // Where parts are not offered, a person sends the copy. An answer about something else is never put in the file.
        for (parts, wrong, status) in [(false, false, 413), (true, true, nil)] {
            do {
                _ = try await service(parts: parts, wrong: wrong).personalRecords(grant)
                XCTFail("No file")
            } catch { XCTAssertEqual((error as? APIError)?.status, status) }
        }
    }
}
