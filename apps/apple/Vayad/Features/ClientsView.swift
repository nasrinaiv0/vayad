import SwiftUI

struct ClientsView: View {
    private struct Contact: Identifiable, Hashable, Decodable {
        let id: UUID
        let name: String
        let email: String
    }
    @Environment(NativeAccount.self) private var account
    @State private var state: LoadState<[Contact]> = .loading
    @Binding var query: String
    /// Siri asked for one client by name. Their page opens when exactly one matches.
    @Binding var opensMatch: Bool
    @State private var opened: Contact?
    @State private var newName = ""

    var body: some View {
        List {
            if account.premium {
                StateView(state:state, loadingLabel:"Loading clients…", retry:load) { rows in
                    if rows.isEmpty { ContentUnavailableView("No clients yet", systemImage:"person.2") }
                    ForEach(rows.filter { query.isEmpty || ($0.name + " " + $0.email).localizedStandardContains(query) }) { contact in
                        Button { opened = contact } label: {
                            HStack {
                                VStack(alignment:.leading) {
                                    Text(contact.name).font(.headline)
                                    if !contact.email.isEmpty { Text(contact.email).font(.subheadline).foregroundStyle(.secondary) }
                                }
                                Spacer(minLength:8)
                                Image(systemName:"chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary).accessibilityHidden(true)
                            }
                            .frame(minHeight:44).contentShape(Rectangle())
                        }.buttonStyle(.plain)
                    }
                    if rows.count == 100 { Text("Showing the first 100 personal clients.").font(.footnote) }
                }
            } else {
                Section("This device") {
                    ForEach(account.contacts.filter { query.isEmpty || $0.name.localizedCaseInsensitiveContains(query) }) { contact in
                        Text(contact.name)
                    }.onDelete { offsets in
                        let visible = account.contacts.filter { query.isEmpty || $0.name.localizedCaseInsensitiveContains(query) }
                        let selected = Set(offsets.map { visible[$0].id })
                        account.contacts.removeAll { selected.contains($0.id) }
                    }
                    TextField("Client name", text:$newName)
                    Button("Add client", systemImage:"person.badge.plus") {
                        account.contacts.append(LocalContact(name:newName.trimmingCharacters(in:.whitespacesAndNewlines)))
                        newName = ""
                    }.disabled(newName.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || newName.count > 120)
                    Text("These contacts stay in memory until you log out.").font(.footnote)
                }
            }
        }
        .navigationTitle("Clients")
        .searchable(text:$query, prompt:"Search loaded clients")
        .navigationDestination(item:$opened) { ClientProfileView(id:$0.id, name:$0.name) }
        .task(id:account.premium) { await load() }
        .onChange(of:opensMatch) { openMatch() }
        .refreshable { await load() }
    }

    private func openMatch() {
        guard opensMatch, case .ready(let rows) = state else { return }
        opensMatch = false
        let named = rows.filter { $0.name.localizedStandardContains(query) }
        let exact = named.filter { $0.name.compare(query, options:[.caseInsensitive, .diacriticInsensitive]) == .orderedSame }
        if let match = exact.count == 1 ? exact.first : named.count == 1 ? named.first : nil { opened = match }
    }

    private func load() async {
        guard account.premium, let grant = account.grant else { return }
        do {
            let path = "/rest/v1/workspace_clients?select=id,name,email&workspace_id=is.null&owner_id=eq.\(grant.user.id.uuidString)&order=name.asc,id.asc&limit=100"
            let data = try await account.service.request(path, grant:grant)
            let rows = try JSONDecoder().decode([Contact].self, from:data)
            if !Task.isCancelled { state = .ready(rows); openMatch() }
        } catch { if !Task.isCancelled { state = .failed("Clients are unavailable.") } }
    }
}
