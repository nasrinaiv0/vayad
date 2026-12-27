import Foundation

/// What a language model read in a sentence. Every value is a suggestion until InvoiceIdea has checked it.
struct RawInvoice: Equatable, Sendable {
    struct Item: Equatable, Sendable {
        var description: String
        var quantity: String
        var unit: String
        var price: String
    }
    var client: String
    var items: [Item]
}

protocol InvoiceReading: Sendable {
    /// Whether this device can read a sentence right now, in this language.
    var isReady: Bool { get }
    func read(_ text: String) async throws -> RawInvoice
}

/// Invoice details that occur in what the person typed. Anything else is left blank and pointed out.
struct InvoiceIdea: Codable, Hashable, Sendable {
    struct Item: Codable, Hashable, Sendable {
        var description: String
        var quantity: String?
        var unit: String
        var price: String?
    }
    enum Check: Codable, Hashable, Sendable {
        case client, item, currency, due
        case quantity(String), price(String), unused(String)
    }
    var client: String
    var items: [Item]
    var currency: String?
    var termsDays: Int?
    var checks: [Check]

    static func grounded(_ raw: RawInvoice, in text: String, currencies: [String] = DraftDefaults.currencies, usual: String = "",
                         today: Date = Date(), locale: Locale = .current) -> InvoiceIdea? {
        let client = typed(raw.client, in: text)
        var numbers = SentenceNumbers(text, currencies: currencies, today: today, locale: locale)
        let (currency, unclear) = typedCurrency(in: text, among: currencies, usual: usual)
        var checks: [Check] = client.isEmpty ? [.client] : []
        let items = raw.items.prefix(20).compactMap { entry -> Item? in
            let description = typed(entry.description, in: text)
            let name = description.isEmpty ? "the item" : description
            let quantity = numbers.take(entry.quantity, as: .quantity, locale: locale)
            // The form already starts at one. Anything else the model claims has to be in the sentence.
            let single = ["", "1", "one", "a", "an"].contains(entry.quantity.lowercased())
            if quantity == nil && !single { checks.append(.quantity(name)) }
            let price = numbers.take(entry.price, as: .price, locale: locale) { single || $0.perUnit }
            guard !description.isEmpty || quantity != nil || price != nil else { return nil }
            if description.isEmpty { checks.append(.item) }
            if price == nil { checks.append(.price(name)) }
            return Item(description: description, quantity: quantity, unit: typed(entry.unit, in: text), price: price)
        }
        guard !client.isEmpty || !items.isEmpty else { return nil }
        if items.isEmpty { checks.append(.item) }
        if unclear { checks.append(.currency) }
        if numbers.dueIsUnclear { checks.append(.due) }
        // A price that was refused is already named. Other numbers the form does not show are listed.
        if !checks.contains(where: { if case .price = $0 { true } else if case .quantity = $0 { true } else { false } }) {
            checks += numbers.leftOver.map(Check.unused)
        }
        return InvoiceIdea(client: client, items: items, currency: currency, termsDays: numbers.termsDays, checks: checks)
    }

    /// The value itself when the sentence contains those words in that order. Otherwise nothing.
    static func typed(_ value: String, in text: String) -> String {
        let words = value.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        guard !words.isEmpty, words.count <= 120 else { return "" }
        let escaped = NSRegularExpression.escapedPattern(for: words).replacingOccurrences(of: " ", with: #"\s+"#)
        let whole = #"(?<![\p{L}\p{N}])"# + escaped + #"(?![\p{L}\p{N}])"#
        return text.range(of: whole, options: [.regularExpression, .caseInsensitive]).map {
            text[$0].split(whereSeparator: \.isWhitespace).joined(separator: " ")
        } ?? ""
    }

    static let everyday = ["PHP", "USD", "EUR", "GBP"]

    /// The currency that the person named last. Aries AI answers with an amount only.
    static func namedCurrency(in messages: [String], usual: String, currencies: [String] = DraftDefaults.currencies) -> (code: String?, unclear: Bool) {
        for message in messages.reversed() {
            let (code, unclear) = typedCurrency(in: message, among: currencies, usual: usual)
            if code != nil || unclear { return (code, unclear) }
        }
        return (nil, false)
    }

    /// Whether amounts in this currency can be written with this sign.
    private static func uses(_ code: String, _ sign: String) -> Bool {
        code.count == 3 && Decimal(0).formatted(.currency(code: code).presentation(.narrow).locale(Locale(identifier: "en_US"))).contains(sign)
    }

    /// A code beside a number, or a sign with one meaning. "$" and "¥" belong to several currencies, so they are clear only
    /// for someone whose usual currency has that sign.
    private static func typedCurrency(in text: String, among codes: [String], usual: String) -> (String?, unclear: Bool) {
        var named = Set<String>()
        for (sign, code) in [("₱", "PHP"), ("€", "EUR"), ("£", "GBP")] where text.contains(sign) { named.insert(code) }
        let beside = #"(?<![\p{L}])([A-Za-z]{3})(?=\s?\d)|(?<=\d)\s?([A-Za-z]{3})(?![\p{L}])"#
        if let regex = try? NSRegularExpression(pattern: beside) {
            for match in regex.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
                guard let range = Range(match.range(at: 1), in: text) ?? Range(match.range(at: 2), in: text) else { continue }
                let code = text[range].uppercased()
                // "all 3 logos" is not Albanian lek. Other codes count only in capitals.
                if codes.contains(code), everyday.contains(code) || text[range] == code { named.insert(code) }
            }
        }
        let shared = ["$", "¥"].filter { text.contains($0) }
        if named.isEmpty, shared.contains(where: { uses(usual, $0) }) { named.insert(usual) }
        let isUnclear = named.count > 1 || shared.contains { sign in named.first.map { !uses($0, sign) } ?? true }
        return isUnclear ? (nil, true) : (named.first, false)
    }
}

