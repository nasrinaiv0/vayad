import XCTest
@testable import Vayad

final class IntroFilmTests: XCTestCase {
    private let start = Date(timeIntervalSinceReferenceDate: 0)
    private func at(_ seconds: TimeInterval) -> Date { start.addingTimeInterval(seconds) }

    func testTheClockHoldsAndCarriesOnFromTheSameMoment() {
        var clock = IntroClock(now: start)
        XCTAssertEqual(clock.time(at: at(1.5)), 1.5, accuracy: 0.001)
        clock.hold(at: at(1.5))
        XCTAssertTrue(clock.held)
        XCTAssertEqual(clock.time(at: at(60)), 1.5, accuracy: 0.001)
        clock.resume(at: at(60))
        XCTAssertEqual(clock.time(at: at(61)), 2.5, accuracy: 0.001)
        XCTAssertEqual(clock.time(at: at(600)), IntroScene.open.seconds, accuracy: 0.001, "A scene never runs past its end")
    }

    func testMovingStartsTheSceneAgainAndKeepsAHold() {
        var clock = IntroClock(now: start)
        clock.show(.write, at: at(2))
        XCTAssertEqual(clock.scene, .write)
        XCTAssertEqual(clock.from, .open)
        XCTAssertEqual(clock.time(at: at(3)), 1, accuracy: 0.001)
        clock.hold(at: at(3))
        clock.show(.style, at: at(4))
        XCTAssertTrue(clock.held)
        XCTAssertEqual(clock.time(at: at(9)), 0, accuracy: 0.001)
    }

    func testScenesRunInOrder() {
        XCTAssertEqual(IntroScene.allCases, [.open, .write, .style, .plan, .share])
        XCTAssertNil(IntroScene.open.previous)
        XCTAssertNil(IntroScene.share.next)
        XCTAssertEqual(IntroScene.write.next, .style)
        XCTAssertEqual(IntroScene.allCases.filter(\.premium), [.plan])
    }

    /// The sheet is 21 by 28 units, seven and a half across and six down a stage of 36 by 42.
    func testTheCameraKeepsTheWholeSheetOnTheStage() {
        for scene in [IntroScene.write, .style, .plan, .share] {
            let lens = IntroLens(pose: scene.camera)
            for (x, y) in [(0.0, 0.0), (21, 0), (0, 28), (21, 28)] {
                let point = lens.project(x, y)
                XCTAssert((-1.0...37).contains(point.x + 7.5) && (0.0...42).contains(point.y + 6), "\(scene) \(x),\(y) at \(point)")
            }
        }
    }

    func testAFlatPoseLeavesTheSheetWhereItIs() {
        let point = IntroLens(pose: IntroPose()).project(3, 25)
        XCTAssertEqual(point.x, 3, accuracy: 0.0001)
        XCTAssertEqual(point.y, 25, accuracy: 0.0001)
    }

    func testBothWingsMeetAlongTheFoldAllTheWay() {
        for step in 0...20 {
            let share = IntroShare(time: Double(step) / 20 * IntroScene.share.seconds)
            let left = IntroLens(pose: share.body, hinge: share.left, flight: share.flight)
            let right = IntroLens(pose: share.body, hinge: share.right, flight: share.flight)
            for y in [0.0, 14, 28] {
                XCTAssertEqual(left.project(10.5, y).x, right.project(10.5, y).x, accuracy: 0.0001)
                XCTAssertEqual(left.project(10.5, y).y, right.project(10.5, y).y, accuracy: 0.0001)
            }
        }
        let gone = IntroShare(time: IntroScene.share.seconds)
        XCTAssertGreaterThan(IntroLens(pose: gone.body, hinge: gone.left, flight: gone.flight).project(10.5, 14).x, 24, "The plane leaves the stage")
    }

    func testMotionStaysBetweenItsEnds() {
        XCTAssertEqual(IntroMotion.ramp(0.2, from: 0.5, for: 1), 0)
        XCTAssertEqual(IntroMotion.ramp(9, from: 0.5, for: 1), 1)
        XCTAssertEqual(IntroMotion.out(1), 1, accuracy: 0.0001)
        XCTAssertEqual(IntroMotion.track(0.5, [(0, 2), (1, 4)]), 3, accuracy: 0.0001)
        XCTAssertEqual(IntroMotion.track(7, [(0, 2), (1, 4)]), 4)
    }
}
