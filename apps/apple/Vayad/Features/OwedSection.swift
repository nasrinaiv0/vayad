import SwiftUI

/// What clients owe, on Home. Overdue comes first, and each currency stands alone.
struct OwedSection: View {
    let state: LoadState<Receivables>
    let retry: () async -> Void

    var body: some View {
        switch state {
        case .loading: LoadingRows(label: "Checking what you’re owed…", count: 1)
        case .empty: EmptyView()
        case .failed(let message): CardProblem(title: "Owed to you", message: message, retry: retry)
        case .ready(let report): OwedCardOnHome(report: report)
        }
    }
}

private struct OwedCardOnHome: View {
    let report: Receivables

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHeading("Owed to you")
            if report.money.isEmpty {
                Label("Nobody owes you right now.", icon: .checkCircle).vayadFont(.subheadline).foregroundStyle(Look.muted)
            }
            ForEach(report.money, id: \.currency) { OwedAmounts(amount: $0) }
            if !report.clients.isEmpty {
                Divider().overlay(Look.hairline)
                NavigationLink { OwedPage(report: report) } label: { VayadRow("See who owes you", icon: .people, opens: true) }
                    .buttonStyle(.plain)
            }
        }
        .card()
    }
}

/// Everyone who owes something, with the way to each client's page.
struct OwedPage: View {
    let report: Receivables
    var place = String(localized: "Home")

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Look.gap) {
                VStack(alignment: .leading, spacing: 12) { ForEach(report.money, id: \.currency) { OwedAmounts(amount: $0) } }.card()
                CardRows(rows: report.clients.enumerated().map { Owing(id: $0.offset, client: $0.element) }) { owing in
                    if let id = owing.client.id {
                        NavigationLink { ClientProfileView(id: id, name: owing.client.name ?? "") } label: { OwingClient(client: owing.client) }
                            .buttonStyle(.plain)
                    } else { OwingClient(client: owing.client) }
                }
                .card()
                Text("From your saved estimates and the payments you recorded.").vayadFont(.footnote).foregroundStyle(Look.muted)
                    .padding(.horizontal, 4)
            }
            .padding(16).frame(maxWidth: 720).frame(maxWidth: .infinity)
        }
        .background(Look.canvas)
        .innerPage("Owed to you", backTo: place)
    }

    /// One client can owe in two currencies, so the place in the list tells the rows apart.
    private struct Owing: Identifiable {
        let id: Int
        let client: Receivables.Client
    }
}

private struct OwedAmounts: View {
    let amount: Receivables.Amount

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .top, spacing: 16) { figures }
            VStack(alignment: .leading, spacing: 10) { figures }
        }
    }

    @ViewBuilder private var figures: some View {
        figure("Overdue", amount.overdue, amount.overdue_count, tone: amount.overdue_count > 0 ? Look.late : Look.muted)
        figure("Due", amount.due, amount.due_count, tone: Look.muted)
    }

    private func figure(_ title: LocalizedStringKey, _ value: String, _ count: Int, tone: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).vayadFont(.subheadline, .medium).foregroundStyle(tone)
            Text(Money.format(string: value, currency: amount.currency)).vayadFont(.title2).fixedSize()
                .contentTransition(.numericText())
            Text(count == 1 ? "1 estimate" : "\(count) estimates").vayadFont(.footnote).foregroundStyle(Look.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

private struct OwingClient: View {
    let client: Receivables.Client

    var body: some View {
        BalanceRow {
            HStack(spacing: Look.gap) {
                IconTile(client.isLate ? .clock : .calendar)
                if let name = client.name { Text(verbatim: name).vayadFont(.body, .medium) }
                else { Text("Not in your clients").vayadFont(.body, .medium).foregroundStyle(Look.muted) }
            }
        } balance: {
            if client.isLate {
                Text("\(Money.format(string: client.overdue, currency: client.currency)) overdue").foregroundStyle(Look.late)
            }
            if client.due != Money.zero(currency: client.currency) {
                Text("\(Money.format(string: client.due, currency: client.currency)) due").foregroundStyle(Look.muted)
            }
        }
        .vayadFont(.subheadline, .semibold)
        .frame(minHeight: Look.control)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// A card that couldn't load, small enough to stand between others.
struct CardProblem: View {
    let title: LocalizedStringKey
    let message: String
    var retry: (() async -> Void)?
    @State private var trying = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionHeading(title)
            Text(message).vayadFont(.subheadline).foregroundStyle(Look.muted)
            if let retry {
                Button(trying ? "Trying…" : "Try again") {
                    trying = true
                    Task {
                        await retry()
                        trying = false
                    }
                }
                .buttonStyle(.vayadQuiet).disabled(trying)
            }
        }
        .card()
    }
}
