import XCTest
@testable import Vayad

@MainActor final class GreetingTests: XCTestCase {
    private func at(_ hour: Int, _ minute: Int = 0) throws -> Date {
        try XCTUnwrap(Calendar.current.date(from: DateComponents(year: 2026, month: 12, day: 26, hour: hour, minute: minute)))
    }

    /// The tools need 155 points on every phone. The narrowest ones keep the name alone.
    func testTheGreetingTakesTheRoomTheToolsLeave() {
        XCTAssertEqual([320, 375, 393, 440, 744, 1366].map { Welcome.room(onPage: $0) }, [70, 125, 140, 140, 240, 240])
        XCTAssertLessThan(Welcome.room(onPage: 320), Welcome.roomToGreet)
        XCTAssertGreaterThan(Welcome.room(onPage: 375), Welcome.roomToGreet)
        XCTAssertEqual(Welcome.room(onPage: 0), 0)
    }

    func testTheGreetingFollowsTheClock() throws {
        XCTAssertEqual(try [0, 4, 5, 11, 12, 17, 18, 23].map { Greeting(at: try at($0)) },
                       [.evening, .evening, .morning, .morning, .afternoon, .afternoon, .evening, .evening])
        XCTAssertEqual(Greeting.untilNextHour(from: try at(11, 45)), 900, accuracy: 1)
        XCTAssertEqual(Greeting.untilNextHour(from: try at(23, 59)), 60, accuracy: 1)
    }

    func testANameIsNeverAnAddress() {
        XCTAssertEqual(Greeting.firstName("Dirk of NasrinAI"), "Dirk")
        XCTAssertEqual(Greeting.firstName(nil, "  ", "dirk@nasrinai.example", " Maria Santos "), "Maria")
        XCTAssertEqual(Greeting.firstName("dirk@nasrinai.example", nil), "")
    }

    func testWhatMattersTodayTakesTheGreetingsPlace() async throws {
        let welcome = Welcome(now: try at(9))
        XCTAssertEqual(welcome.line(today: "2 overdue"), "Good morning")
        let keeping = Task { await welcome.keepTime() }
        for _ in 0..<80 where !welcome.isGreeted { try await Task.sleep(for: .milliseconds(100)) }
        keeping.cancel()
        XCTAssertEqual(welcome.line(today: "2 overdue"), "2 overdue")
        // Nothing is known, so nothing is said.
        XCTAssertEqual(welcome.line(today: ""), welcome.greeting.words)
        // Another part of the day begins with its own greeting.
        welcome.look(now: try at(welcome.greeting == .evening ? 9 : 20))
        XCTAssertFalse(welcome.isGreeted)
    }

    func testTheNameComesFromTheAccountOrTheSignIn() async {
        let person = UUID()
        let grant = AccountService.Grant(access_token: "fixture", expiresAt: Date().addingTimeInterval(300),
                                         user: .init(id: person, email: "dirk@nasrinai.example", factors: nil))
        let welcome = Welcome()
        await welcome.meet(ServiceStub.service { seen in
            XCTAssertEqual(seen.request.url?.path, "/auth/v1/user")
            return .init(body: "{\"id\":\"\(person)\",\"user_metadata\":{\"display_name\":\"\",\"full_name\":\"Dirk Santos\"}}")
        }, grant)
        XCTAssertEqual(welcome.name, "Dirk")
        // A failed request, or someone else's answer, keeps what is known.
        await welcome.meet(ServiceStub.service { _ in .init(status: 500) }, grant)
        await welcome.meet(ServiceStub.service { _ in .init(body: "{\"id\":\"\(UUID())\",\"user_metadata\":{\"name\":\"Maria\"}}") }, grant)
        XCTAssertEqual(welcome.name, "Dirk")
    }
}
