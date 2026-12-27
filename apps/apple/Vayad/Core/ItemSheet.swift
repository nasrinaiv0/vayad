import Foundation

/// The rows of a spreadsheet as items for an invoice, with the rules of the web app
/// (apps/web/src/features/invoices/lineImport/table.ts). Nothing here calculates money: every value stays the text of
/// an exact number, and the service checks and adds up each line.
struct ItemSheet: Hashable {
    enum Field: CaseIterable { case description, quantity, unit, price, discount, tax }
    enum Outcome: Hashable { case ready(DraftLine), over(DraftLine), skipped(String, reason: String) }

    struct Row: Hashable, Identifiable {
        /// Its number in the sheet, counted from 1.
        let id: Int
        let outcome: Outcome
    }

    static let mostRows = 1000
    private static let longestCell = 400

    /// The file and the sheet, or "Pasted cells".
    let name: String
    /// How many items still fit on the invoice.
    let room: Int
    /// The table, without the title rows above it.
    private let table: [[String]]
    private let above: Int
    private(set) var hasTitles: Bool
    private(set) var columns: [Field: Int]
    private(set) var rows: [Row] = []

    init?(name: String, cells: [[String]], room: Int) {
        let cells = Self.tidy(cells)
        guard !cells.isEmpty else { return nil }
        // Words such as "Invoice for River Lane Studio" above the table belong to the invoice, not to an item.
        above = cells.prefix(25).firstIndex(where: Self.isTitles) ?? 0
        table = Array(cells[above...])
        hasTitles = Self.isTitles(table[0])
        columns = Self.guess(table, hasTitles)
        self.name = name
        self.room = room
        read()
    }

    // MARK: What the person sees

    var lines: [DraftLine] { rows.compactMap { if case .ready(let line) = $0.outcome { line } else { nil } } }
    var skipped: Int { rows.reduce(0) { if case .skipped = $1.outcome { $0 + 1 } else { $0 } } }
    var over: Int { rows.reduce(0) { if case .over = $1.outcome { $0 + 1 } else { $0 } } }

    /// The names of the columns, from the first row or as letters.
    var names: [String] {
        (0..<(table.map(\.count).max() ?? 0)).map { index in
            if hasTitles, table[0].indices.contains(index), !table[0][index].isEmpty { return table[0][index] }
            return String(localized: "Column \(String(UnicodeScalar(UInt8(65 + index % 26))))")
        }
    }

    // MARK: What the person changes

    mutating func readTitles(_ on: Bool) {
        hasTitles = on
        columns = Self.guess(table, on)
        read()
    }

    mutating func use(_ column: Int?, for field: Field) {
        columns[field] = column
        read()
    }

    // MARK: Reading

    private mutating func read() {
        var count = 0
        rows = table.enumerated().dropFirst(hasTitles ? 1 : 0).map { index, cells in
            var outcome = outcome(cells)
            if case .ready(let line) = outcome {
                count += 1
                if count > room { outcome = .over(line) }
            }
            return Row(id: above + index + 1, outcome: outcome)
        }
    }

    /// A row that can't become an item says why. Nothing is guessed.
    private func outcome(_ cells: [String]) -> Outcome {
        func cell(_ field: Field) -> String { columns[field].flatMap { cells.indices.contains($0) ? cells[$0] : nil } ?? "" }
        func skip(_ reason: String) -> Outcome { .skipped(cells.filter { !$0.isEmpty }.joined(separator: " · "), reason: reason) }
        var line = DraftLine(description: cell(.description).fitted(to: 200))
        let label = line.description.isEmpty ? cells.first { !$0.isEmpty } ?? "" : line.description
        if label.fits(Self.total, .caseInsensitive) { return skip(String(localized: "summary row (total or tax)")) }
        if label.fits(Self.detail, .caseInsensitive) { return skip(String(localized: "invoice detail, not an item")) }
        let asked = cell(.price)
        guard let price = Self.number(asked) else {
            return skip(asked.isEmpty ? String(localized: "no unit price") : String(localized: "“\(String(asked.prefix(24)))” is not a price"))
        }
        let quantity = cell(.quantity).isEmpty ? "1" : Self.number(cell(.quantity))
        guard let quantity, quantity != "0" else { return skip(String(localized: "quantity must be more than 0")) }
        guard let discount = Self.percent(cell(.discount)) else { return skip(String(localized: "discount must be 0–100")) }
        guard let tax = Self.percent(cell(.tax)) else { return skip(String(localized: "tax must be 0–100")) }
        (line.quantity, line.unit, line.unitPrice) = (quantity, cell(.unit).fitted(to: 16), price)
        (line.discountPercent, line.taxPercent) = (discount, tax)
        return .ready(line)
    }

