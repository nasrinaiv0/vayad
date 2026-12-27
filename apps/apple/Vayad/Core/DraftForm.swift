import Foundation

struct DraftLine: Identifiable, Codable, Hashable, Sendable {
    var id = UUID()
    var description = ""
    var quantity = "1"
    var unit = ""
    var unitPrice = "0.00"
    var discountPercent = "0"
    var taxPercent = "0"
    /// An amount off this line, on top of the percentage. Empty when there is none.
    var discountAmount = ""
    /// The price holds the tax already.
    var taxIncluded = false

    static func empty(currency: String) -> DraftLine { DraftLine(unitPrice: Money.zero(currency: currency)) }

    /// Nothing typed yet, so other lines may take its place.
    var isBlank: Bool {
        description.isEmpty && unit.isEmpty && quantity == "1" && Money.decimal(string: unitPrice, digits: 4) == 0 &&
            discountPercent == "0" && taxPercent == "0" && discountAmount.isEmpty && !taxIncluded
    }

    /// The line within the lengths the service takes. A number is never shortened, because that would be another amount.
    fileprivate var fitted: DraftLine {
        var line = self
        line.description = description.fitted(to: 200)
        line.unit = unit.fitted(to: 16)
        line.quantity = Self.number(quantity)
        line.unitPrice = Self.number(unitPrice)
        line.discountPercent = Self.number(discountPercent)
        line.taxPercent = Self.number(taxPercent)
        line.discountAmount = Self.number(discountAmount)
        return line
    }

    /// What stands in for a number that is far too long. The service refuses it, and the form says what to do.
    static let tooLong = "…"
    private static func number(_ text: String) -> String {
        guard text.unicodeScalars.count > 200 else { return text }
        let trimmed = text.trimmed
        return trimmed.unicodeScalars.count <= 200 ? trimmed : tooLong
    }
}

/// The parts of a draft that start from the business profile: who it is from, how it looks and how to pay.
struct DraftFields: Codable, Hashable, Sendable {
    typealias Party = DraftContent.Party
    typealias Presentation = DraftContent.Presentation

    var sender = Party()
    var customer = Party()
    var number = ""
    /// The person's own title above the number. Nil prints "Invoice".
    var title: String?
    var reference = ""
    var payment = ""
    var methods: [PaymentMethod] = []
    var policies = ""
    var look = Presentation()
    var custom: [String: String] = [:]

    init() {}

    /// What a new invoice starts with. A person's own design and payment methods need Premium.
    init(profile: BusinessProfile?, name: String, logo: String?, premium: Bool) {
        let shown = profile.map(\.name).flatMap { $0.isEmpty ? nil : $0 } ?? name
        sender.name = shown
        look.sender_label = shown
        look.logo_png = logo
        guard let profile else { return }
        sender.address = profile[.address]
        sender.email = profile[.email]
        sender.phone = profile[.phone]
        sender.tax_id = profile[.taxId]
        sender.website = profile[.website]
        look.tagline = profile[.tagline]
        payment = profile.paymentText(premium: premium)
        policies = profile.policies
        guard premium else { return }
        methods = profile.paymentMethods
        look.design = profile.design
        look.background = profile.background.isEmpty ? nil : profile.background
    }

    init(_ content: DraftContent) {
        sender = content.sender ?? sender
        customer = content.customer ?? customer
        number = content.draft_number ?? ""
        title = content.document_title
        reference = content.reference ?? ""
        payment = content.payment_instructions ?? ""
        methods = content.payment_methods ?? []
        policies = content.policies ?? ""
        look = content.presentation ?? look
        custom = content.custom_fields ?? [:]
    }

    /// One client's email address, and their own design when they have one.
    mutating func use(_ client: DraftClient) {
        if !client.email.isEmpty { customer.email = client.email }
        if let own = client.design { wear(own.design, background: own.background) }
    }

    /// What this plan prints. The draft itself keeps everything, so a later upgrade finds its design again.
    func printed(premium: Bool) -> DraftFields {
        guard !premium else { return self }
        var fields = self
        fields.methods = []
        fields.look.design = nil
        fields.look.background = nil
        if fields.look.catalog_template?.id != DraftContent.standard { fields.look.catalog_template = nil }
        return fields
    }

    /// Every invoice carries a logo, or the business's or person's name when there is none.
    var hasMark: Bool {
        look.logo_png?.isEmpty == false || !(sender.name.isEmpty ? look.sender_label : sender.name).trimmed.isEmpty
    }

    /// Lengths that the service takes.
    fileprivate var fitted: DraftFields {
        func party(_ from: Party) -> Party {
            Party(name: from.name.fitted(to: 120), address: from.address.fitted(to: 1000), email: from.email.fitted(to: 254),
                  phone: from.phone.fitted(to: 80), tax_id: from.tax_id.fitted(to: 80), website: from.website.fitted(to: 254))
        }
        var fields = self
        fields.sender = party(sender)
        fields.customer = party(customer)
        fields.number = number.fitted(to: 80)
        fields.title = title.flatMap { $0.trimmed.isEmpty ? nil : $0.trimmed.fitted(to: InvoiceWords.titleLimit).trimmed }
        fields.reference = reference.fitted(to: 80)
        fields.payment = payment.fitted(to: 1000)
        fields.policies = policies.fitted(to: 1000)
        fields.look.sender_label = look.sender_label.fitted(to: 120)
        fields.look.tagline = look.tagline.fitted(to: 80)
        return fields
    }
}

/// The client a draft was started for.
struct DraftClient: Codable, Hashable, Sendable {
    var name: String
    var email = ""
    /// Nil when nothing is chosen for them. A design without a spec is Vayad's standard paper.
    var design: ClientDesign?
}

