import UniformTypeIdentifiers
import XCTest
@testable import Vayad

/// The workbook of apps/web/tests/line-import.spec.ts, and files that are not what they say.
final class SheetFileTests: XCTestCase {
    private func book() throws -> Data {
        try Data(contentsOf: XCTUnwrap(Bundle(for: SheetFileTests.self).url(forResource: "line-items", withExtension: "xlsx")))
    }

    private func words(_ data: Data, _ name: String) -> String? {
        do {
            _ = try SheetFile.read(data, name: name, room: 50)
            return nil
        } catch { return (error as? SheetFile.Problem)?.words }
    }

    func testAnExcelWorkbookIsReadFromItsFirstSheet() throws {
        let sheet = try SheetFile.read(book(), name: "line-items.xlsx", room: 50)
        XCTAssertEqual(sheet.name, "line-items.xlsx · Quote")
        XCTAssertEqual(sheet.lines.map { [$0.description, $0.quantity, $0.unitPrice, $0.taxPercent] },
                       [["Logo design", "1", "8500.5", "12"], ["Website build", "3", "0.3", "12"]], "0.30000000000000004 is shown as Excel shows it")
        XCTAssertEqual(sheet.skipped, 1)
    }

    func testAFileThatCantBeReadSaysWhy() throws {
        let book = try book()
        XCTAssertEqual(words(Data("Item,Price\n".utf8), "photo.png"), "Choose a CSV, TSV, text or Excel (.xlsx) file.")
        XCTAssertEqual(words(Data(" , \n\n".utf8), "empty.csv"), "That sheet has no rows to import.")
        XCTAssertEqual(words(Data("Item,Price\nLogo,5".utf8), "quote.xlsx"), "This is not an Excel workbook (.xlsx).")
        XCTAssertEqual(words(Data(), "quote.xlsx"), "This is not an Excel workbook (.xlsx).")
        XCTAssertNil(words(Data("Item,Price\nLogo,5".utf8), "quote.CSV"))
        // Whatever byte is wrong, the answer is a sentence or a sheet, and never a crash.
        for at in stride(from: 0, to: book.count, by: 7) {
            var broken = book
            broken[at] ^= 0xFF
            if let words = words(broken, "quote.xlsx") { XCTAssertTrue(words.hasPrefix("Th"), words) }
        }
        XCTAssertNotNil(words(book.dropLast(40), "quote.xlsx"))
    }

    func testAPartThatSaysItIsHugeIsNotUnpacked() throws {
        var book = try book()
        // The size of the first sheet in the list at the end of the file.
        let entry = try XCTUnwrap(book.range(of: Data("xl/worksheets/sheet1.xml".utf8), options: .backwards)).lowerBound - 46
        book.replaceSubrange(entry + 24..<entry + 28, with: [0, 0, 0, 0x10])
        XCTAssertEqual(words(book, "quote.xlsx"), "This workbook is too large to import here.")
    }

    func testAFileIsReadFromItsPlace() throws {
        let place = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".csv")
        defer { try? FileManager.default.removeItem(at: place) }
        try Data("Item,Price\nResearch,1250".utf8).write(to: place)
        XCTAssertEqual(try SheetFile.read(place, room: 50).lines.map(\.unitPrice), ["1250"])
        try Data(count: SheetFile.largest + 1).write(to: place)
        XCTAssertThrowsError(try SheetFile.read(place, room: 50)) { XCTAssertEqual(($0 as? SheetFile.Problem)?.words, "That file is over 2 MB. Import a smaller sheet.") }
    }
}
