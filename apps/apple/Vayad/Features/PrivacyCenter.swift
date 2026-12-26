import SwiftUI

/// Asking for the account to be deleted, or where that request stands. Vayad never says that an account is gone while it
/// still exists. It opens from Settings, and before signing in for someone who only wants to delete their account.
struct PrivacyCenter: View {
    let grant: AccountService.Grant
    var deletionOnly = false
    @Environment(NativeAccount.self) private var account
    @State private var desk = PrivacyDesk()
    @State private var asking = false

    /// The person this page was opened for is still signed in.
    private var isCurrent: Bool {
        guard let current = account.deletionGrant ?? account.grant else { return false }
        return current.user.id == grant.user.id && (account.deletionGrant == nil || deletionOnly)
    }

    var body: some View {
        SettingsForm {
            if let said = desk.said { SettingsGroup { SettingsAnswerLine(answer: SettingsAnswer(words: said.words, isProblem: said.isProblem)) } }
            switch desk.phase {
            case .loading: Section { LoadingRows(label: "Checking your requests", count: 3) }.listRowBackground(Color.clear)
            case .failed: RequestsFailed(retry: load)
            case .ready: page
            }
        }
        .modifier(DeletionTitle(isRoot: account.deletionGrant != nil))
        .task(id: grant.user.id) { await load() }
        .alert("Delete your account?", isPresented: $asking) {
            Button("Keep my account", role: .cancel) {}
            Button("Request deletion", role: .destructive) { act { await desk.send(.deletion, $0, grant) } }
        } message: {
            if let email = grant.user.email {
                Text("A person checks your request first, so nothing is deleted yet. You can cancel until they start. We aim to finish within 30 days and will email \(email).\n\nReminders and recurring invoices pause now. You can’t get your records back after we delete them.")
            } else {
                Text("A person checks your request first, so nothing is deleted yet. You can cancel until they start. We aim to finish within 30 days and will email you.\n\nReminders and recurring invoices pause now. You can’t get your records back after we delete them.")
            }
        }
    }

    @ViewBuilder private var page: some View {
        let open = desk.open(.deletion)
        if let open {
            SettingsGroup("Your request") {
                RequestProgress(request: open, email: grant.user.email)
                SettingsText("Reminders and recurring invoices are paused. Everything else works until your account is deleted.")
                if open.canBeCancelled {
                    Button("Cancel request") { act { await desk.cancel(open, $0, grant) } }.buttonStyle(.vayadQuiet).disabled(desk.isBusy)
                }
            }
            if grant.user.usesApple {
                SettingsGroup("Your Apple Account") {
                    AppleDisconnectRow(request: open.id, grant: grant, service: account.service, validSession: { isCurrent }).id(open.id)
                }
            }
        }
        SettingsGroup("What we delete") {
            SettingsText("Your sign-in, saved invoices, clients, recorded payments, designs, business details, connected mailboxes and follow-ups. We also remove Vayad’s access to your Google mailbox.")
        }
        SettingsGroup("What stays, and why") {
            SettingsText("Issued invoices and the records of a business you share, because the law or the other members need them. We take your name off its history where we can. We also keep that you asked and when we did it, without your name.")
        }
        SettingsGroup("Before you ask") {
            SettingsText("Save a copy of what you need. If you pay through an app store, cancel in the store where you paid. Deleting your account doesn’t stop a store subscription.")
            PersonalCopyButton(grant: grant)
            if open == nil {
                if desk.isTaking {
                    Button(desk.isBusy ? "Sending…" : "Request account deletion") { asking = true }.buttonStyle(.vayadDanger).disabled(desk.isBusy)
                } else {
                    RequestsClosed()
                }
            }
        }
        SettingsGroup {
            NavigationLink { PolicyDraftView(document: .deletion) } label: { VayadRow("Everything about deletion", icon: .terms) }
        }
    }

    private func load() async { if isCurrent { await desk.load(account.service, grant) } }

    private func act(_ work: @escaping (AccountService) async -> Void) {
        guard isCurrent else { return }
        let service = account.service
        Task { await work(service) }
    }
}

/// Settings gives the page its own Back button. Before signing in it is the first page.
private struct DeletionTitle: ViewModifier {
    let isRoot: Bool

    func body(content: Content) -> some View {
        if isRoot { content.sheetTitle(Text("Delete account")) } else { content.innerPage("Delete account", backTo: String(localized: "Settings")) }
    }
}
