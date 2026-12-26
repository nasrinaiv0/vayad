import SwiftUI

/// The open draft and, with Premium, every draft saved in the account.
struct InvoicesView: View {
    var onNewInvoice: () -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @State private var list = SavedDraftList()
    @State private var start: DraftStart?

    var body: some View {
        List {
            Section { header }
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
                .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
            if !draft.isBlank {
                Section { ContinueDraft(open: onNewInvoice) }.listRowBackground(Look.surface)
            }
            if account.premium {
                SavedDraftSection(list: list, start: $start)
            } else {
                Section { onThisDevice }.listRowBackground(Look.surface)
            }
        }
        #if os(iOS)
        .listStyle(.insetGrouped)
        #endif
        .scrollContentBackground(.hidden)
        .background(Look.canvas)
        .navigationTitle("Invoices")
        .safeAreaInset(edge: .bottom) { if account.premium { UndoMove(list: list) } }
        .startsDraft($start, onOpen: onNewInvoice)
        .task(id: account.premium) {
            draft.wake()
            await draft.follow(premium: account.premium, service: account.service)
            await reload()
        }
        // The draft that was open may have been saved meanwhile.
        .onChange(of: draft.saved?.id) { Task { await reload() } }
        .refreshable { await reload() }
    }

    private func reload() async {
        guard account.premium, let grant = account.grant else { return }
        await list.load(account.service, grant)
    }

    private var header: some View {
        Beside {
            Text("Drafts and documents").vayadFont(.subheadline).foregroundStyle(Look.muted)
        } trailing: {
            Button { start = .blank } label: { Label("New invoice", icon: .add) }.buttonStyle(.vayadPrimary)
        }
    }

    /// Free keeps one draft, on this device.
    private var onThisDevice: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(draft.isBlank ? "Your first draft" : "Ready to invoice?").vayadFont(.title3).accessibilityAddTraits(.isHeader)
            Text("Add a client and your items, check the total and download a standard PDF.")
                .vayadFont(.subheadline).foregroundStyle(Look.inkSoft)
            Text("Your draft stays on this device until you sign out. Download a PDF to keep a copy.")
                .vayadFont(.footnote).foregroundStyle(Look.muted)
            NavigationLink("Compare plans") { PlanView() }.vayadFont(.callout, .semibold).frame(minHeight: Look.control)
        }
        .padding(.vertical, 6)
    }
}

/// The way back into the draft in the editor. It has the same name everywhere.
struct ContinueDraft: View {
    let open: () -> Void
    @Environment(DraftStore.self) private var draft

    var body: some View {
        Button(action: open) {
            VayadRow(Text("Continue your draft"), detail: detail, icon: .draftFolder, tone: .accent, opens: true)
        }
        .buttonStyle(.plain)
    }

    private var detail: Text {
        let client = draft.clientName.isEmpty ? String(localized: "No client yet") : draft.clientName
        let count = draft.lines.count
        return count == 1 ? Text("\(client) · 1 item · \(draft.currency)") : Text("\(client) · \(count) items · \(draft.currency)")
    }
}
