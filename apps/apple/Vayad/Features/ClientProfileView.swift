import SwiftUI

/// One client, read only. Recording a payment and choosing a design happen on the web.
struct ClientProfileView: View {
    let id: UUID
    let name: String
    @Environment(NativeAccount.self) private var account
    @State private var state: LoadState<ClientProfile> = .loading

    var body: some View {
        List {
            StateView(state: state, loadingLabel: "Loading client…", retry: load) { ClientRecords(profile: $0) }
        }
        .navigationTitle(name)
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        guard let grant = account.grant else { return }
        do {
            let profile = try await ClientProfile.load(id, grant: grant)
            if !Task.isCancelled { state = .ready(profile) }
        } catch {
            guard !Task.isCancelled else { return }
            state = .failed(error as? APIError == .server(404) ? "This client is no longer in your directory." : "This client isn't available right now.")
        }
    }
}

struct ClientRecords: View {
    let profile: ClientProfile

    var body: some View {
        if !profile.email.isEmpty { Section("Email") { Text(profile.email).textSelection(.enabled) } }
        Section {
            if profile.money.isEmpty { Text("Nothing billed yet.").foregroundStyle(.secondary) }
            ForEach(profile.money, id: \.currency) { amount in
                LabeledContent("Overdue", value: Money.format(string: amount.overdue, currency: amount.currency))
                    .foregroundStyle(amount.overdue == Money.zero(currency: amount.currency) ? Color.primary : .red)
                LabeledContent("Due", value: Money.format(string: amount.due, currency: amount.currency))
                LabeledContent("Collected", value: Money.format(string: amount.collected, currency: amount.currency))
            }
        } header: { Text("Money") } footer: { Text("Collected is what you recorded. Vayad doesn't confirm payments.") }
        .monospacedDigit()
        if !profile.estimates.isEmpty {
            Section {
                ForEach(profile.estimates) { estimate in
                    BalanceRow {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(estimate.number ?? "Estimate")
                            Text("Due \(Dates.long(estimate.due_date))").font(.caption).foregroundStyle(.secondary)
                        }
                    } balance: {
                        Text(Money.format(string: estimate.shown, currency: estimate.currency)).monospacedDigit()
                        Text(estimate.state.label).font(.caption).foregroundStyle(estimate.state == .overdue ? Color.red : .secondary)
                    }
                    .accessibilityElement(children: .combine)
                }
            } header: { Text("Estimates") } footer: {
                if profile.estimate_count > profile.estimates.count {
                    Text("Showing the newest \(profile.estimates.count) of \(profile.estimate_count). The amounts above cover all of them.")
                }
            }
        }
        if !profile.activity.isEmpty {
            Section("Activity") {
                ForEach(Array(profile.activity.enumerated()), id: \.offset) { _, event in
                    BalanceRow {
                        Label {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(event.label) \(event.kind.label)")
                                Text(Dates.long(event.at)).font(.caption).foregroundStyle(.secondary)
                            }
                        } icon: { Image(systemName: event.kind.symbol).foregroundStyle(.secondary) }
                    } balance: {
                        if let amount = event.amount, let currency = event.currency {
                            Text(Money.format(string: amount, currency: currency)).font(.callout.monospacedDigit())
                        }
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
        Section {} footer: { Text("To record a payment or change this client's design, open Vayad on the web.") }
    }
}

private extension ClientProfile.Estimate.State {
    var label: String {
        switch self {
        case .due: "Due"
        case .partly_paid: "Partly paid"
        case .overdue: "Overdue"
        case .paid: "Paid"
        case .archived: "Archived"
        case .nothing_to_pay: "No amount"
        }
    }
}

private extension ClientProfile.Event.Kind {
    var label: String {
        switch self {
        case .saved: "saved"
        case .updated: "updated"
        case .payment: "payment recorded"
        case .reminder: "reminder sent"
        }
    }
    var symbol: String {
        switch self {
        case .saved: "doc.badge.plus"
        case .updated: "pencil"
        case .payment: "banknote"
        case .reminder: "envelope"
        }
    }
}
