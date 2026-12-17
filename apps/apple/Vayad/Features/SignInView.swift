import AuthenticationServices
import CryptoKit
import SwiftUI

struct SignInView: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.colorScheme) private var scheme
    @State private var policy: PolicyDraftView.Document?
    @State private var nonce = ""
    @State private var email = ""
    @State private var code = ""

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                FoxChase().frame(height:155)
                Text("Sign in to Vayad").font(.title.bold())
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
                    }.buttonStyle(VayadActionStyle(primary:true)).disabled(code.count != 6 || !code.allSatisfy(\.isNumber))
                    Button("Use another method") { code = ""; account.logout() }
                } else {
                    SignInWithAppleButton(.continue) { request in
                        nonce = UUID().uuidString + UUID().uuidString
                        request.nonce = SHA256.hash(data:Data(nonce.utf8)).map { String(format:"%02x",$0) }.joined()
                        request.requestedScopes = [.email, .fullName]
                    } onCompletion: { result in
                        let original = nonce
                        nonce = ""
                        guard case .success(let authorization) = result,
                              let apple = authorization.credential as? ASAuthorizationAppleIDCredential,
                              let bytes = apple.identityToken, let token = String(data:bytes, encoding:.utf8),
                              !original.isEmpty else {
                            account.message = "Apple sign-in didn’t finish. Try again or use email."
                            return
                        }
                        Task {
                            await account.authenticate("/auth/v1/token?grant_type=id_token",
                                body:["provider":"apple","id_token":token,"nonce":original])
                        }
                    }
                    .signInWithAppleButtonStyle(scheme == .dark ? .white : .black)
                    .frame(height:50).clipShape(Capsule())
                    Text("or").foregroundStyle(.secondary)
                    TextField("Email address", text:$email).textContentType(.emailAddress)
                        .textFieldStyle(.roundedBorder).autocorrectionDisabled()
                    Button("Email me a sign-in code") {
                        let address = email.trimmingCharacters(in:.whitespacesAndNewlines)
                        Task { await account.authenticate("/auth/v1/otp", body:["email":address]) }
                    }.buttonStyle(VayadActionStyle(primary:true)).disabled(!email.contains("@"))
                    Text("Signing in creates your account if you’re new.").font(.footnote)
                }
                HStack(spacing:18) {
                    Button("Terms of Service") { policy = .terms }
                    Button("Privacy Policy") { policy = .privacy }
                }.font(.caption)
                if account.busy { ProgressView() }
                if !account.message.isEmpty { Text(account.message).font(.callout).foregroundStyle(.secondary) }
            }
            .disabled(account.busy).multilineTextAlignment(.center).padding(24)
            .frame(maxWidth:420).frame(maxWidth:.infinity)
        }
        .task { await account.connect() }
        .sheet(item:$policy) { document in
            NavigationStack {
                PolicyDraftView(document:document)
                    .toolbar { ToolbarItem(placement:.confirmationAction) { Button("Done") { policy = nil } } }
            }.scrollIndicators(.hidden, axes:.vertical)
        }
    }
}
