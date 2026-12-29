import SwiftUI

/// AccountGate owns the workspace, including templates. Help and policies are public.
struct WelcomeView: View {
    @Environment(NativeAccount.self) private var account
    @State private var signingIn = false

    var body: some View {
        if let grant = account.deletionGrant {
            NavigationStack {
                PrivacyCenter(grant: grant).id(grant.login)
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Log out") { account.endSignIn() } } }
            }
        } else if signingIn || account.switchingAccount || account.deletionNotice != nil || !account.message.isEmpty || account.deletionOnly || account.needsPlan || account.needsFactor || account.codeEmail != nil {
            NavigationStack {
                SignInView()
                    .onAppear { signingIn = true }
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            BackButton(inBar: true) {
                                account.endSignIn()
                                signingIn = false
                            }
                            .disabled(account.busy)
                        }
                    }
            }
        } else {
            FrontPage { signingIn = true }.modifier(IntroGate())
        }
    }
}

/// What everyone sees before signing in.
private struct FrontPage: View {
    let signIn: () -> Void
    @Environment(\.dynamicTypeSize) private var size
    @State private var reader: PolicyDraftView.Document?

    var body: some View {
        GeometryReader { bounds in
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    top
                    Spacer(minLength: 2)
                    let wide = bounds.size.width >= 760 && !size.isAccessibilitySize
                    let layout = wide ? AnyLayout(HStackLayout(spacing: 36)) : AnyLayout(VStackLayout(spacing: 22))
                    layout {
                        promise(height: min(260, max(112, bounds.size.height * 0.29))).frame(maxWidth: .infinity)
                        buttons.frame(maxWidth: 400)
                    }
                    .frame(maxWidth: .infinity)
                    Spacer(minLength: 0)
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 18) { legal }.fixedSize(horizontal: true, vertical: false)
                        VStack(spacing: 0) { legal }
                    }
                    .frame(maxWidth: .infinity)
                }
                .padding(22)
                .frame(maxWidth: 980, minHeight: bounds.size.height)
                .frame(maxWidth: .infinity)
            }
        }
        .clearOfFold()
        .background(Look.canvas)
        .sheet(item: $reader) { document in
            ReaderSheet(document: document).modifier(AppLockPrivacyCover())
        }
    }

    private var top: some View {
        HStack(spacing: 8) {
            VayadMark().frame(width: 40, height: 40)
            Text(verbatim: "Vayad").vayadFont(.title2, .bold).foregroundStyle(Look.ink)
            Spacer()
            IconButton("Help Center", icon: .help) { reader = .help }.foregroundStyle(Look.ink)
        }
    }

    private func promise(height: CGFloat) -> some View {
        VStack(spacing: 12) {
            Text("Invoicing,\nminus the fuss.").vayadFont(.largeTitle, .bold).foregroundStyle(Look.ink).multilineTextAlignment(.center)
                .accessibilityAddTraits(.isHeader)
            FoxChase().frame(maxWidth: 440).frame(height: height)
        }
    }

    private var buttons: some View {
        VStack(spacing: 12) {
            Button(action: signIn) { Text("Sign in").frame(maxWidth: .infinity) }.buttonStyle(.vayadPrimary)
            Text("Sign in to create an invoice.").vayadFont(.callout).foregroundStyle(Look.muted).multilineTextAlignment(.center)
        }
    }

    @ViewBuilder private var legal: some View {
        ForEach([PolicyDraftView.Document.terms, .privacy, .retention]) { document in
            Button(document.title) { reader = document }
                .buttonStyle(.plain).vayadFont(.footnote, .semibold).foregroundStyle(Look.link).frame(minHeight: Look.control)
        }
    }
}
