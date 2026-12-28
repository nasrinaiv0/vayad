import SwiftUI
import UniformTypeIdentifiers

/// An unsigned visitor has a single in-memory invoice, with no path into the workspace.
struct GuestInvoiceSheet: View {
    let signIn: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var form = GuestInvoice()
    @State private var edited = false
    @State private var confirmClose = false
    @State private var review: GuestReview?
    @State private var file: GuestFile?
    @State private var exporting = false
    @State private var saved = false
    @State private var busy = false
    @State private var spentElsewhere = false
    @State private var problem: String?

    var body: some View {
        NavigationStack {
            SheetForm {
                if spentElsewhere {
                    Text("You’ve used your guest PDF. Sign in to make another invoice.")
                } else if let review {
                    summary(review)
                } else {
                    details
                    items
                    if let hint = form.problem {
                        Text(verbatim: hint).vayadFont(.callout).foregroundStyle(Look.muted)
                    }
                }
            }
            .id(review != nil)
            .disabled(busy)
            .navigationTitle("Guest invoice")
            .sheetClose {
                guard !busy else { return }
                if needsConfirmation { confirmClose = true } else { dismiss() }
            }
            .formFoot {
                if let problem {
                    Text(verbatim: problem).foregroundStyle(Look.late).vayadFont(.callout)
                }
                action
            }
            .onChange(of: form) { _, _ in edited = true; problem = nil }
        }
        .interactiveDismissDisabled(busy || needsConfirmation)
        .confirmationDialog("Leave this invoice?", isPresented: $confirmClose, titleVisibility: .visible) {
            Button("Leave invoice", role: .destructive) { dismiss() }
            Button("Stay", role: .cancel) {}
        } message: {
            if file == nil { Text("This guest invoice won’t be saved.") }
            else { Text("Save your PDF before leaving. You won’t be able to download it again.") }
        }
        .fileExporter(isPresented: $exporting, document: file, contentType: .pdf, defaultFilename: "invoice") { result in
            switch result {
            case .success: saved = true; problem = nil
            case .failure: problem = String(localized: "Your PDF is ready. Choose a folder to save it again.")
            }
        }
        #if os(macOS)
        .frame(minWidth: 460, minHeight: 540)
        #endif
    }

    private var needsConfirmation: Bool { edited && !saved && !spentElsewhere }

    @ViewBuilder private var details: some View {
        Text("One Standard PDF. Vayad calculates your totals online when you review. Your invoice won’t be saved to an account.")
            .vayadFont(.callout).foregroundStyle(Look.muted)
        FieldRow("Your name or business", text: $form.sender, kind: .name)
        FieldRow("Client name", text: $form.client, kind: .name)
        FieldRow("Invoice number", text: $form.number, kind: .code)
        DateField(name: "Issue date", day: Binding(get: { Dates.local(form.issue_date) }, set: { form.issue_date = Dates.today($0) }))
        ChoiceField(name: "Payment terms", choices: [0, 7, 14, 30, 60], current: form.payment_terms_days,
                    label: { $0 == 0 ? String(localized: "On receipt") : String(localized: "\($0) days") },
                    choose: { form.payment_terms_days = $0 })
        ChoiceField(name: "Currency", choices: LocalCurrency.available.map(\.code), current: form.currency,
                    label: { $0 }, choose: { form.currency = $0 })
        NumberRow("Tax (%)", value: $form.tax_percent)
    }

