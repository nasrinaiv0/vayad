import SwiftUI

/// What the bell opens: saved estimates that are overdue or due within three days.
struct NoticesView: View {
    let notices: NoticeStore
    let retry: () async -> Void
    /// What was new when the sheet opened keeps its mark until it closes.
    @State private var before: Set<String>
    @Environment(\.dismiss) private var dismiss

    init(notices: NoticeStore, retry: @escaping () async -> Void) {
        self.notices = notices
        self.retry = retry
        _before = State(initialValue: notices.seen)
    }

    var body: some View {
        content
            .navigationTitle("Notifications")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .onChange(of: notices.news, initial: true) { notices.markSeen() }
            .task { await retry() }
    }

    @ViewBuilder private var content: some View {
        switch notices.state {
        case .loading:
            ProgressView("Checking for notifications…").frame(maxWidth: .infinity, maxHeight: .infinity)
        case .empty:
            ContentUnavailableView {
                Label("You’re all caught up", systemImage: "bell")
            } description: {
                Text("With Premium, overdue and upcoming payments show here.")
            } actions: {
                NavigationLink("Compare plans") { PlanView() }.tint(Color.primary)
            }
        case .failed(let message):
            ContentUnavailableView {
                Label("Couldn’t check", systemImage: "wifi.exclamationmark")
            } description: {
                Text(message)
            } actions: {
                Button("Try again") { Task { await retry() } }.tint(Color.primary)
            }
        case .ready(let report):
            if report.alerts.isEmpty {
                ContentUnavailableView("You’re all caught up", systemImage: "bell",
                                       description: Text("Overdue and upcoming payments show here."))
            } else {
                List {
                    group("Overdue", report.overdue, symbol: "clock")
                    group("Due soon", report.upcoming, symbol: "calendar.badge.clock")
                    if report.more > 0 {
                        Text(report.more == 1 ? "1 more isn’t shown here." : "\(report.more) more aren’t shown here.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }
                .refreshable { await retry() }
            }
        }
    }

    @ViewBuilder private func group(_ title: LocalizedStringKey, _ alerts: [OwedAlert], symbol: String) -> some View {
        if !alerts.isEmpty {
            Section(title) {
                ForEach(alerts) { alert in
                    let row = NoticeRow(alert: alert, symbol: symbol, isNew: !before.contains(alert.id))
                    if let client = alert.client_id {
                        NavigationLink { ClientProfileView(id: client, name: alert.title) } label: { row }
                    } else { row }
                }
            }
        }
    }
}

private struct NoticeRow: View {
    let alert: OwedAlert
    let symbol: String
    let isNew: Bool

    var body: some View {
        BalanceRow {
            HStack(spacing: 12) {
                Image(systemName: symbol).foregroundStyle(alert.kind == .overdue ? Color.red : .secondary)
                    .frame(width: 24).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        if isNew { Circle().fill(.red).frame(width: 8, height: 8).accessibilityLabel("New") }
                        Text(alert.title).fontWeight(.semibold)
                    }
                    Text(alert.detail).font(.subheadline).foregroundStyle(.secondary)
                }
            }
        } balance: {
            Text(Money.format(string: alert.balance, currency: alert.currency)).fontWeight(.semibold).monospacedDigit()
        }
        .frame(minHeight: 44)
        .accessibilityElement(children: .combine)
    }
}

/// Apple's own bell. It gains a red badge while something is new.
struct NoticesButton: View {
    let news: Int
    let open: () -> Void

    var body: some View {
        // From iOS 26 toolbars draw every symbol in one colour, which turned the badge inside the symbol black.
        if #available(iOS 26.0, macOS 26.0, *) {
            button("bell").badge(news)
        } else {
            button(news > 0 ? "bell.badge" : "bell")
        }
    }

    private func button(_ symbol: String) -> some View {
        Button(action: open) {
            Label("Notifications", systemImage: symbol)
                .symbolRenderingMode(.multicolor)
                .contentTransition(.symbolEffect(.replace))
        }
        .accessibilityValue(news > 0 ? "\(news) new" : "")
    }
}
