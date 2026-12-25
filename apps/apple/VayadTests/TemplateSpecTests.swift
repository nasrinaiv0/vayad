import XCTest
@testable import Vayad

final class TemplateSpecTests: XCTestCase {
    func testTheWholeCollectionShipsWithTheApp() throws {
        XCTAssertEqual(try PremiumCollection.bundled().map(\.name).first, "Imperial Navy")
        XCTAssertEqual(try Set(PremiumCollection.byKey().keys), Set(PremiumCollection.keys))
    }

    func testBrandColoursFollowTheSharedCases() throws {
        let collection = try PremiumCollection.byKey()
        for item in try InvoiceCases.shared().brands {
            let palette = try XCTUnwrap(collection[item.design]).branded(item.colours).palette
            XCTAssertEqual(["ink": palette.ink, "paper": palette.paper, "primary": palette.primary, "secondary": palette.secondary,
                            "metal": palette.metal, "metal_light": palette.metalLight], item.palette, item.design)
        }
    }

    func testADesignIsWrittenBackAsItCame() throws {
        for (key, design) in try PremiumCollection.byKey() {
            XCTAssertEqual(try JSONValue(design).read(TemplateSpec.self), design, key)
            XCTAssertNil(try JSONValue(design).object?["backdrop"], "Nothing chosen is left out")
        }
    }

    func testADesignThisAppCannotDrawDoesNotOpen() throws {
        let imperial = try XCTUnwrap(try JSONValue(XCTUnwrap(PremiumCollection.byKey()["imperial"])).object)
        func opens(_ key: String, _ value: JSONValue) -> Bool {
            JSONValue.object(imperial.merging([key: value]) { $1 }).read(TemplateSpec.self) != nil
        }
        func shape(_ path: String) -> JSONValue { .list([.object(["zone": .text("header"), "d": .text(path)])]) }
        XCTAssertTrue(opens("backdrop", .text("soft")))
        XCTAssertTrue(opens("shapes", shape("M0 0 L100 0")))
        XCTAssertFalse(opens("backdrop", .text("strong")))
        XCTAssertFalse(opens("layout", .text("poster")))
        XCTAssertFalse(opens("version", .number(2)))
        XCTAssertFalse(opens("shapes", shape("M0 0 url(#a)")))
        XCTAssertFalse(opens("palette", .object(["ink": .text("red")])))
    }

    func testWordsOnABandCanBeRead() throws {
        for design in try PremiumCollection.bundled() {
            let palette = design.palette
            XCTAssertGreaterThanOrEqual(HexColour.contrast(palette.on(palette.primary), palette.primary), 4.5, design.name)
            XCTAssertGreaterThanOrEqual(HexColour.contrast(palette.heading, palette.paper), 4.5, design.name)
        }
    }
}
