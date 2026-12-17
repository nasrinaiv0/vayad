import SwiftUI

struct InvoicesView: View {
    var onNewInvoice: () -> Void
    private struct Page: Equatable { let folder: DraftFolder; let offset: Int }
    private struct SavedDraft: Decodable, Identifiable {
        struct Line: Decodable { let quantity: String; let unit_price: String }
        let id: UUID
        let currency: String
        let created_at: String
        let items: [Line]
    }
    @Environment(NativeAccount.self) private var account
    @State private var state: LoadState<[SavedDraft]> = .loading
    @State private var folder: DraftFolder = .active
    @State private var lookup = UUID()
    @State private var moving: UUID?
    @State private var moveFailed = false
    @State private var offset = 0

    var body: some View {
        List {
            if account.premium {
                Section {
                    Picker("Saved draft folder", selection:$folder) {
                        Text("Active").tag(DraftFolder.active)
                        Text("Archived").tag(DraftFolder.archived)
                    }
                    .pickerStyle(.segmented)
                    .disabled(moving != nil)
                    .onChange(of:folder) { offset = 0; state = .loading }
                    StateView(state:state, loadingLabel:"Loading drafts…", retry:load) { drafts in
                        if drafts.isEmpty {
                            if folder == .active {
                                ContentUnavailableView("No saved drafts", systemImage:"doc.text")
                            } else {
                                ContentUnavailableView("No archived drafts", systemImage:"archivebox")
                            }
                        }
                        ForEach(drafts.prefix(50)) { draft in revision(draft) }
                        if offset > 0 || drafts.count > 50 {
                            HStack {
                                if offset > 0 {
                                    Button("Newer") { offset = max(0, offset - 50) }
                                }
                                Spacer()
                                if drafts.count > 50 {
                                    Button("Older") { offset += 50 }
                                }
                            }
                            .buttonStyle(.borderless)
                            .disabled(moving != nil)
                        }
                    }
                } header: {
                    Text("Saved revisions")
                } footer: {
                    Text("Archiving leaves recurring schedules unchanged.")
                }
            } else {
                Section("This device") {
                    Button("Open current draft", systemImage:"doc.text", action:onNewInvoice)
                    Text("Download a standard PDF before you log out. Access saved revisions with Premium.")
                        .foregroundStyle(.secondary).font(.footnote)
                    NavigationLink("Compare plans") { PlanView() }
                }
            }
        }
        .navigationTitle("Invoices")
        .toolbar { ToolbarItem(placement:.primaryAction) {
            Button("Open invoice", systemImage:"plus", action:onNewInvoice)
        } }
        .task(id:account.premium ? Page(folder:folder, offset:offset) : nil) { await load() }
        .refreshable { await load() }
        .alert("Couldn’t confirm the move", isPresented:$moveFailed) {
            Button("Refresh") { Task { await load() } }
            Button("Close", role:.cancel) {}
        } message: {
            Text("Refresh the folder to see whether the draft moved.")
        }
    }

    private func revision(_ draft: SavedDraft) -> some View {
        DisclosureGroup {
            ForEach(draft.items.indices, id:\.self) { index in
                let item = draft.items[index]
                LabeledContent("Line \(index + 1)", value:"\(item.quantity) × \(draft.currency) \(item.unit_price)")
            }
            if moving == draft.id {
                ProgressView("Moving draft…")
            } else {
                Button {
                    Task { await move(draft.id) }
                } label: {
                    if folder == .active {
                        Label("Archive draft", systemImage:"archivebox")
                    } else {
                        Label("Restore draft", systemImage:"arrow.uturn.backward")
                    }
                }
                .buttonStyle(.borderless)
                .disabled(moving != nil)
            }
        } label: {
            VStack(alignment:.leading) {
                Text("Draft · " + draft.currency).font(.headline)
                Text(Dates.long(draft.created_at)).font(.footnote).foregroundStyle(.secondary)
            }
        }
    }

    private func load() async {
        guard moving == nil else { return }
        let request = UUID(), source = folder, pageOffset = offset
        lookup = request
        state = .loading
        guard account.premium, let grant = account.grant else { return }
        do {
            let path = source.listPath(owner:grant.user.id, offset:pageOffset)
            let data = try await account.service.request(path, token:grant.access_token)
            let rows = try JSONDecoder().decode([SavedDraft].self, from:data)
            guard !Task.isCancelled, request == lookup, source == folder, offset == pageOffset, account.premium,
                  grant.access_token == account.grant?.access_token else { return }
            if rows.isEmpty && pageOffset > 0 {
                offset = max(0, pageOffset - 50)
                return
            }
            state = .ready(rows)
        } catch {
            guard !Task.isCancelled, request == lookup, source == folder, offset == pageOffset else { return }
            state = .failed("Saved drafts are unavailable.")
        }
    }

    private func move(_ id: UUID) async {
        guard moving == nil, account.premium, let grant = account.grant,
              case .ready(let drafts) = state, drafts.contains(where:{ $0.id == id }) else { return }
        let destination: DraftFolder = folder == .active ? .archived : .active
        moving = id
        do {
            try await account.service.moveDraft(id:id, to:destination, grant:grant)
            moving = nil
            guard !Task.isCancelled, account.premium, grant.access_token == account.grant?.access_token else { return }
            await load()
        } catch {
            moving = nil
            guard account.premium, grant.access_token == account.grant?.access_token else { return }
            moveFailed = true
        }
    }
}
