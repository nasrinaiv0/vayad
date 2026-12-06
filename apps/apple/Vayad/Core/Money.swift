import Foundation

/// Presentation-only money formatting. Values arrive as integer minor units or exact decimal
/// strings from the Vayad service; conversion uses `Decimal`, never `Double`.
enum Money {
    static let minorDigits: [String: Int] = ["PHP": 2, "USD": 2, "EUR": 2, "JPY": 0]

    static func decimal(minor: Int, currency: String) -> Decimal {
        let digits = minorDigits[currency] ?? 2
        var value = Decimal(minor)
        for _ in 0..<digits { value /= 10 }
        return value
    }

    static func decimal(string: String) -> Decimal? {
        guard string.range(of: #"^-?\d{1,16}(\.\d{1,2})?$"#, options: .regularExpression) != nil else { return nil }
        return Decimal(string: string, locale: Locale(identifier: "en_US_POSIX"))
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
        guard let value = decimal(string: string) else { return string }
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

enum Dates {
    private static let isoDay: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    static func day(_ iso: String) -> Date? { isoDay.date(from: String(iso.prefix(10))) }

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
