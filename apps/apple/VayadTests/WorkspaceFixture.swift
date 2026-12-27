import Foundation
@testable import Vayad

// Old sample contracts belong to the test target only.
// convertFromSnakeCase capitalizes the first letter in "30d".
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
    let collected30DMinor: Int
    let collectedPrev30DMinor: Int
    let trendBp: Int?
    let series: [MonthPoint]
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

enum DemoStatus: String, Decodable, Sendable {
    case draft, ready, sent, partiallyPaid = "partially_paid", paid, overdue, void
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
    let status: DemoStatus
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
