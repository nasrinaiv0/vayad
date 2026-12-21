import Foundation

/// These resources come from the same contracts as the web app and API.
/// Opening a document never needs an account, bearer token or network call.
private func reference<T: Decodable>(_ name: String, as: T.Type) -> T? {
    guard let url = Bundle.main.url(forResource: name, withExtension: "json"),
          let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(T.self, from: data)
}

struct ReaderPage: Decodable {
    struct Section: Decodable, Hashable {
        let heading: String
        let body: String
    }
    let title: String
    let status: String?
    let version: String?
    let sections: [Section]
    static let bundled = reference("documents", as: [String: ReaderPage].self)
}

struct LocalCurrency: Identifiable {
    let code: String
    let name: String
    let digits: Int
    var id: String { code }
    private struct Catalog: Decodable {
        struct Entry: Decodable {
            let code: String
            let name: String
            let minor_units: Int?
        }
        let currencies: [Entry]
    }

    static let available: [LocalCurrency] = {
        guard let catalog = reference("catalog", as: Catalog.self) else { return [] }
        return catalog.currencies.compactMap { entry in
            guard let digits = entry.minor_units, (0...4).contains(digits) else { return nil }
            return LocalCurrency(code: entry.code, name: entry.name, digits: digits)
        }
    }()

    func format(_ amount: Decimal) -> String {
        amount.formatted(.currency(code: code).precision(.fractionLength(digits)))
    }
}

/// Deliberately separate from signed-in drafts. No identifier, encoder,
/// storage or API client connects this temporary estimate to a workspace.
struct GuestLine: Identifiable, Equatable {
    let id = UUID()
    var item = ""
    var quantity = "1"
    var rate = ""
    var discount = "0"
    var tax = "0"
    var inclusive = false
    var fixedDiscount = false
}

struct GuestEstimate {
    let subtotal: Decimal
    let discount: Decimal
    let tax: Decimal
    let total: Decimal

    private static let quantity = #"^(0|[1-9][0-9]{0,5})(\.[0-9]{1,3})?\z"#
    private static let rate = #"^(0|[1-9][0-9]{0,8})(\.[0-9]{1,4})?\z"#
    private static let percent = #"^(100(\.0{1,2})?|[0-9]{1,2}(\.[0-9]{1,2})?)\z"#

    /// Strict ASCII grammar bounds intermediate values below Decimal's precision.
    /// Zero-only precision beyond the currency's unit is allowed, like the API.
    private static func read(_ text: String, pattern: String, places: Int) -> Decimal? {
        guard text.utf8.count <= 14, text.range(of: pattern, options: .regularExpression) != nil,
              let value = Decimal(string: text, locale: Locale(identifier: "en_US_POSIX")),
              rounded(value, places) == value else { return nil }
        return value
    }

    private static func rounded(_ amount: Decimal, _ places: Int) -> Decimal {
        var value = amount
        var result = Decimal()
        NSDecimalRound(&result, &value, places, .plain)
        return result
    }

    /// A display estimate only. All signed-in operations still use service totals.
    init?(lines: [GuestLine], digits: Int) {
        guard (0...4).contains(digits), (1...100).contains(lines.count) else { return nil }
        var original: Decimal = 0
        var reductions: Decimal = 0
        var taxes: Decimal = 0
        var sum: Decimal = 0
        for line in lines {
            let name = line.item.trimmingCharacters(in: .whitespacesAndNewlines)
            guard (1...200).contains(name.unicodeScalars.count),
                  line.item.rangeOfCharacter(from: .controlCharacters) == nil,
                  let quantity = Self.read(line.quantity, pattern: Self.quantity, places: 3), quantity > 0,
                  let rate = Self.read(line.rate, pattern: Self.rate, places: digits),
                  let reduction = Self.read(line.discount, pattern: line.fixedDiscount ? Self.rate : Self.percent,
                                            places: line.fixedDiscount ? digits : 2),
                  let percent = Self.read(line.tax, pattern: Self.percent, places: 2) else { return nil }
            let gross = Self.rounded(quantity * rate, digits)
            let off = line.fixedDiscount ? reduction : Self.rounded(gross * reduction / 100, digits)
            guard off <= gross else { return nil }
            let outstanding = gross - off
            let denominator: Decimal = line.inclusive ? 100 + percent : 100
            let lineTax = Self.rounded(outstanding * percent / denominator, digits)
            original += gross
            reductions += off
            taxes += lineTax
            sum += line.inclusive ? outstanding : outstanding + lineTax
            guard sum <= 999_999_999_999 else { return nil }
        }
        subtotal = original
        discount = reductions
        tax = taxes
        total = sum
    }
}
