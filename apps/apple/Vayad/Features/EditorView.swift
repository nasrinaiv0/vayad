import SwiftUI

/// The invoice being written, in the order people think of it: who, what, when, how to pay and what else to say.
/// Every total comes from the service.
struct EditorView: View {
    enum Page: Hashable { case client, line(UUID, fresh: Bool), sheet, number, title, dates, design, pay, notes, sender, reminders, repeats, review }

    @Environment(DraftStore.self) private var draft
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var page: Page?
    @State private var desk = MessageDesk()
    @State private var running: MessagePlan?
    @State private var notice: WorkNotice?
    @State private var removed: RemovedLine?
    /// Said once after a client's own design came along.
    @State private var designedFor: String?
    @State private var asksName = false
    @State private var name = ""

    var body: some View {
        List {
            Section { DraftStatus() }
                .listRowBackground(Color.clear).listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
            if draft.form.pricesOnly {
                Section {
                    Text("This older invoice has only its currency, quantities and prices. Fill in what is missing, then save it.")
                        .vayadFont(.subheadline).foregroundStyle(Look.inkSoft)
                }
                .listRowBackground(Look.surface)
            }
            Section { billTo }.listRowBackground(Look.surface)
            EditorItems(open: { page = .line($0, fresh: false) }, add: add, importSheet: { page = .sheet }, remove: remove)
            Section { TotalParts() }.listRowBackground(Look.surface)
            EditorOptions { page = $0 }
            InvoiceSchedule(desk: desk, open: { page = $0 }) { running = $0 }
        }
        .scrollContentBackground(.hidden)
        .readingWidth()
        .background(Look.canvas)
        .safeAreaInset(edge: .bottom) { bottom.clearOfFold() }
        .navigationTitle(draft.saved == nil ? "New invoice" : "Saved invoice")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .sheetClose { dismiss() }
        .navigationDestination(item: $page, destination: destination)
        .sheet(item: $running) { MessagePlanSheet(id: $0.id, desk: desk) { notice = $0 }.modifier(AppLockPrivacyCover()) }
        .workNotice($notice)
        .task(id: draft.saved?.id) {
            if draft.saved != nil, draft.premium, let grant = account.grant { await desk.load(account.service, grant) }
        }
        .alert("Who is this invoice from?", isPresented: $asksName) {
            TextField("Business name or your name", text: $name)
            Button("Continue") { continueWithName() }
            Button("Add a logo instead") { page = .sender }
            Button("Cancel", role: .cancel) {}
        } message: { Text("Your name tops the invoice when there is no logo.") }
        .keepsDraft()
    }

    @ViewBuilder private func destination(_ page: Page) -> some View {
        switch page {
        case .client: EditorClientPage(choose: choose)
        case .line(let id, let fresh): LineEditor(id, fresh: fresh, remove: remove)
        case .sheet: ImportItems(done: imported)
        case .number: NumberPage()
        case .title: TitlePage()
        case .dates: DatesPage()
        case .design: DesignPicker()
        case .pay: PayPage()
        case .notes: NotesPage()
        case .sender: SenderPage()
        case .reminders: if let saved = draft.saved { InvoiceReminders(invoice: saved.id, desk: desk) { self.page = nil } }
        case .repeats: RecurringView(source: draft.saved?.id)
        case .review: ReviewView(fix: fix)
        }
    }

    private var billTo: some View {
        Button { page = .client } label: {
            VayadRow(draft.clientName.isEmpty ? Text("Choose a client") : Text(verbatim: draft.clientName), detail: contact, icon: .person, opens: true)
        }
        .buttonStyle(.plain)
        .accessibilityHint("Bill to")
    }

    private var contact: Text? {
        let email = draft.fields.customer.email
        if !email.isEmpty { return Text(verbatim: email) }
        return draft.clientName.isEmpty ? Text("Pick one from your list or type a new name") : nil
    }

    // MARK: The bar

    private var bottom: some View {
        VStack(spacing: 8) {
            if let removed {
                NoteBar(text: removed.words, icon: .trash, undo: { draft.restore(removed.line, at: removed.index); self.removed = nil },
                        done: { self.removed = nil }).id(removed.line.id)
            } else if let designedFor {
                NoteBar(text: String(localized: "This invoice uses the design you saved for \(designedFor)."), icon: .palette) { self.designedFor = nil }
            }
            TotalBar { if draft.hasMark { page = .review } else { asksName = true } }
        }
        .padding(.horizontal, 16).padding(.bottom, 8)
    }

