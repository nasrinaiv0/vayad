import Foundation

// Mirrors contracts/openapi.json (InvoiceTotals, Capabilities, Catalog).
// Decoded with convertFromSnakeCase. Money is integer minor units or exact decimal strings.

/// What the service can do for this account now. Anything that is missing from the answer, or that this app
/// can't read, is off. The service decides again on every request, so this only chooses what a screen offers.
struct Capabilities: Decodable, Equatable, Sendable {
    let issuance: Bool
    let emailLive: Bool
    let paymentsLive: Bool
    /// The service saw a verified sign-in.
    let verifiedIdentity: Bool
    /// Premium, from the verified plan.
    let premiumDesigns: Bool
    let completeDrafts: Bool
    let draftPrivacy: Bool
    let personalSummary: Bool
    /// Aries AI can answer. It still needs the person's own choice to send their messages.
    let aiAssistant: Bool
    let aiDesigns: Bool
    let aiBackgrounds: Bool
    let invoiceEmail: Bool
    let mailboxes: Bool
    let followUps: Bool

    init(from decoder: any Decoder) throws {
        // Plain JSON keeps the service's own names, whatever the decoder does to the names in this app.
        guard let answer = try JSONValue(from: decoder).object else { throw APIError.decoding }
        func isOn(_ name: String) -> Bool { answer[name] == .flag(true) }
        issuance = isOn("issuance")
        emailLive = isOn("email_live")
        paymentsLive = isOn("payments_live")
        verifiedIdentity = isOn("verified_identity")
        premiumDesigns = isOn("premium_designs")
        completeDrafts = isOn("complete_drafts_configured")
        draftPrivacy = isOn("draft_privacy_configured")
        personalSummary = isOn("personal_summary_configured")
        aiAssistant = isOn("ai_assistant")
        aiDesigns = isOn("ai_designs_configured")
        aiBackgrounds = isOn("ai_backgrounds_configured")
        invoiceEmail = isOn("invoice_email_configured")
        mailboxes = isOn("mailboxes_configured")
        followUps = isOn("follow_ups_configured")
    }
}

enum InvoiceStatus: String, Decodable, Sendable, CaseIterable {
    case draft, ready, sent, partiallyPaid = "partially_paid", paid, overdue, void

    var label: String {
        switch self {
        case .draft: "Draft"
        case .ready: "Ready"
        case .sent: "Sent"
        case .partiallyPaid: "Partly paid"
        case .paid: "Paid"
        case .overdue: "Overdue"
        case .void: "Void"
        }
    }
}

struct LineTotal: Decodable, Hashable, Sendable {
    let gross: String
    let discount: String
    let net: String
    let tax: String
    let total: String
}

struct InvoiceTotals: Decodable, Hashable, Sendable {
    let currency: String
    let lines: [LineTotal]
    let subtotal: String
    let discountTotal: String
    let taxableTotal: String
    let taxTotal: String
    let total: String
    let kind: String
}

struct TemplateSelection: Identifiable, Hashable, Sendable {
    struct Design: Hashable, Sendable {
        let layout: String
        let accent: String
    }

    let name: String
    let tier: String
    let design: Design
    var id: String { tier + ":" + name }
}

/// Only the built-in public collection is decoded. The server still decides access to designs.
struct TemplateCatalog: Decodable, Sendable {
    private struct Preview: Decodable, Sendable {
        struct Palette: Decodable, Sendable { let primary: String }
        let name: String
        let layout: String
        let palette: Palette
    }
    private let designs: [Preview]
    static let standardOnly = TemplateCatalog()
    private init() { designs = [] }

    var templates: [TemplateSelection] {
        let standard = TemplateSelection(name: "Standard", tier: "free",
                                         design: .init(layout: "standard", accent: "#222222"))
        var names = Set([standard.name])
        return [standard] + designs.compactMap { item in
            guard !item.name.isEmpty, names.insert(item.name).inserted else { return nil }
            return TemplateSelection(name: item.name, tier: "premium",
                                     design: .init(layout: item.layout, accent: item.palette.primary))
        }
    }
}
