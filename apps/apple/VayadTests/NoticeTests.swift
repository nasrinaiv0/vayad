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
        XCTAssertEqual(report.alerts.map(\.title), ["North Studio", "Invoice INV-0103", "Invoice"])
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
        let shown = notices.ids
        notices.markSeen()
        XCTAssertEqual(notices.news, 0)
        XCTAssertEqual(notices.ids, shown, "The page waits for new things. Seeing what is there must not look like one")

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

    // MARK: Reminders and answers

    nonisolated private static let plans = #"""
        [{"id":"ce000000-0000-4000-8000-000000000001","estimate_id":"cd000000-0000-4000-8000-000000000001","number":"INV-0102","client":null,
          "currency":"PHP","balance":"4500.00","due_date":"2026-12-10","state":"running","ready":1,
          "steps":[{"position":1,"send_on":"2026-12-17","channel":"whatsapp","words":"Hello","status":"planned"}]},
         {"id":"ce000000-0000-4000-8000-000000000002","estimate_id":"cd000000-0000-4000-8000-000000000002","number":"INV-0103","client":null,
          "currency":"USD","balance":"70.00","due_date":"2026-12-24","state":"running","ready":null,
          "steps":[{"position":1,"send_on":"2026-12-31","channel":"sms","words":"Hello","status":"planned"}]}]
        """#
    /// One answer to look at, one the person will be glad to know, and two that are no news.
    nonisolated private static let followUps = """
        {"available":true,"version":"1","paused":false,"providers":["gmail"],"items":[\([("1", "\"question\""), ("2", "\"paid\""), ("3", "\"person\""), ("4", "null")].map { place, reason in
            "{\"id\":\"cf000000-0000-4000-8000-00000000000\(place)\",\"mailbox\":\"dirk@nasrinai.example\",\"client\":\"Dirk\",\"label\":\"INV-0102\",\"amount\":\"PHP 4,500.00\","
                + "\"due_date\":\"2026-12-10\",\"status\":\"paused\",\"reason\":\(reason),\"problem\":null,\"checked_at\":null,\"more_time_at\":null,\"pay_on\":null,\"next_on\":null,\"last_sent_on\":null}"
        }.joined(separator: ","))]}
        """
    private func service(business: Int = 200, followUps: Int = 200) -> AccountService {
        ServiceStub.service { seen in
            switch seen.request.url?.path {
            case "/api/v1/personal/messages": .init(body: Self.plans)
            case "/api/v1/follow-ups": .init(status: followUps, body: followUps == 200 ? Self.followUps : "{}")
            case "/rest/v1/business_profiles": .init(status: business, body: "[]")
            default: .init(status: 404, body: "{}")
            }
        }
    }
    private func can(_ names: String...) throws -> Capabilities {
        try JSONDecoder().decode(Capabilities.self, from: Data(("{" + names.map { "\"\($0)\":true" }.joined(separator: ",") + "}").utf8))
    }

    func testReadyRemindersAndAnswersAreNewsToo() async throws {
        let json = json
        let notices = try store { json }, grant = grant(person), service = service()
        await notices.load(grant, premium: true)
        await notices.look(service, grant, can: try can("complete_drafts_configured", "follow_ups_configured"))
        XCTAssertEqual(notices.messages.ready.map(\.label), ["INV-0102"])
        XCTAssertEqual(notices.replies.map(\.client), ["Dirk", "Dirk"], "A pause of their own and a plan that runs are not news")
        XCTAssertEqual(notices.replies.first?.detail, "INV-0102 · They have a question. Paused")
        XCTAssertEqual(notices.news, 6)
        XCTAssertEqual(notices.reminders, notices.messages.ready)
        XCTAssertEqual(notices.today, "1+ overdue", "The header speaks about payments only")
        notices.markSeen()
        XCTAssertEqual(notices.news, 0)
        notices.close()
        XCTAssertTrue(notices.messages.ready.isEmpty, "Nothing of an account stays when it locks")
        XCTAssertTrue(notices.replies.isEmpty)
    }

    func testAClientGetsOneReminderAtATimeTheOldestFirst() async throws {
        let notices = try store { Data(#"{"alerts":[],"more":0}"#.utf8) }, grant = grant(person)
        let dirk = String(decoding: try JSONEncoder().encode(ClientCard(name: "Dirk")), as: UTF8.self)
        let service = ServiceStub.service { seen in
            guard seen.request.url?.path == "/api/v1/personal/messages" else { return .init(body: "[]") }
            let plans = [("1", "2026-12-14", dirk), ("2", "2026-12-10", dirk), ("3", "2026-12-12", "null"), ("4", "2026-12-08", "null")].map { place, due, client in
                "{\"id\":\"ce000000-0000-4000-8000-00000000000\(place)\",\"estimate_id\":\"cd000000-0000-4000-8000-00000000000\(place)\",\"number\":\"INV-010\(place)\","
                    + "\"client\":\(client),\"currency\":\"PHP\",\"balance\":\"100.00\",\"due_date\":\"\(due)\",\"state\":\"running\",\"ready\":1,"
                    + "\"steps\":[{\"position\":1,\"send_on\":\"2026-12-17\",\"channel\":\"sms\",\"words\":\"Hello\",\"status\":\"planned\"}]}"
            }
            return .init(body: "[" + plans.joined(separator: ",") + "]")
        }
        await notices.load(grant, premium: true)
        await notices.look(service, grant, can: try can("complete_drafts_configured"))
        XCTAssertEqual(notices.messages.ready.count, 4)
        XCTAssertEqual(notices.reminders.map(\.number), ["INV-0104", "INV-0102", "INV-0103"])
        XCTAssertEqual(notices.news, 3)
        await notices.load(grant, premium: false)
        XCTAssertEqual(notices.reminders, [], "Without Premium nothing of it stays")
        XCTAssertEqual(notices.news, 0)
    }

    func testAReminderIsCheckedAgainBeforeItGoesOut() throws {
        func plans(_ change: (String, String) = ("", "")) throws -> [MessagePlan] {
            try JSONDecoder().decode([MessagePlan].self, from: Data(Self.plans.replacingOccurrences(of: change.0, with: change.1).utf8))
        }
        let plan = try XCTUnwrap(plans().first)
        XCTAssertEqual(ReadyCheck(plan, among: try plans()), .due(plan))
        XCTAssertEqual(ReadyCheck(plan, among: try plans(("4500.00", "2500.00"))), .changed, "Part of it was paid")
        XCTAssertEqual(ReadyCheck(plan, among: try plans(("2026-12-10", "2026-12-20"))), .changed)
        XCTAssertEqual(ReadyCheck(plan, among: try plans(("\"ready\":1", "\"ready\":null"))), .notNeeded, "Another device sent it")
        XCTAssertEqual(ReadyCheck(plan, among: []), .notNeeded)
    }

    func testItAsksOnlyForWhatTheAccountHas() async throws {
        let notices = try store { Data(#"{"alerts":[],"more":0}"#.utf8) }, grant = grant(person), service = service()
        await notices.load(grant, premium: true)
        await notices.look(service, grant, can: nil)
        await notices.look(service, grant, can: try can())
        XCTAssertTrue(ServiceStub.requests.isEmpty)
        XCTAssertFalse(notices.missedMessages)
        XCTAssertTrue(notices.isClear)
        await notices.look(service, grant, can: try can("complete_drafts_configured"))
        XCTAssertFalse(ServiceStub.requests.contains { $0.request.url?.path == "/api/v1/follow-ups" })
        XCTAssertFalse(notices.isClear)
    }

    func testRemindersThatCannotBeCheckedAreNotCalledDone() async throws {
        let notices = try store { Data(#"{"alerts":[],"more":0}"#.utf8) }, grant = grant(person)
        await notices.load(grant, premium: true)
        // A reminder needs the business's name under it, so without that none is ready.
        await notices.look(service(business: 503, followUps: 503), grant, can: try can("complete_drafts_configured", "follow_ups_configured"))
        XCTAssertTrue(notices.missedMessages)
        XCTAssertFalse(notices.isClear, "It can’t say that everything is done")
        XCTAssertTrue(notices.replies.isEmpty)
    }

    func testTheSwitchesOfTheBell() async throws {
        let json = json
        let notices = try store { json }
        await notices.load(grant(person), premium: true)
        notices.change(.overdue, to: false)
        XCTAssertEqual(notices.late, [])
        XCTAssertEqual(notices.news, 2)
        XCTAssertEqual(notices.today, "2+ due soon")
        notices.change(.soon, to: false)
        XCTAssertEqual(notices.today, "", "With a switch off, nothing is said about there being none")
        notices.change(.all, to: false)
        notices.change(.overdue, to: true)
        XCTAssertFalse(notices.isOn(.overdue), "Overdue waits for the first switch")
        XCTAssertEqual(notices.news, 0)
        XCTAssertFalse(try store { json }.isOn(.all), "The choice is kept")
        notices.change(.all, to: true)
        XCTAssertEqual(notices.news, 1)
        notices.forget()
        XCTAssertFalse(notices.isOn(.soon), "Signing out keeps the preferences of this device")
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
        guard case .empty = failing.state else { return XCTFail("Free has no saved invoices to ask about") }
        await failing.load(grant(person), premium: true)
        guard case .failed = failing.state else { return XCTFail("The failure must show") }
        XCTAssertEqual(failing.news, 0)
    }
}
