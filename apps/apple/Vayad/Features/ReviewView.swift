import SwiftUI

/// The invoice as the client gets it, and everything that can be done with it. The service draws the page.
struct ReviewView: View {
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
    @State private var start: DraftStart?
    @State private var newer: NewerRevision?
    @State private var picksDesign = false
    @State private var printer = InvoicePrinter()

    var body: some View {
        VStack(spacing: 0) {
            page.frame(maxWidth: .infinity, maxHeight: .infinity)
            bar
        }
        .background(Look.canvas)
        .innerPage("Review", backTo: String(localized: "Edit"))
        .toolbar { ToolbarItem(placement: .primaryAction) { more } }
        .task(id: Version(permit: ObjectIdentifier(draft.exportPermit), ready: draft.knowsBusiness, tries: tries)) { await prepare() }
        .onAppear { account.shareNotice = "" }
        .fileExporter(isPresented: $exporting, document: file, contentType: .pdf, defaultFilename: draft.documentName, onCompletion: exported)
        .confirmationDialog("Delete this draft?", isPresented: $deleting, titleVisibility: .visible) {
            Button("Delete draft", role: .destructive) { act(delete) }
            Button("Keep current draft", role: .cancel) {}
        } message: {
            Text("Delete this draft and its earlier revisions? This also cancels their schedules. Separate copies stay available.")
        }
        .startsDraft($start) { dismiss() }
        .navigationDestination(isPresented: $picksDesign) { DesignPicker() }
        .navigationDestination(item: $newer) { NewerRevisionPage(revision: $0) }
        .sensoryFeedback(.success, trigger: kept) { _, now in now }
    }

    private var file: InvoicePDF? { if case .ready(let file) = paper { file } else { nil } }

    // MARK: The page

    @ViewBuilder private var page: some View {
        if draft.exceedsSavedPriceLimit {
            EmptyState("No PDF for this amount", text: "Cloud saves and draft PDFs require unit prices below 10,000,000. Your estimate still shows the full amount.")
        } else {
            switch paper {
            case .loading, .empty: WaitingPaper()
            case .failed(let message): ScrollView { ErrorState(message: message) { tries += 1 } }
            case .ready(let file):
                InvoicePages(pdf: file.bytes)
                    .accessibilityLabel("Estimate preview")
                    .transition(.opacity)
            }
        }
    }

    /// The page follows the draft. A renewed sign-in keeps it.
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
            words
            if draft.cloud == .conflict {
                Button("Review latest revision") { act(compare) }.buttonStyle(.vayadPrimary)
            } else if account.premium {
                Beside {
                    HStack(spacing: 8) {
                        if draft.savesInAccount { saveButton }
                        printButton
                    }
                    .fixedSize()
                } trailing: { SendButton(file: file).frame(maxWidth: .infinity) }
            } else {
                Button { exporting = true } label: { Label("Download PDF", icon: .download).frame(maxWidth: .infinity) }
                    .buttonStyle(.vayadPrimary).disabled(file == nil)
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
        case .conflict: return String(localized: "Another revision is available. Your current edits are still on this device.")
        case .failed(let message): return message
        case .idle, .saved: break
        }
        if !note.isEmpty { return note }
        guard account.premium else { return String(localized: "Draft only. With Premium you can also send and print it from here.") }
        let client = draft.clientName.trimmed
        return draft.savesInAccount && !kept && !client.isEmpty ? String(localized: "Saving also makes this design the default for \(client).")
            : String(localized: "Draft estimate. Numbered invoice issuance is unavailable.")
    }

    private var saveButton: some View {
        Button { act(save) } label: { Label(kept ? "Saved" : "Save", icon: kept ? .check : .cloudUpload) }
            .buttonStyle(.vayadQuiet).disabled(kept || !draft.canSave)
    }

    private var printButton: some View {
        Button { act(sendToPrinter) } label: { Label("Print", icon: .print) }
            .buttonStyle(.vayadQuiet).disabled(file == nil)
            .background { PrintAnchor(printer: printer) }
    }

    private var more: some View {
        Menu {
            Button { dismiss() } label: { Label("Edit", systemSized: .pencil) }
            Button { start = .copyOpen } label: { Label("Duplicate", systemSized: .copy) }
            Button { picksDesign = true } label: { Label("Change design", systemSized: .palette) }
            if account.premium {
                Button { exporting = true } label: { Label("Download PDF", systemSized: .download) }.disabled(file == nil)
                if let text = draft.estimateText {
                    ShareLink(item: EstimateShare(text: text, permit: draft.exportPermit, confirm: { [account] in try await account.confirmShare() }),
                              preview: SharePreview(draft.documentName)) { Label("Send as text", systemSized: .share) }
                }
            }
            if draft.saved != nil, draft.capabilities?.draftPrivacy == true {
                Button(role: .destructive) { deleting = true } label: { Label("Delete draft", systemSized: .trash) }
            }
        } label: { VayadIcon(.more, size: 22).frame(minWidth: 30, minHeight: 30) }
        .accessibilityLabel("More")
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
        guard await draft.save() else { return }
        note = [String(localized: "Draft saved to your workspace."), await draft.keepLookForClient()].compactMap { $0 }.joined(separator: " ")
        kept = true
    }

    private func sendToPrinter() async {
        guard let file else { return }
        do {
            let pdf = try await file.permit.release(file.bytes) { [account] in try await account.confirmShare() }
            if !printer.print(pdf, name: draft.documentName) { note = String(localized: "This device can’t print right now. Download the PDF instead.") }
        } catch {}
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

/// The one place where an invoice leaves the app, for now through Apple's share sheet with the PDF.
/// The choices of "send with" take the place of this button.
struct SendButton: View {
    let file: InvoicePDF?
    @Environment(DraftStore.self) private var draft
    @Environment(NativeAccount.self) private var account

    var body: some View {
        if let file {
            ShareLink(item: InvoiceShare(pdf: file.bytes, name: draft.documentName, permit: file.permit,
                                         confirm: { [account] in try await account.confirmShare() }),
                      subject: Text(verbatim: draft.documentName), preview: SharePreview(draft.documentName)) { label }
                .buttonStyle(.vayadPrimary)
        } else {
            Button {} label: { label }.buttonStyle(.vayadPrimary).disabled(true)
        }
    }

    private var label: some View { Label("Send", icon: .paperPlane).frame(maxWidth: .infinity) }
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

/// A newer revision from another device. Nothing typed here is lost before the person has chosen.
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
                case .ready(let pdf): InvoicePages(pdf: pdf).accessibilityLabel("Latest workspace revision")
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            VStack(spacing: 10) {
                Text("Restore your edits to review them before saving a new revision. Replacing them discards your local changes.")
                    .vayadFont(.footnote).foregroundStyle(Look.muted).multilineTextAlignment(.center)
                Button { draft.keepMine(over: revision.draft); dismiss() } label: { Text("Restore my edits").frame(maxWidth: .infinity) }
                    .buttonStyle(.vayadPrimary)
                Button { draft.useLatest(revision.draft); dismiss() } label: { Text("Replace with latest revision").frame(maxWidth: .infinity) }
                    .buttonStyle(.vayadQuiet)
            }
            .padding(16)
            .background(Look.surface)
        }
        .background(Look.canvas)
        .innerPage("Latest revision", backTo: String(localized: "Review"))
        .task(id: tries) {
            do {
                let pdf = try await account.service.draftPDF(revision.draft.content, grant: draft.grant)
                if !Task.isCancelled { paper = .ready(pdf) }
            } catch { if !Task.isCancelled { paper = .failed(APIError.pdfWords(error)) } }
        }
    }
}
