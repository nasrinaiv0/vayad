import SwiftUI

struct HomeView: View {
    var onNewInvoice: () -> Void
    var onSetup: () -> Void
    @Environment(NativeAccount.self) private var account
    @State private var state: LoadState<Summary> = .loading

    private struct Summary: Decodable {
        struct Amount: Decodable {
            let currency: String
            let complete_count: Int
            let legacy_count: Int
            let provisional_total: String?
        }
        let currencies: [Amount]
        let personal_client_count: Int
    }

    var body: some View {
        List {
            Section {
                HStack {
                    FoxChase().frame(width:125, height:86)
                    VStack(alignment:.leading, spacing:10) {
                        Text("Your invoices, organised").font(.headline)
                        Button("Open invoice", action:onNewInvoice).buttonStyle(VayadActionStyle(primary:true))
                    }
                }
            }
            Button("Quick setup", systemImage:"wand.and.stars", action:onSetup).tint(Color.primary)
            if account.premium {
                OwedSection(state:account.owed.state, retry:account.refreshOwed)
                Section("Last 30 days") {
                    StateView(state:state, loadingLabel:"Loading draft totals…", retry:load) { summary in
                        LabeledContent("Personal clients", value:String(summary.personal_client_count))
                        if summary.currencies.isEmpty { Text("No drafts in this period.") }
                        ForEach(summary.currencies, id:\.currency) { row in
                            VStack(alignment:.leading) {
                                Text(row.currency + " " + (row.provisional_total ?? "—")).font(.title3.bold()).monospacedDigit()
                                Text("\(row.complete_count) complete drafts · \(row.legacy_count) older drafts excluded")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                    Text("Provisional draft totals exclude payments and issued invoices.").font(.footnote)
                }
            } else {
                Section("Free · This device") {
                    Label("Download your draft as a PDF before logging out.", systemImage:"arrow.down.doc.fill")
                    NavigationLink("Compare plans") { PlanView() }
                }
            }
        }
        .navigationTitle("Home")
        .task(id:account.premium) { await load() }
        .refreshable {
            await account.refreshOwed()
            await load()
        }
    }

    private func load() async {
        guard account.premium, let grant = account.grant else { return }
        do {
            let data = try await AccountService.workspace("/api/v1/personal/summary?period=30d", grant:grant)
            let summary = try JSONDecoder().decode(Summary.self, from:data)
            if !Task.isCancelled { state = .ready(summary) }
        } catch { if !Task.isCancelled { state = .failed("Draft totals are unavailable.") } }
    }
}
