import Compression
import Foundation
import UniformTypeIdentifiers

/// The cells of a file that someone chose, read on this device. The file itself goes nowhere.
/// The limits and the words are those of the web app (LineImportDialog.tsx and xlsx.ts).
enum SheetFile {
    struct Problem: Error, Equatable { let words: String }

    static let types = ["csv", "tsv", "txt", "xlsx"].compactMap { UTType(filenameExtension: $0) }
    static let largest = 2 * 1024 * 1024

    static func read(_ place: URL, room: Int) throws -> ItemSheet {
        let isOpen = place.startAccessingSecurityScopedResource()
        defer { if isOpen { place.stopAccessingSecurityScopedResource() } }
        // The address remembers the size it was asked for before, and the file may have changed since.
        var place = place
        place.removeAllCachedResourceValues()
        guard let size = try? place.resourceValues(forKeys: [.fileSizeKey]).fileSize else { throw unreadable }
        guard size <= largest else { throw Problem(words: String(localized: "That file is over 2 MB. Import a smaller sheet.")) }
        guard let data = try? Data(contentsOf: place) else { throw unreadable }
        return try read(data, name: place.lastPathComponent, room: room)
    }

    static func read(_ data: Data, name: String, room: Int) throws -> ItemSheet {
        var name = name, cells = [[String]]()
        switch (name as NSString).pathExtension.lowercased() {
        case "xlsx":
            var book = try Workbook(data)
            let first = try book.firstSheet()
            (name, cells) = (name + " · " + first.name, first.cells)
        case "csv", "tsv", "txt": cells = ItemSheet.cells(of: String(decoding: data, as: UTF8.self))
        default: throw Problem(words: String(localized: "Choose a CSV, TSV, text or Excel (.xlsx) file."))
        }
        guard let sheet = ItemSheet(name: name, cells: cells, room: room) else {
            throw Problem(words: String(localized: "That sheet has no rows to import."))
        }
        return sheet
    }

    private static var unreadable: Problem { Problem(words: String(localized: "That file could not be read. Save it as CSV and try again.")) }
}

/// An Excel workbook is a ZIP file with XML parts. The limits stop a file that was made to fill the memory.
private struct Workbook {
    private struct Part { let method, start, packed, size: Int }
    typealias Problem = SheetFile.Problem
    private static let mostParts = 2000
    private static let lastColumn = 200

    private let bytes: [UInt8]
    private var parts: [String: Part] = [:]
    /// What may still be unpacked.
    private var left = 24 * 1024 * 1024

    init(_ data: Data) throws {
        bytes = [UInt8](data)
        // The list of the parts is at the end, before a comment of at most 65,535 bytes.
        let last = bytes.count - 22
        guard last >= 0, let end = stride(from: last, through: max(0, last - 0xFFFF), by: -1).first(where: { Array(bytes[$0..<$0 + 4]) == [0x50, 0x4B, 5, 6] })
        else { throw Self.noWorkbook }
        let count = try number(end + 10, 2)
        guard count <= Self.mostParts else { throw Problem(words: String(localized: "This workbook has too many parts to read.")) }
        var at = try number(end + 16, 4)
        for _ in 0..<count {
            guard try number(at, 4) == 0x0201_4B50 else { throw Self.damaged }
            let long = try number(at + 28, 2), name = String(decoding: try slice(at + 46, long), as: UTF8.self)
            parts[name] = try Part(method: number(at + 10, 2), start: number(at + 42, 4), packed: number(at + 20, 4), size: number(at + 24, 4))
            at += try 46 + long + number(at + 30, 2) + number(at + 32, 2)
        }
    }

    mutating func firstSheet() throws -> (name: String, cells: [[String]]) {
        guard let book = try part("xl/workbook.xml") else { throw Self.noWorkbook }
        var name = "Sheet1", id: String?, isFirst = true
        try Reader.read(book) { tag, about in
            guard tag == "sheet", isFirst else { return }
            isFirst = false
            name = about["name"] ?? name
            id = about.first { $0.key.hasSuffix(":id") }?.value
        }
        var target = "xl/worksheets/sheet1.xml"
        if let id, let links = try part("xl/_rels/workbook.xml.rels") {
            try Reader.read(links) { tag, about in
                guard tag == "Relationship", about["Id"] == id, let path = about["Target"] else { return }
                target = path.hasPrefix("/") ? String(path.dropFirst()) : "xl/" + (path.hasPrefix("./") ? String(path.dropFirst(2)) : path)
            }
        }
        guard let sheet = try part(target) else { throw Problem(words: String(localized: "The first sheet of this workbook is empty.")) }
        return (name, try Self.cells(sheet, words: try part("xl/sharedStrings.xml").map(Self.words) ?? []))
    }

