import AuthenticationServices
import CryptoKit
import SwiftUI

/// Sign in with Apple, with Google or with a code by email. New people get an account the same way.
struct SignInView: View {
    @Environment(NativeAccount.self) private var account
    @State private var policy: PolicyDraftView.Document?
    @State private var isWithApple = false
    @State private var isWithGoogle = false
    @State private var isDeleting = false
    @State private var usingPassword: Bool

    init(usingPassword: Bool = false) {
        _usingPassword = State(initialValue: usingPassword)
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                FoxChase().frame(height: enteringCode || usingPassword ? 64 : 104).accessibilityHidden(true)
                heading
                step
                if !account.message.isEmpty { SettingsAnswerLine(answer: SettingsAnswer(words: account.message, isProblem: true)) }
                if isAsking && !account.deletionOnly { TermsLine(usingPassword: usingPassword) }
                links
            }
            .disabled(account.busy || isWithApple || isWithGoogle)
            .padding(24).frame(maxWidth: 440).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Look.canvas)
        .task { await account.connect() }
        .onChange(of: account.deletionOnly) { _, _ in usingPassword = false }
        .onDisappear { account.recordTerms() }
        .sheet(item: $policy) { document in
            ReaderSheet(document: document).modifier(AppLockPrivacyCover())
        }
    }

    /// The first page, where a person chooses how to sign in.
    private var isAsking: Bool {
        account.service.configured && !account.connecting && !account.needsPlan && !account.needsFactor && account.codeEmail == nil
    }

    private var enteringCode: Bool { account.needsFactor || account.codeEmail != nil }

    private var heading: some View {
        VStack(spacing: 6) {
            Text(enteringCode ? "Enter your code" : account.deletionOnly ? "Verify your account" : "Sign in to Vayad")
                .vayadFont(.title, .bold).foregroundStyle(Look.ink).accessibilityAddTraits(.isHeader)
            if account.deletionOnly && !enteringCode {
                Text("Use the email of your account. Signing in alone won’t delete it.").vayadFont(.callout).foregroundStyle(Look.inkSoft)
            }
        }
        .multilineTextAlignment(.center)
    }

    @ViewBuilder private var step: some View {
        if account.connecting {
            ProgressView("Connecting to Vayad…")
        } else if !account.service.configured {
            Text("Sign-in is unavailable right now.").vayadFont(.callout).foregroundStyle(Look.inkSoft)
            Button("Try again") { Task { await account.connect() } }.buttonStyle(.vayadPrimary)
        } else if account.needsPlan {
            plan
        } else if account.needsFactor {
            SignInCode(email: nil)
        } else if let email = account.codeEmail {
            SignInCode(email: email)
        } else {
            if !account.deletionOnly {
                AppleSignIn(isOpen: $isWithApple)
                GoogleSignIn(isOpen: $isWithGoogle)
                Text("or").vayadFont(.subheadline).foregroundStyle(Look.muted)
            }
            SignInEmail(usingPassword: $usingPassword)
        }
    }

    @ViewBuilder private var plan: some View {
        if account.busy {
            ProgressView("Opening your account…")
        } else {
            Button("Try again") { Task { await account.retryPlan() } }.buttonStyle(.vayadPrimary)
            Button("Back to sign-in") { account.endSignIn() }.buttonStyle(.vayadQuiet)
        }
    }

    private var links: some View {
        VStack(spacing: 2) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 18) { documents }
                VStack(spacing: 0) { documents }
            }
            if account.deletionOnly {
                Button("How deletion works") { policy = .deletion }.frame(minHeight: Look.control)
                Link("Email our privacy team", destination: URL(string: "mailto:dpo@nasrinai.com")!).frame(minHeight: Look.control)
            } else if isAsking && !account.busy {
                // Work of someone whose sign-in ended may still wait here. It goes before an account is deleted.
                Button("Delete account") { if account.deviceOnly.isEmpty { account.startDeletion() } else { isDeleting = true } }
                    .frame(minHeight: Look.control)
                    .logOutQuestion(isPresented: $isDeleting) { account.startDeletion() }
            }
        }
        .buttonStyle(.plain).vayadFont(.footnote, .semibold).foregroundStyle(Look.link)
    }

    @ViewBuilder private var documents: some View {
        Button("Terms of Service") { policy = .terms }.frame(minHeight: Look.control)
        Button("Privacy Policy") { policy = .privacy }.frame(minHeight: Look.control)
    }
}

/// Says that the terms apply. Signing in after reading it is recorded once.
private struct TermsLine: View {
    let usingPassword: Bool

