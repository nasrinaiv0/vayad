import XCTest
@testable import Vayad

@MainActor final class NoticeTests: XCTestCase {
    private let suite = "vayad-tests." + UUID().uuidString
    private let person = UUID(uuidString: "aa000000-0000-4000-8000-000000000001")!
    private let json = Data(#"""
    {"alerts":[{"estimate_id":"cd000000-0000-4000-8000-000000000001","kind":"overdue","client_id":"cc000000-0000-4000-8000-000000000001",
                "client_name":"North Studio","number":"INV-0102","currency":"PHP","balance":"4500.00","due_date":"2026-12-10"},
               {"estimate_id":"cd000000-0000-4000-8000-000000000002","kind":"due_today","client_id":null,
                "client_name":null,"number":"INV-0103","currency":"USD","balance":"70.00","due_date":"2026-12-24"},
               {"estimate_id":"cd000000-0000-4000-8000-000000000003","kind":"due_soon","client_id":null,
                "client_name":null,"number":null,"currency":"JPY","balance":"900","due_date":"2026-12-26"}],"more":4}
    """#.utf8)

    override func tearDown() async throws { UserDefaults().removePersistentDomain(forName: suite) }

    private func store(_ reply: @escaping @Sendable () async throws -> Data) throws -> NoticeStore {
        NoticeStore(defaults: try XCTUnwrap(UserDefaults(suiteName: suite)), fetch: { _ in try await reply() })
    }
    private func grant(_ person: UUID) -> AccountService.Grant {
        .init(access_token: "test", expiresAt: Date().addingTimeInterval(300), user: .init(id: person, email: nil, factors: nil))
    }

    func testEveryAlertSaysWhoWhatAndWhen() async throws {
        let json = json
        let notices = try store { json }
        await notices.load(grant(person), premium: true)
        guard case .ready(let report) = notices.state else { return XCTFail("Not loaded") }
        XCTAssertEqual(report.more, 4)
        XCTAssertEqual(report.alerts.map(\.title), ["North Studio", "Estimate INV-0103", "Saved estimate"])
        XCTAssertEqual(report.alerts.map(\.detail), ["INV-0102 · Was due Dec 10", "Due today", "Due Dec 26"])
        XCTAssertEqual(report.overdue.count, 1)
        XCTAssertEqual(report.upcoming.count, 2)
    }

    func testTheHeaderSaysWhatMattersToday() async throws {
        let json = json
        let all = try store { json }
        XCTAssertEqual(all.today, "", "Vayad has not looked yet")
        await all.load(grant(person), premium: true)
        XCTAssertEqual(all.today, "1+ overdue")
        let calm = try store { Data(#"{"alerts":[],"more":0}"#.utf8) }
        await calm.load(grant(person), premium: true)
        XCTAssertEqual(calm.today, "All caught up")
        let soon = try store {
            Data(String(decoding: json, as: UTF8.self).replacingOccurrences(of: "\"overdue\"", with: "\"due_soon\"")
                .replacingOccurrences(of: "\"more\":4", with: "\"more\":0").utf8)
        }
        await soon.load(grant(person), premium: true)
        XCTAssertEqual(soon.today, "3 due soon")
        await soon.load(grant(person), premium: false)
        XCTAssertEqual(soon.today, "", "Free has nothing to look at")
    }

    func testTheBadgeClearsOnceSeenAndANewDueDateBringsItBack() async throws {
        let json = json
        let notices = try store { json }
        await notices.load(grant(person), premium: true)
        XCTAssertEqual(notices.news, 3)
        notices.markSeen()
        XCTAssertEqual(notices.news, 0)

        let later = Data(String(decoding: json, as: UTF8.self).replacingOccurrences(of: "2026-12-26", with: "2026-12-27").utf8)
        let next = try store { later }
        await next.load(grant(person), premium: true)
        XCTAssertEqual(next.news, 1, "The two seen before stay seen on this device")
    }

    func testAnotherPersonNeverInheritsWhatWasSeen() async throws {
        let json = json
        let notices = try store { json }
        await notices.load(grant(person), premium: true)
        notices.markSeen()
        await notices.load(grant(UUID()), premium: true)
        XCTAssertEqual(notices.news, 3)
        notices.markSeen()
        notices.forget()
        XCTAssertEqual(UserDefaults(suiteName: suite)?.dictionaryRepresentation().keys.filter { $0.hasPrefix("vayad.") }, [])
    }

    func testAReplyAfterSignOutIsIgnored() async throws {
        let json = json
        let notices = try store { try await Task.sleep(for: .milliseconds(80)); return json }
        async let loading: Void = notices.load(grant(person), premium: true)
        try await Task.sleep(for: .milliseconds(20))
        notices.forget()
        await loading
        guard case .loading = notices.state else { return XCTFail("The old account's alerts must not show") }
        XCTAssertEqual(notices.news, 0)
    }

    func testAFailureShowsAndFreeAsksForNothing() async throws {
        let failing = try store { throw APIError.offline }
        await failing.load(grant(person), premium: false)
        guard case .empty = failing.state else { return XCTFail("Free has no saved estimates to ask about") }
        await failing.load(grant(person), premium: true)
        guard case .failed = failing.state else { return XCTFail("The failure must show") }
        XCTAssertEqual(failing.news, 0)
    }
}
