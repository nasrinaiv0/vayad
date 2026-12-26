import SwiftUI

/// What opens from the picture of a person at the top: who is signed in, the plan, and the way out.
struct AccountSheet: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var leaving = false

    var body: some View {
        NavigationStack {
            SettingsForm {
                SettingsGroup { AccountIdentity() }
                SettingsGroup {
                    opens(.profile)
                    opens(.appLock)
                    NavigationLink { PlanView() } label: {
                        VayadRow(account.premium ? "Your plan" : "Compare plans", icon: .card)
                    }
                }
                SettingsGroup(note: account.staysSignedIn ? "This device keeps you signed in behind Face ID, Touch ID or your passcode." : nil) {
                    if account.premium {
                        Button { leaving = true } label: { VayadRow("Use another account", icon: .personAdd) }.buttonStyle(.plain)
                    }
                    Button { leaving = true } label: { VayadRow("Log out", icon: .signOut) }.buttonStyle(.plain)
                }
                SettingsGroup { opens(.deleteAccount) }
            }
            .navigationTitle("Your account")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .sheetClose { dismiss() }
            .logOutQuestion(isPresented: $leaving)
        }
        .presentationDetents([.medium, .large])
    }

    private func opens(_ page: SettingsPage) -> some View {
        NavigationLink { SettingsDestination(page: page) } label: {
            VayadRow(verbatim: page.title, icon: page.icon, tone: page == .deleteAccount ? .late : .neutral)
        }
    }
}

/// The plan, the address and the fox, like the top of the web app's account panel.
struct AccountIdentity: View {
    @Environment(NativeAccount.self) private var account
    @ScaledMetric private var fox: CGFloat = 78

    var body: some View {
        Beside {
            VStack(alignment: .leading, spacing: 6) {
                StatusChip(account.premium ? "Premium" : "Free", tone: account.premium ? .accent : .neutral)
                if let email = account.grant?.user.email {
                    Text(verbatim: email).vayadFont(.headline).textSelection(.enabled)
                } else {
                    Text("Personal account").vayadFont(.headline)
                }
            }
        } trailing: {
            Image(decorative: "VayadFox").resizable().scaledToFit().frame(width: min(fox, 110), height: min(fox, 110))
        }
    }
}

/// Name, email and plan.
struct ProfileSettings: View {
    @Environment(NativeAccount.self) private var account
    @State private var removing = false

    var body: some View {
        SettingsForm {
            if let grant = account.grant { ProfileNameGroup(grant: grant, service: account.service) }
            SettingsGroup("Plan & usage") {
                FactRow("Plan", account.premium ? "Premium" : "Free")
                FactRow("Your invoices", account.premium ? "On this device and in your account" : "On this device until you log out")
                FactRow("Accounts on this device", account.premium ? "Up to 3" : "1")
                NavigationLink { PlanView() } label: { VayadRow(account.premium ? "Your plan" : "Compare plans", icon: .card) }
            }
            SettingsGroup("More") {
                Button { removing = true } label: {
                    VayadRow("Remove from this device", detail: "Logs out and frees one of your account spots", icon: .signOut)
                }
                .buttonStyle(.plain)
            }
        }
        .innerPage("Profile & plan", backTo: String(localized: "Settings"))
        .alert("Remove this account from the device?", isPresented: $removing) {
            Button("Cancel", role: .cancel) {}
            Button("Remove and log out", role: .destructive) { account.removeFromDevice() }
        } message: {
            Text("This logs you out and frees one account spot. Your open invoice, contacts, chats and business details leave this device. Save or download anything you want to keep first. Your account itself stays.")
        }
    }
}

private struct ProfileNameGroup: View {
    let grant: AccountService.Grant
    let service: AccountService
    @State private var saved: String?
    @State private var name = ""
    @State private var isSaving = false
    @State private var answer: SettingsAnswer?

    private var cleaned: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        SettingsGroup {
            VStack(alignment: .leading, spacing: 6) {
                Text("Display name").vayadFont(.footnote).foregroundStyle(Look.muted).accessibilityHidden(true)
                TextField("Display name", text: $name, prompt: Text("Your name"))
                    .textContentType(.name).textFieldStyle(.plain).vayadFont(.body).frame(minHeight: Look.control)
                    .submitLabel(.done).onSubmit { save() }
                    .onChange(of: name) {
                        name = String(name.prefix(AccountService.longestName))
                        if name != saved { answer = nil }
                    }
            }
            .disabled(saved == nil || isSaving)
            FactRow("Email", verbatim: grant.user.email ?? String(localized: "Not shared"))
            if saved == nil, answer != nil {
                Button("Try again") { Task { await load() } }.buttonStyle(.vayadQuiet)
            } else {
                Button(isSaving ? "Saving…" : "Save profile", action: save).buttonStyle(.vayadPrimary)
                    .disabled(saved == nil || isSaving || cleaned == saved)
            }
            if let answer { SettingsAnswerLine(answer: answer) }
        }
        .task(id: grant.user.id) { await load() }
    }

    private func load() async {
        answer = nil
        do {
            let known = try await service.displayName(grant: grant)
            saved = known
            name = known
        } catch is CancellationError {
        } catch {
            answer = SettingsAnswer(words: String(localized: "We couldn’t load your name. Check your connection and try again."), isProblem: true)
        }
    }

    private func save() {
        guard !isSaving, saved != nil, cleaned != saved else { return }
        isSaving = true
        answer = nil
        Task {
            defer { isSaving = false }
            do {
                let known = try await service.changeDisplayName(cleaned, grant: grant)
                saved = known
                name = known
                answer = SettingsAnswer(words: String(localized: "Profile saved."))
            } catch {
                answer = SettingsAnswer(words: String(localized: "Your profile wasn’t saved. Check your connection and try again."), isProblem: true)
            }
        }
    }
}

// MARK: Logging out

extension View {
    /// The one question before an account leaves this device. It names what would be lost.
    func logOutQuestion(isPresented: Binding<Bool>) -> some View { modifier(LogOutQuestion(isPresented: isPresented)) }
}

private struct LogOutQuestion: ViewModifier {
    @Binding var isPresented: Bool
    @Environment(NativeAccount.self) private var account

    func body(content: Content) -> some View {
        content.alert("Log out and clear device data?", isPresented: $isPresented) {
            Button("Cancel", role: .cancel) {}
            if records.openDraft { Button("Open the invoice first") { AppRouter.shared.open(.newInvoice) } }
            Button("Log out and clear", role: .destructive) { account.signOut() }
        } message: {
            Text(verbatim: records.warning)
        }
    }

    private var records: DeviceOnlyRecords {
        let draft = account.draft
        return DeviceOnlyRecords(
            openDraft: draft?.isSafeToReplace == false, clients: account.contacts.count,
            nameOrLogo: draft.map { $0.logo != nil || !$0.senderName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } ?? false,
            lastNumber: draft?.lastNumber ?? "", chats: draft?.chats.history.isEmpty == false, premium: account.premium)
    }
}