    var body: some View {
        Text(usingPassword
             ? "Passwords work for existing accounts. By continuing you agree to the Terms of Service. The Privacy Policy explains how we use your data. Vayad is for people 18 and over."
             : "New here? Signing in creates your account. By continuing you agree to the Terms of Service. The Privacy Policy explains how we use your data. Vayad is for people 18 and over.")
            .vayadFont(.footnote).foregroundStyle(Look.muted).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            .onAppear { TermsAcceptance.wereShown() }
    }
}

private struct SignInEmail: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.scenePhase) private var scene
    @Binding var usingPassword: Bool
    @State private var email = ""
    @State private var password = ""
    @FocusState private var editingPassword: Bool

    private var address: String { email.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var ready: Bool { EmailAddress.isLikely(address) && (!usingPassword || !password.isEmpty) }

    var body: some View {
        VStack(spacing: 12) {
            SettingsField("Email address", text: $email, prompt: "you@example.com", kind: usingPassword ? .username : .email)
                .submitLabel(usingPassword ? .next : .send)
                .onSubmit {
                    if usingPassword { editingPassword = true } else { send() }
                }
            if usingPassword {
                NamedField(name: "Password") {
                    SecureField("Password", text: $password, prompt: Text(verbatim: ""))
                        .textContentType(.password)
                        .privacySensitive()
                        .focused($editingPassword)
                        .submitLabel(.go)
                        .onSubmit(send)
                }
                .contentShape(Rectangle())
                .onTapGesture { editingPassword = true }
            }
            Button(action: send) {
                if usingPassword {
                    Text(account.busy ? "Signing in…" : "Sign in").frame(maxWidth: .infinity)
                } else {
                    Text(account.busy ? "Sending…" : "Email me a sign-in code").frame(maxWidth: .infinity)
                }
            }
            .buttonStyle(.vayadPrimary).disabled(!ready)
            if !account.deletionOnly {
                Button(usageLabel) {
                    password = ""
                    account.message = ""
                    usingPassword.toggle()
                }
                .buttonStyle(.plain).vayadFont(.callout, .semibold).foregroundStyle(Look.link)
                .frame(minHeight: Look.control)
            }
        }
        .onChange(of: scene) { _, phase in if phase == .background { password = "" } }
        .onDisappear { password = "" }
    }

    private var usageLabel: LocalizedStringKey { usingPassword ? "Use an email code" : "Use a password" }

    private func send() {
        guard ready, !account.busy else { return }
        let address = address
        if usingPassword {
            let entered = password
            password = ""
            editingPassword = false
            Task { await account.signInWithPassword(email: address, password: entered) }
        } else {
            Task { await account.authenticate("/auth/v1/otp", body: ["email": address]) }
        }
    }
}

private struct AppleSignIn: View {
    @Binding var isOpen: Bool
    @Environment(NativeAccount.self) private var account
    @State private var expected: String?

    var body: some View {
        // Apple's button fills the room that Google's button takes below, whatever the text size.
        GoogleSignInFace().hidden().overlay { button }.clipShape(GoogleSignInFace.shape)
            .onDisappear {
                if let expected { account.cancelAppleSignIn(expected) }
                expected = nil
                isOpen = false
            }
    }

    private var button: some View {
        SignInWithAppleButton(.continue) { request in
            let challenge = account.beginAppleSignIn()
            expected = challenge.state
            isOpen = true
            request.state = challenge.state
            request.nonce = SHA256.hash(data: Data(challenge.nonce.utf8)).map { String(format: "%02x", $0) }.joined()
            request.requestedScopes = [.email]
        } onCompletion: { result in
            guard let state = expected else { return }
            expected = nil
            isOpen = false
            finish(result, state)
        }
        .appleButtonLook(whileOpen: expected != nil)
    }

    private func finish(_ result: Result<ASAuthorization, any Error>, _ state: String) {
        switch result {
        case .success(let authorization):
            guard let apple = authorization.credential as? ASAuthorizationAppleIDCredential, apple.state == state else {
                account.cancelAppleSignIn(state)
                account.message = String(localized: "Apple couldn’t verify this request. Try again.")
                return
            }
            let identity = apple.identityToken, identifier = apple.user
            Task { await account.completeAppleSignIn(state: state, identity: identity, identifier: identifier) }
        case .failure(let error):
            account.cancelAppleSignIn(state)
            if (error as? ASAuthorizationError)?.code != .canceled {
                account.message = String(localized: "Apple sign-in didn’t finish. Try again or use email.")
            }
        }
    }
}
