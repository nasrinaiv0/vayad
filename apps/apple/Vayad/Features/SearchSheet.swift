import SwiftUI

/// The search of the header: clients, invoices, what Vayad can do, and settings, in the order of the web app.
struct SearchSheet: View {
    let open: (SearchResult) -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @Environment(\.dismiss) private var dismiss
    @State private var desk: SearchDesk
    @State private var isTyping = false
    @State private var attempt = 0

    init(words: String = "", open: @escaping (SearchResult) -> Void) {
        self.open = open
        let desk = SearchDesk()
        desk.words = words
        _desk = State(initialValue: desk)
    }

    private struct Question: Equatable {
        let words: String, premium: Bool, withInvoices: Bool, attempt: Int
    }

    private var asker: SettingsSearch.Asker {
        #if os(iOS)
        return SettingsSearch.Asker(signedIn: account.grant != nil, premium: account.premium)
        #else
        return SettingsSearch.Asker(signedIn: account.grant != nil, premium: account.premium, hasWidgets: false)
        #endif
    }

    private var groups: [SearchGroup] { desk.groups(premium: account.premium, hasOpenInvoice: !draft.isBlank, for: asker) }

    var body: some View {
        NavigationStack {
            SettingsForm {
                if desk.state == .failed { failure }
                ForEach(groups) { group in
                    SettingsGroup(title: Text(verbatim: group.title)) {
                        ForEach(group.results) { SearchRow(result: $0, open: open) }
                    }
                }
                if groups.isEmpty { nothing }
            }
            .sheetTitle(Text("Search"))
            .searchable(text: $desk.words, isPresented: $isTyping, placement: place, prompt: prompt)
            .onSubmit(of: .search) { if let first = groups.first?.results.first { open(first) } }
            .autocorrectionDisabled()
            .sheetClose { dismiss() }
        }
        .onAppear { isTyping = true }
        .task(id: Question(words: desk.asked, premium: account.premium, withInvoices: draft.savesInAccount, attempt: attempt)) { await look() }
    }

    private var place: SearchFieldPlacement {
        #if os(iOS)
        return .navigationBarDrawer(displayMode: .always)
        #else
        return .automatic
        #endif
    }

    private var prompt: LocalizedStringKey {
        draft.savesInAccount ? "Search clients, invoices, settings…" : "Search clients and settings…"
    }

    private var failure: some View {
        SettingsGroup {
            Beside {
                Text("Your clients couldn’t be searched.").vayadFont(.callout).foregroundStyle(Look.ink)
            } trailing: {
                Button("Try again") { attempt += 1 }.buttonStyle(.vayadQuiet)
            }
        }
    }

    @ViewBuilder private var nothing: some View {
        Section {
            switch desk.state {
            case .loading:
                HStack(spacing: 10) {
                    ProgressView()
                    Text("Searching…").vayadFont(.callout).foregroundStyle(Look.muted)
                }
                .frame(maxWidth: .infinity).padding(.vertical, 28)
            case .failed: EmptyView()
            case .idle, .ready:
                EmptyState("No results for “\(desk.asked)”", text: "Try a client name, an invoice number or a setting.")
            }
        }
        .listRowBackground(Color.clear)
    }

    private func look() async {
        guard account.premium else { return desk.look(onDevice: DeviceClients.shared.all(account)) }
        guard let grant = account.grant else { return }
        await desk.look(account.service, grant, withInvoices: draft.savesInAccount)
    }
}

private struct SearchRow: View {
    let result: SearchResult
    let open: (SearchResult) -> Void

    var body: some View {
        Button { open(result) } label: { label.frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle()) }
            .buttonStyle(.plain)
    }

    @ViewBuilder private var label: some View {
        switch result {
        case .client(let contact): person(contact)
        case .invoice(let invoice):
            VayadRow(verbatim: invoice.client, detail: invoice.name, icon: .invoice) {
                Text(verbatim: invoice.amount).vayadFont(.callout, .semibold).foregroundStyle(Look.ink)
            }
        case .action(let action): VayadRow(verbatim: action.title, detail: action.detail, icon: action.icon)
        case .setting(let match, let section): VayadRow(verbatim: match.page.title, detail: match.part ?? section.title, icon: match.page.icon)
        }
    }

    private func person(_ contact: Contact) -> some View {
        HStack(spacing: Look.gap) {
            ClientAvatar(name: contact.name)
            VStack(alignment: .leading, spacing: 1) {
                Text(verbatim: contact.name).vayadFont(.body, .medium).foregroundStyle(Look.ink)
                Group {
                    if contact.email.isEmpty { Text("No email") } else { Text(verbatim: contact.email) }
                }
                .vayadFont(.footnote).foregroundStyle(Look.muted)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

private extension SearchAction {
    var icon: VayadIcon.Name {
        switch self {
        case .resume: .fileEdit
        case .newInvoice: .plus
        case .invoices: .invoice
        case .templates: .grid
        case .clients: .people
        case .reminders: .aries
        case .help: .help
        }
    }
}
