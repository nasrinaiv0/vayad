import Foundation

/// Presentation-only money formatting. Values arrive as integer minor units or exact decimal
/// strings from the Vayad service; conversion uses `Decimal`, never `Double`.
enum Money {
    static let minorDigits = Dictionary(uniqueKeysWithValues: LocalCurrency.available.map { ($0.code, $0.digits) })

    static func decimal(minor: Int, currency: String) -> Decimal {
        let digits = minorDigits[currency] ?? 2
        var value = Decimal(minor)
        for _ in 0..<digits { value /= 10 }
        return value
    }

    /// Decimal(string:) accepts a prefix. Check every byte of the wire value
    /// first. Decimal-pad localization belongs at the input boundary.
    static func decimal(string: String, digits: Int = 2) -> Decimal? {
        guard (0...4).contains(digits), string.utf8.count <= 23 else { return nil }
        let magnitude = string.first == "-" ? string.dropFirst() : string[...]
        let parts = magnitude.split(separator: ".", omittingEmptySubsequences: false)
        guard (1...2).contains(parts.count), (1...17).contains(parts[0].utf8.count),
              parts.count == 1 || (!parts[1].isEmpty && parts[1].utf8.count <= digits),
              parts.allSatisfy({ $0.utf8.allSatisfy { (48...57).contains($0) } }) else { return nil }
        return Decimal(string: string, locale: Locale(identifier: "en_US_POSIX"))
    }

    /// Typed text in the plain format the service reads. Only the locale's own separator becomes a
    /// point. A point typed where it groups thousands becomes a comma, which the service refuses,
    /// so "1.234" in French can never turn into 1.234. Other characters stay and are refused too.
    static func entry(_ text: String, locale: Locale = .current) -> String {
        let separator = locale.decimalSeparator ?? "."
        return text.unicodeScalars.map { scalar -> String in
            if String(scalar) == separator { return "." }
            if scalar == "." { return "," }
            guard scalar.properties.numericType == .decimal, let digit = Character(scalar).wholeNumberValue
            else { return String(scalar) }
            return String(digit)
        }.joined()
    }

    /// A stored value with the locale's decimal separator. Reading it back gives the same value.
    static func shown(_ value: String, locale: Locale = .current) -> String {
        let separator = locale.decimalSeparator ?? "."
        guard separator != "." else { return value }
        return value.map { $0 == "." ? separator : $0 == "," ? "." : String($0) }.joined()
    }

    /// A stored value for reading, such as 1,500.50. It keeps the digits that were typed after the point.
    static func grouped(_ value: String, locale: Locale = .current) -> String {
        guard let number = decimal(string: value, digits: 4) else { return shown(value, locale: locale) }
        let places = value.split(separator: ".").dropFirst().first?.count ?? 0
        return number.formatted(.number.precision(.fractionLength(places)).locale(locale))
    }

    static func zero(currency: String) -> String {
        guard let digits = minorDigits[currency], digits > 0 else { return "0" }
        return "0." + String(repeating:"0", count:digits)
    }

    static func price(_ input: String, currency: String) -> String {
        guard let digits = minorDigits[currency], let number = decimal(string:input, digits:4),
              !input.hasPrefix("-") else { return input }
        if number == 0 { return zero(currency:currency) }
        let parts = input.split(separator:".")
        guard parts.count == 2, parts[1].count > digits,
              parts[1].dropFirst(digits).allSatisfy({ $0 == "0" }) else { return input }
        return String(parts[0]) + (digits == 0 ? "" : "." + parts[1].prefix(digits))
    }

    static func format(minor: Int, currency: String, cents: Bool = true) -> String {
        format(decimal(minor: minor, currency: currency), currency: currency, cents: cents)
    }

    static func format(_ value: Decimal, currency: String, cents: Bool = true) -> String {
        let digits = cents ? (minorDigits[currency] ?? 2) : 0
        return value.formatted(.currency(code: currency)
            .locale(Locale(identifier: currency == "PHP" ? "en_PH" : "en_US"))
            .precision(.fractionLength(digits)))
    }

    static func format(string: String, currency: String) -> String {
        guard let digits = minorDigits[currency], let value = decimal(string: string, digits:digits) else { return "—" }
        return format(value, currency: currency)
    }

    /// Chart geometry only (Swift Charts does not plot Decimal). Never use for financial maths.
    static func chartValue(minor: Int, currency: String) -> Double {
        NSDecimalNumber(decimal: decimal(minor: minor, currency: currency)).doubleValue
    }

