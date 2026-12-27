import Foundation

/// The numbers in a typed sentence, and what the words around each one say it is.
struct SentenceNumbers {
    enum Role { case quantity, price, other }
    struct Found {
        let text: String
        let value: Decimal
        let role: Role
        /// The words say this is the price of one: "at 500", "500 each", "500/hour".
        let perUnit: Bool
        var used = false
    }

    private(set) var found = [Found]()
    private(set) var termsDays: Int?
    private(set) var dueIsUnclear = false

    private static let words: [String: Int] = [
        "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
        "eleven": 11, "twelve": 12, "fifteen": 15, "twenty": 20, "thirty": 30]
    private static let units: Set<String> = ["hour", "hours", "hr", "hrs", "h", "day", "days", "week", "weeks", "month", "months",
        "piece", "pieces", "pc", "pcs", "set", "sets", "unit", "units", "session", "sessions", "page", "pages", "item", "items", "x"]
    private static let joining: Set<String> = ["for", "per", "each", "and", "or", "to", "on", "with", "plus", "due", "net", "total",
        "in", "by", "less", "off", "discount", "tax", "vat"]

    init(_ text: String, currencies: [String], today: Date, locale: Locale) {
        let lower = text.lowercased()
        let names = Self.words.keys.sorted { $0.count > $1.count }.joined(separator: "|")
        // "all" and "try" are words as well as codes, so in small letters only everyday codes count.
        let codes = currencies.filter { InvoiceIdea.everyday.contains($0) || text.contains($0) }.map { $0.lowercased() }
        let signs = (["[₱€£¥$]"] + codes.map { $0 + #"(?=\s?\d)"# }).joined(separator: "|")
        let pattern = #"(?<![\p{L}\d.,/%-])(?:(?<mark>"# + signs + #")\s?)?(?:(?<digits>\d[\d.,]*\d|\d)(?<kilo>k\b)?|(?<word>"# + names +
            #")\b)(?<tail>\s?%|[/-]\d)?"#
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return }
        for match in regex.matches(in: lower, range: NSRange(lower.startIndex..., in: lower)) {
            func part(_ name: String) -> String? { Range(match.range(withName: name), in: lower).map { String(lower[$0]) } }
            guard let whole = Range(match.range, in: lower), part("tail") == nil else { continue }
            let shown = part("digits").map { $0 + (part("kilo") ?? "") } ?? part("word") ?? ""
            let value: Decimal?
            if let digits = part("digits") {
                value = Self.decimal(digits, locale: locale).map { part("kilo") == nil ? $0 : $0 * 1000 }
            } else { value = part("word").flatMap { Self.words[$0] }.map { Decimal($0) } }
            let before = lower[..<whole.lowerBound].split { !$0.isLetter && $0 != "@" && $0 != "×" }.suffix(3).map(String.init)
            let after = lower[whole.upperBound...]
            let next = String(after.drop { $0 == " " }.prefix { $0.isLetter })

            if let first = before.firstIndex(where: { ["due", "net", "within", "payable", "terms"].contains($0) }),
               before[(first + 1)...].allSatisfy({ ["in", "within", "the", "next", "on", "by"].contains($0) || Self.isMonth($0) }),
               next.isEmpty || Self.isMonth(next) || Self.span(next) != nil || Self.joining.contains(next) {
                // "Due 15 January" is a day and not a number of days, so the person says how long.
                let isDate = Self.isMonth(next) || before[(first + 1)...].contains { ["on", "by"].contains($0) || Self.isMonth($0) }
                setTerms(isDate ? nil : value, Self.span(next) ?? .day, today: today)
                continue
            }
            let rest = after.drop { $0 == " " }
            let marked = part("mark") != nil
            let perUnit = ["at", "@", "x", "×"].contains(before.last ?? "") || lower[..<whole.lowerBound].hasSuffix("@") ||
                ["each", "per", "apiece"].contains(next) || (rest.first == "/" && rest.dropFirst().first?.isLetter == true)
            let role: Role = marked || perUnit ? .price : Self.units.contains(next) ? .quantity :
                next.isEmpty || Self.joining.contains(next) || before.last == "for" || next.count < 2 ? .other : .quantity
            found.append(Found(text: shown, value: value ?? .nan, role: role, perUnit: perUnit))
        }
        if termsDays == nil && !dueIsUnclear { readDueWords(lower, today: today) }
    }

    /// Marks the number used and returns it as plain text, or nil when the sentence does not support it.
    mutating func take(_ text: String, as role: Role, locale: Locale, where fits: (Found) -> Bool = { _ in true }) -> String? {
        let wanted = text.trimmingCharacters(in: .whitespaces).lowercased()
        guard let value = Self.decimal(wanted, locale: locale) ?? Money.decimal(string: wanted, digits: 4) ??
                Self.words[wanted].map({ Decimal($0) }) else { return nil }
        guard let index = found.firstIndex(where: { !$0.used && $0.value == value && ($0.role == role || $0.role == .other) && fits($0) })
        else { return nil }
        found[index].used = true
        return "\(value)"
    }

    var leftOver: [String] { found.filter { !$0.used }.map(\.text) }

    /// "1.500" is 1500 in one place and 1.50 in another. An unclear one is refused.
    static func decimal(_ text: String, locale: Locale) -> Decimal? {
        func matches(_ pattern: String) -> Bool { text.range(of: "^(?:\(pattern))$", options: .regularExpression) != nil }
        // 1500,50 and 1.500,50 have cents everywhere, and so have 1500.50 and 1,500.50. The person's own format decides the rest.
        let comma = matches(#"\d+,\d{1,2}|\d{1,3}(?:\.\d{3})+,\d{1,2}|\d{1,3}(?:\.\d{3}){2,}"#)
            || (locale.decimalSeparator == "," && !matches(#"\d+\.\d{1,2}|\d{1,3}(?:,\d{3})+\.\d{1,2}|\d{1,3}(?:,\d{3}){2,}"#))
        let (group, point) = comma ? (#"\."#, ",") : (",", #"\."#)
        guard text.count <= 18, matches(#"\d{1,3}(?:\#(group)\d{3})+(?:\#(point)\d{1,4})?|\d+(?:\#(point)\d{1,4})?"#),
              !matches(#"[1-9]\d{0,2}\#(point)\d{3}"#) else { return nil }
        let plain = text.replacingOccurrences(of: comma ? "." : ",", with: "").replacingOccurrences(of: ",", with: ".")
        return Money.decimal(string: plain, digits: 4)
    }

    private static let months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
    private static func isMonth(_ word: String) -> Bool { word.count >= 3 && months.contains { $0.hasPrefix(word) } || word == "sept" }

    private static func span(_ word: String) -> Calendar.Component? {
        switch word {
        case "day", "days": .day
        case "week", "weeks": .weekOfYear
        case "month", "months": .month
        default: nil
        }
    }

    private mutating func setTerms(_ value: Decimal?, _ span: Calendar.Component, today: Date) {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC") ?? .gmt
        guard let value, let count = Int("\(value)"), (0...365).contains(count),
              let date = calendar.date(byAdding: span, value: count, to: today),
              let days = calendar.dateComponents([.day], from: today, to: date).day, (0...365).contains(days) else {
            dueIsUnclear = true
            return
        }
        if let termsDays, termsDays != days { self.termsDays = nil; dueIsUnclear = true } else { termsDays = days }
    }

    private mutating func readDueWords(_ lower: String, today: Date) {
        guard let due = lower.range(of: #"\b(?:due|payable)\b"#, options: .regularExpression) else { return }
        let rest = lower[due.upperBound...].trimmingCharacters(in: .whitespaces)
        if rest.hasPrefix("today") || rest.hasPrefix("on receipt") || rest.hasPrefix("upon receipt") || rest.hasPrefix("now") { termsDays = 0 }
        else if rest.hasPrefix("tomorrow") { termsDays = 1 }
        else { dueIsUnclear = true }
    }
}
