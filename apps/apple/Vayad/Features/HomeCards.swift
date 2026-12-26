import SwiftUI

/// The draft that is open on this device. One tap goes on with it.
struct ResumeCard: View {
    let draft: DraftStore
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            VayadRow(Text("Continue your draft"), detail: detail, icon: .draftFolder, tone: .accent, opens: true)
        }
        .buttonStyle(.plain).card()
    }

    private var detail: Text {
        let count = draft.lines.count, currency = draft.currency, client = draft.clientName
        if client.isEmpty { return count == 1 ? Text("No client yet · 1 item · \(currency)") : Text("No client yet · \(count) items · \(currency)") }
        return count == 1 ? Text("\(client) · 1 item · \(currency)") : Text("\(client) · \(count) items · \(currency)")
    }
}

/// One clear way to begin, for someone with little or nothing here yet.
struct StartCard: View {
    let title: LocalizedStringKey
    let text: LocalizedStringKey
    let start: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Beside {
                Text(title).vayadFont(.title2).accessibilityAddTraits(.isHeader)
            } trailing: { FoxChase().frame(width: 124, height: 76) }
            Text(text).vayadFont(.body).foregroundStyle(Look.muted)
            Button(action: start) { Label("New invoice", icon: .plus, size: 18) }.buttonStyle(.vayadPrimary).padding(.top, 4)
        }
        .card(padding: 20)
    }
}

/// Late and nearly due payments, from the same list as the bell. Nothing to do shows nothing.
struct AttentionCard: View {
    static let shown = 3
    let report: OwedAlerts
    let all: (() -> Void)?
    /// Where a payment goes that belongs to no saved client.
    let invoices: (() -> Void)?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionHeading("Needs attention") {
                if let all, report.alerts.count + report.more > Self.shown { Button("See all", action: all).buttonStyle(CardLink()) }
            }
            CardRows(rows: Array(report.alerts.prefix(Self.shown))) { alert in
                if let client = alert.client_id {
                    NavigationLink { ClientProfileView(id: client, name: alert.title) } label: { AlertRow(alert: alert) }.buttonStyle(.plain)
                } else if let invoices {
                    Button(action: invoices) { AlertRow(alert: alert) }.buttonStyle(.plain)
                } else { AlertRow(alert: alert) }
            }
        }
        .card()
    }
}

private struct AlertRow: View {
    let alert: OwedAlert

    var body: some View {
        VayadRow(verbatim: alert.title, detail: alert.detail, icon: alert.kind == .overdue ? .clock : .calendar) {
            Text(Money.format(string: alert.balance, currency: alert.currency))
        }
    }
}

/// What the saved drafts of one period add up to.
struct DraftTotalsCard: View {
    @Bindable var figures: HomeFigures
    let retry: () async -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHeading("Draft totals") {
                Picker("Draft period", selection: $figures.period) {
                    Text("Last 7 days").tag(DraftTotals.Period.week)
                    Text("Last 30 days").tag(DraftTotals.Period.month)
                    Text("Last 90 days").tag(DraftTotals.Period.quarter)
                }
                .pickerStyle(.menu).labelsHidden().tint(Look.ink)
            }
            switch figures.totals {
            case .loading: LoadingLine(label: "Loading draft totals")
            case .failed(let problem): TotalsProblem(problem: problem, retry: retry)
            case .ready(let report): TotalsReport(report: report)
            }
        }
        .card()
        .onChange(of: figures.period) { Task { await retry() } }
    }
}

private struct TotalsReport: View {
    let report: DraftTotals

    var body: some View {
        if report.currencies.isEmpty { Text("No saved drafts in this period.").vayadFont(.subheadline).foregroundStyle(Look.muted) }
        ForEach(report.currencies, id: \.currency) { amount in
            Beside(alignment: .firstTextBaseline) {
                Text(verbatim: amount.currency).vayadFont(.body).foregroundStyle(Look.inkSoft)
            } trailing: {
                VStack(alignment: .trailing, spacing: 2) {
                    total(amount).vayadFont(.title3)
                    Group {
                        if amount.complete_count > 0 { Text(amount.complete_count == 1 ? "1 draft" : "\(amount.complete_count) drafts") }
                        if amount.legacy_count > 0 {
                            Text(amount.legacy_count == 1 ? "1 older draft excluded" : "\(amount.legacy_count) older drafts excluded")
                        }
                    }
                    .vayadFont(.footnote).foregroundStyle(Look.muted)
                }
            }
            .accessibilityElement(children: .combine)
        }
        Text(report.personal_client_count == 1 ? "1 client across your account" : "\(report.personal_client_count) clients across your account")
            .vayadFont(.footnote).foregroundStyle(Look.muted)
    }

    private func total(_ amount: DraftTotals.Amount) -> Text {
        amount.provisional_total.map { Text(Money.format(string: $0, currency: amount.currency)) } ?? Text("No total")
    }
}

