import SwiftUI

/// Only a verified service response determines the current plan.
struct PlanView: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.openURL) private var openURL

    var body: some View {
        SettingsForm {
            Section { top.frame(maxWidth: .infinity).listRowBackground(Color.clear).listRowInsets(EdgeInsets()) }
            SettingsGroup("Terms and privacy") { SubscriptionLinks() }
            #if os(iOS)
            AppleStorePlans(checkout: account.appleStore.checkout)
                .id(account.appleStore.checkout.selectionID)
            #endif
            SettingsGroup("Compare plans") { PlanComparison() }
            SettingsGroup("Inside Premium", note: purchaseNote) {
                VayadRow("Your brand on every page", detail: "Pick a design, then change its colors, headings and artwork.", icon: .palette)
                VayadRow("Up to three ways to pay", detail: "Print QR codes and account details. Clients pay you directly.", icon: .qrCode)
                VayadRow("Recurring invoices", detail: "Set a schedule. Each invoice waits for your check before you send it.", icon: .calendar)
                VayadRow("Help from Aries", detail: "Start with a brief description and check the suggested line items.", icon: .aries)
            }
            SettingsGroup("App Store purchases", note: "Use the Apple Account you paid with. If you paid elsewhere, contact the store on your receipt.") {
                AppleBillingLinks()
            }
            SettingsGroup("Help with your account") {
                Button { URL(string: "mailto:support@nasrinai.com").map { openURL($0) } } label: {
                    VayadRow("Account, billing or privacy", detail: "Contact us on either plan.", icon: .mail)
                }
                .buttonStyle(.plain).accessibilityHint("Opens your email app.")
            }
        }
        .innerPage("Plans")
        #if os(iOS)
        .task(id: account.grant?.login) {
            if account.appleStore.checkout.status == .hidden { account.appleStore.start(account, retry: true) }
            else { await account.appleStore.checkout.refreshAvailablePlans() }
        }
        .onChange(of: account.premium) {
            if !account.premium {
                Task { await account.appleStore.checkout.refreshAvailablePlans() }
            }
        }
        #endif
    }

    private var purchaseNote: LocalizedStringKey? {
        #if os(iOS)
        if account.appleStore.checkout.status != .hidden { return nil }
        #endif
        return "Purchases are unavailable here."
    }

    private var top: some View {
        VStack(spacing: 10) {
            FoxChase().frame(maxWidth: 340).frame(height: 116)
            if account.grant != nil { StatusChip(account.premium ? "Premium" : "Free", tone: account.premium ? .accent : .neutral) }
            Text("Make each invoice yours. Plan the next one before it’s due.").vayadFont(.title3)
            Text(state).vayadFont(.subheadline).foregroundStyle(Look.muted)
        }
        .multilineTextAlignment(.center).padding(.horizontal, 20).padding(.bottom, 8)
    }

    private var state: LocalizedStringKey {
        if account.grant == nil { return "Sign in to check your plan." }
        return account.premium ? "Premium is active on this account." : "Save a PDF before you log out to keep your invoice."
    }
}

/// A plan alone cannot identify the billing store. Keep help available even after access expires.
struct AppleBillingLinks: View {
    var body: some View {
        Group {
            Link("Manage or cancel with Apple", destination: URL(string: "https://apps.apple.com/account/subscriptions")!)
                .accessibilityHint("Opens your App Store subscriptions.")
            Link("Request a refund from Apple", destination: URL(string: "https://reportaproblem.apple.com/")!)
                .accessibilityHint("Opens Apple’s website to request a refund.")
        }
        .buttonStyle(.plain)
        .vayadFont(.callout, .semibold)
        .foregroundStyle(Look.link)
        .fixedSize(horizontal: false, vertical: true)
        .frame(minHeight: Look.control)
    }
}

/// Feature, Free and Premium, like the table in the web app. At the largest text sizes each feature stands above its answers.
private struct PlanComparison: View {
    @Environment(\.dynamicTypeSize) private var textSize

    private struct Feature: Identifiable {
        let name, free, premium: LocalizedStringKey
        var isFree = true
        let id = UUID()
    }

    private let features = [
        Feature(name: "Accounts per device", free: "1", premium: "Up to 3"),
        Feature(name: "Invoice PDF", free: "Download", premium: "Download & share"),
        Feature(name: "Invoice designs", free: "Standard", premium: "Standard & Premium"),
        Feature(name: "Customize your template", free: "Not included", premium: "Included", isFree: false),
        Feature(name: "Payment methods and QR codes", free: "Not included", premium: "Up to 3", isFree: false),
        Feature(name: "Storage", free: "Device only", premium: "Device & cloud"),
        Feature(name: "Automation", free: "Not included", premium: "Reminders & repeats", isFree: false),
        Feature(name: "Aries AI", free: "Not included", premium: "Included", isFree: false),
        Feature(name: "Business profile", free: "Not included", premium: "Included", isFree: false),
        Feature(name: "Invoice archive", free: "Not included", premium: "Included", isFree: false),
        Feature(name: "Help Center", free: "Guides", premium: "Guides"),
        Feature(name: "Personalized support", free: "Not included", premium: "Email support", isFree: false)
    ]

    var body: some View {
        if textSize.isAccessibilitySize {
            ForEach(features) { feature in
                VStack(alignment: .leading, spacing: 6) {
                    Text(feature.name).vayadFont(.headline)
                    LabeledContent("Free") { Text(feature.free) }
                    LabeledContent("Premium") { Text(feature.premium) }
                }
                .vayadFont(.subheadline)
            }
        } else {
            Grid(alignment: .leading, horizontalSpacing: 10, verticalSpacing: 12) {
                GridRow {
                    heading("Features").foregroundStyle(Look.muted)
                    heading("Free")
                    heading("Premium")
                }
                ForEach(features) { feature in
                    Divider()
                    row(feature)
                }
            }
            .padding(.vertical, 6)
        }
    }

    private func heading(_ words: LocalizedStringKey) -> some View {
        Text(words).vayadFont(.footnote, .semibold).accessibilityHidden(true)
    }

    private func row(_ feature: Feature) -> some View {
        GridRow {
            Text(feature.name).vayadFont(.footnote, .medium).fixedSize(horizontal: false, vertical: true).accessibilityHidden(true)
            Group {
                if feature.isFree { Text(feature.free) } else { Text(verbatim: "—").foregroundStyle(Look.muted) }
            }
            .vayadFont(.footnote).accessibilityHidden(true)
            Text(feature.premium).vayadFont(.footnote, .medium)
                .accessibilityLabel(Text(feature.name))
                .accessibilityValue(Text("Free: \(Text(feature.free)). Premium: \(Text(feature.premium))."))
        }
    }
}

#if DEBUG
#Preview("Plans") { NavigationStack { PlanView() }.environment(NativeAccount()).vayadLook() }
#endif
