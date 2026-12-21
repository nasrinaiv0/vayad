import XCTest
@testable import Vayad

final class FoxFlightTests: XCTestCase {
    func testPlaneBanksBesideTheFoxAndCrossesAboveItAtEverySize() {
        for (width, height) in [(125,86), (138,72), (340,116), (340,158), (440,260), (640,155)] {
            let size = CGSize(width:width, height:height)
            let stage = CGRect(origin:.zero, size:size)
            for frame in 0...600 {
                let flight = FoxFlight(progress:CGFloat(frame) / 600, size:size)
                // Enclose every possible rotation of the square wing artwork.
                let r = flight.wing / CGFloat(2).squareRoot()
                let plane = CGRect(x:flight.plane.x-r, y:flight.plane.y-r, width:2*r, height:2*r)
                guard stage.contains(plane), stage.contains(flight.fox), !flight.fox.intersects(plane) else {
                    XCTFail("Overlapping or clipped chase at frame \(frame) of \(size)")
                    return
                }
            }
        }
    }

    func testTheStillPoseMatchesBothEndsOfTheLoop() {
        let size = CGSize(width:365, height:204)
        let start = FoxFlight(progress:0, size:size)
        let end = FoxFlight(progress:1, size:size)
        XCTAssertEqual(start.fox, end.fox)
        XCTAssertEqual(start.fox.midX, size.width / 2, accuracy:0.01)
        XCTAssertEqual(start.plane, end.plane)
        XCTAssertEqual(start.angle, end.angle)
    }
}
