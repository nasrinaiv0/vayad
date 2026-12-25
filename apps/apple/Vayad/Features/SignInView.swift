import AuthenticationServices
import CryptoKit
import SwiftUI

struct SignInView: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.colorScheme) private var scheme
    @State private var policy: PolicyDraftView.Document?
    @State private var appleState: String?
    @State private var email = ""
    @State private var code = ""

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                FoxChase().frame(height:155)
                Text(account.deletionOnly ? "Verify your account" : "Sign in to Vayad").font(.title.bold())
                if account.deletionOnly {
                    Text("Sign in to review or request deletion. You will confirm before any request is submitted.")
                        .font(.callout).foregroundStyle(.secondary)
                }
                if account.connecting {
                    ProgressView("Connecting to Vayad…")
                } else if !account.service.configured {
                    Text("Sign-in is unavailable right now.")
                    Button("Try again") { Task { await account.connect() } }
                    Link("Open Vayad on the web", destination:URL(string:"https://vayad.nasrinai.com/")!)
                } else if account.needsPlan {
                    if account.busy {
                        Text("Checking your account…")
                    } else {
                        Button("Try again") { Task { await account.retryPlan() } }
                            .buttonStyle(VayadActionStyle(primary:true))
                        Button("Return to sign-in") { account.logout() }
                    }
                } else if account.needsFactor || account.codeEmail != nil {
                    Text(account.needsFactor ? "Enter your authenticator code" : "Enter the code sent to \(account.codeEmail ?? "")")
                    TextField("6-digit code", text:$code).textContentType(.oneTimeCode)
                        .textFieldStyle(.roundedBorder)
                    Button("Verify") {
                        let body = account.needsFactor ? ["code":code] :
                            ["email":account.codeEmail ?? "", "token":code, "type":"email"]
                        code = ""
                        Task { await account.authenticate("/auth/v1/verify", body:body) }
                    }.buttonStyle(VayadActionStyle(primary:true)).disabled(code.count != 6 || !code.allSatisfy { $0.isASCII && $0.isNumber })
                    Button(account.deletionOnly ? "Use another email" : "Use another method") {
                        code = ""
                        if account.deletionOnly { account.startDeletion() } else { account.logout() }
                    }
                } else {
                    if !account.deletionOnly {
                        SignInWithAppleButton(.continue) { request in
                            let challenge = account.beginAppleSignIn()
                            appleState = challenge.state
                            request.state = challenge.state
                            request.nonce = SHA256.hash(data:Data(challenge.nonce.utf8)).map { String(format:"%02x",$0) }.joined()
                            request.requestedScopes = [.email]
                        } onCompletion: { result in
                            guard let state = appleState else { return }
                            appleState = nil
                            switch result {
                            case .success(let authorization):
                                guard let apple = authorization.credential as? ASAuthorizationAppleIDCredential,
                                      apple.state == state else {
                                    account.cancelAppleSignIn(state)
                                    account.message = "Apple couldn’t verify this request. Try again."
                                    return
                                }
                                let identity = apple.identityToken
                                let identifier = apple.user
                                Task { await account.completeAppleSignIn(state:state, identity:identity, identifier:identifier) }
                            case .failure(let error):
                                account.cancelAppleSignIn(state)
                                if (error as? ASAuthorizationError)?.code != .canceled {
                                    account.message = "Apple sign-in didn’t finish. Try again or use email."
                                }
                            }
                        }
                        .signInWithAppleButtonStyle(scheme == .dark ? .white : .black)
                        .frame(height:50).clipShape(Capsule())
                        Text("or").foregroundStyle(.secondary)
                    } else {
                        Text("Use the email on your existing account. If you used Apple’s private relay, you can also request deletion after signing in with Apple.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                    TextField("Email address", text:$email).textContentType(.emailAddress)
                        .textFieldStyle(.roundedBorder).autocorrectionDisabled()
                    Button("Email me a sign-in code") {
                        let address = email.trimmingCharacters(in:.whitespacesAndNewlines)
                        Task { await account.authenticate("/auth/v1/otp", body:["email":address]) }
                    }.buttonStyle(VayadActionStyle(primary:true)).disabled(!email.contains("@"))
                    if !account.deletionOnly {
                        Text("Signing in creates your account if you’re new.").font(.footnote)
                    }
                }
                if !account.deletionOnly && !account.busy && !account.needsFactor && account.codeEmail == nil {
                    Button("Delete account") { code = ""; account.startDeletion() }
                        .buttonStyle(.plain).font(.footnote).frame(minHeight: 44)
                }
                HStack(spacing:18) {
                    Button("Terms of Service") { policy = .terms }
                    Button("Privacy Policy") { policy = .privacy }
                }.font(.caption)
                if account.deletionOnly {
                    Button("Deletion instructions") { policy = .deletion }.font(.footnote)
                    Link("Get help from NasrinAI", destination:URL(string:"mailto:dpo@nasrinai.com")!)
                        .font(.footnote)
                }
                if account.busy { ProgressView() }
                if !account.message.isEmpty { Text(account.message).font(.callout).foregroundStyle(.secondary) }
            }
            .disabled(account.busy || appleState != nil).multilineTextAlignment(.center).tint(Color.primary).padding(24)
            .frame(maxWidth:420).frame(maxWidth:.infinity)
        }
        .task { await account.connect() }
        .onDisappear {
            if let state = appleState { account.cancelAppleSignIn(state) }
            appleState = nil
        }
        .sheet(item:$policy) { document in
            NavigationStack {
                PolicyDraftView(document:document)
                    .toolbar { ToolbarItem(placement:.confirmationAction) { Button("Done") { policy = nil } } }
            }
            .scrollIndicators(.hidden, axes: .vertical)
            .modifier(AppLockPrivacyCover())
        }
    }
}
