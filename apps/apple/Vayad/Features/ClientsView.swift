import SwiftUI

struct ClientsView: View {
    private struct Contact: Identifiable, Decodable {
        let id: UUID
        let name: String
        let email: String
    }
    @Environment(NativeAccount.self) private var account
    @State private var state: LoadState<[Contact]> = .loading
    @State private var query = ""
    @State private var newName = ""

    var body: some View {
        List {
            if account.premium {
                StateView(state:state, loadingLabel:"Loading clients…", retry:load) { rows in
                    if rows.isEmpty { ContentUnavailableView("No clients yet", systemImage:"person.2") }
                    ForEach(rows.filter { query.isEmpty || ($0.name + " " + $0.email).localizedCaseInsensitiveContains(query) }) { contact in
                        VStack(alignment:.leading) {
                            Text(contact.name).font(.headline)
                            if !contact.email.isEmpty { Text(contact.email).font(.subheadline).foregroundStyle(.secondary) }
                        }.textSelection(.enabled)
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
        .task(id:account.premium) { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        guard account.premium, let grant = account.grant else { return }
        do {
            let path = "/rest/v1/workspace_clients?select=id,name,email&workspace_id=is.null&owner_id=eq.\(grant.user.id.uuidString)&order=name.asc,id.asc&limit=100"
            let data = try await account.service.request(path, token:grant.access_token)
            let rows = try JSONDecoder().decode([Contact].self, from:data)
            if !Task.isCancelled { state = .ready(rows) }
        } catch { if !Task.isCancelled { state = .failed("Clients are unavailable.") } }
    }
}
