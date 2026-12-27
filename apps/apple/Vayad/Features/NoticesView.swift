import SwiftUI

/// Where a notice leads when it isn't about one client.
enum NoticeStep: Equatable { case page(AppTab), invoice }

/// The page behind the bell, inside the page it was opened from: the reminders to send, payments that are late or due
/// soon, what clients answered, and the open invoice. The order and the words are those of the web app.
struct NoticesView: View {
    let notices: NoticeStore
    let retry: () async -> Void
    let open: (NoticeStep) -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    /// What was new on arrival keeps its mark until the person leaves the page.
    @State private var before: Set<String>
    @State private var told: WorkNotice?

    init(notices: NoticeStore, retry: @escaping () async -> Void, open: @escaping (NoticeStep) -> Void) {
        self.notices = notices
        self.retry = retry
        self.open = open
        _before = State(initialValue: notices.seen)
    }

    var body: some View {
        ScrollView {
            VStack(spacing: Look.gap) { content }
                .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 24)
                .frame(maxWidth: 640).frame(maxWidth: .infinity)
        }
        .background(Look.canvas)
        .innerPage("Notifications")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                if account.premium { NavigationLink { NotificationSettings(notices: notices) { open(.page(.automation)) } } label: { settingsIcon } }
            }
        }
        .workNotice($told)
        // The count goes back to zero right here. When a reply followed in the same moment, SwiftUI didn't tell a second time.
        .onChange(of: notices.ids, initial: true) { notices.markSeen() }
        .task(id: notices.isOn(.all)) { await retry() }
        .refreshable { await retry() }
    }

    private var settingsIcon: some View {
        VayadIcon(.sliders, size: 22).accessibilityLabel("Notification settings")
    }

    @ViewBuilder private var content: some View {
        if notices.isOn(.all) {
            state
            if notices.missedMessages {
                NoticeProblem(words: "Vayad couldn’t check which reminders are ready. Check your connection.", retry: retry)
            }
            if !notices.messages.ready.isEmpty { ReadyNotices(plans: notices.messages.ready, desk: notices.messages) { told = $0 } }
            payments("Overdue", notices.late, icon: .clock)
            payments("Due soon", notices.soon, icon: .calendar)
            if !notices.replies.isEmpty { answers }
            if !draft.isBlank { openInvoice }
            if notices.more > 0 {
                Button("\(notices.more) more in Invoices") { open(.page(.invoices)) }.buttonStyle(CardLink())
            }
        } else {
            EmptyState("Notifications are off", text: "Turn them on to see overdue and upcoming payments here.", button: "Turn on") {
                notices.change(.all, to: true)
            }
        }
    }

    /// What Vayad found, when there is something to say besides the lists.
    @ViewBuilder private var state: some View {
        switch notices.state {
        case .loading: LoadingRows(label: "Checking for notifications…")
        case .failed: NoticeProblem(words: "Vayad couldn’t check what’s overdue. Check your connection.", retry: retry)
        case .empty:
            if draft.isBlank {
                EmptyState("You’re all caught up", text: "With Premium, overdue and upcoming payments show here.")
            }
        case .ready:
            if notices.isClear, draft.isBlank { EmptyState("You’re all caught up", text: "Overdue and upcoming payments show here.") }
        }
    }

    @ViewBuilder private func payments(_ title: LocalizedStringKey, _ alerts: [OwedAlert], icon: VayadIcon.Name) -> some View {
        if !alerts.isEmpty {
            NoticeGroup(title: title) {
                CardRows(rows: alerts) { alert in
                    let row = NoticeLine(title: alert.title, detail: alert.detail, icon: icon, isNew: !before.contains(alert.id),
                                         amount: Money.format(string: alert.balance, currency: alert.currency))
                    if let client = alert.client_id {
                        NavigationLink { ClientProfileView(id: client, name: alert.title) { told = $0 } } label: { row }.buttonStyle(.plain)
                    } else {
                        Button { open(.page(.invoices)) } label: { row }.buttonStyle(.plain)
                    }
                }
            }
        }
    }

    private var answers: some View {
        NoticeGroup(title: "Replies and follow-ups") {
            CardRows(rows: notices.replies) { reply in
                Button { open(.page(.automation)) } label: {
                    NoticeLine(title: reply.client, detail: reply.detail, icon: .reply, isNew: !before.contains(reply.id))
                }
                .buttonStyle(.plain)
            }
        }
    }

    private var openInvoice: some View {
        NoticeGroup(title: "On this device") {
            Button { open(.invoice) } label: {
                VayadRow(Text("Continue your invoice"), detail: draft.clientName.isEmpty ? Text("No client yet") : Text(verbatim: draft.clientName),
                         icon: .fileEdit, opens: true)
            }
            .buttonStyle(.plain).padding(.vertical, 6)
        }
    }
}

/// A named card of notices.
struct NoticeGroup<Content: View>: View {
    let title: LocalizedStringKey
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionHeading(title)
            content()
        }
        .card()
    }
}

/// One thing to look at. A red dot marks what is new since the bell was last opened.
private struct NoticeLine: View {
    let title: String
    let detail: String
    let icon: VayadIcon.Name
    let isNew: Bool
    var amount: String?

    var body: some View {
        HStack(spacing: Look.gap) {
            IconTile(icon).overlay(alignment: .topTrailing) {
                if isNew { NewDot().offset(x: 3, y: -3).accessibilityLabel("New") }
            }
            VayadRow(verbatim: title, detail: detail, opens: true) {
                if let amount { Text(verbatim: amount).monospacedDigit().foregroundStyle(Look.ink) }
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

private struct NewDot: View {
    var body: some View {
        Circle().fill(Look.late).frame(width: 10, height: 10).overlay { Circle().strokeBorder(Look.surface, lineWidth: 1.5) }
    }
}

/// Something that couldn't be checked. The lists that did load stay on the page.
private struct NoticeProblem: View {
    let words: LocalizedStringKey
    let retry: () async -> Void
    @State private var isTrying = false

    var body: some View {
        Beside {
            Text(words).vayadFont(.subheadline).foregroundStyle(Look.ink).fixedSize(horizontal: false, vertical: true)
        } trailing: {
            Button(isTrying ? "Trying…" : "Try again") {
                isTrying = true
                Task {
                    await retry()
                    isTrying = false
                }
            }
            .buttonStyle(.vayadQuiet).disabled(isTrying)
        }
        .card()
    }
}

/// The bell of the bar. A red badge counts what is new.
struct NoticesButton: View {
    let news: Int
    let open: () -> Void

    var body: some View {
        let bell = HeaderTool("Notifications", icon: .notifications, action: open)
            .accessibilityValue(news > 0 ? Text("\(news) new") : Text(verbatim: ""))
        if #available(iOS 26.0, macOS 26.0, *) {
            bell.badge(news)
        } else {
            bell.overlay(alignment: .topTrailing) {
                if news > 0 { Circle().fill(Look.late).frame(width: 9, height: 9).padding(.top, 7).padding(.trailing, 9) }
            }
        }
    }
}
