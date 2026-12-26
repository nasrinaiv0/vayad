import Foundation

/// What a client reads: the person's words, then the facts as they are today. The web app has the same rules in
/// features/send/message.ts, and both pass the cases of contracts/messages/cases.json.
struct ReminderText: Equatable, Sendable {
    /// Viber cuts anything longer, without saying so.
    static let viberLimit = 200
    let words, business: String
    /// The estimate's number, or "Estimate".
    let label: String
    let currency, balance, dueDate: String
    let payments: [PaymentMethod]

    var full: String { Self.joined([words, facts(label), PaymentMethod.text(payments), business]) }

    /// The same reminder where only a few words fit. The amount and the date always stay.
    func short(limit: Int = viberLimit) -> String {
        let end = Self.joined([facts(Self.cut(label, 40)), Self.cut(business, 40)])
        return Self.joined([Self.cut(words.trimmingCharacters(in: .whitespacesAndNewlines), limit - end.utf16.count - 2), end])
    }

    private func facts(_ label: String) -> String { "\(label): \(currency) \(amount), due \(Dates.long(dueDate))" }

    /// "1200.00" as "1,200.00". By text, so no amount is rounded and a client reads the same whoever writes.
    private var amount: String {
        let parts = balance.split(separator: ".", maxSplits: 1).map { String($0) }
        guard let whole = parts.first, whole.allSatisfy({ $0.isASCII && $0.isNumber }) else { return balance }
        var grouped = ""
        for (place, digit) in whole.enumerated() {
            if place > 0, (whole.count - place).isMultiple(of: 3) { grouped += "," }
            grouped.append(digit)
        }
        let written = parts.count == 2 ? parts[1] : "", digits = max(written.count, Money.minorDigits[currency] ?? 2)
        let cents = written.padding(toLength: digits, withPad: "0", startingAt: 0)
        return cents.isEmpty ? grouped : grouped + "." + cents
    }

    private static func joined(_ parts: [String]) -> String {
        parts.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }.joined(separator: "\n\n")
    }

    /// Never cuts through a letter that takes two places.
    private static func cut(_ text: String, _ limit: Int) -> String {
        guard text.utf16.count > limit else { return text }
        var kept = String.UnicodeScalarView(), length = 0
        for letter in text.unicodeScalars {
            let size = UTF16.width(letter)
            if length + size >= limit { break }
            kept.append(letter)
            length += size
        }
        return String(String(kept).reversed().drop { $0.isWhitespace }.reversed()) + "…"
    }
}
