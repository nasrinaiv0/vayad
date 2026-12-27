import SwiftUI

/// Every invoice of the account in one list, newest first, with what is due, late and paid.
struct InvoiceSection: View {
    @Bindable var book: InvoiceBook
    @Binding var start: DraftStart?
    let act: (InvoiceAction) -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        Section {
            choices
            if !book.isEmpty { SearchBox("Search invoices", words: $book.words) }
            StateView(state: book.state, loadingLabel: "Loading your invoices", retry: reload) { rows in
                if rows.isEmpty { nothing }
                ForEach(rows) { line($0) }
            }
            if !book.message.isEmpty { Text(verbatim: book.message).vayadFont(.footnote).foregroundStyle(Look.late) }
            if book.next != nil {
                Button(action: more) { Text(book.isAdding ? "Loading…" : "Show more").frame(maxWidth: .infinity) }
                    .buttonStyle(.vayadQuiet).disabled(book.isAdding || book.isReading)
            }
        }
        .listRowBackground(Look.surface)
        if book.choice == .all, book.find.isEmpty, book.isRead, book.next == nil, !book.older.isEmpty {
            OlderRecords(records: book.older, start: $start)
        }
    }

    // MARK: Which ones

    private var choices: some View {
        let picker = Picker("Show", selection: Binding(get: { book.choice }, set: { book.show($0) })) {
            ForEach(InvoiceChoice.allCases) { Text(verbatim: $0.label).tag($0) }
        }
        return Group {
            // Five words don't fit beside each other at the largest sizes, or in a third of an iPad.
            if typeSize.isAccessibilitySize { picker.pickerStyle(.menu) } else {
                ViewThatFits(in: .horizontal) {
                    picker.pickerStyle(.segmented).frame(minWidth: 290)
                    picker.pickerStyle(.menu)
                }
            }
        }
        .padding(.vertical, 4)
    }

    @ViewBuilder private var nothing: some View {
        if !book.find.isEmpty {
            EmptyState("No invoices match", text: "Try another client or number.", button: "Clear search") { book.words = "" }
        } else {
            switch book.choice {
            case .all: EmptyState("No invoices yet", text: "Write an invoice, look it over and save it. It then waits here on every device you sign in on.",
                                  button: "New invoice") { start = .blank }
            case .due: EmptyState("Nothing is due", text: "Every invoice you saved is paid.")
            case .overdue: EmptyState("Nothing is late", text: "An invoice shows up here the day after its due date.")
            case .paid: EmptyState("No paid invoices yet", text: "Record a payment from an invoice’s menu. Once it is paid in full, it shows up here.")
            case .archived: EmptyState("Nothing in the archive", text: "Archive an invoice from its menu to clear it from your list without deleting it.")
            }
        }
    }

    // MARK: One invoice

    private func line(_ invoice: ListedInvoice) -> some View {
        HStack(spacing: 4) {
            Button { start = .saved(invoice.id) } label: { InvoiceRow(line: invoice.line) }.buttonStyle(.plain)
            Menu { actions(invoice) } label: {
                VayadIcon(.moreVertical, size: 20).foregroundStyle(Look.muted)
                    .frame(width: Look.control, height: Look.control).contentShape(Rectangle())
            }
            .accessibilityLabel(more(invoice))
        }
        .disabled(book.isBusy)
        .contextMenu { actions(invoice) }
        .swipeActions(edge: .trailing, allowsFullSwipe: true) { moveButton(invoice).tint(Look.sent) }
        .swipeActions(edge: .leading) { copyButton(invoice).tint(Look.due) }
    }

    private func more(_ invoice: ListedInvoice) -> Text {
        let line = invoice.line
        if !line.number.isEmpty { return Text("More for invoice \(line.number)") }
        return line.client.isEmpty ? Text("More for the invoice without a client") : Text("More for the invoice of \(line.client)")
    }

    @ViewBuilder private func actions(_ invoice: ListedInvoice) -> some View {
        if let client = invoice.client_id {
            if invoice.state.isOpen, book.choice != .archived {
                Button { act(.pay(invoice, client: client)) } label: { Label("Record payment", systemSized: .wallet) }
                Button { act(.remind(invoice, client: client)) } label: { Label("Start reminders", systemSized: .bell) }
            }
            Button { act(.open(client: client, name: invoice.client_name)) } label: { Label("Open client", systemSized: .person) }
        } else if !invoice.line.client.isEmpty {
            // Payments and reminders belong to a client, so an unknown one can be added from here.
            Button { act(.add(client: invoice.line.client)) } label: { Label("Add to clients", systemSized: .personAdd) }
        }
        copyButton(invoice)
        moveButton(invoice)
        if draft.capabilities?.draftPrivacy == true {
            Button(role: .destructive) { act(.delete(invoice)) } label: { Label("Delete", systemSized: .trash) }
        }
    }

    private func copyButton(_ invoice: ListedInvoice) -> some View {
        Button { start = .copy(invoice.id) } label: { Label("Duplicate", systemSized: .copy) }
    }

    private func moveButton(_ invoice: ListedInvoice) -> some View {
        Button {
            guard let grant = account.grant else { return }
            Task { await book.move(invoice, account.service, grant) }
        } label: {
            if book.choice == .archived { Label("Restore", systemSized: .unarchive) } else { Label("Archive", systemSized: .archive) }
        }
    }

    // MARK: Asking the service

    private func more() {
        guard let grant = account.grant else { return }
        Task { await book.more(account.service, grant) }
    }

    private func reload() async {
        guard let grant = account.grant else { return }
        await book.load(account.service, grant)
    }
}

/// What a row's menu does outside the list.
enum InvoiceAction: Equatable {
    case pay(ListedInvoice, client: UUID), remind(ListedInvoice, client: UUID)
    case open(client: UUID, name: String), add(client: String)
    case delete(ListedInvoice)
}

/// Whose invoice it is, its number, when it is due, what is open and one state.
struct InvoiceRow: View {
    let line: InvoiceLine

    var body: some View {
        BalanceRow {
            VStack(alignment: .leading, spacing: 2) {
                (line.client.isEmpty ? Text("No client") : Text(verbatim: line.client)).vayadFont(.body, .medium).foregroundStyle(Look.ink).lineLimit(2)
                Text("\(number) · \(line.when())").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
        } balance: {
            if let amount = line.amount { Text(verbatim: amount).vayadFont(.body, .semibold).monospacedDigit().foregroundStyle(Look.ink) }
            StatusChip(line.state.label, tone: line.state.tone)
        }
        .frame(minHeight: 48).contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private var number: String { line.number.isEmpty ? String(localized: "No number") : line.number }
}

/// Records from before Vayad kept whole invoices. They open as a new invoice.
struct OlderRecords: View {
    let records: [SavedDraft]
    @Binding var start: DraftStart?

    var body: some View {
        Section {
            ForEach(records) { record in
                Button { start = .prices(record) } label: {
                    VayadRow(items(record), detail: Text("Saved \(Dates.long(Dates.saved(record.created_at)))"), opens: true)
                }
                .buttonStyle(.plain)
            }
        } header: {
            Text("Older records").vayadFont(.title3).foregroundStyle(Look.ink).textCase(nil)
        } footer: {
            Text("These keep only a currency, quantities and prices. Open one to finish it as an invoice.").vayadFont(.footnote).foregroundStyle(Look.muted)
        }
        .listRowBackground(Look.surface)
    }

    private func items(_ record: SavedDraft) -> Text {
        let count = record.items.count
        return count == 1 ? Text("1 item in \(record.currency)") : Text("\(count) items in \(record.currency)")
    }
}
