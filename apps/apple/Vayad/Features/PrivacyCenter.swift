import SwiftUI

/// Settings and the verified, restricted sign-in share a single deletion page.
struct PrivacyCenter: View {
    let grant: AccountService.Grant
    @Environment(NativeAccount.self) private var account
    @Environment(\.scenePhase) private var scene
    @State private var desk = DeletionDesk()
    @State private var asking = false
    @State private var approval: AppleDeletionApproval?
    @State private var appleRetry = false

    var body: some View {
        SettingsForm {
            if let answer = desk.answer {
                SettingsGroup { SettingsAnswerLine(answer: SettingsAnswer(words: answer.words, isProblem: answer.isProblem)) }
            }
            if desk.failed {
                SettingsGroup {
                    ErrorState(message: String(localized: "We couldn’t check your account status. Check your connection and try again."), retry: load)
                }
            } else if let status = desk.status {
                page(status)
            } else {
                Section { LoadingRows(label: "Checking your account", count: 2) }.listRowBackground(Color.clear)
            }
            SettingsGroup {
                NavigationLink { PolicyDraftView(document: .deletion) } label: { VayadRow("Everything about deletion", icon: .terms) }
            }
        }
        .modifier(DeletionTitle(isRoot: account.deletionGrant != nil))
        .task(id: scene == .background) { if scene != .background { await load() } }
        .refreshable { await load() }
        .onChange(of: grant.login) { approval = nil; appleRetry = false }
        .onChange(of: scene) { if scene == .background { approval = nil } }
        .alert("Delete your account?", isPresented: $asking) {
            Button("Keep my account", role: .cancel) { approval = nil }
            Button("Delete account", role: .destructive) {
                let once = approval
                approval = nil
                Task { await desk.schedule(account, grant, apple: once) }
            }
        } message: {
            Text("You’ll be logged out now. Work saved only on this device will be lost for good. You have 30 days to sign in and choose Reactivate account before Vayad permanently deletes your account and cloud data.")
        }
    }

    @ViewBuilder private func page(_ status: AccountDeletion) -> some View {
        switch status {
        case .active(let ready):
            if account.suspended {
                SettingsGroup {
                    SettingsText("Your account status changed. Sign in again to continue.")
                    signInAgain
                }
            } else if let manual = desk.manual {
                earlierRequest(manual)
            } else {
                beforeDeletion(ready: ready)
            }
        case .pending(let request, let deadline, let allowed):
            scheduled(deadline, canReactivate: allowed)
            appleStep(request)
        case .processing:
            SettingsGroup("Deletion in progress") {
                SettingsText("The 30 days are over. You can no longer reactivate this account.")
                storeReminder
            }
        }
    }

    @ViewBuilder private func beforeDeletion(ready: Bool) -> some View {
        SettingsGroup("30 days to reactivate") {
            if let email = grant.user.email { FactRow("Account", verbatim: email) }
            SettingsText("Vayad logs you out and pauses reminders and recurring invoices. To keep your account, sign in and choose Reactivate account within 30 days. After that, Vayad automatically deletes your account and cloud data.")
            SettingsText("Work saved only on this device is removed right away. Reactivating won’t bring it back.")
        }
        if ready && grant.user.usesApple {
            SettingsGroup("Sign in with Apple") {
                if approval?.code(for: grant) != nil {
                    SettingsText("Ready to disconnect Vayad when your account is deleted. You still need to confirm deletion below.")
                    Button("Undo", role: .cancel) { approval = nil }.buttonStyle(.vayadQuiet)
                } else {
                    SettingsText("Confirm with Apple to disconnect Vayad at deletion. You can still delete your account if you skip this step.")
                    if appleRetry { SettingsText("Apple didn’t confirm. You can try again.") }
                    AppleDeletionButton { code in
                        guard !desk.isBusy, account.deletionSession(for: grant) != nil else { return }
                        approval = AppleDeletionApproval(code, for: grant)
                        appleRetry = approval == nil
                    }
                    .disabled(desk.isBusy)
                }
            }
        }
        SettingsGroup("Before you ask") {
            beforeYouAsk
            if ready {
                Button { asking = true } label: {
                    Text(desk.isBusy ? "Scheduling deletion…" : "Delete account").frame(maxWidth: .infinity)
                }
                .buttonStyle(.vayadDanger).disabled(desk.isBusy)
            } else {
                SettingsText("Account deletion is unavailable right now. Try again later.")
                Button("Try again") { Task { await load() } }.buttonStyle(.vayadQuiet).disabled(desk.isBusy)
            }
        }
        details
    }