    static func percent(basisPoints: Int) -> String {
        let value = Decimal(basisPoints) / 10_000
        let text = value.formatted(.percent.precision(.fractionLength(1)))
        return basisPoints > 0 ? "+" + text : text
    }
}

extension LineTotal {
    /// Share only the amounts checked against this response. The item price
    /// alone does not account for a discount or added tax.
    func words(currency: String) -> String {
        var details = [String]()
        if discount != Money.zero(currency:currency) { details.append("Discount \(currency) \(discount)") }
        details.append("Tax \(currency) \(tax)")
        details.append("Line total \(currency) \(total)")
        return details.joined(separator:" · ")
    }
}

extension InvoiceTotals {
    /// Only accept responses for this draft, at its currency's precision.
    /// Reconcile the returned components without pricing the draft on device.
    /// `taxIncluded` says for each line whether its price holds the tax already. Without it, no line does.
    func matches(currency expected: String, lineCount: Int, taxIncluded: [Bool] = []) -> Bool {
        guard kind == "provisional", currency == expected, (1...100).contains(lineCount),
              lines.count == lineCount, let digits = Money.minorDigits[currency] else { return false }
        func amount(_ text: String) -> Decimal? {
            guard !text.hasPrefix("-"), let number = Money.decimal(string:text, digits:digits) else { return nil }
            let parts = text.split(separator:".", omittingEmptySubsequences:false)
            guard parts[0] == "0" || parts[0].first != "0",
                  (parts.count == 1 ? 0 : parts[1].count) == digits else { return nil }
            return number
        }
        var gross = Decimal.zero, discounts = Decimal.zero, taxable = Decimal.zero, taxes = Decimal.zero
        for (index, line) in lines.enumerated() {
            let included = taxIncluded.indices.contains(index) && taxIncluded[index]
            guard let price = amount(line.gross), let discount = amount(line.discount),
                  let net = amount(line.net), let tax = amount(line.tax), let sum = amount(line.total),
                  price - discount == (included ? sum : net), net + tax == sum else { return false }
            gross += price
            discounts += discount
            taxable += net
            taxes += tax
        }
        return amount(subtotal) == gross && amount(discountTotal) == discounts &&
            amount(taxableTotal) == taxable && amount(taxTotal) == taxes &&
            amount(total) == taxable + taxes && taxable + taxes <= 999_999_999_999
    }
}

enum Dates {
    private static let isoDay: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    /// The person's own calendar day. Overdue starts the day after the due date where they are.
    static func today(_ now: Date = Date(), in zone: TimeZone = .current) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let parts = calendar.dateComponents([.year, .month, .day], from: now)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    static func day(_ iso: String) -> Date? { isoDay.date(from: String(iso.prefix(10))) }

    /// The days an invoice can carry, as in the web app: a year between 1900 and 2100. A slip such as 26202 stays out.
    static var usable: ClosedRange<Date> {
        let calendar = Calendar(identifier: .gregorian)
        let first = calendar.date(from: DateComponents(year: 1900, month: 1, day: 1)) ?? .distantPast
        let last = calendar.date(from: DateComponents(year: 2100, month: 12, day: 31, hour: 23, minute: 59, second: 59)) ?? .distantFuture
        return first...last
    }

    /// Calendar days are parsed at UTC midnight, so they must be formatted in UTC too;
    /// the device zone would show 20 January as 19 January west of UTC.
    private static func calendarDay(_ style: Date.FormatStyle) -> Date.FormatStyle {
        var style = style.locale(Locale(identifier: "en_US"))
        style.timeZone = TimeZone(identifier: "UTC") ?? .gmt
        return style
    }

    static func short(_ iso: String) -> String {
        guard let date = day(iso) else { return iso }
        return date.formatted(calendarDay(.dateTime.month(.abbreviated).day()))
    }

    static func long(_ iso: String) -> String {
        guard let date = day(iso) else { return iso }
        return date.formatted(calendarDay(.dateTime.month(.abbreviated).day().year()))
    }

    static func instant(_ iso: String, timeZone: String) -> String {
        guard let date = try? Date(iso, strategy: .iso8601) else { return iso }
        var style = Date.FormatStyle.dateTime.weekday(.abbreviated).month(.abbreviated).day().hour().minute()
        style.timeZone = TimeZone(identifier: timeZone) ?? .current
        return date.formatted(style)
    }
}
