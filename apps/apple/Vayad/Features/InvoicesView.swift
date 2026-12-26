import SwiftUI

/// The invoice being written and, with Premium, every invoice saved in the account with what is due, late and paid.
struct InvoicesView: View {
    /// The choice that an amount on Home asked for.
    @Binding var wanted: InvoiceChoice?
    /// Shows the editor with the invoice that is open now.
    let onEditor: () -> Void
    let onDesigns: () -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @State private var book = InvoiceBook()
    @State private var start: DraftStart?
    @State private var asked: InvoiceAction?
    @State private var comparing = false

    init(wanted: Binding<InvoiceChoice?> = .constant(nil), onEditor: @escaping () -> Void, onDesigns: @escaping () -> Void) {
        _wanted = wanted
        self.onEditor = onEditor
        self.onDesigns = onDesigns
    }

    var body: some View {
        List {
            if !(account.premium && book.isEmpty) {
                Section { newInvoice }
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                    .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
            }
            if account.premium { saved } else { DeviceInvoice(open: onEditor, compare: { comparing = true }, designs: onDesigns) }
        }
        #if os(iOS)
        .listStyle(.insetGrouped)
        #endif
        .scrollContentBackground(.hidden)
        .readingWidth(720)
        .background(Look.canvas)
        .navigationTitle("Invoices")
        .safeAreaInset(edge: .bottom) { if account.premium { UndoMove(book: book) } }
        .invoiceActions($asked, book: book)
        .startsDraft($start, onOpen: onEditor)
        .navigationDestination(isPresented: $comparing) { PlanView() }
        .onChange(of: wanted, initial: true) {
            guard let wanted else { return }
            book.open(wanted)
            self.wanted = nil
        }
        .task(id: account.premium) {
            draft.wake()
            await draft.follow(premium: account.premium, service: account.service)
            await reload()
        }
        .onChange(of: book.choice) { Task { await reload() } }
        .task(id: book.find) { await search() }
        // The open invoice may have been saved meanwhile.
        .onChange(of: draft.saved?.id) { Task { await reload() } }
        .refreshable { await reload() }
    }

    @ViewBuilder private var saved: some View {
        if !draft.isBlank {
            Section { ContinueDraft(open: onEditor) }.listRowBackground(Look.surface)
        }
        if keepsWhole {
            InvoiceSection(book: book, start: $start) { asked = $0 }
        } else {
            StateView(state: book.state, loadingLabel: "Loading your invoices", retry: reload) { _ in
                if book.older.isEmpty { Text("Nothing is saved in your account yet.").foregroundStyle(Look.muted) }
                else { OlderRecords(records: book.older, start: $start) }
            }
        }
    }

    /// Whole invoices need the complete storage. Without it only what the older records hold can be shown.
    private var keepsWhole: Bool { draft.capabilities?.completeDrafts != false }

    private var newInvoice: some View {
        Button { start = .blank } label: { Label("New invoice", icon: .add) }
            .buttonStyle(.vayadPrimary).frame(maxWidth: .infinity, alignment: .trailing)
    }

    private func reload() async {
        guard account.premium, let grant = account.grant else { return }
        guard keepsWhole else { return await book.loadOlder(every: true, account.service, grant) }
        await book.load(account.service, grant)
        if book.choice == .all { await book.loadOlder(every: false, account.service, grant) }
    }

    /// Waits for a pause in typing. The first list is read by the page itself.
    private func search() async {
        do { try await Task.sleep(for: .milliseconds(250)) } catch { return }
        guard book.lastFind != book.find, account.premium, keepsWhole, let grant = account.grant else { return }
        await book.load(account.service, grant)
    }
}

/// The Free plan's one invoice. It lives on this device and looks like any other invoice in a list.
private struct DeviceInvoice: View {
    let open: () -> Void
    let compare: () -> Void
    let designs: () -> Void
    @Environment(DraftStore.self) private var draft

    var body: some View {
        Section {
            if draft.isBlank {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Your first invoice").vayadFont(.title3).accessibilityAddTraits(.isHeader)
                    Text("Add a client and your items, check the total and download a PDF.")
                        .vayadFont(.subheadline).foregroundStyle(Look.inkSoft)
                }
                .padding(.vertical, 6)
            } else {
                Button(action: open) { InvoiceRow(line: draft.line) }.buttonStyle(.plain)
            }
        } footer: {
            Text("Your invoice and contacts stay on this device until you log out. Download a PDF to keep a copy.")
                .vayadFont(.footnote).foregroundStyle(Look.muted)
        }
        .listRowBackground(Look.surface)
        Section {
            VStack(alignment: .leading, spacing: 6) {
                Text("Keep every invoice").vayadFont(.title3).accessibilityAddTraits(.isHeader)
                Text("With Premium your invoices are saved to your account, and you see what is due, late and paid.")
                    .vayadFont(.subheadline).foregroundStyle(Look.inkSoft)
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: Look.gap) { choices }
                    VStack(alignment: .leading, spacing: Look.gap) { choices }
                }
                .padding(.top, 4)
            }
            .padding(.vertical, 6)
        }
        .listRowBackground(Look.surface)
    }

    /// Two buttons, because a link would take the whole row.
    @ViewBuilder private var choices: some View {
        Button("Compare plans", action: compare).buttonStyle(.vayadQuiet)
        Button("See designs", action: designs).buttonStyle(.vayadQuiet)
    }
}

/// The way back into the invoice in the editor. It has the same name everywhere.
struct ContinueDraft: View {
    let open: () -> Void
    @Environment(DraftStore.self) private var draft

    var body: some View {
        Button(action: open) {
            VayadRow(Text("Continue your invoice"), detail: detail, icon: .draftFolder, tone: .accent, opens: true)
        }
        .buttonStyle(.plain)
    }

    private var detail: Text {
        let client = draft.clientName.isEmpty ? String(localized: "No client yet") : draft.clientName
        let count = draft.lines.count
        return count == 1 ? Text("\(client) · 1 item · \(draft.currency)") : Text("\(client) · \(count) items · \(draft.currency)")
    }
}

/// Says that an invoice moved, and moves it back.
private struct UndoMove: View {
    let book: InvoiceBook
    @Environment(NativeAccount.self) private var account
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Group {
            if let moved = book.moved {
                NoteBar(text: moved.toArchive ? String(localized: "Invoice archived. Its schedules stay unchanged.") : String(localized: "Invoice restored."),
                        icon: moved.toArchive ? .archive : .unarchive, undo: undo) { book.forgetMove() }
                    .id(moved)
                    .padding(.horizontal, 16).padding(.bottom, 8)
                    .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(reduceMotion ? nil : .snappy(duration: 0.25), value: book.moved)
    }

    private func undo() {
        guard let grant = account.grant else { return }
        Task { await book.undo(account.service, grant) }
    }
}
