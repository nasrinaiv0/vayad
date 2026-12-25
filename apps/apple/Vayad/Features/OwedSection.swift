import SwiftUI

/// What clients owe, on Home. Overdue comes first, and each currency stands alone.
struct OwedSection: View {
    let state: LoadState<Receivables>
    let retry: () async -> Void

    var body: some View {
        Section {
            switch state {
            case .loading:
                HStack(spacing: 10) { ProgressView(); Text("Checking what you're owed…").foregroundStyle(.secondary) }.frame(minHeight: 44)
            case .empty: EmptyView()
            case .failed(let message):
                Text(message).foregroundStyle(.secondary)
                Button("Try again") { Task { await retry() } }.tint(Color.primary)
            case .ready(let report):
                if report.money.isEmpty {
                    Label("All clear. Nobody owes you right now.", systemImage: "checkmark.circle").foregroundStyle(.secondary)
                }
                ForEach(report.money, id: \.currency) { OwedAmounts(amount: $0) }
                ForEach(Array(report.clients.enumerated()), id: \.offset) { _, client in
                    if let id = client.id {
                        NavigationLink { ClientProfileView(id: id, name: client.name ?? "Client") } label: { OwingClient(client: client) }
                    } else { OwingClient(client: client) }
                }
            }
        } header: { Text("Owed to you") } footer: {
            if case .ready(let report) = state, !report.money.isEmpty {
                Text("From your saved estimates and the payments you recorded.")
            }
        }
    }
}

private struct OwedAmounts: View {
    let amount: Receivables.Amount

    var body: some View {
        let late = amount.overdue_count > 0
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .top, spacing: 16) { figures(late) }
            VStack(alignment: .leading, spacing: 10) { figures(late) }
        }
        .padding(.vertical, 4)
    }

    @ViewBuilder private func figures(_ late: Bool) -> some View {
        figure("Overdue", amount.overdue, amount.overdue_count, tint: late ? .red : .secondary)
        figure("Due", amount.due, amount.due_count, tint: .secondary)
    }

    private func figure(_ title: String, _ value: String, _ count: Int, tint: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.subheadline).foregroundStyle(tint)
            Text(Money.format(string: value, currency: amount.currency)).font(.title2.weight(.semibold)).monospacedDigit().fixedSize()
                .contentTransition(.numericText())
            Text(count == 1 ? "1 estimate" : "\(count) estimates").font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

private struct OwingClient: View {
    let client: Receivables.Client

    var body: some View {
        BalanceRow {
            Text(client.name ?? "Not in your clients").foregroundStyle(client.name == nil ? .secondary : .primary)
        } balance: {
            if client.isLate {
                Text("\(Money.format(string: client.overdue, currency: client.currency)) overdue").foregroundStyle(.red)
            }
            if client.due != Money.zero(currency: client.currency) {
                Text("\(Money.format(string: client.due, currency: client.currency)) due").foregroundStyle(.secondary)
            }
        }
        .font(.callout.monospacedDigit())
        .frame(minHeight: 32)
        .accessibilityElement(children: .combine)
    }
}
