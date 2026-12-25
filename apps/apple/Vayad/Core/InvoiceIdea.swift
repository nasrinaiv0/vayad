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
struct InvoiceIdea: Equatable, Sendable {
    struct Item: Equatable, Sendable {
        var description: String
        var quantity: String?
        var unit: String
        var price: String?
    }
    enum Check: Equatable, Sendable {
        case client, item, currency, due
        case quantity(String), price(String), unused(String)
    }
    var client: String
    var items: [Item]
    var currency: String?
    var termsDays: Int?
    var checks: [Check]

    static func grounded(_ raw: RawInvoice, in text: String, currencies: [String] = DraftDefaults.currencies,
                         today: Date = Date(), locale: Locale = .current) -> InvoiceIdea? {
        let client = typed(raw.client, in: text)
        var numbers = SentenceNumbers(text, currencies: currencies, today: today, locale: locale)
        let (currency, unclear) = typedCurrency(in: text, among: currencies)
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
    private static func typed(_ value: String, in text: String) -> String {
        let words = value.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        guard !words.isEmpty, words.count <= 120 else { return "" }
        let escaped = NSRegularExpression.escapedPattern(for: words).replacingOccurrences(of: " ", with: #"\s+"#)
        let whole = #"(?<![\p{L}\p{N}])"# + escaped + #"(?![\p{L}\p{N}])"#
        return text.range(of: whole, options: [.regularExpression, .caseInsensitive]).map {
            text[$0].split(whereSeparator: \.isWhitespace).joined(separator: " ")
        } ?? ""
    }

    static let everyday = ["PHP", "USD", "EUR", "GBP"]

    /// A code beside a number, or a sign with one meaning. "$" and "¥" belong to several currencies.
    private static func typedCurrency(in text: String, among codes: [String]) -> (String?, unclear: Bool) {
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
        let vague = named.isEmpty && (text.contains("$") || text.contains("¥"))
        let mixed = named.count > 1 || (named.contains("EUR") || named.contains("GBP") || named.contains("PHP")) && text.contains("$")
        return vague || mixed ? (nil, true) : (named.first, false)
    }
}

// The answer in the chat.
extension InvoiceIdea {
    var summary: String {
        var lines = ["Here's what I read. Check it before you use it."]
        if !client.isEmpty { lines.append("Client: \(client)") }
        for item in items {
            var parts = [item.description.isEmpty ? "Item" : item.description]
            if let quantity = item.quantity { parts.append([Money.grouped(quantity), item.unit].filter { !$0.isEmpty }.joined(separator: " ")) }
            if let price = item.price { parts.append("\(Money.grouped(price)) each") }
            lines.append("Item: " + parts.joined(separator: ", "))
        }
        if let currency { lines.append("Currency: \(currency)") }
        if let termsDays { lines.append(termsDays == 0 ? "Due: on receipt" : "Due: in \(termsDays) day\(termsDays == 1 ? "" : "s")") }
        let questions = checks.map(\.question)
        return lines.joined(separator: "\n") + (questions.isEmpty ? "" : "\n\n" + questions.joined(separator: "\n"))
    }
}

private extension InvoiceIdea.Check {
    var question: String {
        switch self {
        case .client: "Who is this for? I left the client blank."
        case .item: "What is it for? I left the item blank."
        case .currency: "Which currency? I kept your usual one."
        case .due: "When is it due? I kept your usual payment terms."
        case .quantity(let name): "How many for \(name)? I couldn't match the quantity to your message."
        case .price(let name): "What is the price of one for \(name)? I left it blank."
        case .unused(let number): "I didn't use \(number)."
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
