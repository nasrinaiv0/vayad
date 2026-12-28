import SwiftUI

/// Home in the order of the web and Android app: the open invoice, the reminders that are ready, what needs a look, the
/// money, the last invoices, shortcuts.
struct HomeView: View {
    /// Starts another invoice. The open one is saved first, or the person is asked.
    let onNewInvoice: () -> Void
    /// Goes on with the open invoice.
    let onResume: () -> Void
    let onSetup: () -> Void
    /// Goes to another main page. A row that needs it is left out while there is none.
    var onOpen: ((AppTab) -> Void)?
    /// Goes to the invoices behind an amount.
    var onOwed: ((InvoiceChoice) -> Void)?
    /// Opens a saved invoice in the editor.
    var onOpenDraft: ((UUID) -> Void)?
    /// Opens the list behind the bell.
    var onNotices: (() -> Void)?
    var release: Binding<ReleaseNotice?> = .constant(nil)
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @State private var figures = HomeFigures()
    @State private var told: WorkNotice?

    var body: some View {
        MainPage("Home") {
            if account.premium, figures.shape == .work || !draft.isBlank { newInvoice }
        } content: {
            if let notice = release.wrappedValue {
                HStack(alignment: .top, spacing: 8) {
                    Text(verbatim: notice.message).vayadFont(.body).foregroundStyle(Look.ink)
                        .frame(maxWidth: .infinity, alignment: .leading).fixedSize(horizontal: false, vertical: true)
                    IconButton("Dismiss notice", icon: .close) { release.wrappedValue = nil }
                }
                .card().clearOfFold()
            }
            if !account.premium { Label("Free", icon: .smartphone, size: 16).vayadFont(.footnote, .bold).foregroundStyle(Look.link) }
            if !draft.isBlank { ResumeCard(draft: draft, open: onResume) }
            if account.premium { premium } else { free }
        }
        .workNotice($told)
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
                attention
                if draft.isBlank {
                    StartCard(title: "Your invoices, organized", text: "Add a client and what you did, then check the total and share it. Every invoice you save waits for you on all your devices.",
                              start: onNewInvoice)
                }
            } second: { shortcuts(title: draft.isBlank ? "Get started" : "Shortcuts") }
        case .work:
            CardColumns {
                attention
                MoneyCard(owed: account.owed.state, figures: figures, open: onOwed, retryOwed: account.refreshOwed) { await retry { await figures.loadTotals($0, $1) } }
            } second: {
                // Without whole invoices the list has nothing to say.
                if draft.capabilities?.completeDrafts != false {
                    RecentInvoicesCard(invoices: figures.invoices, open: onOpenDraft, all: onOpen.map { open in { open(.invoices) } }) {
                        await retry { await figures.loadInvoices($0, $1) }
                    }
                }
                shortcuts(title: "Shortcuts")
            }
        }
    }

    /// The same reminders, payments and switches as in the bell.
    @ViewBuilder private var attention: some View {
        let messages = account.notices.messages
        if case .failed = messages.shape {
            NoticeGroup(title: "Ready to send") {
                ErrorState(message: String(localized: "Your reminders couldn’t be loaded.")) { await account.refreshMessages(draft.capabilities) }
            }
        }
        if !messages.ready.isEmpty { ReadyNotices(plans: messages.ready, desk: messages) { told = $0 } }
        let payments = account.notices.late + account.notices.soon
        if !payments.isEmpty {
            AttentionCard(payments: payments, more: account.notices.more, all: onNotices, invoices: onOpen.map { open in { open(.invoices) } }) { told = $0 }
        }
    }

    private func shortcuts(title: LocalizedStringKey) -> some View {
        ShortcutsCard(title: title) {
            if figures.needsSetup {
                ShortcutRow("Set up your business", detail: "Add your business details and choose a design", icon: .palette, action: onSetup)
            }
            if let onOpen {
                ShortcutRow("Invoice a client", detail: "Choose who it is for and start writing", icon: .people) { onOpen(.clients) }
                ShortcutRow("Explore templates", detail: "Start an invoice with a saved design", icon: .grid) { onOpen(.templates) }
            }
        }
    }

    /// One invoice and the contacts, all on this device.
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
        Label("Your invoice and contacts stay on this device until you log out. Download a PDF to keep a copy.", icon: .download, size: 17)
            .vayadFont(.footnote).foregroundStyle(Look.muted).padding(.horizontal, 4)
    }

    /// Vayad asks for what is owed when it opens and every five minutes. Pulling down asks for everything at once.
    private func refresh() async {
        async let owed: Void = account.refreshOwed()
        async let notices: Void = account.refreshNotices()
        async let messages: Void = account.refreshMessages(draft.capabilities)
        await retry { await figures.load($0, $1) }
        _ = await (owed, notices, messages)
    }

    private func retry(_ work: (AccountService, AccountService.Grant) async -> Void) async {
        guard account.premium, let grant = account.grant else { return }
        await work(account.service, grant)
    }
}
