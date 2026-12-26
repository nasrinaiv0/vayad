import SwiftUI
import UniformTypeIdentifiers

/// The finished draft before it leaves the app. The PDF is made by the service.
struct ReviewView: View {
    @Environment(DraftStore.self) private var draft
    @Environment(NativeAccount.self) private var account
    @State private var file: InvoicePDF?
    @State private var export = false
    @State private var pending: DraftExportPermit?
    @State private var saved = false
    @State private var error = ""

    var body: some View {
        Form {
            Section {
                if let totals = draft.amounts {
                    LabeledContent("Draft total") {
                        Text(verbatim: Money.format(string: totals.total, currency: totals.currency)).vayadFont(.title3).monospacedDigit()
                    }
                }
                if draft.exceedsSavedPriceLimit {
                    Text("Cloud saves and draft PDFs require unit prices below 10,000,000. Your estimate still shows the full amount.")
                        .vayadFont(.subheadline).foregroundStyle(Look.muted)
                }
            }
            .listRowBackground(Look.surface)
            Section {
                Button(pending == nil ? "Download PDF" : "Preparing PDF…") { pending = draft.exportPermit }
                    .buttonStyle(.vayadPrimary).disabled(pending != nil || draft.exceedsSavedPriceLimit || draft.amounts == nil)
                if saved { Label("PDF saved", icon: .checkCircle).foregroundStyle(Look.paid) }
                if !error.isEmpty { Text(verbatim: error).foregroundStyle(Look.late) }
            } footer: { Text("Draft estimate. Numbered invoice issuance is unavailable.") }
            .listRowBackground(Look.surface)
        }
        .task(id: pending.map { ObjectIdentifier($0) }) { await prepare() }
        .fileExporter(isPresented: $export, document: file, contentType: .pdf, defaultFilename: "vayad-draft") { result in
            defer { file = nil }
            guard file?.permit.isValid == true, account.grant != nil else { return }
            switch result {
            case .success: saved = true
            case .failure(let problem):
                if (problem as? CocoaError)?.code != .userCancelled { error = String(localized: "Couldn’t save the PDF. Try another folder.") }
            }
        }
        .editorPage("Review draft")
    }

    private func prepare() async {
        guard let permit = pending else { return }
        defer { if pending === permit { pending = nil } }
        guard permit.isValid, let grant = account.grant else { return }
        error = ""
        saved = false
        do {
            let data = try await AccountService.workspace("/api/v1/templates/VAY-001/draft.pdf", grant: grant,
                                                          body: JSONEncoder().encode(draft.content), pdf: true)
            guard !Task.isCancelled, permit.isValid, account.isOpen(for: grant) else { return }
            file = InvoicePDF(data, permit: permit)
            export = true
        } catch {
            guard !Task.isCancelled, permit.isValid else { return }
            self.error = String(localized: "Couldn’t create a PDF. Check the draft and try again.")
        }
    }
}