    /// Rows such as "Total" and "VAT" say what the items come to. They are not items.
    private static let total = #"(sub[\s-]?total|(grand |net )?total( amount)?( due| payable)?|balance( due)?|amount (due|payable)|vat|tax|sales tax|gst)\s*(\([^)]*\))?\s*([A-Z]{3})?\s*[:：]?"#
    /// A row such as "Client: River Lane Studio" belongs to the invoice. Only a whole label counts, so "Date night package" is an item.
    private static let detail = #"(bill(ed)? to|invoice (to|for)|prepared for|client|customer|company|invoice date|issue date|date|due date|due|payment terms|terms|notes?|memo|remarks|currency)\s*([:：].*)?"#

    private static let titles: [Field: Set<String>] = [
        .description: ["description", "desc", "item", "items", "item name", "name", "product", "service", "details", "particulars", "line item"],
        .quantity: ["qty", "quantity", "quantities", "hours", "hrs", "units", "count", "no. of units", "no of units", "pcs", "days"],
        .unit: ["unit", "units of measure", "uom", "unit of measure", "measure"],
        .price: ["unit price", "price", "rate", "unit cost", "cost", "price each", "each", "amount", "unit rate", "price per unit"],
        .discount: ["discount", "discount %", "discount percent", "disc", "disc %"],
        .tax: ["tax", "tax %", "tax rate", "vat", "vat %", "gst", "gst %", "sales tax"]
    ]

