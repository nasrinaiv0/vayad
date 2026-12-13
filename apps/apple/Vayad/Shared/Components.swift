import SwiftUI

/// App-owned actions keep the same touch target, even when the label wraps.
struct VayadActionStyle: ButtonStyle {
    private let primary: Bool
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    init(primary: Bool = false) { self.primary = primary }

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.callout.weight(.semibold))
            .symbolRenderingMode(.hierarchical)
            .foregroundStyle(primary ? Color.black : Color.primary)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 16).padding(.vertical, 10)
            .frame(minHeight: 44)
            .background(primary ? Color("AccentColor") : Color.primary.opacity(0.08),
                        in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .contentShape(Rectangle())
            .opacity(isEnabled ? (configuration.isPressed ? 0.86 : 1) : 0.55)
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.98 : 1)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.14), value: configuration.isPressed)
    }
}

struct StatusBadge: View {
    let status: InvoiceStatus
    var body: some View {
        Text(status.label)
            .font(.caption.weight(.medium))
            .padding(.horizontal, 8).padding(.vertical, 3)
            .foregroundStyle(.primary)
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

private struct RecordIcon: View {
    let symbol: String
    var tint: Color = .secondary

    var body: some View {
        Image(systemName: symbol)
            .font(.body.weight(.medium))
            .symbolRenderingMode(.hierarchical)
            .foregroundStyle(tint)
            .frame(minWidth: 36, minHeight: 36)
            .background(tint.opacity(0.12), in: RoundedRectangle(cornerRadius: 11, style: .continuous))
            .accessibilityHidden(true)
    }
}

struct KPIGrid<Content: View>: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    @ViewBuilder let content: () -> Content

    var body: some View {
        let column = GridItem(typeSize.isAccessibilitySize ? .flexible() : .adaptive(minimum: 160), spacing: 10)
        LazyVGrid(columns: [column], spacing: 10, content: content)
    }
}

struct KPICard: View {
    let title: String
    let value: String
    let symbol: String
    var tint: Color = .secondary
    var body: some View {
        let icon = RecordIcon(symbol: symbol, tint: tint)
        let name = Text(title).font(.footnote).foregroundStyle(.secondary)
        let amount = Text(value).font(.headline.monospacedDigit())
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 10) {
                icon
                VStack(alignment: .leading, spacing: 2) {
                    name
                    amount
                }
            }
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 6) { icon; name }
                amount
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// Let the amount move below the identity when the available width or text size requires it.
struct BalanceRow<Identity: View, Balance: View>: View {
    @ViewBuilder let identity: () -> Identity
    @ViewBuilder let balance: () -> Balance

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 10) {
                identity()
                Spacer(minLength: 0)
                VStack(alignment: .trailing, spacing: 4) { balance() }
            }
            VStack(alignment: .leading, spacing: 6) {
                identity()
                balance()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct InvoiceRow: View {
    let invoice: DemoInvoice
    var body: some View {
        BalanceRow {
            HStack(spacing: 10) {
                RecordIcon(symbol: "doc.text")
                VStack(alignment: .leading, spacing: 2) {
                    Text(invoice.clientName).font(.body.weight(.medium))
                    Text("\(invoice.number) · \(Dates.short(invoice.issueDate))").font(.footnote.monospacedDigit()).foregroundStyle(.secondary)
                }
            }
        } balance: {
            Text(Money.format(minor: invoice.totalMinor, currency: invoice.currency)).font(.body.weight(.semibold).monospacedDigit())
            StatusBadge(status: invoice.status)
        }
        .padding(.vertical, 6)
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
                Button("Try again") { Task { await retry() } }.buttonStyle(VayadActionStyle())
            }
        case .ready(let value): content(value)
        }
    }
}
