import XCTest
@testable import Vayad

final class TemplateCatalogTests: XCTestCase {
    func testStandardIsAlwaysAvailableAndPublicDesignsArePreviews() throws {
        XCTAssertEqual(TemplateCatalog.standardOnly.templates.map(\.name), ["Standard"])
        let response = Data(##"{"designs":[{"name":"Emerald Atelier","layout":"frame","palette":{"primary":"#0F3D2E"}},{"name":"Emerald Atelier","layout":"frame","palette":{"primary":"#0F3D2E"}}]}"##.utf8)
        let items = try JSONDecoder().decode(TemplateCatalog.self, from: response).templates
        XCTAssertEqual(items.map(\.tier), ["free", "premium"])
        XCTAssertEqual(items.last?.design.layout, "frame")
        XCTAssertEqual(items.last?.design.accent, "#0F3D2E")
        XCTAssertThrowsError(try JSONDecoder().decode(TemplateCatalog.self, from: Data(#"{"templates":[]}"#.utf8)))
    }
}
