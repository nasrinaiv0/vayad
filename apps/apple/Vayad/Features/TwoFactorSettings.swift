import SwiftUI

/// A code from an authenticator app as a second step at sign-in.
struct TwoFactorSettings: View {
    @Environment(NativeAccount.self) private var account
    @State private var desk = AuthenticatorDesk()
    @State private var leaving: AccountService.Factor?

    var body: some View {
        SettingsForm {
            if let said = desk.said { SettingsGroup { SettingsAnswerLine(answer: SettingsAnswer(words: said.words, isProblem: said.isProblem)) } }
            switch desk.phase {
            case .loading: Section { LoadingRows(label: "Checking your authenticators", count: 2) }.listRowBackground(Color.clear)
            case .failed: SettingsGroup {
                ErrorState(message: String(localized: "Your authenticators couldn’t be loaded. Nothing has changed.")) { await desk.load(account) }
            }
            case .ready: if let setup = desk.setup { NewAuthenticatorSteps(setup: setup, desk: desk) } else { list }
            }
        }
        .innerPage("Two-factor authentication", backTo: String(localized: "Settings"))
        .task(id: account.grant?.user.id) { await desk.load(account) }
        .alert(leaving?.status == "verified" ? "Remove this authenticator?" : "Discard this setup?",
               isPresented: Binding(get: { leaving != nil }, set: { if !$0 { leaving = nil } }), presenting: leaving) { factor in
            Button("Keep it", role: .cancel) {}
            Button("Remove", role: .destructive) { Task { await desk.remove(factor.id, account) } }
        } message: { factor in
            Text(factor.status == "verified" ? "After this, your email code or Apple or Google sign-in is enough to open your account." : "Nothing changes for your account.")
        }
    }

    @ViewBuilder private var list: some View {
        SettingsGroup {
            SettingsText("With this on, signing in also needs a code from an app on your phone. Someone who gets into your email still can’t open your account.")
            ForEach(Array(desk.authenticators.enumerated()), id: \.element.id) { index, factor in
                FactRow("Authenticator \(index + 1)", factor.status == "verified" ? "On" : "Not finished")
                Button(factor.status == "verified" ? "Remove authenticator" : "Discard this setup") { leaving = factor }
                    .buttonStyle(.vayadQuiet).disabled(desk.isBusy)
            }
            Button("Add authenticator") { Task { await desk.start(account) } }.buttonStyle(.vayadPrimary).disabled(desk.isBusy)
        }
    }
}

/// Add the key to an app, then prove it with one code.
private struct NewAuthenticatorSteps: View {
    let setup: AccountService.NewAuthenticator
    let desk: AuthenticatorDesk
    @Environment(NativeAccount.self) private var account
    @State private var code = ""
    @State private var copied = false

    var body: some View {
        SettingsGroup("Set up your authenticator") {
            SettingsText("Open your authenticator app, or enter this key there by hand. Keep it private.")
            Link(destination: setup.link) { Text("Open authenticator app") }.buttonStyle(.vayadQuiet)
            Text(verbatim: setup.key).font(.callout.monospaced()).foregroundStyle(Look.ink).textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
            Button(copied ? "Key copied" : "Copy key") {
                Clipboard.copy(setup.key)
                copied = true
            }
            .buttonStyle(.vayadQuiet)
        }
        if let picture = QRPicture.once(setup.link.absoluteString) {
            SettingsGroup("On another device") {
                SettingsText("Scan this code with the app there.")
                Image(decorative: picture, scale: 1).interpolation(.none).resizable().scaledToFit()
                    .frame(width: 200, height: 200).padding(12).background(.white, in: RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous))
                    .frame(maxWidth: .infinity)
                    .accessibilityElement().accessibilityLabel("Setup code for your authenticator app")
            }
        }
        SettingsGroup {
            VStack(alignment: .leading, spacing: 6) {
                Text("Authenticator code").fieldName()
                field.fieldBox()
            }
            Button(desk.isBusy ? "Verifying…" : "Verify code", action: verify).buttonStyle(.vayadPrimary).disabled(desk.isBusy || code.count != 6)
            Button("Cancel setup") { Task { await desk.remove(setup.id, account) } }.buttonStyle(.vayadQuiet).disabled(desk.isBusy)
        }
    }

    private var field: some View {
        TextField("Authenticator code", text: $code, prompt: Text(verbatim: "000000"))
            .textFieldStyle(.plain).vayadFont(.title3, .semibold).monospacedDigit().foregroundStyle(Look.ink)
            #if os(iOS)
            .keyboardType(.numberPad)
            #endif
            .textContentType(.oneTimeCode)
            .onChange(of: code) {
                // A pasted "123 456" works too.
                let digits = String(code.filter { $0.isASCII && $0.isNumber }.prefix(6))
                if digits != code { code = digits }
            }
            .onSubmit(verify)
    }

    private func verify() {
        guard code.count == 6, !desk.isBusy else { return }
        let typed = code
        Task {
            await desk.confirm(typed, account)
            code = ""
        }
    }
}
