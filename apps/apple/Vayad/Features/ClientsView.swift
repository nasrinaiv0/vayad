import SwiftUI

/// Every client, with a search. Premium keeps them in the account, Free on this device until the person logs out.
struct ClientsView: View {
    @Environment(NativeAccount.self) private var account
    @Binding var query: String
    /// Siri asked for one client by name. Their page opens when exactly one matches.
    @Binding var opensMatch: Bool
    @State private var list = ClientList()
    @State private var opened: Contact?
    /// The page that is open belongs to someone who was added a moment ago.
    @State private var isNew = false
    @State private var adding: ClientCard?
    @State private var notice: WorkNotice?
    private let device = DeviceClients.shared

    var body: some View {
        MainPage("Clients", subtitle: account.premium ? "Your private client directory" : "On this device until you log out") {
            Button { adding = ClientCard() } label: { Label("Add client", icon: .plus, size: 18) }.buttonStyle(.vayadPrimary)
        } content: {
            SearchBox("Search clients", words: $query)
            if account.premium { cloud } else { local }
        }
        .navigationDestination(item: $opened) { ClientProfileView(id: $0.id, name: $0.name, isNew: isNew) { notice = $0 } }
        .sheet(item: $adding) { card in
            ClientEditor(card: card, isNew: true) { change in
                query = ""
                if case .saved(let card) = change { show(Contact(card), isNew: true) }
            }
            .modifier(AppLockPrivacyCover())
        }
        .workNotice($notice)
        .task(id: Search(words: query, premium: account.premium, siri: opensMatch)) {
            // A pause in typing, so the service isn't asked for every letter.
            if !query.isEmpty, !opensMatch { try? await Task.sleep(for: .milliseconds(180)) }
            guard !Task.isCancelled else { return }
            await load()
        }
        .refreshable { await load() }
    }

    private struct Search: Equatable {
        let words: String, premium: Bool, siri: Bool
    }

    @ViewBuilder private var cloud: some View {
        StateView(state: list.state, loadingLabel: "Loading clients…", empty: nothing, retry: load) { rows in
            VStack(spacing: 8) {
                CardRows(rows: rows) { row($0) }
                if list.hasMore {
                    Button(list.loadingMore ? "Loading…" : "Show more") { Task { await more() } }
                        .buttonStyle(.vayadQuiet).disabled(list.loadingMore)
                }
            }
            .card()
        }
    }

    @ViewBuilder private var local: some View {
        let words = query.trimmingCharacters(in: .whitespaces)
        let rows = device.all(account).filter { words.isEmpty || $0.name.localizedStandardContains(words) }
        if rows.isEmpty { nothing } else {
            CardRows(rows: rows.map(Contact.init)) { row($0) }.card()
        }
    }

    private var nothing: EmptyState {
        query.isEmpty ? EmptyState("No clients yet", text: "Add a client to keep their details, history and invoice design together.")
            : EmptyState("No clients match your search", text: "Try a different name.", button: "Clear search") { query = "" }
    }

    private func row(_ contact: Contact) -> some View {
        Button { show(contact) } label: {
            HStack(spacing: Look.gap) {
                ClientAvatar(name: contact.name)
                VStack(alignment: .leading, spacing: 1) {
                    Text(verbatim: contact.name).vayadFont(.body, .medium).lineLimit(3)
                    Group {
                        if let reach = contact.reach { Text(verbatim: reach) } else { Text("No email or phone yet") }
                    }
                    .vayadFont(.footnote).foregroundStyle(Look.muted)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                VayadIcon(.forward, size: 18).foregroundStyle(Look.muted)
            }
            .frame(minHeight: Look.control).contentShape(Rectangle())
            .accessibilityElement(children: .combine)
        }
        .buttonStyle(.plain)
    }

    private func load() async {
        if !account.premium { return openLocalMatch() }
        guard let grant = account.grant else { return }
        await list.load(matching: query, account.service, grant)
        guard opensMatch, !Task.isCancelled, case .ready(let rows) = list.state else { return }
        open(ClientList.match(query, in: rows))
    }

    private func more() async {
        guard let grant = account.grant else { return }
        await list.more(matching: query, account.service, grant)
    }

    private func openLocalMatch() {
        guard opensMatch else { return }
        open(ClientList.match(query, in: device.all(account).map(Contact.init)))
    }

    /// With one match its page opens, and the list behind it is whole again. Without one, the search stays to choose from.
    private func open(_ match: Contact?) {
        opensMatch = false
        guard let match else { return }
        query = ""
        show(match)
    }

    private func show(_ contact: Contact, isNew: Bool = false) {
        self.isNew = isNew
        opened = contact
    }
}
