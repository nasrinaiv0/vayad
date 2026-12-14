import SwiftUI

struct InvoicesView: View {
    var onNewInvoice: () -> Void
    @Environment(WorkspaceStore.self) private var store
    @State private var query = ""
    @State private var filter: InvoiceStatus?

    var body: some View {
        StateView(state: store.state, loadingLabel: "Loading invoices…", retry: { await store.load() }) { data in
            List {
                Section { FictionalTag() }
                ForEach(filtered(data.invoices)) { invoice in
                    NavigationLink(value: invoice) { InvoiceRow(invoice: invoice) }
                        .swipeActions(edge: .trailing) {
                            ShareLink(item: shareText(invoice, seller: data.workspaceName)) { Label("Share", systemImage: "square.and.arrow.up") }
                        }
                        .contextMenu {
                            ShareLink(item: shareText(invoice, seller: data.workspaceName))
                            Button("Copy number", systemImage: "doc.on.doc") { copy(invoice.number) }
                        }
                }
            }
            .navigationDestination(for: DemoInvoice.self) { InvoiceDetailView(invoice: $0, timezone: data.timezone, seller: data.workspaceName) }
        }
        .navigationTitle("Invoices")
        .searchable(text: $query, prompt: "Invoices, clients or amounts")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    Picker("Status", selection: $filter) {
                        Text("All").tag(InvoiceStatus?.none)
                        ForEach(InvoiceStatus.allCases, id: \.self) { Text($0.label).tag(InvoiceStatus?.some($0)) }
                    }
                } label: {
                    Label("Filter", systemImage: filter == nil ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill")
                        .symbolRenderingMode(.hierarchical)
                }
                .accessibilityValue(Text(filter?.label ?? "All"))
            }
            ToolbarItem(placement: .primaryAction) {
                Button(action: onNewInvoice) { Label("New invoice", systemImage: "doc.badge.plus").symbolRenderingMode(.hierarchical) }
            }
        }
        .refreshable { await store.load() }
    }

    private func filtered(_ invoices: [DemoInvoice]) -> [DemoInvoice] {
        invoices.filter { invoice in
            (filter == nil || invoice.status == filter) &&
            (query.isEmpty || [invoice.clientName, invoice.number, Money.format(minor: invoice.totalMinor, currency: invoice.currency)]
                .contains { $0.localizedCaseInsensitiveContains(query) })
        }
    }

    private func copy(_ text: String) {
        #if os(iOS)
        UIPasteboard.general.string = text
        #else
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        #endif
    }
}

func shareText(_ invoice: DemoInvoice, seller: String) -> String {
    ["Invoice \(invoice.number) from \(seller)", "Bill to: \(invoice.clientName)",
     "Amount due: \(Money.format(minor: invoice.outstandingMinor, currency: invoice.currency))",
     "Due: \(Dates.long(invoice.dueDate))", "Fictional sample data."].joined(separator: "\n")
}

struct InvoiceDetailView: View {
    let invoice: DemoInvoice
    let timezone: String
    let seller: String

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 10) {
                    HStack { Text("Invoice").font(.headline); Spacer(); Text(invoice.number).font(.caption).fontDesign(.monospaced).foregroundStyle(.secondary) }
                    Text("Bill to").font(.caption).foregroundStyle(.secondary)
                    Text(invoice.clientName).font(.body.weight(.semibold))
                    ForEach(invoice.lines, id: \.self) { line in
                        HStack {
                            VStack(alignment: .leading) {
                                Text(line.description)
                                Text("\(line.quantity)\(line.unit.isEmpty ? "" : " " + line.unit) × \(Money.format(string: line.unitPrice, currency: invoice.currency))").font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Text(Money.format(string: line.amount, currency: invoice.currency)).monospacedDigit()
                        }
                    }
                    Divider()
                    LabeledContent("Total", value: Money.format(minor: invoice.totalMinor, currency: invoice.currency))
                        .font(.headline.monospacedDigit())
                }
                .padding(.vertical, 6)
            }
            Section("Payment") {
                LabeledContent("Status") { StatusBadge(status: invoice.status) }
                LabeledContent("Paid (verified)", value: Money.format(minor: invoice.paidMinor, currency: invoice.currency)).monospacedDigit()
                LabeledContent("Outstanding", value: Money.format(minor: invoice.outstandingMinor, currency: invoice.currency)).monospacedDigit()
                LabeledContent("Issued", value: Dates.long(invoice.issueDate))
                LabeledContent("Due", value: Dates.long(invoice.dueDate))
                LabeledContent("Delivery", value: invoice.delivery == "provider_accepted" ? "Accepted by email provider" : "Not sent")
            }
            Section {
                ForEach(invoice.schedule, id: \.self) { step in
                    Label { VStack(alignment: .leading) { Text(step.step); Text("\(Dates.instant(step.local, timeZone: timezone)) · \(stateLabel(step.state))").font(.caption).foregroundStyle(.secondary) } }
                        icon: { Image(systemName: step.state == "provider_accepted" ? "checkmark.circle.fill" : step.state == "scheduled" ? "calendar.badge.clock" : "minus.circle") }
                }
            } header: { Text("Automation") } footer: {
                Text("Reminders stop automatically once payment is verified. Provider acceptance is not proof the client read the email.")
            }
        }
        .navigationTitle(invoice.number)
        .toolbar { ToolbarItem(placement: .primaryAction) { ShareLink(item: shareText(invoice, seller: seller)) } }
    }

    private func stateLabel(_ state: String) -> String {
        switch state {
        case "provider_accepted": "Accepted by email provider"
        case "scheduled": "Scheduled"
        case "cancelled": "Cancelled"
        case "skipped": "Skipped"
        case "completed": "Checked, nothing sent"
        default: state.replacingOccurrences(of: "_", with: " ").capitalized
        }
    }
}
