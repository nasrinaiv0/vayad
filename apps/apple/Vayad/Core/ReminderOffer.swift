import Foundation

/// One unpaid invoice against the map: everything the service needs to start its reminders, or why they can't start
/// now. The web app has the same rules in features/automation/own/ownPlan.ts, and the service checks them again.
struct ReminderOffer: Identifiable, Equatable, Sendable {
    typealias Step = NewMessagePlan.Step

    /// What a row shows of an invoice. A running plan knows as much.
    struct Invoice: Equatable, Sendable {
        /// The first save of the invoice. It stays the same however often the invoice is saved.
        let id: UUID
        let number, client, currency, balance, due: String
    }
    enum Status: Equatable, Sendable {
        /// `passed` counts the days that are over and left out.
        case ready([Step], passed: Int)
        case started, optedOut, nameless, unknown, passed, far, missing(SendWay.Missing)
    }
    let invoice: Invoice
    let client: ClientCard?
    let status: Status
    /// The running plan these days take over.
    var replaces: UUID?
    /// The invoice as the list has it, for what the person can do about it.
    var listed: ListedInvoice?

    var id: UUID { invoice.id }
    var steps: [Step] { if case .ready(let steps, _) = status { steps } else { [] } }
    var isReady: Bool { !steps.isEmpty }
    var name: String { invoice.client.isEmpty ? String(localized: "No client") : invoice.client }
    var number: String { invoice.number.isEmpty ? String(localized: "No number") : invoice.number }

    /// As far ahead as the service plans.
    static func lastDay(_ today: String) -> String { ReminderDraft.day(today, plus: 730) }

    // MARK: An unpaid invoice

    /// The message greets the client as the client list does.
    init(_ listed: ListedInvoice, client: ClientCard?, reminders: [OwnReminder], plans: [MessagePlan], today: String = Dates.today()) {
        let invoice = Invoice(id: listed.root_id, number: listed.number?.trimmed ?? "", client: client?.name.trimmed ?? listed.client_name.trimmed,
                              currency: listed.currency, balance: listed.balance, due: listed.due_date)
        // The reminders of a client who wants none sleep, so they aren't on.
        if client?.opted_out != true, plans.contains(where: { $0.estimate_id == listed.root_id && $0.state != .finished }) {
            self.init(invoice: invoice, client: client, status: .started)
        } else {
            let dated = Self.dated(reminders, invoice)
            self.init(invoice: invoice, client: client, status: Self.status(invoice, client, Self.ahead(dated, today), dated, today))
        }
        self.listed = listed
    }

    private init(invoice: Invoice, client: ClientCard?, status: Status, replaces: UUID? = nil) {
        self.invoice = invoice
        self.client = client
        self.status = status
        self.replaces = replaces
    }

    /// Every reminder on its date for this invoice, also the dates that have passed.
    private static func dated(_ reminders: [OwnReminder], _ invoice: Invoice) -> [Step] {
        reminders.map { reminder in
            Step(send_on: ReminderDraft.day(invoice.due, plus: reminder.day), channel: reminder.app,
                 words: ReminderWords.sent(ReminderWords.letter(to: invoice.client, reminder.words.trimmed)))
        }
    }
    private static func ahead(_ steps: [Step], _ today: String) -> [Step] {
        steps.filter { $0.send_on >= today && $0.send_on <= lastDay(today) }
    }

    private static func status(_ invoice: Invoice, _ client: ClientCard?, _ steps: [Step], _ dated: [Step], _ today: String) -> Status {
        guard let client else { return invoice.client.isEmpty ? .nameless : .unknown }
        if client.opted_out { return .optedOut }
        if steps.isEmpty { return (dated.last?.send_on ?? "") < today ? .passed : .far }
        for step in steps {
            // A phone has every app, so it decides what is still missing.
            if case .missing(let what) = SendWay(step.channel, to: client, text: "", short: "", subject: "", on: .iphone) { return .missing(what) }
        }
        return .ready(steps, passed: dated.filter { $0.send_on < today }.count)
    }

    // MARK: Reminders that are running

