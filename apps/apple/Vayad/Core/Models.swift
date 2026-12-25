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
