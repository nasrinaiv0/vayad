import Foundation
import XCTest
@testable import Vayad

/// The same sheets and answers as apps/web/tests/line-import.spec.ts.
final class ItemSheetTests: XCTestCase {
    private func sheet(_ text: String, room: Int = 50) throws -> ItemSheet {
        try XCTUnwrap(ItemSheet(name: "quote.csv", cells: ItemSheet.cells(of: text), room: room))
    }

    private func reasons(_ sheet: ItemSheet) -> [Int: String] {
        Dictionary(uniqueKeysWithValues: sheet.rows.compactMap { if case .skipped(_, let reason) = $0.outcome { ($0.id, reason) } else { nil } })
    }

    func testANumberCellOfAWorkbookIsNeverTakenForThousands() {
        for place in ["id_ID", "de_DE", "en_PH"] {
            let locale = Locale(identifier: place)
            XCTAssertEqual(ItemSheet.number(ItemSheet.exact("2.125"), locale: locale), "2.125", place)
            XCTAssertEqual(ItemSheet.number(ItemSheet.exact("15"), locale: locale), "15", place)
            XCTAssertEqual(ItemSheet.number(ItemSheet.exact("0.30000000000000004"), locale: locale), "0.3", place)
            XCTAssertEqual(ItemSheet.number(ItemSheet.exact("15000"), locale: locale), "15000", place)
        }
    }

    func testNumbersAreReadExactly() {
        for (cell, number) in ["₱12,000.00": "12000", "1.234,50": "1234.5", "1 234,5": "1234.5", "1\u{00A0}234,5": "1234.5", "USD 99.90": "99.9", "99.90 EUR": "99.9",
                               "12%": "12", "0.10": "0.1", "007": "7", "0": "0", "1,234": "1234", "1,234,567": "1234567", "1.234.567": "1234567", "0,5": "0.5"] {
            XCTAssertEqual(ItemSheet.number(cell), number, cell)
        }
        for cell in ["-5", "(5.00)", "abc", "", "1,2,3", "1.2.3", "٣"] { XCTAssertNil(ItemSheet.number(cell), cell) }
        // A dot before three digits follows the person's own format. A word that is no currency makes it no number.
        XCTAssertEqual(ItemSheet.number("15.000", locale: Locale(identifier: "id_ID")), "15000")
        XCTAssertEqual(ItemSheet.number("15.000", locale: Locale(identifier: "en_PH")), "15")
        XCTAssertEqual(ItemSheet.number("0.125", locale: Locale(identifier: "de_DE")), "0.125")
        for cell in ["5 mil", "2 mio", "5mil"] { XCTAssertNil(ItemSheet.number(cell), cell) }
    }

    func testCellsKeepQuotesCommasAndLines() throws {
        let text = "\u{FEFF}Item,Quantity,Price\r\n\"Design, logo\",2,\"1,500.00\"\r\n\"Two\nlines\",1,10\r\n"
        XCTAssertEqual(ItemSheet.cells(of: text), [["Item", "Quantity", "Price"], ["Design, logo", "2", "1,500.00"], ["Two\nlines", "1", "10"]])
        XCTAssertEqual(ItemSheet.cells(of: "a;\"say \"\"hi\"\"\";3"), [["a", "say \"hi\"", "3"]])
        let found = try sheet(text)
        XCTAssertTrue(found.hasTitles)
        XCTAssertEqual(found.names, ["Item", "Quantity", "Price"])
        XCTAssertEqual(found.lines.map { [$0.description, $0.quantity, $0.unitPrice] }, [["Design, logo", "2", "1500"], ["Two\nlines", "1", "10"]])
    }

    func testRowsWithoutTitlesAndRowsThatAreNoItems() throws {
        let text = "Logo\t1\t500\nSubtotal\t\t500\nBroken\t1\tlots\nNegative\t-1\t5"
        let found = try sheet(text)
        XCTAssertFalse(found.hasTitles)
        XCTAssertEqual(found.lines.map(\.description), ["Logo"])
        XCTAssertEqual(reasons(found), [2: "summary row (total or tax)", 3: "“lots” is not a price", 4: "quantity must be more than 0"])
        XCTAssertEqual(found.names, ["Column A", "Column B", "Column C"])
        let full = try sheet(text, room: 0)
        XCTAssertEqual([full.lines.count, full.over, full.skipped], [0, 1, 3])
    }

    func testAWholeSheetWithItsTitleRows() throws {
        let found = try sheet("Invoice for,River Lane Studio,,,,\nDescription,Qty,Unit,Unit price (PHP),Discount %,Tax %\nBrand identity,1,project,\"12,000.00\",0,12\n"
                              + "Menu design,2,page,1750,10,120\nNotes: thank you,,,,,\nDate night package,,,900,,\nTotal due (PHP):,,,15500,,\n")
        XCTAssertEqual(found.lines.map(\.description), ["Brand identity", "Date night package"])
        XCTAssertEqual(found.lines.first.map { [$0.unit, $0.unitPrice, $0.discountPercent, $0.taxPercent] }, ["project", "12000", "0", "12"])
        XCTAssertEqual(reasons(found), [4: "tax must be 0–100", 5: "invoice detail, not an item", 7: "summary row (total or tax)"], "Rows count from the top of the sheet")
    }

    func testThePersonChoosesTheColumns() throws {
        var found = try sheet("Item,Hours,Rate,Old rate\nResearch,6,\"1.250,00\",900")
        XCTAssertEqual(found.lines.first?.unitPrice, "1250")
        found.use(3, for: .price)
        XCTAssertEqual(found.lines.first?.unitPrice, "900")
        found.use(nil, for: .price)
        XCTAssertEqual(reasons(found), [2: "no unit price"])
        found.readTitles(false)
        XCTAssertEqual(found.rows.count, 2)
        XCTAssertNil(ItemSheet(name: "empty.csv", cells: ItemSheet.cells(of: " , \n\n"), room: 50))
    }
}
