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
                NamedField(name: "Amount received (\(form.estimate.currency))", problem: amountProblem) {
                    DecimalField("Amount received (\(form.estimate.currency))", value: $form.amount)
                }
                .disabled(form.unsettled != nil)
                DateField(name: "Date received", day: $form.day, days: Dates.usable.lowerBound...Date()).disabled(form.unsettled != nil)
                Text("For your own records. Vayad doesn’t collect or verify payments.").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
            .selectsNumbers()
            .formFoot {
                if let problem { problem.vayadFont(.subheadline).foregroundStyle(Look.late) }
                Button { Task { await send() } } label: { Text(form.busy ? "Saving…" : "Record payment").frame(maxWidth: .infinity) }
                    .buttonStyle(.vayadPrimary).disabled(form.busy)
            }
            .navigationTitle("Record a payment")
            .sheetClose { dismiss() }
        }
        .interactiveDismissDisabled(form.busy)
        .presentationDetents([.medium, .large]).presentationDragIndicator(.visible)
    }

    private var name: String {
        guard let number = form.estimate.number, !number.isEmpty else { return String(localized: "Invoice") }
        return number
    }

    private var amountProblem: Text? {
        switch form.problem {
        case .invalid: Text("Check the amount and the date.")
        case .tooMuch: Text("That is more than the \(Money.format(string: form.estimate.balance, currency: form.estimate.currency)) left to pay.")
        case nil, .changed, .unknown: nil
        }
    }

    private var problem: Text? {
        switch form.problem {
        // The amount says this one itself.
        case nil, .invalid, .tooMuch: nil
        case .changed: form.refusal.map { Text(verbatim: $0) } ?? Text("This invoice changed. Close this and check the invoice.")
        case .unknown: Text("Could not record this payment. Your entries are still here.")
        }
    }

    private func send() async {
        guard let grant = account.grant else { return }
        guard let (profile, payment) = await form.send(for: client, account.service, grant) else { return }
        dismiss()
        recorded(profile, payment)
    }
}