    // MARK: The parts of the file

    private mutating func part(_ name: String) throws -> Data? {
        guard let part = parts[name] else { return nil }
        guard part.size <= left else { throw Problem(words: String(localized: "This workbook is too large to import here.")) }
        left -= part.size
        guard try number(part.start, 4) == 0x0403_4B50 else { throw Self.damaged }
        let packed = try slice(part.start + 30 + number(part.start + 26, 2) + number(part.start + 28, 2), part.packed)
        switch part.method {
        case 0: return Data(packed)
        case 8:
            guard part.size > 0, !packed.isEmpty else { return Data() }
            // It never writes more than the size the file gives, whatever is packed in it.
            var plain = [UInt8](repeating: 0, count: part.size)
            let count = compression_decode_buffer(&plain, part.size, Array(packed), packed.count, nil, COMPRESSION_ZLIB)
            guard count == part.size else { throw Self.damaged }
            return Data(plain)
        default: throw Problem(words: String(localized: "This workbook uses compression Vayad cannot read."))
        }
    }

    private func slice(_ start: Int, _ count: Int) throws -> ArraySlice<UInt8> {
        guard start >= 0, count >= 0, start + count <= bytes.count else { throw Self.damaged }
        return bytes[start..<start + count]
    }

    /// The smallest part of a number comes first.
    private func number(_ start: Int, _ count: Int) throws -> Int {
        try slice(start, count).reversed().reduce(0) { $0 << 8 | Int($1) }
    }

    private static var noWorkbook: Problem { Problem(words: String(localized: "This is not an Excel workbook (.xlsx).")) }
    static var damaged: Problem { Problem(words: String(localized: "This workbook is damaged.")) }

    // MARK: The cells

    private static func words(_ data: Data) throws -> [String] {
        var words = [String]()
        try Reader.read(data) { tag, _ in
            if tag == "si" { words.append("") }
        } close: { tag, text in
            if tag == "t", !words.isEmpty { words[words.count - 1] += text }
        }
        return words
    }

    private static func cells(_ data: Data, words: [String]) throws -> [[String]] {
        var rows = [[String]](), column = -1, kind = "", value = "", inside = ""
        try Reader.read(data) { tag, about in
            switch tag {
            case "row" where rows.count <= ItemSheet.mostRows:
                rows.append([])
                column = -1
            case "c":
                column = about["r"].map(place) ?? column + 1
                (kind, value, inside) = (about["t"] ?? "", "", "")
            default: break
            }
        } close: { tag, text in
            switch tag {
            case "v": value = text
            case "t": inside += text
            case "c" where !rows.isEmpty && rows.count <= ItemSheet.mostRows && (0...lastColumn).contains(column):
                let last = rows.count - 1
                rows[last] += Array(repeating: "", count: max(0, column + 1 - rows[last].count))
                rows[last][column] = switch kind {
                case "s": Int(value).flatMap { words.indices.contains($0) ? words[$0] : nil } ?? ""
                case "inlineStr": inside
                case "b": value == "1" ? "TRUE" : "FALSE"
                case "str", "e": value
                default: plain(value)
                }
            default: break
            }
        }
        return rows
    }

    /// The column of "C7" is 2.
    private static func place(_ cell: String) -> Int {
        cell.unicodeScalars.prefix { ("A"..."Z").contains($0) }.reduce(0) { min($0, lastColumn + 1) * 26 + Int($1.value) - 64 } - 1
    }

    /// Excel keeps 0.3 as 0.30000000000000004. It shows 15 digits, so this does too.
    private static func plain(_ value: String) -> String { Double(value).map { String(format: "%.15g", $0) } ?? value }
}

/// Goes through an XML part from its start to its end. It never loads anything from elsewhere.
private final class Reader: NSObject, XMLParserDelegate {
    private let open: (String, [String: String]) -> Void
    private let close: (String, String) -> Void
    private var text = ""

    private init(_ open: @escaping (String, [String: String]) -> Void, _ close: @escaping (String, String) -> Void) {
        self.open = open
        self.close = close
    }

    static func read(_ data: Data, open: (String, [String: String]) -> Void, close: (String, String) -> Void = { _, _ in }) throws {
        try withoutActuallyEscaping(open) { open in
            try withoutActuallyEscaping(close) { close in
                let reader = Reader(open, close), parser = XMLParser(data: data)
                parser.shouldProcessNamespaces = true
                parser.delegate = reader
                guard parser.parse() else { throw Workbook.damaged }
            }
        }
    }

    func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String] = [:]) {
        text = ""
        open(name, attributes)
    }

    func parser(_ parser: XMLParser, foundCharacters string: String) { text += string }

    func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
        close(name, text)
        text = ""
    }
}