private struct TotalsProblem: View {
    let problem: HomeFigures.Problem
    let retry: () async -> Void

    var body: some View {
        Text(words).vayadFont(.subheadline).foregroundStyle(Look.muted)
        if problem != .tooMany { Button("Try again") { Task { await retry() } }.buttonStyle(.vayadQuiet) }
    }

    private var words: LocalizedStringKey {
        switch problem {
        case .signIn: "Sign in again to see private draft totals."
        case .tooMany: "This summary exceeds the limit. A shorter period can reduce the draft count. The client limit applies to the whole account."
        case .unavailable: "Draft totals are unavailable right now."
        }
    }
}

/// The newest copies of the last saved drafts. Each opens in the editor.
struct RecentDraftsCard: View {
    let drafts: HomeFigures.Drafts
    let open: ((UUID) -> Void)?
    let all: (() -> Void)?
    let retry: () async -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionHeading("Recent drafts") { if let all { Button("View all", action: all).buttonStyle(CardLink()) } }
            switch drafts {
            case .loading: LoadingLine(label: "Loading recent drafts")
            case .failed:
                Text("Your saved drafts could not be loaded.").vayadFont(.subheadline).foregroundStyle(Look.muted)
                Button("Try again") { Task { await retry() } }.buttonStyle(.vayadQuiet).padding(.top, 6)
            case .ready(let rows):
                if rows.isEmpty { Text("No active drafts.").vayadFont(.subheadline).foregroundStyle(Look.muted) }
                CardRows(rows: rows) { row in
                    if let open, row.summary != nil {
                        Button { open(row.id) } label: { RecentDraftRow(row: row) }.buttonStyle(.plain)
                    } else { RecentDraftRow(row: row) }
                }
            }
        }
        .card()
    }
}

/// Whose draft it is, its number and date, and its total.
private struct RecentDraftRow: View {
    let row: RecentDraft

    var body: some View {
        VayadRow(title, detail: detail, icon: .invoice) {
            if let summary = row.summary { Text(Money.format(string: summary.total, currency: row.currency)) }
        }
    }

    private var title: Text {
        guard let summary = row.summary else {
            return row.items == 1 ? Text("\(row.currency) draft · 1 item") : Text("\(row.currency) draft · \(row.items) items")
        }
        return summary.client.isEmpty ? Text("No client yet") : Text(verbatim: summary.client)
    }

    private var detail: Text {
        let date = Dates.moment(row.savedAt)?.formatted(date: .abbreviated, time: .shortened) ?? ""
        guard let summary = row.summary else { return Text("\(date) · Items only") }
        return Text(verbatim: summary.number.isEmpty ? date : "\(summary.number) · \(date)")
    }
}

/// The next steps that the cards above don't offer.
struct ShortcutsCard<Content: View>: View {
    let title: LocalizedStringKey
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).vayadFont(.headline).frame(minHeight: Look.control).padding(.horizontal, 4).accessibilityAddTraits(.isHeader)
            VStack(spacing: 0) { content() }.card(padding: 8)
        }
    }
}

struct ShortcutRow: View {
    private let label: ShortcutLabel
    private let action: () -> Void

    init(_ title: LocalizedStringKey, detail: LocalizedStringKey, icon: VayadIcon.Name, action: @escaping () -> Void) {
        label = ShortcutLabel(title, detail: detail, icon: icon)
        self.action = action
    }

    var body: some View { Button(action: action) { label }.buttonStyle(.plain) }
}

struct ShortcutLabel: View {
    private let title: LocalizedStringKey
    private let detail: LocalizedStringKey
    private let icon: VayadIcon.Name
    private let opens: Bool

    init(_ title: LocalizedStringKey, detail: LocalizedStringKey, icon: VayadIcon.Name, opens: Bool = true) {
        self.title = title
        self.detail = detail
        self.icon = icon
        self.opens = opens
    }

    var body: some View {
        HStack(spacing: 14) {
            VayadIcon(icon, size: 21).foregroundStyle(Look.link).padding(9.5)
                .background(Look.accent.opacity(0.24), in: RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous))
                .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).vayadFont(.body, .medium)
                Text(detail).vayadFont(.footnote).foregroundStyle(Look.muted)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if opens { VayadIcon(.forward, size: 18).foregroundStyle(Look.muted) }
        }
        .multilineTextAlignment(.leading)
        .padding(.horizontal, 8).padding(.vertical, 10)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// A quiet link in the heading of a card, such as "View all".
struct CardLink: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.vayadFont(.subheadline, .medium).foregroundStyle(Look.link)
            .frame(minHeight: Look.control).contentShape(Rectangle())
            .opacity(configuration.isPressed ? 0.6 : 1)
    }
}

/// Two quiet bars of the size of what is about to appear inside a card.
struct LoadingLine: View {
    let label: LocalizedStringKey

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Capsule().frame(width: 180, height: 20)
            Capsule().frame(width: 120, height: 12)
        }
        .foregroundStyle(Look.raised)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
    }
}
