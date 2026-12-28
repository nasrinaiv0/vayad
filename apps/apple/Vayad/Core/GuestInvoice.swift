import Foundation

/// No account, contacts or saved invoice. All values belong to this presentation of the form.
struct GuestInvoice: Encodable, Equatable, Sendable {
    struct Item: Encodable, Identifiable, Equatable, Sendable {
        let id = UUID()
        var description = ""
        var quantity = "1"
        var unit_price = ""
        private enum CodingKeys: String, CodingKey { case description, quantity, unit_price }
    }

    var sender = ""
    var client = ""
    var number = ""
    var currency = LocalCurrency.used(in: Locale.current.region?.identifier ?? "")?.code ?? "PHP"
    var issue_date = Dates.today()
    var payment_terms_days = 30
    var tax_percent = "0"
    var items = [Item()]

    var ready: Bool { problem == nil }

    /// The server prices the invoice. Here we only tell the person which field needs attention.
    var problem: String? {
        guard !sender.trimmed.isEmpty, !client.trimmed.isEmpty, !number.trimmed.isEmpty else {
            return String(localized: "Enter your name, the client and an invoice number.")
        }
        guard sender.unicodeScalars.count <= 120, client.unicodeScalars.count <= 120, number.unicodeScalars.count <= 80 else {
            return String(localized: "Keep names within 120 characters and the number within 80.")
        }
        guard let digits = Money.minorDigits[currency], (1...10).contains(items.count) else {
            return String(localized: "Choose a currency and add up to 10 items.")
        }
        for (index, item) in items.enumerated() {
            let n = index + 1
            guard !item.description.trimmed.isEmpty, item.description.unicodeScalars.count <= 200 else {
                return String(localized: "Give item \(n) a description of up to 200 characters.")
            }
            guard let q = Money.decimal(string: item.quantity, digits: 3), q > 0, q < 1_000_000 else {
                return String(localized: "Check the quantity for item \(n).")
            }
            guard let price = Money.decimal(string: item.unit_price, digits: digits), price >= 0, price < 1_000_000_000,
                  !item.unit_price.hasPrefix("-") else {
                return String(localized: "Check the unit price for item \(n). Use up to \(digits) decimal places.")
            }
        }
        guard let tax = Money.decimal(string: tax_percent), tax >= 0, tax <= 100, !tax_percent.hasPrefix("-") else {
            return String(localized: "Use a tax rate from 0 to 100%.")
        }
        return nil
    }
}

/// Only an opaque random key survives a network interruption. After download only the used flag remains.
@MainActor enum GuestAllowance {
    static let usedKey = "vayad.guestPDF.used"
    private static let identifierKey = "vayad.guestPDF.installation"

    static func installation(in defaults: UserDefaults = .standard) throws -> UUID {
        guard !defaults.bool(forKey: usedKey) else { throw APIError.server(409) }
        if let stored = defaults.string(forKey: identifierKey) {
            guard let id = UUID(uuidString: stored) else { throw APIError.server(409) }
            return id
        }
        let id = UUID()
        defaults.set(id.uuidString, forKey: identifierKey)
        guard defaults.string(forKey: identifierKey) == id.uuidString else { throw APIError.server(503) }
        return id
    }

    static func spend(in defaults: UserDefaults = .standard) {
        defaults.set(true, forKey: usedKey)
        defaults.removeObject(forKey: identifierKey)
    }
}

struct GuestReview: Decodable, Sendable {
    let dueDate: String
    let totals: InvoiceTotals
}

extension AccountService {
    /// Same ephemeral session and redirect rejection as sign-in. No bearer, cookies or workspace.
    private func guestRequest(_ invoice: GuestInvoice, installation: UUID? = nil) throws -> URLRequest {
        struct Download: Encodable { let guest_id: UUID, invoice: GuestInvoice }
        if let problem = invoice.problem { throw APIError.validation(problem) }
        let path = installation == nil ? "/api/v1/guest/review" : "/api/v1/guest/invoice.pdf"
        let body: Data
        if let installation { body = try Self.json(Download(guest_id: installation, invoice: invoice)) }
        else { body = try Self.json(invoice) }
        guard body.count <= RequestLimit.standard else { throw APIError.server(413) }
        var request = URLRequest(url: URL(string: Self.apiOrigin + path)!, cachePolicy: .reloadIgnoringLocalCacheData,
                                 timeoutInterval: 30)
        request.httpMethod = "POST"
        request.httpBody = body
        request.httpShouldHandleCookies = false
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(installation == nil ? "application/json" : "application/pdf", forHTTPHeaderField: "Accept")
        return request
    }

    func reviewGuest(_ invoice: GuestInvoice) async throws -> GuestReview {
        let response = try await send(guestRequest(invoice))
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        guard response.type == "application/json", let result = try? decoder.decode(GuestReview.self, from: response.data),
              result.totals.matches(currency: invoice.currency, lineCount: invoice.items.count),
              result.dueDate == Dates.adding(invoice.payment_terms_days, to: invoice.issue_date)
        else { throw APIError.decoding }
        return result
    }

    func guestPDF(_ invoice: GuestInvoice, installation: UUID) async throws -> Data {
        try await send(guestRequest(invoice, installation: installation)).checkedPDF()
    }
}
