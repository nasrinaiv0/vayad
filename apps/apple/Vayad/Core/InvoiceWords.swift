import Foundation

/// What an invoice is called, wherever a person reads it: on the page, in a message, as a file. The same rules as
/// `invoice_words.py` in the service and `documentTitle.ts` in the web app. The words are the client's, so the app's
/// language never changes them.
enum InvoiceWords {
    static let title = "Invoice"
    static let titleLimit = 40
    /// Longer titles go on two lines, where they can stay large.
    private static let oneLine = 10
    /// The room one capital needs, in letter heights, then the usual size and the room, in hundredths of the page's width.
    private static let letter = 0.82, usual = 4.2
    static let titleRoom = 28.0

    /// "Invoice INV-0103", with the person's own title when they chose one.
    static func name(title: String?, number: String) -> String {
        let number = number.trimmed
        return number.isEmpty ? title ?? Self.title : (title ?? Self.title) + " " + number
    }

    /// An invoice in a sentence, such as "Invoice INV-7". A number that already says so isn't given the word twice.
    static func mention(_ label: String) -> String {
        let label = label.trimmed, first = label.lowercased()
        if ["", "invoice", "estimate"].contains(first) { return title }
        return first.hasPrefix("invoice ") ? label : title + " " + label
    }

    /// The subject of an email about an invoice, such as "Invoice INV-7 from NasrinAI Software Development".
    static func subject(_ label: String, from business: String) -> String {
        let business = business.trimmed
        return business.isEmpty ? mention(label) : mention(label) + " from " + business
    }

    /// "invoice-INV-0103", without the ending. A file name takes only letters, digits, - and _.
    static func file(number: String) -> String {
        let plain = number.replacing(#/[^A-Za-z0-9_\-]+/#, with: "-").trimmingCharacters(in: ["-"]).prefix(40)
        return plain.isEmpty ? "invoice" : "invoice-" + plain
    }

    /// The lines of a printed title and their size.
    static func lines(_ title: String) -> (lines: [String], size: Double) {
        let words = title.split(whereSeparator: \.isWhitespace).map(String.init)
        let whole = words.joined(separator: " ")
        var lines = [whole]
        if whole.unicodeScalars.count > oneLine, words.count > 1 {
            let breaks = (1..<words.count).map { [words[..<$0].joined(separator: " "), words[$0...].joined(separator: " ")] }
            lines = breaks.min { longest($0) < longest($1) } ?? lines
        }
        return (lines, min(usual, titleRoom / (Double(max(1, longest(lines))) * letter)))
    }

    private static func longest(_ lines: [String]) -> Int { lines.map(\.unicodeScalars.count).max() ?? 0 }

    /// How the page says when to pay, in one sentence for its foot.
    static func pay(_ terms: String) -> String {
        guard !terms.isEmpty else { return "Thank you." }
        let words = terms.lowercased()
        return words.hasPrefix("net ") ? "Payment is due \(words) from the invoice date." : "Payment is \(words)."
    }
}
