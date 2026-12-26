import SwiftUI

/// Automation › Follow up automatically: the reminders that run, and what each client answered. It says where to turn
/// them on.
struct FollowUpSection: View {
    @Environment(NativeAccount.self) private var account
    @State private var desk = FollowUpDesk()
    @State private var open: FollowUps.Item?
    let tell: (WorkNotice) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionHeading("Follow up automatically") {
                if desk.isOn, let data = desk.data {
                    Toggle("Send follow-ups", isOn: Binding(get: { !data.paused }, set: { pause(!$0) }))
                        .labelsHidden().tint(.green).disabled(desk.isBusy)
                }
            }
            switch desk.shape {
            case .loading: LoadingLine(label: "Loading your follow-ups")
            case .failed(let message):
                Text(verbatim: message).vayadFont(.subheadline).foregroundStyle(Look.late)
                Button("Try again") { Task { await load() } }.buttonStyle(.vayadQuiet)
            case .ready: if let data = desk.data { ready(data) }
            }
        }
        .card()
        .task { await load() }
        .sheet(item: $open) { FollowUpSheet(item: $0, desk: desk).modifier(AppLockPrivacyCover()) }
    }

    @ViewBuilder private func ready(_ data: FollowUps) -> some View {
        if data.items.isEmpty {
            if desk.isOn {
                words("Nothing to follow up yet", "Follow-ups you start in Vayad on the web appear here too.")
            } else {
                words("Vayad reminds, reads the answer, and adjusts",
                      "It reads only that client’s emails, just before each reminder. Turn it on in Vayad on the web. Your follow-ups then appear here too.")
            }
        } else {
            CardRows(rows: data.items) { item in
                Button { open = item } label: { FollowUpRow(item: item) }.buttonStyle(.plain)
            }
            .opacity(data.paused ? 0.62 : 1)
        }
        ForEach(desk.stuck) { box in
            Text(verbatim: String(localized: "Reminders from \(box.address) are waiting. Turn them on again in Vayad on the web."))
                .vayadFont(.footnote).foregroundStyle(Look.late)
        }
        if !data.items.isEmpty, data.paused {
            Text("Everything is paused. No reminders go out.").vayadFont(.footnote).foregroundStyle(Look.muted)
        }
    }

    private func words(_ title: LocalizedStringKey, _ text: LocalizedStringKey) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).vayadFont(.body, .medium)
            Text(text).vayadFont(.subheadline).foregroundStyle(Look.muted)
        }
        .frame(maxWidth: 560, alignment: .leading)
    }

    private func load() async {
        if let grant = account.grant { await desk.load(account.service, grant) }
    }

    private func pause(_ paused: Bool) {
        guard let grant = account.grant else { return }
        Task {
            if let problem = await desk.pauseAll(paused, account.service, grant) { return tell(WorkNotice(verbatim: problem, isProblem: true)) }
            tell(WorkNotice(paused ? "All follow-ups are paused" : "Follow-ups are on"))
        }
    }
}

/// Who it is about, what happened last, and how much it is.
private struct FollowUpRow: View {
    let item: FollowUps.Item

    var body: some View {
        let summary = item.summary
        BalanceRow {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: item.client).vayadFont(.body, .semibold).foregroundStyle(item.status == .ended ? Look.inkSoft : Look.ink).lineLimit(3)
                Text(verbatim: summary.words).vayadFont(.footnote)
                    .foregroundStyle(summary.mood == .good ? Look.paid : summary.mood == .attention ? Look.late : Look.muted)
            }
        } balance: {
            Text(verbatim: item.amount).vayadFont(.subheadline, .semibold)
            Text(verbatim: item.label).vayadFont(.footnote).foregroundStyle(Look.muted)
        }
        .frame(minHeight: 48).contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
