import SwiftUI

/// The one question before anything goes to the AI provider: what is sent, who gets it and what stays. The chat and the
/// terms share it, with the web app's words. Designs send something else, so they have a question of their own.
struct AiConsentQuestion: View {
    let use: AiConsent.Use
    let allow: () -> Void
    let later: () -> Void

    init(_ use: AiConsent.Use = .answers, allow: @escaping () -> Void, later: @escaping () -> Void) {
        self.use = use
        self.allow = allow
        self.later = later
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            facts
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Look.gap) { buttons }
                VStack(alignment: .leading, spacing: Look.gap) { buttons }
            }
            footer.vayadFont(.footnote).foregroundStyle(Look.muted)
        }
        .padding(.vertical, 6)
    }

    @ViewBuilder private var facts: some View {
        switch use {
        case .answers:
            fact("What is sent", "What you write to Aries in a chat, with your currency and today’s date. For terms, your kind of business, your country and your choices.")
            fact("Who gets it", "OpenRouter, which passes it to an AI provider. We ask for routing that keeps no copy.")
            fact("What is never added", "Your clients, saved invoices, bank details, logo and account. Leave passwords and card or bank numbers out of a chat.")
        case .designs:
            fact("What is sent", "The look you describe, your kind of business and the main colors of your logo or design.")
            fact("Who gets it", "OpenRouter, which passes it to an AI provider. We ask for routing that keeps no copy.")
            fact("What is never added", "Your name, your logo itself, clients, invoices and amounts. Leave names and addresses out of a description.")
        }
    }

    private var footer: Text {
        switch use {
        case .answers: Text("Your choice stays on this device until you sign out. You can turn it off in Aries’ menu or in Settings.")
        case .designs: Text("Your choice stays on this device until you sign out. You can turn it off in Settings.")
        }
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
