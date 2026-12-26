import SwiftUI

/// The one question before anything goes to the AI provider: what is sent, who gets it and what stays. The chat and the
/// terms share it, with the web app's words.
struct AiConsentQuestion: View {
    let allow: () -> Void
    let later: () -> Void

    init(allow: @escaping () -> Void, later: @escaping () -> Void) {
        self.allow = allow
        self.later = later
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            fact("What is sent", "What you write to Aries in a chat, with your currency and today’s date. For terms, your kind of business, your country and your choices.")
            fact("Who gets it", "OpenRouter, which passes it to an AI provider. We ask for routing that keeps no copy.")
            fact("What is never added", "Your clients, saved invoices, bank details, logo and account. Leave passwords and card or bank numbers out of a chat.")
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Look.gap) { buttons }
                VStack(alignment: .leading, spacing: Look.gap) { buttons }
            }
            Text("Your choice stays on this device until you sign out. You can turn it off in Aries’ menu or in Settings.").vayadFont(.footnote).foregroundStyle(Look.muted)
        }
        .padding(.vertical, 6)
    }

    @ViewBuilder private var buttons: some View {
        Button("Allow", action: allow).buttonStyle(.vayadPrimary)
        Button("Not now", action: later).buttonStyle(.vayadQuiet)
    }

    private func fact(_ name: LocalizedStringKey, _ words: LocalizedStringKey) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(name).vayadFont(.subheadline, .semibold).foregroundStyle(Look.ink)
            Text(words).vayadFont(.subheadline).foregroundStyle(Look.inkSoft).fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }
}
