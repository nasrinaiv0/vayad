import SwiftUI

/// What clients still owe, what is late, and what was invoiced in a period. Each currency stands alone.
struct MoneyCard: View {
    let owed: LoadState<Receivables>
    @Bindable var figures: HomeFigures
    /// Goes to the invoices behind an amount.
    var open: ((InvoiceChoice) -> Void)?
    let retryOwed: () async -> Void
    let retry: () async -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHeading("Your money")
            stillOpen
            Divider().overlay(Look.hairline)
            Beside {
                Text("Invoiced").vayadFont(.body, .medium).accessibilityAddTraits(.isHeader)
            } trailing: { period }
            invoiced
        }
        .card()
        .onChange(of: figures.period) { Task { await retry() } }
    }

    // MARK: Still to come

    @ViewBuilder private var stillOpen: some View {
        switch owed {
        case .loading: LoadingLine(label: "Loading what is due")
        case .failed: MoneyProblem(words: "What is due couldn’t be loaded.", retry: retryOwed)
        case .ready(let report) where !report.money.isEmpty:
            ForEach(report.money, id: \.currency) { OwedAmounts(amount: $0, open: open) }
            if !report.clients.isEmpty {
                NavigationLink { OwedPage(report: report) } label: { VayadRow("See who owes you", icon: .people, opens: true) }.buttonStyle(.plain)
            }
        case .ready, .empty: Label("Nothing is due right now.", icon: .checkCircle).vayadFont(.subheadline).foregroundStyle(Look.muted)
        }
    }

    // MARK: Invoiced in a period

    private var period: some View {
        Picker("Invoiced in", selection: $figures.period) {
            Text("Last 7 days").tag(DraftTotals.Period.week)
            Text("Last 30 days").tag(DraftTotals.Period.month)
            Text("Last 90 days").tag(DraftTotals.Period.quarter)
        }
        .pickerStyle(.menu).labelsHidden().tint(Look.ink)
    }

    @ViewBuilder private var invoiced: some View {
        switch figures.totals {
        case .loading: LoadingLine(label: "Loading what you invoiced")
        case .failed(.signIn): MoneyProblem(words: "Sign in again to see your money.", retry: retry)
        case .failed(.tooMany): MoneyProblem(words: "That is more than Vayad can add up at once. Choose a shorter period.")
        case .failed(.unavailable): MoneyProblem(words: "What you invoiced couldn’t be loaded.", retry: retry)
        case .ready(let report):
            if report.currencies.isEmpty { Text("Nothing in this period.").vayadFont(.subheadline).foregroundStyle(Look.muted) }
            ForEach(report.currencies, id: \.currency) { InvoicedAmount(amount: $0) }
        }
    }
}

private struct InvoicedAmount: View {
    let amount: DraftTotals.Amount

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let total = amount.provisional_total {
                Text(verbatim: Money.format(string: total, currency: amount.currency)).vayadFont(.title3).lineLimit(1).minimumScaleFactor(0.5)
                Text(amount.complete_count == 1 ? "1 invoice" : "\(amount.complete_count) invoices").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
            if amount.legacy_count > 0 {
                Text(amount.legacy_count == 1 ? "1 older invoice in \(amount.currency) has no total" : "\(amount.legacy_count) older invoices in \(amount.currency) have no total")
                    .vayadFont(.footnote).foregroundStyle(Look.muted)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

private struct MoneyProblem: View {
    let words: LocalizedStringKey
    var retry: (() async -> Void)?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(words).vayadFont(.subheadline).foregroundStyle(Look.muted)
            if let retry { Button("Try again") { Task { await retry() } }.buttonStyle(.vayadQuiet) }
        }
    }
}

/// Everyone who owes something, with the way to each client's page.
struct OwedPage: View {
    let report: Receivables
    var place = String(localized: "Home")
    @State private var notice: WorkNotice?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Look.gap) {
                VStack(alignment: .leading, spacing: 12) { ForEach(report.money, id: \.currency) { OwedAmounts(amount: $0) } }.card()
                CardRows(rows: report.clients.enumerated().map { Owing(id: $0.offset, client: $0.element) }) { owing in
                    if let id = owing.client.id {
                        NavigationLink { ClientProfileView(id: id, name: owing.client.name ?? "") { notice = $0 } } label: { OwingClient(client: owing.client) }
                            .buttonStyle(.plain)
                    } else { OwingClient(client: owing.client) }
                }
                .card()
                Text("From your saved invoices and the payments you recorded.").vayadFont(.footnote).foregroundStyle(Look.muted)
                    .padding(.horizontal, 4)
            }
            .padding(16).frame(maxWidth: 720).frame(maxWidth: .infinity)
        }
        .background(Look.canvas)
        .innerPage("Owed to you", backTo: place)
        .workNotice($notice)
    }

    /// One client can owe in two currencies, so the place in the list tells the rows apart.
    private struct Owing: Identifiable {
        let id: Int
        let client: Receivables.Client
    }
}

private struct OwedAmounts: View {
    let amount: Receivables.Amount
    var open: ((InvoiceChoice) -> Void)?

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .top, spacing: 16) { figures }
            VStack(alignment: .leading, spacing: 10) { figures }
        }
    }

    @ViewBuilder private var figures: some View {
        choice(.overdue, "Overdue", amount.overdue, amount.overdue_count, tone: amount.overdue_count > 0 ? Look.late : Look.muted)
        choice(.due, "Due", amount.due, amount.due_count, tone: Look.muted)
    }

    /// An amount leads to its invoices. Nothing leads nowhere.
    @ViewBuilder private func choice(_ choice: InvoiceChoice, _ title: LocalizedStringKey, _ value: String, _ count: Int, tone: Color) -> some View {
        if let open, count > 0 {
            Button { open(choice) } label: { figure(title, value, count, tone: tone, opens: true) }.buttonStyle(.plain)
        } else { figure(title, value, count, tone: tone, opens: false) }
    }

    private func figure(_ title: LocalizedStringKey, _ value: String, _ count: Int, tone: Color, opens: Bool) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 4) {
                Text(title).vayadFont(.subheadline, .medium).foregroundStyle(tone)
                if opens { VayadIcon(.forward, size: 16).foregroundStyle(Look.muted) }
            }
            Text(Money.format(string: value, currency: amount.currency)).vayadFont(.title2).lineLimit(1).minimumScaleFactor(0.5)
                .contentTransition(.numericText())
            Text(count == 1 ? "1 invoice" : "\(count) invoices").vayadFont(.footnote).foregroundStyle(Look.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

private struct OwingClient: View {
    let client: Receivables.Client

    var body: some View {
        BalanceRow {
            HStack(spacing: Look.gap) {
                IconTile(client.isLate ? .clock : .calendar)
                if let name = client.name { Text(verbatim: name).vayadFont(.body, .medium).lineLimit(3) }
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
