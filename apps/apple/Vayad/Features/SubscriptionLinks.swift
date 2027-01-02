import SwiftUI

/// The standard App Store license and the service terms cover different agreements.
struct SubscriptionLinks: View {
    var body: some View {
        Group {
            Link("Terms of Use (EULA)", destination: URL(string: "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/")!)
                .accessibilityHint("Opens Apple’s standard app license.")
            Link("Privacy Policy", destination: URL(string: "https://vayad.nasrinai.com/privacy")!)
            Link("Vayad Terms of Service", destination: URL(string: "https://vayad.nasrinai.com/terms")!)
        }
        .buttonStyle(.plain)
        .vayadFont(.callout, .semibold)
        .foregroundStyle(Look.link)
        .fixedSize(horizontal: false, vertical: true)
        .frame(minHeight: Look.control)
    }
}
