import XCTest
@testable import Vayad

/// Follow-ups on the iPhone: what the list says about each one, and that every change asks the service.
@MainActor final class FollowUpTests: XCTestCase {
    private let grant = AccountService.Grant(access_token: "test", expiresAt: Date().addingTimeInterval(600),
                                             user: .init(id: UUID(), email: nil, factors: nil), refresh_token: "test")

    private func item(_ more: String) throws -> FollowUps.Item {
        try JSONDecoder().decode(FollowUps.Item.self, from: Data(RoutineWorld.followUp(1, "Dirk", "INV-0104", "PHP 10,000.00", more).utf8))
    }

    func testSaysWhatMattersMost() throws {
        let cases: [(String, String, FollowUps.Item.Mood)] = [
            (#""next_on":"2027-01-14""#, "Next reminder Jan 14", .quiet),
            ("", "Waiting", .quiet),
            (#""more_time_at":"2027-01-04T01:00:00Z","next_on":"2027-01-14""#, "Asked for more time. Next Jan 14", .quiet),
            (#""more_time_at":"2027-01-04T01:00:00Z""#, "Asked for more time", .quiet),
            // A date the client chose says more than the next reminder.
            (#""pay_on":"2027-01-18","next_on":"2027-01-18","more_time_at":"2027-01-04T01:00:00Z""#, "Will pay Jan 18", .good),
            (#""problem":"unknown","pay_on":"2027-01-18""#, "A reminder may not have arrived. Check your Sent folder", .attention),
            (#""status":"paused","reason":"unclear","problem":"unknown""#, "Paused. Check your Sent folder", .attention),
            (#""status":"paused","reason":"person","problem":"unknown""#, "Paused. Check your Sent folder", .attention),
            (#""status":"paused","reason":"unclear","problem":"check_failed""#, "Couldn’t finish the check. Paused", .attention),
            (#""status":"paused","reason":"unclear","problem":"send_failed""#, "Couldn’t send. Paused", .attention),
            (#""status":"paused","reason":"paid","problem":"check_failed""#, "Reported as paid. Paused", .good),
            (#""status":"paused","reason":"stop""#, "They asked to stop. Paused", .attention),
            (#""status":"ended","reason":"finished","problem":"unknown""#, "Follow-up ended. Check your Sent folder", .attention),
            (#""status":"ended","reason":"finished""#, "Follow-up finished", .quiet)
        ]
        for (more, words, mood) in cases {
            let summary = try item(more).summary
            XCTAssertEqual(summary.words, words)
            XCTAssertEqual(summary.mood, mood, words)
        }
    }

    func testFactsLeaveOutWhatIsNotKnown() throws {
        let waiting = try item(#""next_on":"2027-01-14","checked_at":"2027-01-04T01:00:00.123456Z""#)
        XCTAssertEqual(waiting.facts.map(\.name), ["Client", "From", "Amount", "Due", "Next reminder", "Last checked"])
        XCTAssertEqual(waiting.facts.last?.value, "Jan 4, 2027")
        // A paused one has no next reminder, whatever date is still stored.
        XCTAssertFalse(try item(#""status":"paused","reason":"person","next_on":"2027-01-14""#).facts.contains { $0.name == "Next reminder" })
    }

    func testAdviceMatchesTheReasonToPause() throws {
        let refused = try item(#""status":"paused","reason":"refused""#)
        XCTAssertTrue(refused.beforeContinuing?.contains("client’s address and your mailbox") == true)
        let unknown = try item(#""status":"paused","reason":"unclear","problem":"unknown""#)
        XCTAssertTrue(unknown.beforeContinuing?.contains("invoice and any replies") == true)
        let stopped = try item(#""status":"paused","reason":"stop","problem":"check_failed""#)
        XCTAssertTrue(stopped.beforeContinuing?.contains("changed their mind") == true)
        XCTAssertNil(try item(#""status":"paused","reason":"person""#).beforeContinuing)
        XCTAssertNil(try item(#""status":"ended","reason":"finished","problem":"unknown""#).beforeContinuing)
    }

    func testAMailboxMustWorkAndHaveAgreedToThePageOfToday() async throws {
        func desk(_ mailboxes: String) async -> FollowUpDesk {
            let service = ServiceStub.service { seen in
                let path = seen.request.url?.path ?? ""
                return .init(body: path.hasSuffix("mailboxes") ? mailboxes : RoutineWorld.followUps)
            }
            let desk = FollowUpDesk()
            await desk.load(service, grant)
            return desk
        }
        let works = await desk(RoutineWorld.mailboxes)
        XCTAssertEqual(works.shape, .ready)
        XCTAssertTrue(works.isOn)
        XCTAssertTrue(works.stuck.isEmpty)
        for broken in [RoutineWorld.mailboxes.replacingOccurrences(of: #""ready":true"#, with: #""ready":false"#),
                       RoutineWorld.mailboxes.replacingOccurrences(of: RoutineWorld.version, with: "2026-01-01")] {
            let waits = await desk(broken)
            XCTAssertFalse(waits.isOn)
            XCTAssertEqual(waits.stuck.map(\.address), ["studio@example.com"])
        }
    }

    func testEveryChangeAsksTheService() async throws {
        let service = ServiceStub.service { seen in
            switch seen.request.url?.path ?? "" {
            case "/api/v1/follow-ups/pause-all": .init(body: RoutineWorld.followUps.replacingOccurrences(of: #""paused":false"#, with: #""paused":true"#))
            case "/api/v1/mailboxes": .init(body: RoutineWorld.mailboxes)
            case let path where path.hasSuffix("/continue"): .init(status: 409, body: #"{"detail":"Turn on follow-ups for this mailbox first."}"#)
            default: .init(body: RoutineWorld.followUps)
            }
        }
        let desk = FollowUpDesk()
        await desk.load(service, grant)
        let item = try XCTUnwrap(desk.data?.items.first)
        let paused = await desk.pauseAll(true, service, grant)
        XCTAssertNil(paused)
        XCTAssertEqual(desk.data?.paused, true)
        XCTAssertEqual(ServiceStub.requests.last?.json?["paused"] as? Bool, true)
        let removed = await desk.change(item, .remove, service, grant)
        XCTAssertNil(removed)
        XCTAssertEqual(ServiceStub.requests.last?.request.url?.path, "/api/v1/follow-ups/\(item.id.uuidString.lowercased())/remove")
        XCTAssertEqual(ServiceStub.requests.last?.request.httpMethod, "POST")
        // The service's own sentence reaches the person, and the list stays as it was.
        let refused = await desk.change(item, .continue, service, grant)
        XCTAssertEqual(refused, "Turn on follow-ups for this mailbox first.")
        XCTAssertEqual(desk.data?.items.count, 4)
        XCTAssertFalse(desk.isBusy)
    }
}
