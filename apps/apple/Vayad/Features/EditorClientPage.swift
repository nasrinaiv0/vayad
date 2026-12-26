import SwiftUI

/// Who the invoice is for: a client from the list or a new one, and the contact details printed under their name.
struct EditorClientPage: View {
    let choose: (Contact) -> Void
    @Environment(DraftStore.self) private var draft
    @Environment(\.dismiss) private var dismiss
    @State private var choosing: Bool?

    var body: some View {
        @Bindable var draft = draft
        Group {
            if choosing ?? draft.clientName.isEmpty {
                ClientChooser { choose($0); dismiss() } add: { name in
                    draft.choose(DraftClient(name: name))
                    choosing = false
                }
            } else {
                Form {
                    Section {
                        FieldRow("Client name", text: $draft.clientName, kind: .name)
                        PartyFields(party: $draft.fields.customer)
                    } footer: { Text("These details change on this invoice only.") }
                    .listRowBackground(Look.surface)
                    Section { Button("Choose another client") { choosing = true } }.listRowBackground(Look.surface)
                }
            }
        }
        // Emptying the name must not swap the page while someone types.
        .onAppear { if choosing == nil { choosing = draft.clientName.isEmpty } }
        .selectsNumbers()
        .editorPage("Bill to")
    }
}

/// The person's clients with a search field. A name that isn't there yet can be used right away.
struct ClientChooser: View {
    let pick: (Contact) -> Void
    let add: (String) -> Void
    @Environment(NativeAccount.self) private var account
    @State private var words = ""
    @State private var clients = LoadState<[Contact]>.loading

    private var typed: String { words.trimmed.fitted(to: 120) }
    private var known: [Contact] { if case .ready(let clients) = clients { clients } else { [] } }
    private var match: Contact? { known.first { $0.name.trimmed.compare(typed, options: .caseInsensitive) == .orderedSame } }

    var body: some View {
        List {
            Section {
                SearchBox("Search or type a new name", words: $words).onSubmit(submit)
                if !typed.isEmpty, match == nil {
                    Button(action: submit) {
                        VayadRow(Text("Add “\(typed)”"), detail: Text("Use this name on the invoice"), icon: .add, tone: .accent)
                    }.buttonStyle(.plain)
                }
                switch clients {
                case .loading: LoadingRows(label: "Loading clients…", count: 3)
                case .empty: EmptyView()
                case .failed:
                    Text("Your clients couldn’t load. You can still type a name.").vayadFont(.footnote).foregroundStyle(Look.late)
                    Button("Try again") { Task { await load() } }
                case .ready(let clients):
                    if clients.isEmpty, typed.isEmpty {
                        Text("No clients yet. Type a name to add one to this invoice.").vayadFont(.subheadline).foregroundStyle(Look.muted)
                    }
                    ForEach(clients) { client in
                        Button { pick(client) } label: { VayadRow(verbatim: client.name, detail: client.email, icon: .person) }.buttonStyle(.plain)
                    }
                }
            }
            .listRowBackground(Look.surface)
        }
        .task(id: words) {
            // The last answer stays while a new search runs.
            if !typed.isEmpty { do { try await Task.sleep(for: .milliseconds(200)) } catch { return } }
            await load()
        }
    }

    private func submit() {
        guard !typed.isEmpty else { return }
        if let match { pick(match) } else { add(typed) }
    }

    /// Premium keeps clients in the account, and Free keeps them on this device.
    private func load() async {
        guard account.premium, let grant = account.grant else {
            let own = account.contacts.map { Contact(id: $0.id, name: $0.name, email: $0.email) }
            clients = .ready(own.filter { typed.isEmpty || $0.name.localizedCaseInsensitiveContains(typed) })
            return
        }
        let asked = words
        do {
            let page = try await account.service.contacts(matching: typed, grant: grant)
            if asked == words, !Task.isCancelled { clients = .ready(page.contacts) }
        } catch {
            if asked == words, !Task.isCancelled { clients = .failed(error.localizedDescription) }
        }
    }
}
