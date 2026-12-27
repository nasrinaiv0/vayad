import SwiftUI

/// The invoice as the client gets it, and everything that can be done with it. The service draws the page.
struct ReviewView: View {
    /// Goes to the place in the invoice that holds what is missing.
    var fix: (MissingPart) -> Void = { _ in }
    @Environment(DraftStore.self) private var draft
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var paper = LoadState<InvoicePDF>.loading
    @State private var tries = 0
    @State private var note = ""
    @State private var kept = false
    @State private var working = false
    @State private var exporting = false
    @State private var deleting = false
    @State private var newer: NewerRevision?
    @State private var picksDesign = false
    @State private var asksNumber = false
    @State private var sending: OutgoingInvoice?
    @State private var printer = InvoicePrinter()

    var body: some View {
        VStack(spacing: 0) {
            page.frame(maxWidth: .infinity, maxHeight: .infinity)
                // On an iPad the print panel points here, just under the menu it is chosen from.
                .overlay(alignment: .topTrailing) { PrintAnchor(printer: printer).frame(width: 1, height: 1).padding(.trailing, 32).accessibilityHidden(true) }
            bar
        }
        .background(Look.canvas)
        .innerPage("Review", backTo: String(localized: "Edit"))
        .toolbar { ToolbarItem(placement: .primaryAction) { more } }
        .task(id: Version(permit: ObjectIdentifier(draft.exportPermit), ready: draft.knowsBusiness, tries: tries)) { await prepare() }
        .onAppear { account.shareNotice = "" }
        .fileExporter(isPresented: $exporting, document: file, contentType: .pdf, defaultFilename: draft.documentFile, onCompletion: exported)
        .confirmationDialog("Delete this invoice?", isPresented: $deleting, titleVisibility: .visible) {
            Button("Delete invoice", role: .destructive) { act(delete) }
            Button("Keep invoice", role: .cancel) {}
        } message: {
            Text("This deletes the invoice and its earlier versions, and cancels its schedules. Copies you made stay.")
        }
        .sheet(item: $sending) { SendSheet(invoice: $0).modifier(AppLockPrivacyCover()) }
        .navigationDestination(isPresented: $picksDesign) { DesignPicker() }
        .navigationDestination(isPresented: $asksNumber) { NumberPage() }
        .navigationDestination(item: $newer) { NewerRevisionPage(revision: $0) }
        .sensoryFeedback(.success, trigger: kept) { _, now in now }
    }

    private var file: InvoicePDF? { if case .ready(let file) = paper { file } else { nil } }

    // MARK: The page

    @ViewBuilder private var page: some View {
        if draft.exceedsSavedPriceLimit {
            EmptyState("No PDF for this amount", text: "The highest price for one item is 999,999,999. Change the price to go on.")
        } else {
            switch paper {
            case .loading, .empty: WaitingPaper()
            case .failed(let message): ScrollView { ErrorState(message: message) { tries += 1 } }
            case .ready(let file):
                InvoicePages(pdf: file.bytes)
                    .accessibilityLabel("Invoice preview")
                    .transition(.opacity)
            }
        }
    }

    /// The page follows the invoice. A renewed sign-in keeps it.
    private struct Version: Hashable {
        let permit: ObjectIdentifier
        let ready: Bool
        let tries: Int
    }

    private func prepare() async {
        guard !draft.exceedsSavedPriceLimit else { return }
        guard draft.knowsBusiness else {
            await draft.loadProfile()
            if !draft.knowsBusiness, !Task.isCancelled { paper = .failed(String(localized: "Your business details couldn’t load. Check your connection and try again.")) }
            return
        }
        let permit = draft.exportPermit
        if file?.permit !== permit { paper = .loading }
        do {
            let data = try await account.service.draftPDF(draft.content, grant: draft.grant)
            guard !Task.isCancelled, permit.isValid else { return }
            paper = .ready(InvoicePDF(data, permit: permit))
        } catch {
            guard !Task.isCancelled, permit.isValid else { return }
            paper = .failed(APIError.pdfWords(error))
        }
    }

    // MARK: The bar

