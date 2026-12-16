import Foundation

// Mirrors contracts/openapi.json (InvoiceTotals, Capabilities, Catalog).
// Decoded with convertFromSnakeCase. Money is integer minor units or exact decimal strings.

struct Capabilities: Decodable, Sendable {
    let mode: String
    let issuance: Bool
    let emailLive: Bool
    let paymentsLive: Bool
    let aiAssistant: Bool
    let demoFixtures: Bool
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

struct LineTotal: Decodable, Sendable {
    let gross: String
    let discount: String
    let net: String
    let tax: String
    let total: String
}

struct InvoiceTotals: Decodable, Sendable {
    let currency: String
    let lines: [LineTotal]
    let subtotal: String
    let discountTotal: String
    let taxableTotal: String
    let taxTotal: String
    let total: String
    let kind: String
}

struct TemplateSelection: Decodable, Identifiable, Hashable, Sendable {
    struct Design: Decodable, Hashable, Sendable {
        let layout: String
        let accent: String
    }

    let id: String
    let name: String
    let tier: String
    let canApply: Bool
    let design: Design?
}

struct TemplateCatalog: Decodable, Sendable {
    let templates: [TemplateSelection]
    let futureCount: Int
}
