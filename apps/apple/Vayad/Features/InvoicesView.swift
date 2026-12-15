import SwiftUI

struct InvoicesView: View {
    var onNewInvoice: () -> Void
    private struct SavedDraft: Decodable, Identifiable {
        struct Line: Decodable { let quantity: String; let unit_price: String }
        let id: UUID
        let currency: String
        let created_at: String
        let items: [Line]
    }
    @Environment(NativeAccount.self) private var account
    @State private var state: LoadState<[SavedDraft]> = .loading

    var body: some View {
        List {
            if account.premium {
                Section("Recent saved revisions") {
                    StateView(state:state, loadingLabel:"Loading drafts…", retry:load) { drafts in
                        if drafts.isEmpty { ContentUnavailableView("No saved drafts", systemImage:"doc.text") }
                        ForEach(drafts) { draft in
                            DisclosureGroup {
                                ForEach(draft.items.indices, id:\.self) { index in
                                    let item = draft.items[index]
                                    LabeledContent("Line \(index + 1)", value:"\(item.quantity) × \(draft.currency) \(item.unit_price)")
                                }
                            } label: {
                                VStack(alignment:.leading) {
                                    Text("Draft · " + draft.currency).font(.headline)
                                    Text(Dates.long(draft.created_at)).font(.footnote).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                    Text("Up to 50 saved revisions. Open Vayad on the web for complete documents.").font(.footnote)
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
        .task(id:account.premium) { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        guard account.premium, let grant = account.grant else { return }
        do {
            let path = "/rest/v1/invoice_drafts?select=id,currency,created_at,items&owner_id=eq.\(grant.user.id.uuidString)&order=created_at.desc,id.desc&limit=50"
            let data = try await account.service.request(path, token:grant.access_token)
            let rows = try JSONDecoder().decode([SavedDraft].self, from:data)
            if !Task.isCancelled { state = .ready(rows) }
        } catch { if !Task.isCancelled { state = .failed("Saved drafts are unavailable.") } }
    }
}