    /// What the map would change on the reminders that are running. A day after the last message they sent is the first
    /// one that counts, so a client never gets the same message twice. What is ready now stays ready, with the new words.
    static func changes(_ reminders: [OwnReminder], _ plans: [MessagePlan], today: String = Dates.today()) -> [ReminderOffer] {
        plans.filter(\.isActive).compactMap { plan in
            let invoice = Invoice(id: plan.estimate_id, number: plan.number?.trimmed ?? "", client: plan.client?.name.trimmed ?? "",
                                  currency: plan.currency, balance: plan.balance, due: plan.due_date)
            let waiting = plan.steps.filter { $0.status == .planned }.map { Step(send_on: $0.send_on, channel: $0.channel, words: $0.words) }
            let open = waiting.last { $0.send_on <= today }, settled = plan.steps.last { $0.status != .planned }?.send_on ?? ""
            let dated = dated(reminders, invoice).filter { $0.send_on > settled }
            let steps = with(open == nil ? nil : dated.last { $0.send_on < today }, ahead(dated, today), today)
            if steps == with(open, waiting.filter { $0.send_on >= today }, today) { return nil }
            var status = status(invoice, plan.client, steps, dated, today)
            if case .ready(let steps, _) = status { status = .ready(steps, passed: 0) }
            return ReminderOffer(invoice: invoice, client: plan.client, status: status, replaces: plan.id)
        }
    }

    /// A message that is ready comes today, unless another one does.
    private static func with(_ late: Step?, _ steps: [Step], _ today: String) -> [Step] {
        guard let late, steps.first?.send_on != today else { return steps }
        return [Step(send_on: today, channel: late.channel, words: late.words)] + steps
    }
}

extension MessagePlan {
    var isActive: Bool { state == .running || state == .paused }
    /// Only a plan that sent nothing yet can come back exactly as it was.
    func canReturn(_ today: String = Dates.today()) -> Bool { steps.allSatisfy { $0.status == .planned && $0.send_on >= today } }

    /// What is ready comes first, then what is next. Paused reminders have no next day.
    static func inOrder(_ plans: [MessagePlan]) -> [MessagePlan] {
        func place(_ plan: MessagePlan) -> String { plan.state == .paused ? "3" : plan.ready != nil ? "1" : "2" + (plan.nextStep?.send_on ?? "") }
        return plans.filter(\.isActive).sorted { (place($0), $0.name) < (place($1), $1.name) }
    }

    /// The same days again, as a new plan.
    func again(zone: TimeZone = .current) -> NewMessagePlan {
        NewMessagePlan(id: UUID(), estimate_id: estimate_id, time_zone: zone.identifier,
                       steps: steps.map { .init(send_on: $0.send_on, channel: $0.channel, words: $0.words) })
    }
}

extension AccountService {
    /// 50 invoices a page. More than a thousand unpaid ones are not started at once.
    private static let mostPages = 20

    /// The unpaid invoices of these clients, the earliest due date first, each with every way to reach the client.
    func openInvoices(of people: OwnPlan.People, grant: Grant) async throws -> [(invoice: ListedInvoice, client: ClientCard?)] {
        try await openInvoices(grant) { people.includes($0.client_id) }
    }

    /// One saved invoice, when there is still something to pay.
    func openInvoice(_ saved: UUID, grant: Grant) async throws -> [(invoice: ListedInvoice, client: ClientCard?)] {
        try await openInvoices(grant) { $0.id == saved || $0.root_id == saved }
    }

    private func openInvoices(_ grant: Grant, where isWanted: (ListedInvoice) -> Bool) async throws -> [(invoice: ListedInvoice, client: ClientCard?)] {
        var found: [UUID: ListedInvoice] = [:], after: UUID?
        for _ in 0..<Self.mostPages {
            let page = try await invoices(.due, after: after, grant: grant)
            for invoice in page.invoices { found[invoice.root_id] = invoice }
            after = page.next
            if after == nil { break }
        }
        let wanted = found.values.filter(isWanted)
        let ids = Set(wanted.compactMap(\.client_id)).sorted { $0.uuidString < $1.uuidString }
        let clients = Dictionary(try await cards(ids, grant: grant).map { ($0.id, $0) }) { first, _ in first }
        return wanted.sorted { ($0.due_date, $0.client_name, $0.root_id.uuidString) < ($1.due_date, $1.client_name, $1.root_id.uuidString) }
            .map { ($0, $0.client_id.flatMap { clients[$0] }) }
    }
}
