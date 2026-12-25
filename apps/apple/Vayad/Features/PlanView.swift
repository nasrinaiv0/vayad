import SwiftUI

/// A read-only comparison. Only the service can verify access for this account.
struct PlanView: View {
    @Environment(NativeAccount.self) private var account

    var body: some View {
        List {
            Section {
                VStack(spacing: 8) {
                    FoxChase().frame(maxWidth: 340).frame(height: 116)
                    Text(account.grant == nil ? "Vayad" : account.premium ? "Vayad Premium" : "Vayad Free")
                        .font(.title2.bold())
                    Text(account.grant == nil ? "Sign in to check your plan." :
                         account.premium ? "Premium access is active on this account." :
                            "Save a PDF before signing out to keep your draft.")
                        .font(.callout).multilineTextAlignment(.center)
                }
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity)
                .listRowBackground(
                    LinearGradient(colors: [.yellow.opacity(0.22), .orange.opacity(0.06)],
                                   startPoint: .topLeading, endPoint: .bottomTrailing)
                )
            }
            Section("Every account") {
                Label("Standard drafts and PDF export", systemImage: "doc.text")
                Label("Invoice totals, discounts and tax", systemImage: "sum")
                Label("Help and privacy requests", systemImage: "hand.raised")
            }
            Section("Free") {
                Label("One account per device", systemImage: "person")
            }
            Section {
                Label("Up to three accounts per device", systemImage: "person.2")
                Label("View and archive saved drafts", systemImage: "archivebox")
                Label("Reminder previews", systemImage: "calendar")
                Label("Share estimates", systemImage: "square.and.arrow.up")
            } header: {
                Text("With Premium")
            } footer: {
                Text("Purchases are unavailable here. A reminder preview never sends an email.")
            }
            Section("Help with your account") {
                Link("support@nasrinai.com", destination: URL(string: "mailto:support@nasrinai.com")!).tint(Color.primary)
                    .accessibilityHint("Opens your email app.")
            }
        }
        .navigationTitle("Plans")
    }
}
