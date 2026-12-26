import SwiftUI

/// Records money the person says they received. Vayad does not collect or verify it.
struct PaymentSheet: View {
    @State var form: PaymentForm
    let client: UUID
    /// The page after the payment, and the number to undo it with.
    let recorded: (ClientProfile, UUID) -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            SheetForm {
                Text("\(name) · \(Money.format(string: form.estimate.balance, currency: form.estimate.currency)) left to pay")
                    .vayadFont(.subheadline).foregroundStyle(Look.muted)
                NamedField(name: "Amount received (\(form.estimate.currency))") {
                    DecimalField("Amount received (\(form.estimate.currency))", value: $form.amount)
                }
                .disabled(form.unsettled != nil)
                DatePicker("Date received", selection: $form.day, in: ...Date(), displayedComponents: .date)
                    .vayadFont(.body).frame(minHeight: Look.control).disabled(form.unsettled != nil)
                if let problem { Text(problem).vayadFont(.subheadline).foregroundStyle(Look.late) }
                Button { Task { await send() } } label: { Text(form.busy ? "Saving…" : "Record payment").frame(maxWidth: .infinity) }
                    .buttonStyle(.vayadPrimary).disabled(form.busy)
                Text("For your own records. Vayad doesn’t collect or verify payments.").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
            .navigationTitle("Record a payment")
            .sheetClose { dismiss() }
        }
        .interactiveDismissDisabled(form.busy)
        .presentationDetents([.medium, .large]).presentationDragIndicator(.visible)
    }

    private var name: String {
        guard let number = form.estimate.number, !number.isEmpty else { return String(localized: "Estimate") }
        return number
    }

    private var problem: LocalizedStringKey? {
        switch form.problem {
        case nil: nil
        case .changed: "The balance changed. Close this, check the estimate and try again."
        case .invalid: "Check the amount and the date."
        case .unknown: "Could not record this payment. Your entries are still here."
        }
    }

    private func send() async {
        guard let grant = account.grant else { return }
        guard let (profile, payment) = await form.send(for: client, account.service, grant) else { return }
        dismiss()
        recorded(profile, payment)
    }
}
