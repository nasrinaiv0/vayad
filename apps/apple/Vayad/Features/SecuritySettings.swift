import SwiftUI

/// Face ID, Touch ID or the passcode before Vayad opens again.
struct AppLockSettings: View {
    @Environment(DeviceAppLock.self) private var appLock
    @Environment(NativeAccount.self) private var account

    var body: some View {
        SettingsForm {
            SettingsGroup(note: "Vayad locks when you leave it, and hides itself in the list of open apps.") {
                Toggle(isOn: Binding(get: { appLock.enabled }, set: { value in Task { await appLock.changeEnabled(to: value) } })) {
                    Text("Ask when I come back").vayadFont(.body, .medium)
                }
                .tint(.green).disabled(appLock.authenticating)
                if let message = appLock.message { SettingsAnswerLine(answer: SettingsAnswer(words: message, isProblem: true)) }
            }
            SettingsGroup {
                SettingsText("Vayad uses your device’s own Face ID, Touch ID or passcode check. It never sees your face, your finger or your passcode.")
                if account.staysSignedIn {
                    SettingsText("This device also keeps you signed in. Your sign-in is stored behind the same check.")
                }
            }
        }
        .innerPage("App lock", backTo: String(localized: "Settings"))
    }
}

/// Ends the sign-ins on every other device.
struct DevicesSettings: View {
    @Environment(NativeAccount.self) private var account
    @State private var asking = false
    @State private var isWorking = false
    @State private var answer: SettingsAnswer?

    var body: some View {
        SettingsForm {
            SettingsGroup {
                FactRow("This device", "Signed in")
                SettingsText("Lost a phone, or used a computer that isn’t yours? Sign out everywhere else. You stay signed in here.")
                Button(isWorking ? "Signing out…" : "Sign out other devices") { asking = true }
                    .buttonStyle(.vayadQuiet).disabled(isWorking || account.grant == nil)
                if let answer { SettingsAnswerLine(answer: answer) }
            }
        }
        .innerPage("Signed-in devices", backTo: String(localized: "Settings"))
        .alert("Sign out other devices?", isPresented: $asking) {
            Button("Cancel", role: .cancel) {}
            Button("Sign out") { Task { await signOut() } }
        } message: {
            Text("Other devices are signed out within a short time. Vayad then shows nothing of yours there until you sign in again.")
        }
    }

    private func signOut() async {
        guard let grant = account.grant, !isWorking else { return }
        isWorking = true
        answer = nil
        defer { isWorking = false }
        do {
            try await account.service.signOutOtherDevices(grant: grant)
            answer = SettingsAnswer(words: String(localized: "Done. Other devices will be asked to sign in again shortly."))
        } catch let error as APIError where error.status != nil && error.status != 0 {
            answer = SettingsAnswer(words: String(localized: "Your other devices are still signed in. Try again."), isProblem: true)
        } catch {
            answer = SettingsAnswer(words: String(localized: "Vayad couldn’t reach the sign-in service. Try again."), isProblem: true)
        }
    }
}

/// A copy of what is saved, questions to a person, and the choices about data.
struct PrivacySettings: View {
    @Environment(NativeAccount.self) private var account
    @State private var consent = AiConsent.shared
    @State private var desk = PrivacyDesk()
    @State private var chosen: PrivacyKind?

    var body: some View {
        SettingsForm {
            if let grant = account.grant {
                SettingsGroup("Get a copy of your data") {
                    SettingsText("Everything saved to your account: invoices, clients, recorded payments, business details, schedules and requests. Keep the file private.")
                    PersonalCopyButton(grant: grant)
                }
                AskUsGroups(desk: desk, chosen: $chosen, retry: load)
            }
            SettingsGroup("Your choices", note: "Your private records open only in your own account. Lock your device with a passcode to protect what is on it.") {
                if let person = account.grant?.user.id, account.premium {
                    NavigationLink { SettingsDestination(page: .automation) } label: {
                        VayadRow("Aries and AI", detail: consent.allows(person) ? "AI answers are on" : "AI answers are off", icon: .aries)
                    }
                }
                opens(.privacyPolicy)
                if account.grant != nil { opens(.deleteAccount) }
            }
        }
        .innerPage("Privacy & security", backTo: String(localized: "Settings"))
        .task(id: account.grant?.user.id) { await load() }
        .sheet(item: $chosen) { kind in
            if let grant = account.grant { RequestSheet(kind: kind, grant: grant, desk: desk).modifier(AppLockPrivacyCover()) }
        }
    }

    private func load() async { if let grant = account.grant { await desk.load(account.service, grant) } }

    private func opens(_ page: SettingsPage) -> some View {
        NavigationLink { SettingsDestination(page: page) } label: {
            VayadRow(verbatim: page.title, detail: page.purpose, icon: page.icon, tone: page == .deleteAccount ? .late : .neutral)
        }
    }
}
