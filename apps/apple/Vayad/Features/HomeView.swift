import SwiftUI

/// Home in the order of the web and Android app: the open draft, what is owed, draft totals, the last drafts, shortcuts.
struct HomeView: View {
    let onNewInvoice: () -> Void
    let onSetup: () -> Void
    /// Goes to another main page. A row that needs it is left out while there is none.
    var onOpen: ((AppTab) -> Void)?
    /// Opens a saved draft in the editor.
    var onOpenDraft: ((UUID) -> Void)?
    /// Opens the list behind the bell.
    var onNotices: (() -> Void)?
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @State private var figures = HomeFigures()

    var body: some View {
        MainPage("Home") {
            if account.premium, figures.shape == .work || !draft.isBlank { newInvoice }
        } content: {
            if !account.premium { Label("Free", icon: .smartphone, size: 16).vayadFont(.footnote, .bold).foregroundStyle(Look.link) }
            if !draft.isBlank { ResumeCard(draft: draft, open: onNewInvoice) }
            if account.premium { premium } else { free }
        }
        .task(id: account.premium) { await retry { await figures.load($0, $1) } }
        .refreshable { await refresh() }
    }

    private var newInvoice: some View {
        Button(action: onNewInvoice) { Label("New invoice", icon: .plus, size: 18) }.buttonStyle(.vayadPrimary)
    }

    @ViewBuilder private var premium: some View {
        switch figures.shape {
        case .waiting: LoadingRows(label: "Loading your overview")
        case .start:
            CardColumns {
                owed
                if draft.isBlank {
                    StartCard(title: "Your invoices, organised", text: "Add a client and what you did, then check the total and share it. Drafts you save stay in your private workspace.",
                              start: onNewInvoice)
                }
            } second: { shortcuts(title: draft.isBlank ? "Get started" : "Shortcuts") }
        case .work:
            CardColumns {
                owed
                DraftTotalsCard(figures: figures) { await retry { await figures.loadTotals($0, $1) } }
            } second: {
                RecentDraftsCard(drafts: figures.drafts, open: onOpenDraft, all: onOpen.map { open in { open(.invoices) } }) {
                    await retry { await figures.loadDrafts($0, $1) }
                }
                shortcuts(title: "Shortcuts")
            }
        }
    }

    /// The same payments as in the bell, then what each currency adds up to.
    @ViewBuilder private var owed: some View {
        if case .ready(let report) = account.notices.state, !report.alerts.isEmpty {
            AttentionCard(report: report, all: onNotices, invoices: onOpen.map { open in { open(.invoices) } })
        }
        if case .ready(let report) = account.owed.state, report.money.isEmpty {
            // "Needs attention" is gone too, so there is nothing to say.
            EmptyView()
        } else {
            OwedSection(state: account.owed.state, retry: account.refreshOwed)
        }
    }

    private func shortcuts(title: LocalizedStringKey) -> some View {
        ShortcutsCard(title: title) {
            if figures.needsSetup {
                ShortcutRow("Set up your business", detail: "Add your business details and choose a design", icon: .palette, action: onSetup)
            }
            if let onOpen {
                ShortcutRow("Invoice a client", detail: "Start a draft from a saved contact", icon: .people) { onOpen(.clients) }
                ShortcutRow("Explore templates", detail: "Start an invoice with a saved design", icon: .grid) { onOpen(.templates) }
            }
        }
    }

    /// One draft and the contacts, all on this device.
    @ViewBuilder private var free: some View {
        CardColumns {
            StartCard(title: "Ready to invoice?", text: "Add a client and your items, check the total and download a standard PDF.", start: onNewInvoice)
        } second: {
            ShortcutsCard(title: draft.hasMark ? "Shortcuts" : "Get started") {
                if !draft.hasMark {
                    ShortcutRow("Quick setup", detail: "Name, currency and payment terms", icon: .palette, action: onSetup)
                }
                if let onOpen {
                    ShortcutRow("Invoice a client", detail: "Choose from your contacts", icon: .people) { onOpen(.clients) }
                    ShortcutRow("Standard invoice", detail: "Preview the layout", icon: .invoice) { onOpen(.templates) }
                }
                NavigationLink { PlanView() } label: { ShortcutLabel("Compare plans", detail: "Explore Premium", icon: .layers, opens: false) }
                    .buttonStyle(.plain)
            }
        }
        Label("Your draft and contacts stay on this device until you log out. Download a PDF to keep a copy.", icon: .download, size: 17)
            .vayadFont(.footnote).foregroundStyle(Look.muted).padding(.horizontal, 4)
    }

    /// Vayad asks for what is owed when it opens and every five minutes. Pulling down asks for everything at once.
    private func refresh() async {
        async let owed: Void = account.refreshOwed()
        async let notices: Void = account.refreshNotices()
        await retry { await figures.load($0, $1) }
        _ = await (owed, notices)
    }

    private func retry(_ work: (AccountService, AccountService.Grant) async -> Void) async {
        guard account.premium, let grant = account.grant else { return }
        await work(account.service, grant)
    }
}
