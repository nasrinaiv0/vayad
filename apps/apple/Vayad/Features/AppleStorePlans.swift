#if os(iOS)
import SwiftUI

/// Selection shows the exact price again. The separate button opens Apple's confirmation sheet.
struct AppleStorePlans: View {
    @Environment(NativeAccount.self) private var account
    let checkout: AppleCheckout
    @State private var selected: AppleOffer?

    private var testing: Bool { checkout.mode == .test }

    var body: some View {
        let selectionID = checkout.selectionID
        if checkout.status != .hidden, checkout.mode != nil {
            SettingsGroup(testing ? "Vayad Premium · TestFlight" : "Vayad Premium") {
                if testing {
                    SettingsText("This sandbox purchase tests checkout only. There is no real charge. It does not change your live plan.")
                }
                if checkout.restoreOnly {
                    SettingsText("You can restore an earlier purchase with the Apple Account you paid with.")
                } else if !checkout.offers.isEmpty {
                    choices(selectionID)
                }
                if let message {
                    Text(message).vayadFont(.subheadline, .medium).foregroundStyle(Look.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityLabel(Text(message))
                }
                if checkout.status == .unavailable && !checkout.restoreOnly {
                    Button("Reload prices") { account.appleStore.start(account, retry: true) }
                        .buttonStyle(.vayadQuiet).disabled(checkout.busy)
                }
                Button("Restore Purchases") {
                    Task { await checkout.restore(selectionID: selectionID) }
                }
                .buttonStyle(.vayadQuiet).disabled(checkout.busy)
            }
            .onChange(of: checkout.offers) { selected = nil }
            .onChange(of: checkout.canBuy) { selected = nil }
        }
    }

    @ViewBuilder private func choices(_ selectionID: UUID) -> some View {
        SettingsText("Premium includes invoice designs, cloud storage, sharing, automation and personalized email support.")
        ForEach(checkout.offers, id: \.product) { offer in
            let chosen = selected == offer
            Button { selected = offer } label: {
                VayadRow(offer.term == .annual ? "Annual subscription" : "Monthly subscription",
                         detail: offer.term == .annual ? "\(offer.price) per year" : "\(offer.price) per month",
                         icon: chosen ? .checkCircle : .calendar, tone: chosen ? .accent : .neutral)
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(chosen ? .isSelected : [])
            .disabled(!checkout.canBuy)
        }
        if testing {
            SettingsText("Test subscriptions renew automatically until canceled in your Apple Account. Test renewals run faster.")
        } else {
            SettingsText("Apple charges your Apple Account when you confirm. Your subscription renews automatically for the same period unless you cancel at least 24 hours before renewal. Manage or cancel in your Apple Account.")
        }
        if let selected, checkout.canBuy, checkout.offers.contains(selected) {
            Button {
                Task { await checkout.buy(selected, selectionID: selectionID) }
            } label: {
                Text(action(selected)).frame(maxWidth: .infinity).fixedSize(horizontal: false, vertical: true)
            }
            .buttonStyle(.vayadPrimary)
            .accessibilityHint("Opens the App Store for confirmation.")
        }
    }

    private func action(_ offer: AppleOffer) -> LocalizedStringKey {
        if testing { return offer.term == .annual ? "Test annual subscription" : "Test monthly subscription" }
        return offer.term == .annual ? "Subscribe for \(offer.price) per year" : "Subscribe for \(offer.price) per month"
    }

    private var message: LocalizedStringKey? {
        switch checkout.status {
        case .ready, .hidden: nil
        case .loading: "Checking prices and previous purchases…"
        case .purchasing: "Waiting for the App Store…"
        case .restoring: "Checking your purchases…"
        case .changed: "The price changed. Review it and choose again."
        case .unavailable: "Prices are unavailable. Check your connection or restore a previous purchase."
        case .pending: "Waiting for Apple to approve this purchase."
        case .cancelled: "You canceled checkout."
        case .empty: testing ? "No test purchases were found for this Apple Account." : "No current purchases were found for this Apple Account."
        case .verified(.annual): testing ? "Annual test subscription verified. Your live plan is unchanged." : "Annual subscription verified."
        case .verified(.monthly): testing ? "Monthly test subscription verified. Your live plan is unchanged." : "Monthly subscription verified."
        case .inactive: testing ? "This test subscription is no longer active." : "This Apple subscription is no longer active."
        case .wrongAccount: "Sign in to the Vayad account that made the purchase."
        case .retry: "We couldn’t verify your purchase. Check your connection and choose Restore Purchases."
        }
    }
}
#endif
