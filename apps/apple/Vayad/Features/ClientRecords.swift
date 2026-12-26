import SwiftUI

/// Collected, due and overdue. Currencies are never added together.
struct ClientMoney: View {
    let profile: ClientProfile

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            let own = DraftDefaults.read().currency
            ForEach(profile.money.isEmpty ? [.init(currency: own, collected: Money.zero(currency: own), due: Money.zero(currency: own), overdue: Money.zero(currency: own))]
                    : profile.money, id: \.currency) { amount in
                VStack(spacing: 0) {
                    figure("Collected", amount.collected, amount.currency, .paid, large: true)
                    Divider().overlay(Look.hairline)
                    Beside(alignment: .top) { figure("Due", amount.due, amount.currency, .due) } trailing: {
                        figure("Overdue", amount.overdue, amount.currency, .late)
                    }
                }
                .card(padding: 0)
            }
            Text("From your saved estimates and the payments you record here.").vayadFont(.footnote).foregroundStyle(Look.muted).padding(.horizontal, 4)
        }
    }

    private func figure(_ title: LocalizedStringKey, _ value: String, _ currency: String, _ tone: Tone, large: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 7) {
                Circle().fill(tone.ink).frame(width: 8, height: 8)
                Text(title).vayadFont(.subheadline).foregroundStyle(Look.muted)
            }
            Text(Money.format(string: value, currency: currency)).vayadFont(large ? .title : .title3)
                .foregroundStyle(value == Money.zero(currency: currency) ? Look.ink : tone.ink)
                .lineLimit(1).minimumScaleFactor(0.5).contentTransition(.numericText())
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16).padding(.vertical, 14)
        .accessibilityElement(children: .combine)
    }
}

/// The client's estimates and what happened with them. An open estimate takes a payment.
struct ClientRecords: View {
    private enum Part { case estimates, activity }
    let profile: ClientProfile
    var busy = false
    var pay: (ClientProfile.Estimate) -> Void = { _ in }
    var remove: (UUID) -> Void = { _ in }
    @State private var part = Part.estimates

    var body: some View {
        VStack(spacing: 10) {
            Picker("History", selection: $part) {
                Text("Estimates").tag(Part.estimates)
                Text("Activity").tag(Part.activity)
            }
            .pickerStyle(.segmented).labelsHidden()
            if part == .estimates { estimates } else { activity }
        }
    }

    @ViewBuilder private var estimates: some View {
        if profile.estimates.isEmpty {
            EmptyState("No estimates yet", text: "Create one with New invoice and save it. It appears here with its balance.").card()
        } else {
            CardRows(rows: profile.estimates) { estimate in
                if estimate.isOpen {
                    Button { pay(estimate) } label: { EstimateRow(estimate: estimate) }
                        .buttonStyle(.plain).accessibilityHint("Records a payment")
                } else { EstimateRow(estimate: estimate) }
            }
            .card()
            Group {
                if profile.estimate_count > profile.estimates.count {
                    Text("The latest \(profile.estimates.count) of \(profile.estimate_count). Tap an open estimate to record a payment.")
                } else { Text("Tap an open estimate to record a payment.") }
            }
            .vayadFont(.footnote).foregroundStyle(Look.muted)
        }
    }

    @ViewBuilder private var activity: some View {
        if profile.activity.isEmpty {
            EmptyState("No activity yet", text: "Saved estimates, payments and reminders are listed here.").card()
        } else {
            CardRows(rows: profile.activity.enumerated().map { Happened(id: $0.offset, event: $0.element) }) { row in
                EventRow(event: row.event, busy: busy, remove: remove)
            }
            .card()
        }
    }

    private struct Happened: Identifiable {
        let id: Int
        let event: ClientProfile.Event
    }
}

private struct EstimateRow: View {
    let estimate: ClientProfile.Estimate

    var body: some View {
        BalanceRow {
            VStack(alignment: .leading, spacing: 2) {
                if let number = estimate.number, !number.isEmpty { Text(verbatim: number).vayadFont(.body, .medium) }
                else { Text("Estimate").vayadFont(.body, .medium) }
                Text("\(Dates.long(estimate.issue_date)) · Due \(Dates.short(estimate.due_date))").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
        } balance: {
            Text(Money.format(string: estimate.shown, currency: estimate.currency)).vayadFont(.body, .semibold)
            StatusChip(estimate.state.label, tone: estimate.state.tone)
        }
        .frame(minHeight: 48).contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

private struct EventRow: View {
    let event: ClientProfile.Event
    let busy: Bool
    let remove: (UUID) -> Void

    var body: some View {
        BalanceRow {
            HStack(alignment: .top, spacing: Look.gap) {
                IconTile(event.kind.icon, tone: event.kind == .payment ? .paid : .neutral)
                VStack(alignment: .leading, spacing: 2) {
                    title.vayadFont(.body, .medium)
                    when.vayadFont(.footnote).foregroundStyle(Look.muted)
                }
            }
            .accessibilityElement(children: .combine)
        } balance: {
            if let amount = event.amount, let currency = event.currency {
                Text(Money.format(string: amount, currency: currency)).vayadFont(.subheadline, .semibold)
            }
            if let payment = event.payment_id {
                Button("Remove") { remove(payment) }.buttonStyle(CardLink()).disabled(busy)
                    .accessibilityLabel("Remove this payment for \(event.label)")
            }
        }
        .frame(minHeight: 48)
    }

    private var title: Text {
        switch event.kind {
        case .saved: Text("\(event.label) saved")
        case .updated: Text("\(event.label) updated")
        case .payment: Text("\(event.label) payment recorded")
        case .reminder: Text("\(event.label) reminder sent")
        }
    }

    private var when: Text {
        if event.kind == .payment, let day = event.paid_on { return Text("Paid \(Dates.long(day))") }
        return Text(Dates.moment(event.at)?.formatted(date: .abbreviated, time: .shortened) ?? Dates.long(event.at))
    }
}

extension ClientProfile.Estimate {
    /// Something is left to pay, so a payment can be recorded.
    var isOpen: Bool { [.due, .partly_paid, .overdue].contains(state) }
}

private extension ClientProfile.Estimate.State {
    var label: LocalizedStringKey {
        switch self {
        case .due: "Due"
        case .partly_paid: "Partly paid"
        case .overdue: "Overdue"
        case .paid: "Paid"
        case .archived: "Archived"
        case .nothing_to_pay: "No amount"
        }
    }
    var tone: Tone {
        switch self {
        case .due, .partly_paid: .due
        case .overdue: .late
        case .paid: .paid
        case .archived, .nothing_to_pay: .neutral
        }
    }
}

private extension ClientProfile.Event.Kind {
    var icon: VayadIcon.Name {
        switch self {
        case .saved: .fileAdd
        case .updated: .fileEdit
        case .payment: .wallet
        case .reminder: .mail
        }
    }
}