    private var bar: some View {
        VStack(spacing: 10) {
            StillMissing(missing: draft.missing, fix: fix)
            words
            if draft.cloud == .conflict {
                Button("See the latest version") { act(compare) }.buttonStyle(.vayadPrimary)
            } else if account.premium {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: Look.gap) {
                        if draft.savesInAccount { saveButton().fixedSize() }
                        sendButton
                    }
                    VStack(spacing: 8) {
                        sendButton
                        if draft.savesInAccount { saveButton(wide: true) }
                    }
                }
            } else {
                Button { act(download) } label: { Label("Download PDF", icon: .download).frame(maxWidth: .infinity) }
                    .buttonStyle(.vayadPrimary).disabled(file == nil || !draft.canGoOut)
                NavigationLink("Compare plans") { PlanView() }.vayadFont(.footnote, .semibold).frame(minHeight: Look.control)
            }
        }
        .padding(.horizontal, 16).padding(.top, 12).padding(.bottom, 10)
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity)
        .background(Look.surface)
        .disabled(working)
        // The page above it needs the room at the largest sizes.
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
    }

    private var words: some View {
        Text(verbatim: said)
            .vayadFont(.footnote).foregroundStyle(isProblem ? Look.late : Look.muted)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .accessibilityAddTraits(.updatesFrequently)
    }

    private var isProblem: Bool {
        if case .failed = draft.cloud { return true }
        return draft.cloud == .conflict || !account.shareNotice.isEmpty
    }

    private var said: String {
        if !account.shareNotice.isEmpty { return account.shareNotice }
        switch draft.cloud {
        case .saving: return String(localized: "Saving…")
        case .conflict: return String(localized: "There is a newer version of this invoice. Your changes are still on this device.")
        case .failed(let message): return message
        case .idle, .saved: break
        }
        if !note.isEmpty { return note }
        guard account.premium else { return String(localized: "Your invoice stays on this device. Download the PDF to keep a copy.") }
        guard draft.savesInAccount else {
            // Said only when the service answered, so nothing flashes by while it is asked.
            return draft.capabilities == nil ? "" : String(localized: "Vayad can’t save invoices to your account right now. Yours stays on this device.")
        }
        let client = draft.clientName.trimmed
        if !kept, !client.isEmpty, !draft.isDesignUnread { return String(localized: "Saving also makes this design the default for \(client).") }
        return String(localized: "This is the page your client gets.")
    }

    private func saveButton(wide: Bool = false) -> some View {
        Button { act(save) } label: { Label(kept ? "Saved" : "Save", icon: kept ? .check : .cloudUpload).frame(maxWidth: wide ? .infinity : nil) }
            .buttonStyle(.vayadQuiet).disabled(kept || !draft.canSave)
    }

    private var sendButton: some View {
        Button { act(send) } label: { Label("Send", icon: .paperPlane).frame(maxWidth: .infinity) }
            .buttonStyle(.vayadPrimary).disabled(file == nil || !draft.canGoOut)
    }

    private var more: some View {
        Menu {
            if account.premium, draft.canGoOut {
                // Apple's share sheet also saves to Files. On a Mac it doesn't, so there the window that saves opens.
                #if os(iOS)
                if let file {
                    ShareLink(item: InvoiceShare(pdf: file.bytes, name: draft.documentFile, permit: file.permit, confirm: letGo(file.permit)),
                              preview: SharePreview(draft.documentName)) { Label("Save or share the PDF", systemSized: .download) }
                }
                #else
                Button { act(download) } label: { Label("Save the PDF", systemSized: .download) }.disabled(file == nil)
                #endif
                Button { act(sendToPrinter) } label: { Label("Print", systemSized: .print) }.disabled(file == nil)
            }
            Button { dismiss() } label: { Label("Edit", systemSized: .pencil) }
            // The copy takes the place of this invoice, so this one has to be in the account first.
            if draft.canSave { Button { act(duplicate) } label: { Label("Duplicate", systemSized: .copy) } }
            Button { picksDesign = true } label: { Label("Change design", systemSized: .palette) }
            if account.premium, draft.canGoOut, let text = draft.invoiceText {
                ShareLink(item: EstimateShare(text: text, permit: draft.exportPermit, confirm: letGo(draft.exportPermit)),
                          preview: SharePreview(draft.documentName)) { Label("Send as text", systemSized: .share) }
            }
            if draft.saved != nil, draft.capabilities?.draftPrivacy == true {
                Button(role: .destructive) { deleting = true } label: { Label("Delete invoice", systemSized: .trash) }
            }
        } label: { VayadIcon(.more, size: 22).frame(minWidth: 30, minHeight: 30) }
        .accessibilityLabel("More")
    }

    /// The checks before the invoice leaves through Apple's share sheet.
    private func letGo(_ permit: DraftExportPermit) -> @Sendable () async throws -> Void {
        { [account, draft] in try await account.letGo(of: draft, permit) }
    }

    // MARK: Doing it

    private func act(_ work: @escaping () async -> Void) {
        guard !working else { return }
        working = true
        note = ""
        account.shareNotice = ""
        Task {
            await work()
            working = false
        }
    }

    private func save() async {
        guard await draft.save() else {
            asksNumber = draft.isNumberUsed
            return
        }
        note = [String(localized: "Invoice saved."), await draft.keepLookForClient()].compactMap { $0 }.joined(separator: " ")
        kept = true
    }

    private func duplicate() async {
        if await draft.duplicateSaved() { dismiss() } else { asksNumber = draft.isNumberUsed }
    }

    /// The PDF of the invoice as it is kept now, or nil when it can't go out yet.
    private func finished() async -> InvoicePDF? {
        guard await draft.keepFirst() else {
            asksNumber = draft.isNumberUsed
            return nil
        }
        if file?.permit !== draft.exportPermit { await prepare() }
        return file?.permit === draft.exportPermit ? file : nil
    }

    private func download() async { if await finished() != nil { exporting = true } }

    private func sendToPrinter() async {
        guard let file = await finished() else { return }
        do {
            let pdf = try await file.permit.release(file.bytes) { [account] in try await account.confirmShare() }
            if !printer.print(pdf, name: draft.documentName) { note = String(localized: "This device can’t print right now. Save the PDF instead.") }
        } catch {}
    }

    /// The plan is checked and the account keeps the invoice, so the message carries its final number.
    private func send() async {
        do { try await account.confirmShare() } catch { return }
        guard let file = await finished() else { return }
        if let message = draft.message {
            sending = OutgoingInvoice(file: file, desk: SendDesk(message, to: party))
        } else if case .failed(let words) = draft.totals {
            note = words
        } else {
            note = String(localized: "The total is still on its way. Try again in a moment.")
        }
    }

    /// The client by the name on the invoice, with the details printed under it.
    private var party: DraftContent.Party {
        var party = draft.printed.customer
        party.name = draft.clientName
        return party
    }

    private func delete() async {
        do {
            try await draft.deleteSaved()
            dismiss()
        } catch { note = APIError.draftWords(error) }
    }

    private func compare() async {
        do { newer = try await NewerRevision(draft: draft.latest()) } catch { note = APIError.draftWords(error) }
    }

    private func exported(_ result: Result<URL, any Error>) {
        switch result {
        case .success: note = String(localized: "PDF saved.")
        case .failure(let problem):
            if (problem as? CocoaError)?.code != .userCancelled { note = String(localized: "The PDF couldn’t be saved. Try another folder.") }
        }
    }
}