/// Everything someone typed into one draft. Amounts stay the text that was typed: only the service calculates.
struct DraftForm: Codable, Hashable, Sendable {
    static let mostLines = 50

    var client = "" { didSet { client = client.fitted(to: 120) } }
    var currency: String
    /// Calendar days such as "2026-12-25".
    var issued = Dates.today()
    var days: Int
    var notes = "" { didSet { notes = notes.fitted(to: 1000) } }
    /// The printed terms. Nil says them in our own words, such as "Net 30 days".
    var terms: String?
    var lines: [DraftLine] { didSet { lines = lines.prefix(Self.mostLines).map(\.fitted) } }
    /// Nil follows the business profile until something in it is changed for this draft.
    var fields: DraftFields? { didSet { fields = fields?.fitted } }
    /// Someone from the directory, for as long as `fields` is nil.
    var chosen: DraftClient?
    /// A client whose own design couldn't be looked up yet. Saving must not put another one in its place.
    var designOf: String?
    /// An old record that holds only a currency, quantities and prices.
    var pricesOnly = false

    init(currency: String, days: Int) {
        self.currency = currency
        self.days = days
        lines = [.empty(currency: currency)]
    }

    init(_ content: DraftContent) {
        client = content.client_name
        currency = content.invoice.currency
        issued = content.invoice.issue_date
        days = content.payment_terms_days
        notes = content.invoice.notes
        terms = content.invoice.terms
        lines = content.invoice.items.map { item in
            DraftLine(description: item.description, quantity: item.quantity, unit: item.unit, unitPrice: item.unit_price,
                      discountPercent: item.discount_percent, taxPercent: item.tax_percent,
                      discountAmount: item.discount_amount ?? "", taxIncluded: item.tax_inclusive == true)
        }
        fields = DraftFields(content)
    }

    /// Payment terms the way they are shown and printed.
    static func terms(_ days: Int) -> String { days == 0 ? "Due on receipt" : "Net \(days) days" }

    var due: String { Dates.adding(days, to: issued) }

    /// Nothing worth keeping yet. A currency that was only looked at doesn't count.
    var isBlank: Bool {
        lines.count == 1 && lines[0].isBlank && client.isEmpty && notes.isEmpty && fields == nil && chosen == nil && !pricesOnly
    }

    /// What the service calculates and saves for each line.
    var items: [DraftContent.Line] {
        lines.enumerated().map { index, line in
            let name = line.description.trimmed, amount = line.discountAmount.trimmed
            let discount = line.discountPercent.trimmed, tax = line.taxPercent.trimmed
            return DraftContent.Line(description: name.isEmpty ? "Item \(index + 1)" : name, quantity: line.quantity.trimmed,
                                     unit: line.unit.trimmed, unit_price: Money.price(line.unitPrice.trimmed, currency: currency),
                                     discount_percent: discount.isEmpty ? "0" : discount, tax_percent: tax.isEmpty ? "0" : tax,
                                     discount_amount: amount.isEmpty ? nil : amount, tax_inclusive: line.taxIncluded ? true : nil)
        }
    }

    /// The whole draft in the service's names. `opened` brings back what this app doesn't know.
    func content(_ fields: DraftFields, over opened: DraftContent? = nil) -> DraftContent {
        func text(_ value: String) -> String? { value.trimmed.isEmpty ? nil : value }
        func party(_ value: DraftContent.Party) -> DraftContent.Party? { value == .init() ? nil : value }
        var content = opened ?? DraftContent(client: client, currency: currency, items: [], issued: issued, days: days)
        content.client_name = client
        content.invoice.currency = currency
        content.invoice.items = items
        content.invoice.notes = notes
        content.invoice.terms = terms ?? Self.terms(days)
        content.setDates(issued: issued, days: days)
        content.sender = party(fields.sender)
        var customer = fields.customer
        customer.name = ""
        content.customer = party(customer).map { _ in
            customer.name = client
            return customer
        }
        content.draft_number = text(fields.number)
        content.document_title = fields.title.flatMap(text)
        content.reference = text(fields.reference)
        content.payment_instructions = text(fields.payment)
        content.payment_methods = fields.methods.isEmpty ? nil : fields.methods
        content.policies = text(fields.policies)
        content.presentation = fields.look == .init() ? nil : fields.look
        content.custom_fields = fields.custom.isEmpty ? nil : fields.custom
        return content
    }
}

extension DraftContent {
    /// Vayad's own paper, which every plan prints.
    static let standard = "VAY-001"
}

extension Dates {
    /// The day that comes `days` later.
    static func adding(_ days: Int, to iso: String) -> String {
        day(iso).map { today($0.addingTimeInterval(Double(days) * 86_400), in: .gmt) } ?? iso
    }

    /// A calendar day as a moment on this device's clock, for a date picker. Noon exists in every time zone.
    static func local(_ iso: String) -> Date {
        let parts = iso.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return Date() }
        return Calendar(identifier: .gregorian).date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12)) ?? Date()
    }

    /// The day on this device's calendar for a moment the database wrote, such as "2026-12-25T08:00:00.12+00:00".
    static func saved(_ stamp: String) -> String {
        (try? Date(String(stamp.prefix(19)) + "Z", strategy: .iso8601)).map { today($0) } ?? String(stamp.prefix(10))
    }
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }

    /// The first part of a text in the way the service counts. An emoji at the end goes as a whole.
    func fitted(to most: Int) -> String {
        guard unicodeScalars.count > most else { return self }
        var end = startIndex, count = 0
        while end < endIndex {
            count += self[end].unicodeScalars.count
            if count > most { break }
            end = index(after: end)
        }
        return String(self[..<end])
    }
}
