import Foundation
import XCTest
@testable import Vayad

final class FoldSpaceTests: XCTestCase {
    func testNoReservationWhenOpenOrWhenTheSceneMissesTheHinge() {
        let size = CGSize(width: 700, height: 610)
        XCTAssertEqual(FoldSpace(size, division: nil), FoldSpace())
        XCTAssertEqual(FoldSpace(size, division: CGRect(x: 702, y: 0, width: 14, height: 610)), FoldSpace())
        XCTAssertEqual(FoldSpace(.zero, division: .zero), FoldSpace())
    }

    func testBookPoseUsesWiderPaneInLeadingCoordinates() {
        let size = CGSize(width: 700, height: 610)
        let left = FoldSpace(size, division: CGRect(x: 300, y: -50, width: 40, height: 800))
        XCTAssertEqual(left.leading, 340)
        XCTAssertEqual(left.trailing, 0)
        let right = FoldSpace(size, division: CGRect(x: 360, y: -50, width: 40, height: 800))
        XCTAssertEqual(right.trailing, 340)
        XCTAssertEqual(right.leading, 0)
        XCTAssertEqual(right.bottom, 0)
    }

    func testLaptopPoseAndKeyboardLeaveCodeFieldInScrollableTopPane() {
        let fold = CGRect(x: 0, y: 310, width: 610, height: 40)
        XCTAssertEqual(FoldSpace(CGSize(width: 610, height: 660), division: fold).bottom, 350)
        XCTAssertEqual(FoldSpace(CGSize(width: 610, height: 325), division: fold).bottom, 15)
        XCTAssertEqual(FoldSpace(CGSize(width: 610, height: 290), division: fold), FoldSpace())
    }
}
