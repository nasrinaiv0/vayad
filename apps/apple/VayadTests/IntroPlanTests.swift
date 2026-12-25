import XCTest
@testable import Vayad

final class IntroPlanTests: XCTestCase {
    private typealias Clock = IntroPlanClock

    private func moment(_ at: Int, _ time: Double) -> IntroStopMoment {
        IntroStopMoment(Clock.stops[at], after: at == 0 ? Clock.pill : Clock.stops[at - 1].y, at: time)
    }

    func testTheLightStandsStillAtEachCircleUntilItIsFull() throws {
        for (at, stop) in Clock.stops.enumerated() {
            guard let run = stop.run else { continue }
            XCTAssertNil(moment(at, run.lowerBound - 0.01).light, "Nothing before the light leaves")
            let half = moment(at, (run.lowerBound + run.upperBound) / 2)
            XCTAssertEqual(half.fill, 0, "The circle waits for the light")
            let arrived = moment(at, run.upperBound)
            XCTAssertEqual(try XCTUnwrap(arrived.light), stop.y - Clock.radius - Clock.light + 0.15, accuracy: 0.001, "It touches the circle")
            XCTAssertEqual(arrived.fill, 0)
            let full = moment(at, run.upperBound + Clock.fill + 0.01)
            XCTAssertEqual(full.fill, 1, accuracy: 0.001)
            XCTAssertNil(full.light, "The light went into the circle")
            if at + 1 < Clock.stops.count, let next = Clock.stops[at + 1].run {
                XCTAssertGreaterThan(next.lowerBound, run.upperBound + Clock.fill, "It leaves only once the circle is full")
                XCTAssertEqual(moment(at, next.lowerBound).icon, 1, accuracy: 0.35)
            }
        }
    }

    func testTheBellRingsInItsFullCircleAndComesToRest() throws {
        for at in 0...1 {
            let hit = try XCTUnwrap(Clock.stops[at].run?.upperBound), rings = hit + Clock.ring
            XCTAssertEqual(moment(at, rings).swing, 0)
            XCTAssertGreaterThan(moment(at, rings + 0.13).swing, 15)
            XCTAssertLessThan(moment(at, rings + 0.32).swing, -12)
            XCTAssertLessThan(moment(at, rings + 0.18).clapper * moment(at, rings + 0.18).swing, 0, "The clapper swings the other way")
            let rest = moment(at, rings + 1)
            XCTAssertEqual([rest.swing, rest.clapper, rest.wave], [0, 0, 0])
        }
        let paid = try XCTUnwrap(Clock.paid.run?.upperBound)
        XCTAssertEqual(moment(2, paid + Clock.ring + 0.13).swing, 0, "The payment has a tick, not a bell")
    }

    func testTheMoneyArrivesBeforeTheLastStepIsCancelled() throws {
        let paid = try XCTUnwrap(Clock.paid.run)
        XCTAssertLessThan(Clock.money, paid.lowerBound)
        XCTAssertGreaterThan(Clock.cancels, paid.upperBound + Clock.fill)
        XCTAssertNil(Clock.added.run, "The light never reaches the cancelled step")
        XCTAssertLessThan(Clock.cancels + 1, IntroScene.plan.seconds, "The end can be read")
    }

    func testASceneWaitsForItsWords() {
        let start = Date(timeIntervalSinceReferenceDate: 0)
        var clock = IntroClock(now: start)
        clock.stay(for: 9, at: start.addingTimeInterval(1))
        XCTAssertEqual(clock.length, 10, accuracy: 0.001)
        XCTAssertEqual(clock.time(at: start.addingTimeInterval(60)), 10, accuracy: 0.001)
        clock.stay(for: 0, at: start.addingTimeInterval(2))
        XCTAssertEqual(clock.length, IntroScene.open.seconds, accuracy: 0.001)
        clock.stay(for: 9, at: start.addingTimeInterval(2))
        clock.show(.write, at: start.addingTimeInterval(3))
        XCTAssertEqual(clock.length, IntroScene.write.seconds, accuracy: 0.001, "The next scene has its own length")
        XCTAssertEqual(clock.take, 1)
    }

    func testEverySceneHasItsRecording() throws {
        for scene in IntroScene.allCases {
            XCTAssertNotNil(Bundle.main.url(forResource: scene.recording, withExtension: "m4a"), "\(scene) has no voice")
        }
    }
}
