import SwiftUI

/// Native invoice draft editor. Every total is calculated by the Vayad service; this is a
/// draft estimate, not an issued invoice.
struct EditorView: View {
    @Environment(DraftStore.self) private var draft
    @Environment(\.dismiss) private var dismiss
    @State private var showReview = false

    var body: some View {
        @Bindable var draft = draft
        Form {
            Section("Bill to") {
                TextField("Client or company name", text: $draft.clientName)
                    .organizationContentType()
                Picker("Currency", selection: $draft.currency) { ForEach(["PHP", "USD", "EUR"], id: \.self) { Text($0) } }
                Picker("Payment terms", selection: $draft.termsDays) {
                    Text("Due on receipt").tag(0)
                    ForEach([7, 14, 30, 60], id: \.self) { Text("Net \($0) days").tag($0) }
                }
                DatePicker("Issue date", selection: $draft.issueDate, displayedComponents: .date)
                LabeledContent("Due", value: draft.dueDate.formatted(date: .abbreviated, time: .omitted))
            }
            Section("Line items") {
                ForEach($draft.lines) { $line in
                    NavigationLink { LineEditor(line: $line) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(line.description.isEmpty ? "Untitled item" : line.description)
                            Text("\(line.quantity)\(line.unit.isEmpty ? "" : " " + line.unit) × \(line.unitPrice)").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                        }
                    }
                }
                .onDelete { offsets in if draft.lines.count > offsets.count { draft.lines.remove(atOffsets: offsets) } }
                Button("Add line item", systemImage: "plus.circle.fill") { draft.lines.append(DraftLine()) }
                    .buttonStyle(VayadActionStyle())
                    .disabled(draft.lines.count >= 50)
            }
            Section {
                switch draft.totals {
                case .loading: LabeledContent("Draft total") { ProgressView() }
                case .failed(let message): Label(message, systemImage: "exclamationmark.triangle").foregroundStyle(.red)
                case .empty: EmptyView()
                case .ready(let totals):
                    LabeledContent("Subtotal", value: Money.format(string: totals.subtotal, currency: totals.currency))
                    if totals.discountTotal != "0.00" { LabeledContent("Discounts", value: "−" + Money.format(string: totals.discountTotal, currency: totals.currency)) }
                    LabeledContent("Tax", value: totals.taxTotal == "0.00" ? "Not configured" : Money.format(string: totals.taxTotal, currency: totals.currency))
                    LabeledContent { Text(Money.format(string: totals.total, currency: totals.currency)).font(.title3.weight(.semibold).monospacedDigit()) }
                        label: { Text("Draft total").font(.headline) }
                }
            } footer: { Text("Totals are calculated by the Vayad service. Issuing numbered invoices isn't enabled yet.") }
            .monospacedDigit()
        }
        .formStyle(.grouped)
        .navigationTitle("New invoice")
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }
            ToolbarItem(placement: .confirmationAction) {
                if case .ready(let totals) = draft.totals {
                    ShareLink(item: estimate(totals)) { Label("Share estimate", systemImage: "square.and.arrow.up") }
                }
            }
        }
    }

    private func estimate(_ totals: InvoiceTotals) -> String {
        var lines = ["Vayad draft estimate"]
        if !draft.clientName.isEmpty { lines.append("Bill to: \(draft.clientName)") }
        for (index, line) in draft.lines.enumerated() {
            let amount = index < totals.lines.count ? Money.format(string: totals.lines[index].total, currency: totals.currency) : ""
            lines.append("\(line.description.isEmpty ? "Item \(index + 1)" : line.description): \(line.quantity) × \(line.unitPrice) = \(amount)")
        }
        lines.append("Draft total: \(Money.format(string: totals.total, currency: totals.currency))")
        lines.append("Draft estimate — not a tax invoice. No payment obligation is created.")
        return lines.joined(separator: "\n")
    }
}

struct LineEditor: View {
    @Binding var line: DraftLine
    var body: some View {
        Form {
            TextField("Description", text: $line.description)
            TextField("Quantity", text: $line.quantity).keyboardType(.decimal)
            TextField("Unit (hr, pc, day)", text: $line.unit)
            TextField("Unit price", text: $line.unitPrice).keyboardType(.decimal)
            Section("Adjustments") {
                TextField("Discount %", text: $line.discountPercent).keyboardType(.decimal)
                TextField("Tax %", text: $line.taxPercent).keyboardType(.decimal)
            }
        }
        .formStyle(.grouped)
        .navigationTitle(line.description.isEmpty ? "Line item" : line.description)
    }
}

private extension View {
    /// `keyboardType` exists only on iOS; macOS uses the hardware keyboard.
    @ViewBuilder func keyboardType(_ type: DecimalKeyboard) -> some View {
        #if os(iOS)
        self.keyboardType(UIKeyboardType.decimalPad)
        #else
        self
        #endif
    }
}

private enum DecimalKeyboard { case decimal }

private extension View {
    @ViewBuilder func organizationContentType() -> some View {
        #if os(iOS)
        self.textContentType(.organizationName)
        #else
        self
        #endif
    }
}
