import Foundation

// Mirrors contracts/openapi.json (InvoiceTotals, Catalog).
// Decoded with convertFromSnakeCase. Money is integer minor units or exact decimal strings.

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
