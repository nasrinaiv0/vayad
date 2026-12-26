import SwiftUI

/// The one switch for what the chat may send, with what goes and what never goes.
struct AutomationSettings: View {
    @Environment(NativeAccount.self) private var account
    @State private var consent = AiConsent.shared
    /// What the service offers. Nil until it answered.
    @State private var offers: [AiConsent.Use: Bool]?

    private var person: UUID? { account.grant?.user.id }

    var body: some View {
        SettingsForm {
            SettingsGroup("Schedules and reminders", note: "Vayad never sends anything from a preview.") {
                NavigationLink { ReminderPreviewView() } label: {
                    VayadRow("Automated reminders", detail: "Plan a follow-up and see it first", icon: .calendar)
                }
                NavigationLink { RecurringView() } label: {
                    VayadRow("Recurring invoices", detail: "Invoices that repeat on a schedule", icon: .repeating)
                }
                NavigationLink { AutomationHistoryView() } label: {
                    VayadRow("Automation history", detail: "What your schedules made", icon: .history)
                }
            }
            SettingsGroup(title: Text("Aries"), note: Text(verbatim: note)) {
                SettingsText("Aries is an AI assistant. It writes, suggests and explains. It never sends, issues, pays or deletes anything for you.")
                choice("AI answers", .answers)
            }
            SettingsGroup {
                AiFact(name: "What is sent", words: "What you type to Aries, the recent messages of that chat, your currency and today’s date")
                AiFact(name: "What is never sent", words: "Your client list, saved invoices and bank details")
                AiFact(name: "Who receives it", words: "An AI provider, through OpenRouter. We ask it to keep no copy.")
            }
            SettingsGroup(note: "Template designs and page backgrounds are separate. They send the look you describe, your business category and your colors, and only when you ask for them.") {
                choice("AI designs", .designs)
            }
        }
        .innerPage("Automation & AI", backTo: String(localized: "Settings"))
        .task(id: person) { await look() }
    }

    private func choice(_ name: LocalizedStringKey, _ use: AiConsent.Use) -> some View {
        let allowed = person.map { consent.allows($0, use) } ?? false
        return Toggle(isOn: Binding { allowed } set: { if let person { consent.change(to: $0, for: person, use) } }) { Text(name).vayadFont(.body) }
            .tint(.green).disabled(offers?[use] != true && !allowed)
    }

    private var note: String {
        switch offers.map({ $0[.answers] == true }) {
        case nil: String(localized: "Checking if Aries AI is available…")
        case true?: String(localized: "Off until you allow it. Your choice stays with this account on this device until you turn it off or sign out.")
        case false?: String(localized: "Not available right now. Aries still helps with what it can do on this device.")
        }
    }

    private func look() async {
        guard let grant = account.grant else { return offers = [:] }
        let answer = try? await account.service.capabilities(grant)
        if !Task.isCancelled { offers = [.answers: answer?.aiAssistant == true, .designs: answer?.aiDesigns == true || answer?.aiBackgrounds == true] }
    }
}

private struct AiFact: View {
    let name: LocalizedStringKey
    let words: LocalizedStringKey

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(name).vayadFont(.subheadline, .semibold).foregroundStyle(Look.ink)
            Text(words).vayadFont(.subheadline).foregroundStyle(Look.inkSoft).fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }
}