// What the chat shows.
extension InvoiceIdea {
    /// An invoice that Aries AI wrote down. The service checked its shape, and an amount of zero means that nobody named a price.
    init(_ draft: AnswerCard.Draft, currency: String, asksCurrency: Bool = false) {
        let hasPrice = Money.decimal(string: draft.unit_price, digits: 4).map { $0 > 0 } ?? false
        self.init(client: draft.client.trimmed,
                  items: [Item(description: draft.description, quantity: draft.quantity, unit: draft.unit, price: hasPrice ? draft.unit_price : nil)],
                  currency: currency, termsDays: nil,
                  checks: (draft.client.trimmed.isEmpty ? [.client] : []) + (hasPrice ? [] : [.price(draft.description)]) + (asksCurrency ? [.currency] : []))
    }

    /// Nothing but the wish for an invoice.
    var isBlank: Bool { client.isEmpty && items.isEmpty }

    /// "3 hours × ₱1,500.00". A part that nobody named isn't there.
    func sum(of item: Item, usual: String) -> String {
        let count = [item.quantity ?? "1", item.unit].filter { !$0.isEmpty }.joined(separator: " ")
        guard let price = item.price else { return count }
        let code = currency ?? usual, amount = Money.format(string: Money.price(price, currency: code), currency: code)
        // A price can have more decimals than the currency, such as 0.0125 for one page.
        return count + " × " + (amount == "—" ? price + " " + code : amount)
    }

    /// The items for the service's totals. Nil when a price is missing, because then there is nothing to add up.
    func lines(usual: String) -> (currency: String, lines: [DraftLine])? {
        let code = currency ?? usual
        let priced = items.compactMap { item in
            item.price.map { DraftLine(description: item.description, quantity: item.quantity ?? "1", unit: item.unit, unitPrice: Money.price($0, currency: code)) }
        }
        return priced.isEmpty || priced.count < items.count ? nil : (code, priced)
    }
}

extension InvoiceIdea.Check {
    /// What the person still has to say or look at.
    var question: String {
        switch self {
        case .client: String(localized: "Who is this for? I left the client blank.")
        case .item: String(localized: "What is it for? I left the item blank.")
        case .currency: String(localized: "Which currency? I kept your usual one.")
        case .due: String(localized: "When is it due? I kept your usual payment terms.")
        case .quantity(let name): String(localized: "How many for \(name)? I couldn’t match the quantity to your message.")
        case .price(let name): String(localized: "What is the price of one for \(name)? I left it blank.")
        case .unused(let number): String(localized: "I didn’t use \(number).")
        }
    }
}

extension DraftStore {
    /// Fills the form. The sender, logo and saved defaults stay, and the Vayad service works out the totals.
    func fill(_ idea: InvoiceIdea) {
        reset()
        if let code = idea.currency { currency = code }
        clientName = idea.client
        if let days = idea.termsDays { termsDays = days }
        guard !idea.items.isEmpty else { return }
        lines = idea.items.map { item in
            var line = DraftLine.empty(currency: currency)
            line.description = item.description
            line.quantity = item.quantity ?? line.quantity
            line.unit = item.unit
            line.unitPrice = item.price ?? line.unitPrice
            return line
        }
    }
}
