import Foundation

// Mirrors contracts/openapi.json (DemoWorkspace, InvoiceTotals, Capabilities, Catalog).
// Decoded with convertFromSnakeCase. Money is integer minor units or exact decimal strings.

struct Capabilities: Decodable, Sendable {
    let mode: String
    let issuance: Bool
    let emailLive: Bool
    let paymentsLive: Bool
    let aiAssistant: Bool
    let demoFixtures: Bool
}

struct MonthPoint: Decodable, Hashable, Sendable {
    let month: String
    let collectedMinor: Int
}

struct CurrencyTotals: Decodable, Sendable {
    let currency: String
    let invoicedMinor: Int
    let collectedMinor: Int
    let outstandingMinor: Int
    let overdueMinor: Int
    let dueSoonMinor: Int
    let collectionRateBp: Int
    let collected30dMinor: Int
    let collectedPrev30dMinor: Int
    let trendBp: Int?
    let series: [MonthPoint]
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

struct DemoLine: Decodable, Hashable, Sendable {
    let description: String
    let quantity: String
    let unit: String
    let unitPrice: String
    let amount: String
}

struct DemoStep: Decodable, Hashable, Sendable {
    let step: String
    let local: String
    let state: String
    let reason: String
}

struct DemoInvoice: Decodable, Identifiable, Hashable, Sendable {
    let id: String
    let number: String
    let clientId: String
    let clientName: String
    let currency: String
    let totalMinor: Int
    let paidMinor: Int
    let outstandingMinor: Int
    let issueDate: String
    let dueDate: String
    let paidAt: String?
    let lifecycle: String
    let status: InvoiceStatus
    let delivery: String
    let automation: String
    let nextSendLocal: String?
    let lines: [DemoLine]
    let subtotal: String
    let taxTotal: String
    let schedule: [DemoStep]
}

struct DemoActivity: Decodable, Hashable, Sendable {
    let at: String
    let kind: String
    let summary: String
    let source: String
    let certainty: String
    let invoiceNumber: String?
}

struct DemoClient: Decodable, Identifiable, Hashable, Sendable {
    let id: String
    let name: String
    let email: String
    let since: String
    let lastInvoiceDate: String
    let invoiceCount: Int
    let invoicedMinor: Int
    let collectedMinor: Int
    let outstandingMinor: Int
    let overdueMinor: Int
    let avgDaysToPay: Int?
    let series: [MonthPoint]
    let activity: [DemoActivity]
}

struct Upcoming: Decodable, Hashable, Sendable {
    let invoiceId: String
    let invoiceNumber: String
    let clientName: String
    let step: String
    let local: String
}

struct DemoWorkspace: Decodable, Sendable {
    let label: String
    let asOf: String
    let workspaceName: String
    let timezone: String
    let totals: [CurrencyTotals]
    let activeClients: Int
    let avgDaysToPay: Int?
    let invoices: [DemoInvoice]
    let clients: [DemoClient]
    let upcoming: [Upcoming]
    let exceptions: [DemoActivity]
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