    /// "Unit_Price (PHP)" is the title "unit price".
    private static func title(_ cell: String) -> String {
        let plain = cell.lowercased().replacingOccurrences(of: #"[_\s]+"#, with: " ", options: .regularExpression)
        return plain.replacingOccurrences(of: #"\s*\(.*\)\s*$"#, with: "", options: .regularExpression).trimmed
    }

    private static func isTitles(_ row: [String]) -> Bool {
        row.contains { cell in titles.values.contains { $0.contains(title(cell)) } } && !row.contains { number($0) != nil }
    }

    /// Which column holds what: from the titles, or else the first words, then a quantity and a price.
    private static func guess(_ table: [[String]], _ hasTitles: Bool) -> [Field: Int] {
        var found: [Field: Int] = [:]
        if hasTitles {
            for field in Field.allCases {
                found[field] = table[0].indices.first { !found.values.contains($0) && titles[field, default: []].contains(title(table[0][$0])) }
            }
            return found
        }
        let sample = table.prefix(20)
        let numbers = (0..<(table.map(\.count).max() ?? 0)).filter { column in
            let filled = sample.compactMap { $0.indices.contains(column) && !$0[column].isEmpty ? $0[column] : nil }
            // One word among the numbers doesn't hide the column.
            return !filled.isEmpty && filled.filter { number($0) != nil }.count * 10 >= filled.count * 6
        }
        found[.description] = (0..<(table.map(\.count).max() ?? 0)).first { !numbers.contains($0) }
        if numbers.count > 1 { (found[.quantity], found[.price]) = (numbers[0], numbers[1]) } else { found[.price] = numbers.first }
        return found
    }

    // MARK: Numbers and cells

    /// A number of a sheet as exact text, or nil. It takes currency signs and codes, %, spaces, and both "1,234.50" and "1.234,50".
    /// "15.000" is fifteen thousand where the person's own numbers have a dot between thousands, and 15 anywhere else.
    static func number(_ cell: String, locale: Locale = .current) -> String? {
        var text = cell.filter { !$0.isWhitespace }
        // Another word beside it, as in "5 mil", is no number.
        if let code = text.range(of: "^[A-Za-z]{3}(?=[0-9.,])|[A-Za-z]{3}$", options: .regularExpression), Money.minorDigits[text[code].uppercased()] != nil {
            text.removeSubrange(code)
        }
        text.removeAll { "%$€£¥₱₹₩₦₫฿₺₴₽¢".contains($0) }
        if let dot = text.lastIndex(of: "."), let comma = text.lastIndex(of: ",") {
            text = text.replacingOccurrences(of: dot > comma ? "," : ".", with: "").replacingOccurrences(of: ",", with: ".")
        } else if text.contains(",") {
            // "1,234,567" has thousands. One comma with other digits behind it is a decimal mark.
            text = text.replacingOccurrences(of: ",", with: text.fits(#"[0-9]{1,3}(,[0-9]{3})+"#) ? "" : text.fits("[0-9]+,[0-9]{1,4}") ? "." : " ")
        } else if text.fits(#"[0-9]{1,3}(\.[0-9]{3}){2,}"#) || (text.fits(#"[1-9][0-9]{0,2}\.[0-9]{3}"#) && locale.groupingSeparator == ".") {
            text = text.replacingOccurrences(of: ".", with: "")
        }
        guard text.fits(#"[0-9]+(\.[0-9]+)?"#) else { return nil }
        let parts = text.split(separator: ".")
        let whole = parts[0].drop { $0 == "0" }, fraction = parts.count > 1 ? String(parts[1]).replacingOccurrences(of: "0+$", with: "", options: .regularExpression) : ""
        return (whole.isEmpty ? "0" : String(whole)) + (fraction.isEmpty ? "" : "." + fraction)
    }

    /// A number cell of a workbook as text. Excel keeps 0.3 as 0.30000000000000004 and shows 15 digits, so this does too.
    /// The number is exact: with a fourth decimal, 2.125 is not taken for two thousand where a dot stands between thousands.
    static func exact(_ value: String) -> String {
        guard let text = Double(value).map({ String(format: "%.15g", $0) }) else { return value }
        return text.fits(#"[0-9]{1,3}\.[0-9]{3}"#) ? text + "0" : text
    }

    private static func percent(_ cell: String) -> String? {
        if cell.isEmpty { return "0" }
        guard let value = number(cell), let size = Decimal(string: value, locale: Locale(identifier: "en_US_POSIX")), size <= 100 else { return nil }
        return value
    }

    /// The cells of a CSV or TSV text, or of what someone copied from a spreadsheet. The first line shows what stands between them.
    static func cells(of text: String) -> [[String]] {
        let letters = Array(text.unicodeScalars.drop { $0 == "\u{FEFF}" })
        let first = letters.prefix { $0 != "\n" && $0 != "\r" }
        let counts = (["\t", ";", ","] as [UnicodeScalar]).map { mark in (mark, first.filter { $0 == mark }.count) }
        let mark = counts.reduce(counts[0]) { $1.1 > $0.1 ? $1 : $0 }.0
        var rows = [[String]](), row = [String](), cell = String.UnicodeScalarView(), isQuoted = false, at = 0
        func next(_ letter: UnicodeScalar) -> Bool { at + 1 < letters.count && letters[at + 1] == letter }
        func close() {
            row.append(String(cell))
            cell = .init()
        }
        while at < letters.count, rows.count < mostRows {
            let letter = letters[at]
            if isQuoted {
                if letter != "\"" { cell.append(letter) } else if next("\"") { cell.append(letter); at += 1 } else { isQuoted = false }
            } else if letter == "\"", cell.isEmpty {
                isQuoted = true
            } else if letter == mark {
                close()
            } else if letter == "\n" || letter == "\r" {
                if letter == "\r", next("\n") { at += 1 }
                close()
                rows.append(row)
                row = []
            } else { cell.append(letter) }
            at += 1
        }
        if !cell.isEmpty || !row.isEmpty { close(); rows.append(row) }
        return rows
    }

    /// Cells without spaces around them and signs that nobody sees, and no empty rows.
    private static func tidy(_ rows: [[String]]) -> [[String]] {
        rows.prefix(mostRows).map { row in
            row.map { $0.replacingOccurrences(of: #"[\x00-\x08\x0B-\x1F\x7F]"#, with: "", options: .regularExpression).trimmed.fitted(to: longestCell) }
        }
        .filter { $0.contains { !$0.isEmpty } }
    }
}

private extension String {
    /// The whole text has this shape.
    func fits(_ pattern: String, _ options: String.CompareOptions = []) -> Bool {
        range(of: "^(?:\(pattern))$", options: options.union(.regularExpression)) != nil
    }
}

extension DraftStore {
    private var kept: [DraftLine] { lines.count == 1 && lines[0].isBlank ? [] : lines }

    /// How many items still fit. The empty first line doesn't count.
    var room: Int { DraftForm.mostLines - kept.count }

    /// Adds items after the ones that are there. They take the place of the empty first line.
    func add(_ items: [DraftLine]) {
        let fresh = items.prefix(room)
        if !fresh.isEmpty { lines = kept + fresh }
    }
}
