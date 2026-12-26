import SwiftUI
import UniformTypeIdentifiers

/// Native invoice draft editor. Every total is calculated by the Vayad service; this is a
/// draft estimate, not an issued invoice.
struct EditorView: View {
    @Environment(DraftStore.self) private var draft
    @Environment(\.dismiss) private var dismiss
    @Environment(NativeAccount.self) private var account
    @State private var file: InvoicePDF?
    @State private var export = false
    @State private var pending: DraftExportPermit?
    private var preparing: Bool { pending != nil }
    @State private var saved = false
    @State private var error = ""
    @State private var confirmReset = false

    var body: some View {
        @Bindable var draft = draft
        Form {
            Section { DraftStatus() }
            Section("From") {
                LogoPicker(logo:$draft.logo)
                TextField("Business name or your name", text:$draft.senderName)
            }
            Section("Bill to") {
                if !account.premium && !account.contacts.isEmpty {
                    Menu("Choose a client") {
                        ForEach(account.contacts) { contact in
                            Button(contact.name) { draft.clientName = contact.name }
                        }
                    }.tint(Color.primary)
                }
                TextField("Client or company name", text: $draft.clientName)
                    .organizationContentType()
                DraftCurrencyPicker(selection:$draft.currency)
                Picker("Payment terms", selection: $draft.termsDays) {
                    Text("Due on receipt").tag(0)
                    // Aries can read other terms, such as 10 days, from a message.
                    ForEach(Set([7, 14, 30, 60, draft.termsDays]).subtracting([0]).sorted(), id: \.self) { Text("Net \($0) days").tag($0) }
                }
                DatePicker("Issue date", selection: $draft.issueDate, displayedComponents: .date)
                LabeledContent("Due", value: draft.dueDate.formatted(date: .abbreviated, time: .omitted))
            }
            Section("Line items") {
                ForEach($draft.lines) { $line in
                    NavigationLink { LineEditor(line: $line) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(line.description.isEmpty ? "Untitled item" : line.description)
                            Text("\(Money.grouped(line.quantity))\(line.unit.isEmpty ? "" : " " + line.unit) × \(Money.grouped(line.unitPrice))").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                        }
                    }
                }
                .onDelete { offsets in if draft.lines.count > offsets.count { draft.lines.remove(atOffsets: offsets) } }
                Button("Add line item", systemImage: "plus.circle.fill") { draft.lines.append(.empty(currency:draft.currency)) }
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
                    if totals.discountTotal != Money.zero(currency:totals.currency) { LabeledContent("Discounts", value: "−" + Money.format(string: totals.discountTotal, currency: totals.currency)) }
                    LabeledContent("Tax", value: Money.format(string: totals.taxTotal, currency: totals.currency))
                    LabeledContent("Draft total") {
                        Text(Money.format(string: totals.total, currency: totals.currency))
                            .font(.title3.weight(.semibold).monospacedDigit())
                    }
                }
            } footer: { Text("Totals are calculated by the Vayad service. Issuing numbered invoices isn't enabled yet.") }
            .monospacedDigit()
            Section {
                if case .ready = draft.totals, draft.exceedsSavedPriceLimit {
                    Text("Draft PDFs require unit prices below 10,000,000. Your estimate still shows the full amount.")
                        .font(.callout).foregroundStyle(.secondary)
                } else if case .ready = draft.totals {
                    Button(preparing ? "Preparing PDF…" : "Download draft PDF", systemImage:"arrow.down.doc.fill") {
                        pending = draft.exportPermit
                    }.buttonStyle(VayadActionStyle(primary:true)).disabled(!draft.hasMark)
                    if !draft.hasMark {
                        Text("Add your logo, or your business or personal name, to finish this invoice.")
                            .font(.callout).foregroundStyle(.secondary)
                    }
                    if !account.shareNotice.isEmpty { Text(account.shareNotice).foregroundStyle(.red) }
                    if !error.isEmpty { Text(error).foregroundStyle(.red) }
                    if saved {
                        HStack {
                            FoxChase(duration:2.8).frame(width:138, height:72)
                            Label("PDF saved", systemImage:"checkmark.circle.fill")
                        }
                    }
                }
                Button("Start a new draft", role:.destructive) { confirmReset = true }
            } footer: {
                Text("Vayad processes this draft to create your PDF. Your draft stays on this device until you sign out.")
            }
        }
        .formStyle(.grouped)
        .disabled(preparing)
        .onChange(of:ObjectIdentifier(draft.exportPermit)) {
            pending = nil
            file = nil
            export = false
            saved = false
            error = ""
            account.shareNotice = ""
        }
        .task(id:pending.map { ObjectIdentifier($0) }) {
            guard let permit = pending else { return }
            defer { if pending === permit { pending = nil } }
            guard permit.isValid, let grant = account.grant else { return }
            error = ""
            saved = false
            do {
                let body = try JSONEncoder().encode(draft.content)
                let data = try await AccountService.workspace("/api/v1/templates/VAY-001/draft.pdf", grant:grant,
                                                               body:body, pdf:true)
                guard !Task.isCancelled, permit.isValid, account.isOpen(for: grant) else { return }
                file = InvoicePDF(data, permit:permit)
                export = true
            } catch {
                guard !Task.isCancelled, permit.isValid else { return }
                self.error = "Couldn’t create a PDF. Check the draft and try again."
            }
        }
        .task(id:saved) {
            guard saved else { return }
            do { try await Task.sleep(for:.seconds(3)) } catch { return }
            saved = false
        }
        .fileExporter(isPresented:$export, document:file, contentType:.pdf, defaultFilename:"vayad-draft") { result in
            defer { file = nil }
            guard file?.permit.isValid == true, account.grant != nil else { return }
            switch result {
            case .success: saved = true
            case .failure(let problem):
                if (problem as? CocoaError)?.code != .userCancelled { error = "Couldn’t save the PDF. Try another folder." }
            }
        }
        .alert("Replace the current draft?", isPresented:$confirmReset) {
            Button("Keep editing", role:.cancel) {}
            Button("Start new", role:.destructive) { saved = false; error = ""; draft.reset() }
        } message: { Text("Download a copy before replacing this draft.") }
        .keepsDraft()
        .navigationTitle(draft.saved == nil ? "New invoice" : "Saved draft")
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }
            ToolbarItem(placement: .confirmationAction) {
                if account.premium, draft.hasMark, case .ready(let totals) = draft.totals {
                    ShareLink(item:EstimateShare(text:estimate(totals), permit:draft.exportPermit,
                                                 confirm: { [account] in try await account.confirmShare() }),
                              preview:SharePreview("Vayad draft estimate")) { Label("Share estimate", systemImage: "square.and.arrow.up") }
                }
            }
        }
    }

    private func estimate(_ totals: InvoiceTotals) -> String {
        var lines = ["Vayad draft estimate"]
        if !draft.senderName.isEmpty { lines.append("From: \(draft.senderName)") }
        if !draft.clientName.isEmpty { lines.append("Bill to: \(draft.clientName)") }
        for (index, pair) in zip(draft.lines, totals.lines).enumerated() {
            let (line, amounts) = pair
            let name = line.description.isEmpty ? "Item \(index + 1)" : line.description
            let quantity = line.unit.isEmpty ? line.quantity : "\(line.quantity) \(line.unit)"
            let detail = amounts.estimateDetail(currency:totals.currency)
            lines.append("\(name) · \(quantity) × \(totals.currency) \(line.unitPrice) · \(detail)")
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
            DecimalField("Quantity", value: $line.quantity)
            TextField("Unit (hr, pc, day)", text: $line.unit)
            DecimalField("Unit price", value: $line.unitPrice)
            Section("Adjustments") {
                DecimalField("Discount %", value: $line.discountPercent)
                DecimalField("Tax %", value: $line.taxPercent)
            }
        }
        .formStyle(.grouped)
        .navigationTitle(line.description.isEmpty ? "Line item" : line.description)
    }
}

private extension View {
    @ViewBuilder func organizationContentType() -> some View {
        #if os(iOS)
        self.textContentType(.organizationName)
        #else
        self
        #endif
    }
}
