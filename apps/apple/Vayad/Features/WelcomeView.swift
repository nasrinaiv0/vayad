import SwiftUI

/// Public previews and documents never create a draft. AccountGate owns the editor.
struct WelcomeView: View {
    @Environment(NativeAccount.self) private var account
    @State private var signingIn = false

    var body: some View {
        if let grant = account.deletionGrant {
            NavigationStack {
                PrivacyCenter(grant: grant, deletionOnly: true)
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Sign out") { account.signOut() } } }
            }
        } else if signingIn || !account.message.isEmpty || account.deletionOnly || account.needsPlan || account.needsFactor || account.codeEmail != nil {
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
    @State private var previewingTemplates = false
    @State private var creatingGuest = false
    @AppStorage(GuestAllowance.usedKey) private var usedGuest = false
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
                        promise(height: min(260, max(108, bounds.size.height * (wide ? 0.29 : 0.23)))).frame(maxWidth: .infinity)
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
        .background(Look.canvas)
        .sheet(isPresented: $creatingGuest) {
            GuestAccessSheet(spent: usedGuest, signIn: {
                creatingGuest = false
                signIn()
            }).modifier(AppLockPrivacyCover())
        }
        .sheet(isPresented: $previewingTemplates) {
            templates.modifier(AppLockPrivacyCover())
        }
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
        VStack(spacing: 10) {
            Button(action: signIn) { Text("Sign in").frame(maxWidth: .infinity) }.buttonStyle(.vayadPrimary)
            if usedGuest {
                Button { creatingGuest = true } label: { Text("Review access").frame(maxWidth: .infinity) }.buttonStyle(.vayadQuiet)
                Text("Sign in to make another invoice.")
            } else {
                Button { creatingGuest = true } label: { Text("Continue as guest").frame(maxWidth: .infinity) }.buttonStyle(.vayadQuiet)
                Text("Make one Standard PDF without signing in.")
            }
            Button { previewingTemplates = true } label: {
                Text("Browse templates").frame(maxWidth: .infinity, minHeight: Look.control)
            }.buttonStyle(.plain).vayadFont(.callout, .semibold).foregroundStyle(Look.link)
        }
        .vayadFont(.callout).foregroundStyle(Look.muted).multilineTextAlignment(.center)
    }

    private var templates: some View {
        NavigationStack {
            TemplatesView(onOpenDraft: {
                previewingTemplates = false
                signIn()
            })
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { previewingTemplates = false } } }
        }
        #if os(macOS)
        .frame(minWidth: 520, minHeight: 560)
        #endif
    }

    @ViewBuilder private var legal: some View {
        ForEach([PolicyDraftView.Document.terms, .privacy, .retention]) { document in
            Button(document.title) { reader = document }
                .buttonStyle(.plain).vayadFont(.footnote, .semibold).foregroundStyle(Look.link).frame(minHeight: Look.control)
        }
    }
}

private struct GuestAccessSheet: View {
    let spent: Bool
    let signIn: () -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var invoice = false
    @State private var email = ""
    @State private var attempted = false

    var body: some View {
        if invoice {
            GuestInvoiceSheet(signIn: signIn)
        } else {
            NavigationStack {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        HStack(spacing: 10) {
                            VayadMark().frame(width: 26, height: 26)
                            Text("One year of Premium")
                        }
                            .vayadFont(.headline, .semibold).foregroundStyle(Look.link)
                        Text("Invited to review Vayad? Enter the admin email to open a shared test workspace. Use sample details only.")
                            .foregroundStyle(Look.muted)
                        SettingsField("Admin email", text: $email, kind: .email)
                            .onChange(of: email) { _, _ in attempted = false }
                        if attempted && !account.reviewError.isEmpty {
                            Text(account.reviewError).foregroundStyle(Look.muted)
                        }
                        Button {
                            attempted = true
                            Task { await account.enterReview(email) }
                        } label: {
                            Text(account.busy ? "Opening…" : "Open review workspace").frame(maxWidth: .infinity)
                        }.buttonStyle(.vayadPrimary)
                            .disabled(!EmailAddress.isLikely(email.trimmingCharacters(in: .whitespacesAndNewlines)))
                        Button {
                            email = ""
                            if spent { dismiss() } else { invoice = true }
                        } label: { Text("Not now").frame(maxWidth: .infinity) }.buttonStyle(.vayadQuiet)
                    }.padding(22)
                }
                .background(Look.canvas)
                .navigationTitle("Guest access")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Close") { dismiss() }
                    }
                }
            }
            .disabled(account.busy)
            .interactiveDismissDisabled(account.busy)
            .presentationDetents([.medium, .large])
        }
    }
}