    private func scheduled(_ deadline: Date, canReactivate: Bool) -> some View {
        SettingsGroup("Deletion scheduled") {
            if let email = grant.user.email { FactRow("Account", verbatim: email) }
            SettingsText("To keep your account and cloud data, reactivate before \(AccountDeletion.shown(deadline)). Signing in alone won’t cancel deletion.")
            if canReactivate {
                Button { Task { await desk.reactivate(account, grant) } } label: {
                    Text(desk.isBusy ? "Reactivating…" : "Reactivate account").frame(maxWidth: .infinity)
                }
                .buttonStyle(.vayadPrimary).disabled(desk.isBusy)
            } else {
                SettingsText("Sign in again to confirm it’s you before reactivating.")
                signInAgain
            }
            SettingsText("Reactivating can’t restore work that was saved only on your device.")
            storeReminder
        }
        .task(id: deadline) {
            // Ask the service again at the deadline. A device clock never decides whether restoration succeeds.
            let left = deadline.timeIntervalSinceNow
            guard left > 0 else { return }
            do { try await Task.sleep(for: .seconds(left)) } catch { return }
            await load()
        }
    }

    private var signInAgain: some View {
        Button { account.signInAgainForDeletion() } label: { Text("Sign in again").frame(maxWidth: .infinity) }
            .buttonStyle(.vayadPrimary).disabled(desk.isBusy)
    }

    @ViewBuilder private var storeReminder: some View {
        SettingsText("Deleting your account doesn’t stop a store subscription. Cancel it in the store where you paid.")
        AppleBillingLinks()
    }

    /// Requests made before automatic deletion was available keep their original terms.
    @ViewBuilder private func earlierRequest(_ request: PrivacyRequest) -> some View {
        SettingsGroup("Your request") {
            RequestProgress(request: request, email: grant.user.email)
            SettingsText("Reminders and recurring invoices are paused.")
            if request.canBeCancelled {
                Button("Cancel request") { Task { await desk.cancelManual(account, grant) } }
                    .buttonStyle(.vayadQuiet).disabled(desk.isBusy)
            }
        }
        appleStep(request.id)
        SettingsGroup("Before you ask") { beforeYouAsk }
        details
    }

    @ViewBuilder private func appleStep(_ request: UUID) -> some View {
        if grant.user.usesApple {
            SettingsGroup("Your Apple Account") {
                AppleDisconnectRow(request: request, grant: grant, service: account.service) {
                    guard account.deletionSession(for: grant) != nil, !desk.isBusy else { return false }
                    if case .pending(let id, _, _) = desk.status { return id == request }
                    return desk.manual?.id == request
                }
                .id(request)
            }
        }
    }

    @ViewBuilder private var beforeYouAsk: some View {
        SettingsText("Save a copy of what you need. If you pay through an app store, cancel in the store where you paid. Deleting your account doesn’t stop a store subscription.")
        AppleBillingLinks()
        if let current = account.grant { PersonalCopyButton(grant: current) }
    }

    private var details: some View {
        SettingsGroup {
            DisclosureGroup("What we delete") {
                SettingsText("Your sign-in, saved invoices, clients, recorded payments, designs, business details, connected mailboxes and follow-ups. We also remove Vayad’s access to your Google mailbox.")
            }
            DisclosureGroup("What stays, and why") {
                SettingsText("Issued invoices and the records of a business you share, because the law or the other members need them. We take your name off its history where we can. We also keep that you asked and when we did it, without your name.")
            }
        }
        .vayadFont(.callout, .semibold)
    }

    private func load() async { await desk.load(account, grant) }
}

/// Settings gives the page its own Back button. Before signing in it is the first page.
private struct DeletionTitle: ViewModifier {
    let isRoot: Bool

    func body(content: Content) -> some View {
        if isRoot { content.sheetTitle(Text("Delete account")) } else { content.innerPage("Delete account", backTo: String(localized: "Settings")) }
    }
}
