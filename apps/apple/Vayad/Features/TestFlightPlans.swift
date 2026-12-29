#if os(iOS)
import SwiftUI

/// StoreKit owns the confirmation and localized price. This section is absent outside an approved sandbox login.
struct TestFlightPlans: View {
    @Environment(NativeAccount.self) private var account
    let checkout: AppleCheckout

    var body: some View {
        if checkout.status != .hidden {
            SettingsGroup("Vayad Premium · TestFlight") {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Test a subscription").vayadFont(.headline)
                    Text("Premium includes invoice designs, cloud storage, sharing and automation.")
                    Text("This sandbox purchase tests checkout only. There is no real charge. It does not change your live plan.")
                    Text("Subscriptions renew automatically until canceled in your Apple Account. Test renewals run faster.")
                }
                .vayadFont(.subheadline).foregroundStyle(Look.inkSoft)
                .fixedSize(horizontal: false, vertical: true)
                ForEach(checkout.offers, id: \.product) { offer in
                    Button {
                        Task { await checkout.buy(offer.term) }
                    } label: {
                        VStack(spacing: 2) {
                            Text(offer.term == .annual ? "Test annual subscription" : "Test monthly subscription")
                            if offer.term == .annual { Text("\(offer.price) per year") }
                            else { Text("\(offer.price) per month") }
                        }
                        .frame(maxWidth: .infinity)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                    }
                    .buttonStyle(.vayadPrimary).disabled(!checkout.canBuy)
                }
                if let message {
                    Text(message).vayadFont(.subheadline).foregroundStyle(Look.inkSoft)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityLabel(Text(message))
                }
                if checkout.offers.isEmpty && !checkout.busy {
                    Button("Reload prices") { account.testFlight.start(account, retry: true) }
                        .buttonStyle(.vayadQuiet)
                }
                Button("Restore Purchases") { Task { await checkout.restore() } }
                    .buttonStyle(.vayadQuiet).disabled(checkout.busy)
            }
        }
    }

    private var message: LocalizedStringKey? {
        switch checkout.status {
        case .ready, .hidden: nil
        case .loading: "Checking prices and previous purchases…"
        case .purchasing: "Waiting for the App Store…"
        case .restoring: "Checking your purchases…"
        case .changed: "The price changed. Review it before you continue."
        case .unavailable: "Test prices are unavailable. Check your connection or restore a previous purchase."
        case .pending: "Waiting for Apple to approve this purchase."
        case .cancelled: "You canceled checkout."
        case .empty: "No test purchases were found for this Apple Account."
        case .verified(.annual): "Annual test subscription verified. Your live plan is unchanged."
        case .verified(.monthly): "Monthly test subscription verified. Your live plan is unchanged."
        case .inactive: "This test subscription is no longer active."
        case .wrongAccount: "Sign in to the Vayad account that made the purchase."
        case .retry: "We couldn’t verify your purchase. Check your connection and choose Restore Purchases."
        }
    }
}
#endif
