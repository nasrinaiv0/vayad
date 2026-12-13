import SwiftUI

struct StatusBadge: View {
    let status: InvoiceStatus
    var body: some View {
        Text(status.label)
            .font(.caption2.weight(.semibold))
            .padding(.horizontal, 8).padding(.vertical, 3)
            .foregroundStyle(tint)
            .background(tint.opacity(0.14), in: Capsule())
            .accessibilityLabel("Status: \(status.label)")
    }
    private var tint: Color {
        switch status {
        case .paid, .ready: .green
        case .sent: .blue
        case .partiallyPaid: .orange
        case .overdue: .red
        case .draft, .void: .secondary
        }
    }
}

struct KPICard: View {
    let title: String
    let value: String
    let symbol: String
    var tint: Color = .secondary
    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: symbol)
                .font(.headline)
                .foregroundStyle(tint)
                .frame(width: 36, height: 36)
                .background(tint.opacity(0.12), in: RoundedRectangle(cornerRadius: 11, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.footnote).foregroundStyle(.secondary)
                Text(value).font(.headline.monospacedDigit()).foregroundStyle(tint == .secondary ? .primary : tint)
                    .lineLimit(1).minimumScaleFactor(0.75)
            }
            Spacer(minLength: 0)
        }
        .padding(14)
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

struct InvoiceRow: View {
    let invoice: DemoInvoice
    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "doc.text")
                .foregroundStyle(.secondary)
                .frame(width: 38, height: 38)
                .background(.fill.tertiary, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text(invoice.clientName).font(.body.weight(.semibold)).lineLimit(1)
                Text("\(invoice.number) · \(Dates.short(invoice.issueDate))").font(.footnote).foregroundStyle(.secondary)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 4) {
                Text(Money.format(minor: invoice.totalMinor, currency: invoice.currency)).font(.body.weight(.semibold).monospacedDigit())
                StatusBadge(status: invoice.status)
            }
        }
        .padding(.vertical, 2)
    }
}

struct FictionalTag: View {
    var body: some View {
        Label("Fictional sample data", systemImage: "info.circle")
            .font(.caption).foregroundStyle(.secondary)
    }
}

struct StateView<Value, Content: View>: View {
    let state: LoadState<Value>
    let loadingLabel: LocalizedStringKey
    var retry: () async -> Void = {}
    @ViewBuilder let content: (Value) -> Content
    var body: some View {
        switch state {
        case .loading:
            ProgressView(loadingLabel)
                .progressViewStyle(DocumentLoadingStyle())
                .frame(maxWidth: .infinity, minHeight: 240)
        case .empty:
            ContentUnavailableView("Nothing here yet", systemImage: "tray",
                                   description: Text("Issued invoices appear here once issuance is enabled for your workspace."))
        case .failed(let message):
            ContentUnavailableView {
                Label("Something went wrong", systemImage: "exclamationmark.triangle")
            } description: { Text(message) } actions: {
                Button("Try again") { Task { await retry() } }.buttonStyle(.borderedProminent)
            }
        case .ready(let value): content(value)
        }
    }
}
