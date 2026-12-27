import Foundation

/// Everything on a saved invoice, in the service's own names (DraftContent in draft_snapshots.py). Saving one sends
/// and charges nothing. What a newer version added stays in `other` and goes back with the next save.
struct DraftContent: Hashable, Sendable {
    struct Line: Codable, Hashable, Sendable {
        var description: String
        var quantity: String
        var unit = ""
        var unit_price: String
        var discount_percent = "0"
        var tax_percent = "0"
        var discount_amount: String?
        /// The price holds the tax already.
        var tax_inclusive: Bool?
    }
    struct Invoice: Codable, Hashable, Sendable {
        var currency: String
        var items: [Line]
        /// Calendar days such as "2026-12-25". The due date is the issue date plus the payment terms.
        var issue_date: String
        var due_date: String
        var terms = ""
        var notes = ""
    }
    struct Party: Codable, Hashable, Sendable {
        var name = "", address = "", email = "", phone = "", tax_id = "", website = ""
    }
    struct FreeTemplate: Codable, Hashable, Sendable {
        enum Orientation: String, Codable, Sendable { case portrait, landscape }
        let id: String
        var orientation = Orientation.portrait
    }
    /// How the draft looks. It has a premium design or a free template, never both.
    struct Presentation: Codable, Hashable, Sendable {
        var sender_label = ""
        var tagline = ""
        var design: TemplateSpec?
        var catalog_template: FreeTemplate?
        var logo_png: String?
        var background: String?
    }

    static let terms = [0, 7, 14, 30, 60]

    var client_name: String
    private(set) var payment_terms_days: Int
    var invoice: Invoice
    var sender: Party?
    var customer: Party?
    var draft_number: String?
    /// The person's own title above the number. Nil prints "Invoice".
    var document_title: String?
    var reference: String?
    var payment_instructions: String?
    /// Up to three, and only with Premium. Nil when there are none.
    var payment_methods: [PaymentMethod]?
    var policies: String?
    var presentation: Presentation?
    var custom_fields: [String: String]?
    private var other: [String: JSONValue] = [:]

    /// `days` is one of `terms`. The service refuses a due date that doesn't match them.
    init(client: String, currency: String, items: [Line], issued: String, days: Int) {
        client_name = client
        payment_terms_days = days
        invoice = Invoice(currency: currency, items: items, issue_date: issued, due_date: "")
        setDates(issued: issued, days: days)
    }

    mutating func setDates(issued: String, days: Int) {
        payment_terms_days = days
        invoice.issue_date = issued
        invoice.due_date = Dates.day(issued).map { Dates.today($0.addingTimeInterval(Double(days) * 86_400), in: .gmt) } ?? issued
    }
}

extension DraftContent: Codable {
    private struct Key: CodingKey, Hashable {
        let stringValue: String
        var intValue: Int? { nil }
        init(stringValue: String) { self.stringValue = stringValue }
        init(_ field: Field) { stringValue = field.rawValue }
        init?(intValue: Int) { nil }
    }
    private enum Field: String, CaseIterable {
        case client_name, payment_terms_days, invoice, sender, customer, draft_number, document_title, reference, payment_instructions,
             payment_methods, policies, presentation, custom_fields, previous_draft_id
    }

    init(from decoder: any Decoder) throws {
        let record = try decoder.container(keyedBy: Key.self)
        func read<Value: Decodable>(_ field: Field) throws -> Value { try record.decode(Value.self, forKey: Key(field)) }
        func maybe<Value: Decodable>(_ field: Field) throws -> Value? { try record.decodeIfPresent(Value.self, forKey: Key(field)) }
        client_name = try read(.client_name)
        payment_terms_days = try read(.payment_terms_days)
        invoice = try read(.invoice)
        sender = try maybe(.sender)
        customer = try maybe(.customer)
        draft_number = try maybe(.draft_number)
        document_title = try maybe(.document_title)
        reference = try maybe(.reference)
        payment_instructions = try maybe(.payment_instructions)
        payment_methods = try maybe(.payment_methods)
        policies = try maybe(.policies)
        presentation = try maybe(.presentation)
        custom_fields = try maybe(.custom_fields)
        // The previous revision belongs to one save, not to the words on the draft.
        let known = Set(Field.allCases.map(\.rawValue))
        for key in record.allKeys where !known.contains(key.stringValue) { other[key.stringValue] = try record.decode(JSONValue.self, forKey: key) }
    }

    func encode(to encoder: any Encoder) throws { try encode(to: encoder, replacing: nil) }

    fileprivate func encode(to encoder: any Encoder, replacing previous: UUID?) throws {
        var record = encoder.container(keyedBy: Key.self)
        try record.encode(client_name, forKey: Key(.client_name))
        try record.encode(payment_terms_days, forKey: Key(.payment_terms_days))
        try record.encode(invoice, forKey: Key(.invoice))
        try record.encodeIfPresent(sender, forKey: Key(.sender))
        try record.encodeIfPresent(customer, forKey: Key(.customer))
        try record.encodeIfPresent(draft_number, forKey: Key(.draft_number))
        try record.encodeIfPresent(document_title, forKey: Key(.document_title))
        try record.encodeIfPresent(reference, forKey: Key(.reference))
        try record.encodeIfPresent(payment_instructions, forKey: Key(.payment_instructions))
        // The service refuses an empty list.
        if let payment_methods, !payment_methods.isEmpty { try record.encode(payment_methods, forKey: Key(.payment_methods)) }
        try record.encodeIfPresent(policies, forKey: Key(.policies))
        try record.encodeIfPresent(presentation, forKey: Key(.presentation))
        try record.encodeIfPresent(custom_fields, forKey: Key(.custom_fields))
        try record.encodeIfPresent(previous?.uuidString.lowercased(), forKey: Key(.previous_draft_id))
        for (key, value) in other { try record.encode(value, forKey: Key(stringValue: key)) }
    }
}

/// One save. Keep it until the service answers and send the same one again after a lost connection: the service then
/// recognises it, and the person never gets the draft twice.
struct DraftSave: Encodable, Sendable {
    let id = UUID()
    let content: DraftContent
    /// The revision this one follows. Nil starts a new draft.
    let previous: UUID?

    /// Nil when nothing changed since the draft was opened or saved.
    init?(_ content: DraftContent, after opened: OpenedDraft? = nil) {
        guard content != opened?.content else { return nil }
        self.content = content
        previous = opened.flatMap { $0.isLatest ? $0.id : nil }
    }

    func encode(to encoder: any Encoder) throws { try content.encode(to: encoder, replacing: previous) }
}

/// A saved revision with the totals that the service worked out. An earlier revision opens as the start of a new draft.
struct OpenedDraft: Hashable, Sendable {
    let id: UUID
    let content: DraftContent
    let totals: InvoiceTotals
    let next: UUID?
    var isLatest: Bool { next == nil }
}

/// A row in the list of saved drafts.
struct SavedDraft: Decodable, Identifiable, Hashable, Sendable {
    struct Line: Decodable, Hashable, Sendable { let quantity, unit_price: String }
    let id: UUID
    let currency: String
    let created_at: String
    let items: [Line]
    /// False for a very old draft that holds prices only. It cannot open in the editor.
    var complete = false
    /// A newer revision follows this one.
    var earlier = false

    private enum CodingKeys: String, CodingKey { case id, currency, created_at, items }
}

struct SavedDraftPage: Sendable {
    static let size = 50
    let drafts: [SavedDraft]
    let hasMore: Bool
}
