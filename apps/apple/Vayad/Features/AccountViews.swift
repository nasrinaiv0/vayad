import SwiftUI

/// What opens from the picture of a person at the top: who is signed in, the plan, and the way out.
struct AccountSheet: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var leaving = false
    @State private var adding: NativeAccount?

    var body: some View {
        NavigationStack {
            SettingsForm {
                SettingsGroup(note: account.premium ? "Up to three accounts on this device." : "Free keeps one account on this device.") {
                    VStack(spacing: 12) {
                        AccountIdentity()
                        Button { adding = account.addingAccount() } label: {
                            Label("Add another account", icon: .personAdd, size: 18)
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.vayadPrimary)
                        .accessibilityHint("Opens sign-in. You can go back before switching.")
                    }
                }
                SettingsGroup {
                    opens(.profile)
                    opens(.appLock)
                    NavigationLink { PlanView() } label: {
                        VayadRow(account.premium ? "Your plan" : "Compare plans", icon: .card)
                    }
                }
                SettingsGroup(note: account.staysSignedIn ? "This device keeps you signed in behind Face ID, Touch ID or your passcode." : nil) {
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
            .sheet(isPresented: Binding(get: { adding != nil }, set: { if !$0 { back() } })) {
                if let adding {
                    AddAccountSheet(candidate: adding, back: back) {
                        self.adding = nil
                        dismiss()
                    }
                }
            }
        }
        .presentationDetents(textSize.isAccessibilitySize ? [.large] : [.medium, .large])
    }

    private func back() {
        adding?.endSignIn()
        adding = nil
    }

    private func opens(_ page: SettingsPage) -> some View {
        NavigationLink { SettingsDestination(page: page) } label: {
            VayadRow(verbatim: page.title, icon: page.icon, tone: page == .deleteAccount ? .late : .neutral)
        }
    }
}

/// The active account stays behind this screen until the person has verified
/// the new account and chosen Switch. Dismissal revokes only the pending sign-in.
struct AddAccountSheet: View {
    @Environment(NativeAccount.self) private var current
    let candidate: NativeAccount
    let back: () -> Void
    let finished: () -> Void

    var body: some View {
        NavigationStack {
            Group {
                if let next = candidate.proposal {
                    ScrollView {
                        VStack(spacing: 16) {
                            Image(decorative: "VayadFox").resizable().scaledToFit().frame(width: 88, height: 88)
                            Text("Switch account?").vayadFont(.title, .bold).accessibilityAddTraits(.isHeader)
                            if let address = next.user.email {
                                Text(verbatim: address).vayadFont(.headline).textSelection(.enabled)
                            }
                            Text("Switching logs you out of your current account.").vayadFont(.callout)
                            Text(verbatim: current.deviceOnly.warning).vayadFont(.callout).foregroundStyle(Look.inkSoft)
                            Button(current.deviceOnly.isEmpty ? "Switch account" : "Switch and clear") {
                                if current.acceptAccount(candidate) {
                                    current.recordTerms()
                                    finished()
                                } else {
                                    candidate.endSignIn()
                                    candidate.message = String(localized: "Your sign-in changed. Please try again.")
                                }
                            }.buttonStyle(.vayadPrimary)
                            Button("Cancel", action: back).buttonStyle(.vayadQuiet)
                        }
                        .multilineTextAlignment(.center).padding(24).frame(maxWidth: 440).frame(maxWidth: .infinity)
                    }
                } else {
                    SignInView().environment(candidate)
                }
            }
            .toolbar {
                BackToolbarItem(to: String(localized: "Your account"), action: back)
            }
        }
        .modifier(AppLockPrivacyCover())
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
            NamedField(name: "Display name") {
                TextField("Display name", text: $name, prompt: Text(verbatim: ""))
                    .textContentType(.name)
                    .submitLabel(.done).onSubmit { save() }
                    .onChange(of: name) {
                        name = String(name.prefix(AccountService.longestName))
                        if name != saved { answer = nil }
                    }
            }
            .listRowSeparator(.hidden).disabled(saved == nil || isSaving)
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
    /// Name what leaves this device before the user confirms.
    func logOutQuestion(isPresented: Binding<Bool>) -> some View {
        modifier(LogOutQuestion(isPresented: isPresented))
    }
}

private struct LogOutQuestion: ViewModifier {
    @Binding var isPresented: Bool
    @Environment(NativeAccount.self) private var account

    func body(content: Content) -> some View {
        content.alert("Log out and clear device data?", isPresented: $isPresented) {
            Button("Cancel", role: .cancel) {}
            // A locked account has no editor to open.
            if account.grant != nil, account.deviceOnly.openDraft { Button("Open the invoice first") { AppRouter.shared.open(.openInvoice) } }
            Button("Log out and clear", role: .destructive) {
                account.signOut()
            }
        } message: {
            Text(verbatim: account.deviceOnly.warning)
        }
    }
}
