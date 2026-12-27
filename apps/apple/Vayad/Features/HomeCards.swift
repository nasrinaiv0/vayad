import SwiftUI

/// The invoice that is open on this device. One tap goes on with it.
struct ResumeCard: View {
    let draft: DraftStore
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            VayadRow(Text("Continue your invoice"), detail: detail, icon: .draftFolder, tone: .accent, opens: true)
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
    /// Less room than this breaks the title into single words.
    @ScaledMetric(relativeTo: .title2) private var leastName: CGFloat = 150

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Look.gap) {
                    name.frame(minWidth: leastName, idealWidth: leastName, maxWidth: .infinity, alignment: .leading)
                    fox
                }
                VStack(alignment: .leading, spacing: 10) { fox; name }
            }
            Text(text).vayadFont(.body).foregroundStyle(Look.muted)
            Button(action: start) { Label("New invoice", icon: .plus, size: 18) }.buttonStyle(.vayadPrimary).padding(.top, 4)
        }
        .card(padding: 20)
    }

    private var name: some View { Text(title).vayadFont(.title2).accessibilityAddTraits(.isHeader) }
    private var fox: some View { FoxChase().frame(width: 124, height: 76) }
}

/// Late and nearly due payments, from the same list as the bell. Nothing to do shows nothing.
struct AttentionCard: View {
    static let shown = 3
    let payments: [OwedAlert]
    /// How many the list leaves out.
    let more: Int
    let all: (() -> Void)?
    /// Where a payment goes that belongs to no saved client.
    let invoices: (() -> Void)?
    let tell: (WorkNotice) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionHeading("Needs attention") {
                if let all, payments.count + more > Self.shown { Button("See all", action: all).buttonStyle(CardLink()) }
            }
            CardRows(rows: Array(payments.prefix(Self.shown))) { alert in
                if let client = alert.client_id {
                    NavigationLink { ClientProfileView(id: client, name: alert.title, tell: tell) } label: { AlertRow(alert: alert) }.buttonStyle(.plain)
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

/// The invoices that were saved last, each with what is left to pay. Each opens in the editor.
struct RecentInvoicesCard: View {
    let invoices: HomeFigures.Invoices
    let open: ((UUID) -> Void)?
    let all: (() -> Void)?
    let retry: () async -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionHeading("Recent invoices") { if let all { Button("See all", action: all).buttonStyle(CardLink()) } }
            switch invoices {
            case .loading: LoadingLine(label: "Loading recent invoices")
            case .failed:
                Text("Your invoices couldn’t be loaded.").vayadFont(.subheadline).foregroundStyle(Look.muted)
                Button("Try again") { Task { await retry() } }.buttonStyle(.vayadQuiet).padding(.top, 6)
            case .ready(let rows):
                if rows.isEmpty { Text("Your saved invoices show up here.").vayadFont(.subheadline).foregroundStyle(Look.muted) }
                CardRows(rows: rows) { invoice in
                    if let open {
                        Button { open(invoice.id) } label: { InvoiceRow(line: invoice.line) }.buttonStyle(.plain)
                    } else { InvoiceRow(line: invoice.line) }
                }
            }
        }
        .card()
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