    @ViewBuilder private var items: some View {
        ForEach($form.items) { $item in
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    let index = form.items.firstIndex { $0.id == item.id } ?? 0
                    Text("Item \(index + 1)").vayadFont(.headline, .semibold)
                    Spacer()
                    if form.items.count > 1 {
                        Button("Remove") { let id = item.id; form.items.removeAll { $0.id == id } }
                            .buttonStyle(.plain).foregroundStyle(Look.late).frame(minHeight: Look.control)
                            .accessibilityLabel("Remove item \(index + 1)")
                    }
                }
                FieldRow("Description", text: $item.description)
                NumberRow("Quantity", value: $item.quantity)
                NumberRow("Unit price", value: $item.unit_price)
            }.card()
        }
        if form.items.count < 10 {
            Button { form.items.append(.init()) } label: {
                Text("Add item").frame(maxWidth: .infinity)
            }.buttonStyle(.vayadQuiet)
        }
    }

    @ViewBuilder private func summary(_ result: GuestReview) -> some View {
        let totals = result.totals
        if saved {
            Text("PDF saved").vayadFont(.title2, .bold)
            Text("Sign in to make another invoice. Your guest PDF stays with you.")
        } else if file != nil {
            Text("Save your PDF before closing this window.")
        } else {
            Text("Check your invoice").vayadFont(.title2, .bold)
            Text("You can edit everything until you download your one Standard PDF.")
        }
        VStack(spacing: 12) {
            FactRow("Invoice number", verbatim: form.number)
            FactRow("From", verbatim: form.sender)
            FactRow("To", verbatim: form.client)
            FactRow("Issued", verbatim: Dates.long(form.issue_date))
            FactRow("Due", verbatim: Dates.long(result.dueDate))
        }.card()
        ForEach(Array(form.items.enumerated()), id: \.element.id) { index, item in
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: item.description).vayadFont(.body, .medium)
                FactRow("\(item.quantity) × \(amount(item.unit_price))", verbatim: amount(totals.lines[index].net))
            }
        }
        VStack(spacing: 12) {
            FactRow("Subtotal", verbatim: amount(totals.subtotal))
            FactRow("Tax (\(form.tax_percent)%)", verbatim: amount(totals.taxTotal))
            FactRow("Total · \(totals.currency)", verbatim: amount(totals.total))
        }.card()
        if file == nil {
            Button("Edit invoice") { review = nil; problem = nil }
                .frame(maxWidth: .infinity, minHeight: Look.control)
        } else if saved {
            Button("Save another copy") { exporting = true }
                .frame(maxWidth: .infinity, minHeight: Look.control)
        }
    }

    private func amount(_ text: String) -> String { Money.format(string: text, currency: form.currency) }

    private var action: some View {
        Button {
            guard !busy else { return }
            if saved || spentElsewhere { signIn() }
            else if file != nil { exporting = true }
            else {
                busy = true
                Task { await advance() }
            }
        } label: {
            Group {
                if busy { ProgressView() }
                else if saved || spentElsewhere { Text("Sign in") }
                else if review == nil { Text("Review invoice") }
                else { Text("Download PDF") }
            }.frame(maxWidth: .infinity)
        }
        .buttonStyle(.vayadPrimary)
        .disabled(busy || !form.ready)
    }

    @MainActor private func advance() async {
        defer { busy = false }
        problem = nil
        let service = AccountService()
        do {
            if review == nil {
                review = try await service.reviewGuest(form)
            } else {
                let id = try GuestAllowance.installation()
                let pdf = try await service.guestPDF(form, installation: id)
                GuestAllowance.spend()
                file = GuestFile(pdf)
                exporting = true
            }
        } catch let failure as APIError where failure.status == 409 {
            GuestAllowance.spend()
            spentElsewhere = true
        } catch let failure as APIError where failure.status == 422 {
            problem = String(localized: "Check the dates, amounts and currency, then try again.")
        } catch {
            problem = String(localized: "Couldn’t reach Vayad. Check your connection and retry this invoice.")
        }
    }
}

/// This file has no database key, share URL or read path.
private struct GuestFile: FileDocument {
    static let readableContentTypes: [UTType] = [.pdf]
    private let bytes: Data
    init(_ bytes: Data) { self.bytes = bytes }
    init(configuration: ReadConfiguration) throws { throw CocoaError(.fileReadUnsupportedScheme) }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: bytes) }
}
