import SwiftUI
import XCTest
@testable import Vayad

/// A picture or colour that is missing from the catalog draws nothing and says nothing.
final class LookTests: XCTestCase {
    #if os(iOS)
    private func picture(_ name: String) -> CGSize? { UIImage(named: name)?.size }
    private func colour(_ name: String) -> Bool { UIColor(named: name) != nil }
    private func font(_ name: String) -> String? { UIFont(name: name, size: 17)?.fontName }
    #else
    private func picture(_ name: String) -> CGSize? { NSImage(named: name)?.size }
    private func colour(_ name: String) -> Bool { NSColor(named: name) != nil }
    private func font(_ name: String) -> String? { NSFont(name: name, size: 13)?.fontName }
    #endif

    func testEveryIconIsInTheApp() {
        XCTAssertGreaterThan(VayadIcon.Name.allCases.count, 100)
        for name in VayadIcon.Name.allCases {
            XCTAssertEqual(picture(name.asset), CGSize(width: 24, height: 24), name.rawValue)
        }
    }

    func testTheColoursAreInTheApp() {
        for name in ["Colours/canvas", "Colours/surface", "Colours/accent", "Colours/onAccent", "Colours/link", "Colours/late", "Tint"] {
            XCTAssertTrue(colour(name), name)
        }
    }

    func testNunitoIsInTheApp() {
        for weight in LookWeight.allCases { XCTAssertEqual(font(weight.file), weight.file) }
    }
}
