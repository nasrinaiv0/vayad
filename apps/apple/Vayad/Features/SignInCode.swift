import SwiftUI

/// Six digits from an email or from an authenticator app. The last one signs in by itself.
struct SignInCode: View {
    /// Nil asks for the code of the authenticator app.
    let email: String?
    private static let length = 6, pause = 60
    @Environment(NativeAccount.self) private var account
    @State private var code = ""
    @State private var wait = Self.pause
    @State private var sent = 0
    @FocusState private var isTyping: Bool

    var body: some View {
        VStack(spacing: 14) {
            Text(words).vayadFont(.callout).foregroundStyle(Look.inkSoft).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            VStack(spacing: 4) {
                Text(email == nil ? "Authenticator code" : "Sign-in code").vayadFont(.footnote).foregroundStyle(Look.muted).accessibilityHidden(true)
                field
            }
            .frame(maxWidth: .infinity).card()
            Text(account.busy ? "Signing you in…" : "Enter or paste all six digits to sign in automatically.").vayadFont(.footnote).foregroundStyle(Look.muted)
            if email != nil {
                Button(wait > 0 ? "Resend code in \(wait) s" : "Resend code", action: resend).buttonStyle(.vayadQuiet).disabled(wait > 0)
            }
            Button(email == nil ? "Use another method" : "Use a different email") {
                if account.deletionOnly { account.startDeletion() } else { account.signOut() }
            }
            .buttonStyle(.plain).vayadFont(.callout, .semibold).foregroundStyle(Look.link).frame(minHeight: Look.control)
        }
        .onAppear { isTyping = true }
        .task(id: sent) {
            wait = Self.pause
            while wait > 0 {
                do { try await Task.sleep(for: .seconds(1)) } catch { return }
                wait -= 1
            }
        }
        .onChange(of: account.busy) { if !account.busy { isTyping = true } }
    }

    private var words: LocalizedStringKey {
        if let email { return "We sent a 6-digit code to \(email)." }
        return "Enter the code from your authenticator app."
    }

    private var field: some View {
        TextField(email == nil ? "Authenticator code" : "Sign-in code", text: $code, prompt: Text(verbatim: "000000"))
            .focused($isTyping).textFieldStyle(.plain).multilineTextAlignment(.center)
            .vayadFont(.title, .bold).monospacedDigit().foregroundStyle(Look.ink).frame(minHeight: Look.control)
            #if os(iOS)
            .keyboardType(.numberPad)
            #endif
            .textContentType(.oneTimeCode)
            .onChange(of: code) { take(code) }
    }

    /// Keeps the digits only, so a pasted "123 456" works too.
    private func take(_ typed: String) {
        let digits = String(typed.filter { $0.isASCII && $0.isNumber }.prefix(Self.length))
        if digits != typed { return code = digits }
        guard digits.count == Self.length, !account.busy else { return }
        code = ""
        let body = email.map { ["email": $0, "token": digits, "type": "email"] } ?? ["code": digits]
        Task { await account.authenticate("/auth/v1/verify", body: body) }
    }

    private func resend() {
        guard let email, wait == 0, !account.busy else { return }
        code = ""
        sent += 1
        Task { await account.authenticate("/auth/v1/otp", body: ["email": email]) }
    }
}
