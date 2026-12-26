import Foundation

/// The words on a page that shows a design. The PDF of a real invoice comes from the service.
struct PaperContent: Equatable, Sendable {
    struct Line: Equatable, Sendable { var name, detail, quantity, price, amount: String }
    /// A part of the total, such as "Subtotal".
    struct Part: Equatable, Sendable { let name, amount: String }

    var seller = ""
    var tagline = ""
    /// A PNG as a data address, or empty. Without one the name is the mark.
    var logo = ""
    var contact: [String] = []
    var client = ""
    var clientContact: [String] = []
    var title = InvoiceWords.title
    var number = ""
    var issued = "—"
    var due = "—"
    var terms = ""
    var reference = ""
    var currency = ""
    var lines: [Line] = []
    var parts: [Part] = []
    var total = "—"
    var ways: [PaymentMethod] = []
    var payment = ""
    var notes = ""
    var policies = ""
    /// What an older version of the app let people add, such as "Project: Website".
    var extras: [String] = []
    /// Nobody's invoice: the place of the QR code is shown empty.
    var isSample = false

    /// A page without an invoice in it. Only the owner supplies amounts and clients.
    static func sample(seller: String, tagline: String = "", logo: String = "") -> PaperContent {
        var page = PaperContent()
        page.seller = seller.isEmpty ? "Your business" : seller
        page.tagline = tagline
        page.logo = logo
        page.client = "Your client"
        page.lines = [Line(name: "Your items", detail: "", quantity: "—", price: "—", amount: "—")]
        page.payment = "Your bank or payment details"
        page.isSample = true
        return page
    }
}

/// How an invoice prints amounts and dates. A client gets the same page whatever language its sender uses in the app.
enum Printed {
    private static let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    /// "12096.5" becomes "12,096.50", as text, so no amount is rounded.
    static func amount(_ value: String, currency: String) -> String {
        guard let match = value.wholeMatch(of: #/(-?)0*([0-9]+)(?:\.([0-9]+))?/#) else { return value }
        let digits = Array(match.2), cents = String(match.3 ?? "")
        let whole = digits.enumerated().map { ($0.offset > 0 && (digits.count - $0.offset) % 3 == 0 ? "," : "") + String($0.element) }.joined()
        let more = max(0, (Money.minorDigits[currency] ?? 2) - cents.count)
        let part = cents + String(repeating: "0", count: more)
        return match.1 + whole + (part.isEmpty ? "" : "." + part)
    }

    /// "2026-12-10" becomes "Dec 10, 2026".
    static func day(_ iso: String) -> String {
        let parts = iso.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, months.indices.contains(parts[1] - 1) else { return iso }
        return "\(months[parts[1] - 1]) \(parts[2]), \(parts[0])"
    }
}

@MainActor extension DraftStore {
    /// The open invoice as the designs show it, so people choose between pages with their own client and items on them.
    var paper: PaperContent {
        let fields = printed, code = form.currency, totals = amounts
        func total(_ value: String) -> String { code + " " + Printed.amount(value, currency: code) }
        func contact(_ party: DraftContent.Party) -> [String] {
            [party.address, party.email, party.phone, party.website, party.tax_id.isEmpty ? "" : "Tax ID " + party.tax_id].filter { !$0.isEmpty }
        }
        var page = PaperContent()
        page.seller = [fields.sender.name, fields.look.sender_label].first { !$0.trimmed.isEmpty } ?? "Your business"
        page.tagline = fields.look.tagline
        page.logo = fields.look.logo_png ?? ""
        page.contact = contact(fields.sender)
        page.client = form.client.isEmpty ? "Client name" : form.client
        page.clientContact = contact(fields.customer)
        page.title = fields.title ?? page.title
        page.number = fields.number
        page.issued = Printed.day(form.issued)
        page.due = Printed.day(form.due)
        page.terms = form.terms ?? DraftForm.terms(form.days)
        page.reference = fields.reference
        page.currency = code
        page.lines = form.items.enumerated().map { index, item in
            let amount = totals.flatMap { $0.lines.indices.contains(index) ? $0.lines[index].total : nil }
            return PaperContent.Line(name: item.description.isEmpty ? "Item \(index + 1)" : item.description,
                                     detail: item.unit.isEmpty ? "" : "per " + item.unit, quantity: item.quantity,
                                     price: Printed.amount(item.unit_price, currency: code), amount: amount.map { Printed.amount($0, currency: code) } ?? "—")
        }
        if let totals {
            let zero = Money.zero(currency: code), included = form.items.contains { $0.tax_inclusive == true }
            page.parts.append(.init(name: "Subtotal", amount: total(totals.subtotal)))
            if totals.discountTotal != zero { page.parts.append(.init(name: "Discount", amount: total(totals.discountTotal))) }
            if included { page.parts.append(.init(name: "Subtotal before tax", amount: total(totals.taxableTotal))) }
            if totals.taxTotal != zero { page.parts.append(.init(name: included ? "Tax (included where marked)" : "Tax", amount: total(totals.taxTotal))) }
            page.total = total(totals.total)
        }
        page.ways = fields.methods
        page.payment = fields.extraWords
        page.notes = form.notes.trimmed
        page.policies = fields.policies.trimmed
        page.extras = fields.custom.sorted { $0.key < $1.key }.map { $0.key + ": " + $0.value }
        return page
    }

    /// Makes a design the one for new invoices. Nil is Standard. `background` is the picture behind it.
    func useForNewInvoices(_ design: TemplateSpec?, background: String = "") async throws {
        guard premium || design == nil else { throw APIError.validation(String(localized: "This design unlocks with Premium.")) }
        let own = profile.profile
        guard background.utf8.count + (own?.logo.utf8.count ?? 0) <= DraftImage.most else {
            throw APIError.validation(String(localized: "Your logo is too detailed to use with a background. Remove the background or choose a simpler logo."))
        }
        try await changeBusiness {
            $0.design = design
            if design != nil { $0.background = background }
        }
    }
}
