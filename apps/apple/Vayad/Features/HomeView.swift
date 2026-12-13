import Charts
import SwiftUI

struct HomeView: View {
    var onNewInvoice: () -> Void
    @Environment(WorkspaceStore.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var period: Period = .all
    enum Period: String, CaseIterable, Identifiable { case all = "All time", recent = "Last 30 days"; var id: Self { self } }

    var body: some View {
        ScrollView {
            StateView(state: store.state, loadingLabel: "Loading workspace…", retry: { await store.load() }) { data in
                if let totals = data.totals.first { overview(data, totals) }
            }
            .padding(.horizontal)
        }
        .navigationTitle("Home")
        .refreshable { await store.load() }
    }

    @ViewBuilder private func overview(_ data: DemoWorkspace, _ totals: CurrencyTotals) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            FictionalTag()
            VStack(alignment: .leading, spacing: 6) {
                let title = Text("Total collected").font(.subheadline).foregroundStyle(.secondary)
                let picker = Picker("Period", selection: $period) { ForEach(Period.allCases) { Text($0.rawValue).tag($0) } }
                    .pickerStyle(.menu).labelsHidden()
                ViewThatFits(in: .horizontal) {
                    HStack { title; Spacer(); picker }
                    VStack(alignment: .leading, spacing: 2) { title; picker }
                }
                Text(Money.format(minor: period == .all ? totals.collectedMinor : totals.collected30dMinor, currency: totals.currency))
                    .font(.largeTitle.weight(.semibold).monospacedDigit())
                    .contentTransition(reduceMotion ? .identity : .numericText())
                    .animation(reduceMotion ? nil : .easeOut(duration: 0.22), value: period)
                if let trend = totals.trendBp {
                    Text("\(Money.percent(basisPoints: trend)) vs. previous 30 days")
                        .font(.footnote.monospacedDigit()).foregroundStyle(.secondary)
                }
                Chart(totals.series, id: \.month) { point in
                    LineMark(x: .value("Month", point.month), y: .value("Collected", Money.chartValue(minor: point.collectedMinor, currency: totals.currency)))
                        .interpolationMethod(.monotone)
                        .foregroundStyle(.tint)
                    AreaMark(x: .value("Month", point.month), y: .value("Collected", Money.chartValue(minor: point.collectedMinor, currency: totals.currency)))
                        .interpolationMethod(.monotone)
                        .foregroundStyle(.tint.opacity(0.12))
                }
                .chartYAxis(.hidden)
                .frame(height: 110)
                .accessibilityLabel("Collections by month")
            }
            .padding(18)
            .background(.background.secondary, in: RoundedRectangle(cornerRadius: 24, style: .continuous))

            KPIGrid {
                KPICard(title: "Invoiced", value: Money.format(minor: totals.invoicedMinor, currency: totals.currency), symbol: "doc.text")
                KPICard(title: "Outstanding", value: Money.format(minor: totals.outstandingMinor, currency: totals.currency), symbol: "square.stack.3d.up", tint: .orange)
                KPICard(title: "Overdue", value: Money.format(minor: totals.overdueMinor, currency: totals.currency), symbol: "clock", tint: .red)
                KPICard(title: "Active clients", value: "\(data.activeClients)", symbol: "person.2")
            }

            Button(action: onNewInvoice) { Label("New invoice", systemImage: "doc.badge.plus").frame(maxWidth: .infinity) }
                .buttonStyle(VayadActionStyle(primary: true))

            Text("Recent invoices").font(.title3.weight(.semibold))
            VStack(spacing: 0) {
                ForEach(data.invoices.prefix(5)) { invoice in
                    NavigationLink(value: invoice) { InvoiceRow(invoice: invoice) }.buttonStyle(.plain)
                    Divider()
                }
            }
            if !data.upcoming.isEmpty {
                Text("Upcoming").font(.title3.weight(.semibold))
                ForEach(data.upcoming.prefix(4), id: \.self) { item in
                    Label { VStack(alignment: .leading) { Text(item.step).fontWeight(.medium); Text("\(item.invoiceNumber) · \(item.clientName) · \(Dates.instant(item.local, timeZone: data.timezone))").font(.footnote).foregroundStyle(.secondary) } }
                        icon: { Image(systemName: "calendar.badge.clock") }
                }
            }
        }
        .padding(.bottom, 24)
        .navigationDestination(for: DemoInvoice.self) { InvoiceDetailView(invoice: $0, timezone: data.timezone, seller: data.workspaceName) }
    }
}
