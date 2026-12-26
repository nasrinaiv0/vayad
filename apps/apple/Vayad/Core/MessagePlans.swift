import Foundation

/// Reminders that the person sends themselves, in the app their client uses. The service says which one is ready.
/// Nothing is sent by Vayad, and a message counts as sent only when the person says so.
struct MessagePlan: Decodable, Identifiable, Equatable, Sendable {
    typealias App = AutomationRule.Channel
    enum State: String, Decodable, Sendable { case running, paused, finished, paid, archived, opted_out }

    struct Step: Decodable, Identifiable, Equatable, Sendable {
        enum Status: String, Decodable, Sendable { case planned, sent, skipped }
        let position: Int
        let send_on: String
        let channel: App
        /// What the person wrote. The amount, the due date and the payment details are added when it is sent.
        var words: String
        let status: Status
        /// When it was sent or skipped.
        var settled_at: String?
        var id: Int { position }
    }
    let id, estimate_id: UUID
    let number: String?
    let client: ClientCard?
    let currency, balance, due_date: String
    let state: State
    /// The position of the message whose day has come.
    let ready: Int?
    let steps: [Step]

    var label: String { number.flatMap { $0.isEmpty ? nil : $0 } ?? String(localized: "Invoice") }
    var name: String { client?.name ?? label }
    var readyStep: Step? { steps.first { $0.position == ready } }
    /// The next one whose day has not come yet.
    var nextStep: Step? { steps.first { $0.status == .planned && $0.position != ready } }

    /// The plans with a message to send now, one for each client and the oldest payment first (apps/web/src/features/send/ready.ts).
    /// Nobody gets two reminders on one day: with two open invoices, the other one waits until tomorrow.
    static func ready(among plans: [MessagePlan], today: String = Dates.today(), in zone: TimeZone = .current) -> [MessagePlan] {
        var served = Set(plans.filter { $0.steps.contains { $0.wasSent(on: today, in: zone) } }.map(\.person))
        return plans.filter { $0.readyStep != nil }.sorted { $0.due_date < $1.due_date }.filter { served.insert($0.person).inserted }
    }
    /// Without a saved client, every plan is about someone else.
    private var person: UUID { client?.id ?? id }

    /// How the plan is doing, in one line.
    var summary: String {
        switch state {
        case .running:
            if readyStep != nil { return String(localized: "Ready to send") }
            guard let nextStep else { return String(localized: "All reminders done") }
            return String(localized: "Next reminder \(Dates.short(nextStep.send_on)) · \(nextStep.channel.label)")
        case .paused: return String(localized: "Paused")
        case .finished: return String(localized: "All reminders done")
        case .paid: return String(localized: "Paid. Nothing left to send")
        case .archived: return String(localized: "This invoice is in the archive")
        case .opted_out: return String(localized: "This client wants no reminders")
        }
    }

    /// What the person hears once `step` was sent.
    func said(after step: Step) -> String {
        guard let next = steps.first(where: { $0.position > step.position }) else { return String(localized: "Marked as sent") }
        return String(localized: "Marked as sent. The next one is ready on \(Dates.short(next.send_on)).")
    }

    /// What Vayad adds to the person's words, with the amount as it is now.
    func message(from business: MessageSender) -> InvoiceMessage {
        InvoiceMessage(business: business.name, label: label, currency: currency, total: balance, dueDate: due_date, payments: business.payments)
    }
    /// A plan for an invoice without a saved client still opens the apps in which the person picks the chat.
    var recipient: ClientCard { client ?? ClientCard() }

    /// How the message goes out in one app.
    func way(_ step: Step, in app: App, from business: MessageSender, on device: SendWay.Device = .own) -> SendWay {
        message(from: business).way(app, to: recipient, saying: step.words, on: device)
    }
}

private extension MessagePlan.Step {
    func wasSent(on day: String, in zone: TimeZone) -> Bool {
        status == .sent && settled_at.flatMap(Dates.moment).map { Dates.today($0, in: zone) } == day
    }
}

/// Whose name and payment details stand under a reminder.
struct MessageSender: Equatable, Sendable {
    var name = ""
    var payments: [PaymentMethod] = []
}

/// A plan as the person made it. The number stays the same when it is sent again, so it is never made twice.
struct NewMessagePlan: Encodable, Equatable, Sendable {
    struct Step: Encodable, Hashable, Sendable {
        let send_on: String
        let channel: AutomationRule.Channel
        let words: String
    }
    let id, estimate_id: UUID
    let time_zone: String
    let steps: [Step]
    /// The running plan of the same invoice that this one takes over. What it sent stays in the history.
    var replaces: UUID?
}

extension AccountService {
    private struct Settled: Encodable {
        let channel: AutomationRule.Channel
        let sent: Bool
    }
    private static func path(_ more: String = "") -> String { "/api/v1/personal/messages\(more)?today=\(Dates.today())" }

    func messagePlans(_ grant: Grant) async throws -> [MessagePlan] { try await vayad(.get, Self.path(), grant: grant) }

    func startPlan(_ plan: NewMessagePlan, grant: Grant) async throws -> [MessagePlan] {
        try await vayad(.post, Self.path(), grant: grant, body: plan)
    }

    /// The person says what they did with a message.
    func settle(_ step: MessagePlan.Step, of plan: UUID, in app: MessagePlan.App, sent: Bool, grant: Grant) async throws -> [MessagePlan] {
        try await vayad(.post, Self.path("/\(plan.uuidString.lowercased())/steps/\(step.position)"), grant: grant, body: Settled(channel: app, sent: sent))
    }

    /// `change` is "pause", "continue" or "remove".
    func changePlan(_ plan: UUID, _ change: String, grant: Grant) async throws -> [MessagePlan] {
        try await vayad(.post, Self.path("/\(plan.uuidString.lowercased())/\(change)"), grant: grant, body: [String: String]())
    }
}
