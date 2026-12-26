import SwiftUI

/// What is kept where, and how to clear this device.
struct DataSettings: View {
    @Environment(NativeAccount.self) private var account
    @State private var asking = false
    @State private var answer: SettingsAnswer?

    var body: some View {
        SettingsForm {
            SettingsGroup("Cloud sync") {
                FactRow("Clients", account.premium ? "Saved in your private workspace" : "On this device until you log out")
                FactRow("Invoices", account.premium ? "Saved when you choose Save, and open on your other devices" : "On this device until you log out")
            }
            SettingsGroup("Storage on this device", note: "Logging out removes everything here except your preferences.") {
                FactRow("Contents", "Open invoice, contacts, chats, business name, logo and preferences")
                FactRow("Without a connection", "You can write in your invoice. Totals and PDFs need a connection.")
            }
            if let grant = account.grant {
                SettingsGroup("Personal records") {
                    SettingsText("Everything saved to your account: invoices, clients, recorded payments, business details, schedules and requests. Keep the file private.")
                    PersonalCopyButton(grant: grant)
                    NavigationLink { SettingsDestination(page: .privacy) } label: { VayadRow("Ask for something else", icon: .shieldCheck) }
                }
            }
            SettingsGroup("Clear records") {
                SettingsText("Removes the open invoice, contacts and chats from this device. What is saved to your account stays there.")
                Button("Clear data on this device") { asking = true }.buttonStyle(.vayadDanger).disabled(account.draft == nil)
                if let answer { SettingsAnswerLine(answer: answer) }
            }
        }
        .innerPage("Data & storage", backTo: String(localized: "Settings"))
        .alert("Clear local data?", isPresented: $asking) {
            Button("Cancel", role: .cancel) {}
            Button("Clear", role: .destructive) { clear() }
        } message: {
            Text("Your open invoice, contacts, chats and business details leave this device. You can’t undo this. Take a copy first if you need one.")
        }
    }

    private func clear() {
        guard let draft = account.draft else { return }
        draft.senderName = ""
        draft.logo = nil
        draft.reset()
        for chat in draft.chats.history { draft.chats.delete(chat.id) }
        draft.chats.startNew()
        account.contacts.removeAll()
        answer = SettingsAnswer(words: String(localized: "This device is clear."))
    }
}