    // MARK: Changes

    /// Leaves the review for the page that holds what it found missing.
    private func fix(_ part: MissingPart) {
        page = part == .client ? .client : draft.lines.first.map { .line($0.id, fresh: false) }
    }

    private func choose(_ client: Contact) {
        Task { if await draft.choose(client) { designedFor = client.name } }
    }

    private func add() {
        guard let id = draft.addLine() else { return }
        page = .line(id, fresh: true)
    }

    private func imported(_ count: Int) {
        page = nil
        notice = WorkNotice(count == 1 ? "Added 1 line item" : "Added \(count) line items")
    }

    private func remove(_ id: UUID) { removed = draft.removeLine(id).map { RemovedLine(line: $0.line, index: $0.index) } }

    private func continueWithName() {
        guard !name.trimmed.isEmpty else { return }
        draft.nameSender(name.trimmed.fitted(to: 80))
        page = .review
    }
}

private struct RemovedLine {
    let line: DraftLine
    let index: Int
    var words: String { line.description.isEmpty ? String(localized: "Item removed.") : String(localized: "Removed “\(line.description)”.") }
}

/// What the invoice is for: each item with its amount, one button to add another and one to import a sheet.
private struct EditorItems: View {
    let open: (UUID) -> Void
    let add: () -> Void
    let importSheet: () -> Void
    let remove: (UUID) -> Void
    @Environment(DraftStore.self) private var draft

    var body: some View {
        Section {
            ForEach(Array(draft.lines.enumerated()), id: \.element.id) { index, line in
                Button { open(line.id) } label: { row(line, index) }
                    .buttonStyle(.plain)
                    .swipeActions {
                        if draft.lines.count > 1 {
                            Button(role: .destructive) { remove(line.id) } label: { Label("Remove", systemSized: .trash) }
                        }
                    }
            }
            Button(action: add) {
                centred("Add line item", .add)
            }
            .disabled(draft.lines.count >= DraftForm.mostLines)
            Button(action: importSheet) {
                centred("Import", .spreadsheet)
            }
            .accessibilityLabel("Import line items from a spreadsheet")
            .disabled(draft.room == 0)
        } header: { Text("Items").vayadFont(.headline).foregroundStyle(Look.ink).textCase(nil) }
        .listRowBackground(Look.surface)
    }

    /// A label in a list keeps a column for its icon, and the line below starts at its words. In the middle of a row both look wrong.
    private func centred(_ words: LocalizedStringKey, _ icon: VayadIcon.Name) -> some View {
        HStack(spacing: 8) { VayadIcon(icon, size: 20); Text(words) }
            .vayadFont(.callout, .semibold).foregroundStyle(Look.link)
            .frame(maxWidth: .infinity, minHeight: Look.control)
            .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
    }

    private var untouched: Bool { draft.lines.count == 1 && draft.lines[0].isBlank }

    private func row(_ line: DraftLine, _ index: Int) -> some View {
        VayadRow(title(line, index), detail: untouched ? Text("Add what you provided and its price") : Text(verbatim: line.detail(currency: draft.currency)),
                 icon: .invoice, opens: true) {
            Text(verbatim: amount(index)).monospacedDigit().foregroundStyle(Look.ink)
        }
    }

    private func title(_ line: DraftLine, _ index: Int) -> Text {
        if !line.description.isEmpty { return Text(verbatim: line.description) }
        return untouched ? Text("Your first item") : Text("Item \(index + 1)")
    }

    private func amount(_ index: Int) -> String {
        guard let totals = draft.amounts, totals.lines.indices.contains(index) else { return "—" }
        return Money.format(string: totals.lines[index].total, currency: totals.currency)
    }
}

/// How the total is made up. The total itself stands in the bar, so it is never out of sight.
private struct TotalParts: View {
    @Environment(DraftStore.self) private var draft

    var body: some View {
        let included = draft.lines.contains(where: \.taxIncluded)
        amount("Subtotal", draft.amounts?.subtotal)
        if let discount = draft.amounts?.discountTotal, discount != Money.zero(currency: draft.currency) { amount("Discount", discount, less: true) }
        if included { amount("Subtotal before tax", draft.amounts?.taxableTotal) }
        amount(included ? "Tax (included where marked)" : "Tax", draft.amounts?.taxTotal)
    }

