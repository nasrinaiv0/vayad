import Charts
import SwiftUI

struct ClientsView: View {
    @Environment(WorkspaceStore.self) private var store
    @State private var query = ""

    var body: some View {
        StateView(state: store.state, loadingLabel: "Loading clients…", retry: { await store.load() }) { data in
            List {
                Section { FictionalTag() }
                ForEach(data.clients.filter { query.isEmpty || ($0.name + " " + $0.email).localizedCaseInsensitiveContains(query) }) { client in
                    NavigationLink(value: client) {
                        HStack(spacing: 12) {
                            Text(String(client.name.prefix(1))).font(.headline).foregroundStyle(.white)
                                .frame(width: 40, height: 40).background(Color(hue: hue(client.name), saturation: 0.4, brightness: 0.55), in: Circle())
                            VStack(alignment: .leading, spacing: 2) {
                                Text(client.name).font(.body.weight(.semibold))
                                Text("\(client.invoiceCount) invoices · Last \(Dates.short(client.lastInvoiceDate))").font(.footnote).foregroundStyle(.secondary)
                            }
                            Spacer()
                            VStack(alignment: .trailing, spacing: 2) {
                                Text(Money.format(minor: client.collectedMinor, currency: currency(data))).font(.subheadline.monospacedDigit()).foregroundStyle(.green)
                                Text(client.outstandingMinor > 0 ? Money.format(minor: client.outstandingMinor, currency: currency(data)) + " due" : "Settled")
                                    .font(.caption.monospacedDigit()).foregroundStyle(client.outstandingMinor > 0 ? .orange : .secondary)
                            }
                        }
                    }
                }
            }
            .navigationDestination(for: DemoClient.self) { ClientDetailView(client: $0, currency: currency(data), timezone: data.timezone) }
        }
        .navigationTitle("Clients")
        .searchable(text: $query, prompt: "Clients, companies or email")
        .refreshable { await store.load() }
    }

    private func currency(_ data: DemoWorkspace) -> String { data.totals.first?.currency ?? "PHP" }
    private func hue(_ name: String) -> Double { Double(name.unicodeScalars.reduce(0) { ($0 * 31 + Int($1.value)) % 360 }) / 360 }
}

struct ClientDetailView: View {
    let client: DemoClient
    let currency: String
    let timezone: String

    var body: some View {
        List {
            Section {
                Grid(horizontalSpacing: 10, verticalSpacing: 10) {
                    GridRow {
                        KPICard(title: "Total invoiced", value: Money.format(minor: client.invoicedMinor, currency: currency), symbol: "doc.text")
                        KPICard(title: "Collected", value: Money.format(minor: client.collectedMinor, currency: currency), symbol: "checkmark.circle", tint: .green)
                    }
                    GridRow {
                        KPICard(title: "Outstanding", value: Money.format(minor: client.outstandingMinor, currency: currency), symbol: "clock", tint: client.outstandingMinor > 0 ? .orange : .secondary)
                        KPICard(title: "Avg. payment", value: client.avgDaysToPay.map { "\($0) days" } ?? "—", symbol: "calendar")
                    }
                }
                .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
            }
            Section("Collection history") {
                Chart(client.series, id: \.month) { point in
                    BarMark(x: .value("Month", point.month), y: .value("Collected", Money.chartValue(minor: point.collectedMinor, currency: currency)))
                        .foregroundStyle(.tint).cornerRadius(6)
                }
                .frame(height: 160)
            }
            Section("Activity") {
                ForEach(client.activity, id: \.self) { item in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.summary)
                        Text("\(item.invoiceNumber.map { $0 + " · " } ?? "")\(Dates.instant(item.at, timeZone: timezone)) · \(item.certainty.replacingOccurrences(of: "_", with: " ").capitalized)")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
        }
        .navigationTitle(client.name)
    }
}
