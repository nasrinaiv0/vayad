import SwiftUI

/// The reminders of a saved invoice, and the invoices that repeat it.
struct InvoiceSchedule: View {
    let desk: MessageDesk
    let open: (EditorView.Page) -> Void
    /// Reminders that already run open as they do on the Automation page.
    let show: (MessagePlan) -> Void
    @Environment(DraftStore.self) private var draft

    var body: some View {
        // Both copy the invoice as the account has it.
        if let saved = draft.saved, draft.premium, draft.capabilities?.completeDrafts == true {
            let running = desk.plan(forSaved: saved.id, number: draft.printed.number.trimmed, due: draft.form.due)
            Section {
                Button { if let running { show(running) } else { open(.reminders) } } label: {
                    VayadRow(Text("Reminders"), detail: running.map { Text(verbatim: $0.summary) } ?? Text("Plan messages until it’s paid"), icon: .bellRing, opens: true)
                }
                Button { open(.repeats) } label: {
                    VayadRow(Text("Recurring invoices"), detail: Text("Make this invoice again on a schedule"), icon: .repeating, opens: true)
                }
            } header: { Text("After you send it").vayadFont(.headline).foregroundStyle(Look.ink).textCase(nil) }
            .buttonStyle(.plain)
            .listRowBackground(Look.surface)
        }
    }
}

/// Starts the person's own plan from the Automation page, for this one invoice.
struct InvoiceReminders: View {
    let invoice: UUID
    let desk: MessageDesk
    let close: () -> Void
    @Environment(NativeAccount.self) private var account
    @State private var isBusy = false

    var body: some View {
        if let person = account.grant?.user.id {
            StartReminders(start: ReminderStart(invoice: invoice), studio: .open(for: person), desk: desk, isBusy: $isBusy, close: close)
                .interactiveDismissDisabled(isBusy)
        }
    }
}