/// What a client would miss, each with the way to the place that holds it.
private struct StillMissing: View {
    let missing: [MissingPart]
    let fix: (MissingPart) -> Void

    var body: some View {
        if !missing.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                Text("Still missing").vayadFont(.footnote, .semibold).foregroundStyle(Look.muted).accessibilityAddTraits(.isHeader)
                ForEach(missing, id: \.self) { part in
                    Button { fix(part) } label: { row(part) }.buttonStyle(.plain)
                }
            }
        }
    }

    private func row(_ part: MissingPart) -> some View {
        switch part {
        case .client: VayadRow("Choose a client", detail: "The page doesn’t say who it is for", icon: .person, opens: true)
        case .item: VayadRow("Add an item", detail: "What you provided and its price", icon: .invoice, opens: true)
        case .price: VayadRow("Add a price", detail: "Every item costs nothing", icon: .receipt, opens: true)
        }
    }
}

/// An empty sheet of paper while the service draws the page.
private struct WaitingPaper: View {
    var body: some View {
        RoundedRectangle(cornerRadius: 6, style: .continuous).fill(Look.surface)
            .aspectRatio(210 / 297, contentMode: .fit)
            .overlay {
                VStack(spacing: 12) {
                    ProgressView()
                    Text("Preparing your invoice…").vayadFont(.subheadline).foregroundStyle(Look.muted)
                }
            }
            .padding(16)
            .accessibilityElement(children: .combine)
    }
}

struct NewerRevision: Hashable {
    let draft: OpenedDraft
}

/// A newer version from another device. Nothing typed here is lost before the person has chosen.
private struct NewerRevisionPage: View {
    let revision: NewerRevision
    @Environment(DraftStore.self) private var draft
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var paper = LoadState<Data>.loading
    @State private var tries = 0

    var body: some View {
        VStack(spacing: 0) {
            Group {
                switch paper {
                case .loading, .empty: WaitingPaper()
                case .failed(let message): ScrollView { ErrorState(message: message) { tries += 1 } }
                case .ready(let pdf): InvoicePages(pdf: pdf).accessibilityLabel("Latest version")
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            VStack(spacing: 10) {
                Text("Restore your edits to check them before you save. The latest version replaces them for good.")
                    .vayadFont(.footnote).foregroundStyle(Look.muted).multilineTextAlignment(.center)
                Button { draft.keepMine(over: revision.draft); dismiss() } label: { Text("Restore my edits").frame(maxWidth: .infinity) }
                    .buttonStyle(.vayadPrimary)
                Button { draft.useLatest(revision.draft); dismiss() } label: { Text("Use the latest version").frame(maxWidth: .infinity) }
                    .buttonStyle(.vayadQuiet)
            }
            .padding(16)
            .frame(maxWidth: 560).frame(maxWidth: .infinity)
            .background(Look.surface)
            .dynamicTypeSize(...DynamicTypeSize.accessibility2)
        }
        .background(Look.canvas)
        .innerPage("Latest version", backTo: String(localized: "Review"))
        .task(id: tries) {
            do {
                let pdf = try await account.service.draftPDF(revision.draft.content, grant: draft.grant)
                if !Task.isCancelled { paper = .ready(pdf) }
            } catch { if !Task.isCancelled { paper = .failed(APIError.pdfWords(error)) } }
        }
    }
}