    private func amount(_ title: LocalizedStringKey, _ value: String?, less: Bool = false) -> some View {
        LabeledContent(title) {
            Text(verbatim: value.map { (less ? "−" : "") + Money.format(string: $0, currency: draft.currency) } ?? "—")
                .vayadFont(.body, .medium).foregroundStyle(Look.ink).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
        }
    }
}

/// Everything that is already filled in or may stay empty: closed rows that show what they hold.
private struct EditorOptions: View {
    let open: (EditorView.Page) -> Void
    @Environment(DraftStore.self) private var draft
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        Section {
            row("Invoice number", number, .number, .number)
            row("Title", Text(verbatim: draft.fields.title ?? InvoiceWords.title), .type, .title)
            row("Dates and currency", when, .calendar, .dates)
            row("Design", design, .palette, .design)
            row("How to pay", pay, .card, .pay)
            row("Notes and terms", said, .terms, .notes)
            row("Sender and references", from, .person, .sender)
        }
        .listRowBackground(Look.surface)
    }

    private func row(_ title: LocalizedStringKey, _ detail: Text, _ icon: VayadIcon.Name, _ page: EditorView.Page) -> some View {
        Button { open(page) } label: { VayadRow(Text(title), detail: detail, icon: icon, opens: true).lineLimit(typeSize.isAccessibilitySize ? 6 : 2) }.buttonStyle(.plain)
    }

    private func firstLine(_ text: String) -> String { text.trimmed.split(separator: "\n").first.map(String.init) ?? "" }

    private var number: Text {
        if draft.isNumberUsed { return Text("\(draft.usedNumber) is already used").foregroundStyle(Look.late) }
        let shown = draft.printed.number.trimmed
        if !shown.isEmpty { return Text(verbatim: shown) }
        return draft.isNew ? Text("Added when you save") : Text("No number")
    }

    private var when: Text {
        let form = draft.form, terms = form.terms ?? DraftForm.terms(form.days)
        return form.days == 0 ? Text(verbatim: "\(terms) · \(form.currency)") : Text("Due \(Dates.short(form.due)) · \(terms) · \(form.currency)")
    }

    private var design: Text {
        let look = draft.printed.look
        if let id = look.catalog_template?.id, id != DraftContent.standard { return Text("An earlier design") }
        return look.design.map { Text(verbatim: $0.name) } ?? Text("Standard")
    }

    private var pay: Text {
        let fields = draft.printed
        let ways = (fields.methods.map(\.name) + [firstLine(fields.extraWords)]).filter { !$0.isEmpty }.joined(separator: ", ")
        return ways.isEmpty ? Text("Add your payment details") : Text(verbatim: ways)
    }

    private var said: Text {
        let words = [firstLine(draft.notes), firstLine(draft.fields.policies)].first { !$0.isEmpty }
        return words.map { Text(verbatim: $0) } ?? Text("Add a note, terms or policies")
    }

    private var from: Text {
        let fields = draft.fields
        let words = [fields.sender.name, fields.reference].filter { !$0.isEmpty }.joined(separator: " · ")
        return words.isEmpty ? Text("Add your business or your name") : Text(verbatim: words)
    }
}

/// The total and the one next step, always in reach. A problem with the total is said here too.
private struct TotalBar: View {
    let review: () -> Void
    @Environment(DraftStore.self) private var draft

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if case .failed(let message) = draft.totals {
                Beside {
                    Text(verbatim: message).vayadFont(.footnote).foregroundStyle(Look.late)
                } trailing: { Button("Retry") { draft.calculate() }.vayadFont(.footnote, .semibold).frame(minHeight: Look.control) }
            }
            Beside {
                VStack(alignment: .leading, spacing: 0) {
                    Text("Total").vayadFont(.footnote).foregroundStyle(Look.muted)
                    total.vayadFont(.title3, .semibold).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
                }
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.updatesFrequently)
            } trailing: {
                Button("Review", action: review).buttonStyle(.vayadPrimary).disabled(draft.amounts == nil)
            }
        }
        .padding(.leading, 20).padding(.trailing, 10).padding(.vertical, 10)
        .vayadReadingGlass(in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        // The page behind it needs the room at the largest sizes.
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
    }

    private var total: Text {
        switch draft.totals {
        case .ready(let totals): Text(verbatim: Money.format(string: totals.total, currency: totals.currency))
        case .loading: Text("Calculating…")
        case .empty, .failed: Text("Not calculated")
        }
    }
}
