import SwiftUI

extension View {
    /// The pages, sheets and questions behind the menu of an invoice. One at a time.
    func invoiceActions(_ asked: Binding<InvoiceAction?>, book: InvoiceBook) -> some View {
        modifier(InvoiceActions(asked: asked, book: book))
    }
}

private struct InvoiceActions: ViewModifier {
    private enum Sheet: Identifiable {
        case pay(ListedInvoice, client: UUID), plan(ListedInvoice, ClientCard), planned(UUID), add(ClientCard)
        var id: UUID {
            switch self {
            case .pay(let invoice, _), .plan(let invoice, _): invoice.id
            case .planned(let id): id
            case .add(let card): card.id
            }
        }
    }
    private struct Client: Hashable {
        let id: UUID
        let name: String
    }

    @Binding var asked: InvoiceAction?
    let book: InvoiceBook
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @State private var desk = MessageDesk()
    @State private var sheet: Sheet?
    @State private var client: Client?
    @State private var deleting: ListedInvoice?
    @State private var notice: WorkNotice?
    @State private var isAsking = false

    func body(content: Content) -> some View {
        content
            .onChange(of: asked) { _, next in
                guard let next else { return }
                asked = nil
                begin(next)
            }
            .workNotice($notice)
            .navigationDestination(item: $client) { ClientProfileView(id: $0.id, name: $0.name) { notice = $0 } }
            .sheet(item: $sheet) { shown($0).modifier(AppLockPrivacyCover()) }
            .confirmationDialog(question, isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
                                titleVisibility: .visible, presenting: deleting) { invoice in
                Button("Delete invoice", role: .destructive) { delete(invoice) }
                Button("Keep invoice", role: .cancel) {}
            } message: { _ in
                Text("Its earlier versions, its recorded payments and its schedules are deleted too. You can’t undo this.")
            }
    }

    private var question: LocalizedStringKey {
        guard let number = deleting?.line.number, !number.isEmpty else { return "Delete this invoice?" }
        return "Delete invoice \(number)?"
    }

    private func begin(_ action: InvoiceAction) {
        switch action {
        case .pay(let invoice, let client): sheet = .pay(invoice, client: client)
        case .remind(let invoice, let client): remind(invoice, client)
        case .open(let id, let name): client = Client(id: id, name: name)
        case .add(let name): sheet = .add(ClientCard(name: name))
        case .delete(let invoice): deleting = invoice
        }
    }

    @ViewBuilder private func shown(_ sheet: Sheet) -> some View {
        switch sheet {
        case .pay(let invoice, let client):
            PaymentSheet(form: PaymentForm(invoice.estimate), client: client) { _, _ in
                notice = WorkNotice("Payment recorded")
                changed()
                Task { await account.refreshOwed() }
            }
        case .plan(let invoice, let card):
            ReminderPlanForm(estimate: invoice.estimate, client: card, desk: desk) { notice = WorkNotice("Reminders planned") }
        case .planned(let id): MessagePlanSheet(id: id, desk: desk) { notice = $0 }
        case .add(let card):
            ClientEditor(card: card, isNew: true) { _ in
                notice = WorkNotice("Client saved")
                changed()
            }
        }
    }

    /// The days and apps to choose from depend on how the client can be reached, so that is read first.
    private func remind(_ invoice: ListedInvoice, _ client: UUID) {
        guard !isAsking, let grant = account.grant else { return }
        isAsking = true
        Task {
            defer { isAsking = false }
            async let plans: Void = desk.load(account.service, grant)
            let card = try? await account.service.card(client, grant: grant)
            await plans
            guard let card, case .ready = desk.shape else {
                notice = WorkNotice("Vayad couldn’t read how to reach this client. Try again.", isProblem: true)
                return
            }
            if let plan = desk.plan(for: invoice.estimate, of: client) { sheet = .planned(plan.id) }
            else if card.opted_out { notice = WorkNotice("\(card.name) doesn’t want reminders, so Vayad prepares none.") }
            else { sheet = .plan(invoice, card) }
        }
    }

    private func delete(_ invoice: ListedInvoice) {
        guard let grant = account.grant else { return }
        Task {
            guard await book.delete(invoice, account.service, grant) else { return }
            // The editor may still hold this invoice. Saving it from there would only fail.
            draft.forget(invoice.id)
            notice = WorkNotice("Invoice deleted")
            await account.refreshOwed()
        }
    }

    private func changed() {
        guard let grant = account.grant else { return }
        Task { await book.again(account.service, grant) }
    }
}
