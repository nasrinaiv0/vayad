import SwiftUI

/// Public previews and documents never create a draft. AccountGate owns the editor.
struct WelcomeView: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.dynamicTypeSize) private var size
    @Environment(\.colorScheme) private var scheme
    @State private var previewingTemplates = false
    @State private var reader: PolicyDraftView.Document?
    @State private var signingIn = false

    var body: some View {
        if let grant = account.deletionGrant {
            NavigationStack {
                PrivacyCenter(grant: grant, deletionOnly: true)
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Sign out") { account.logout() }
                        }
                    }
            }
        } else if signingIn || !account.message.isEmpty || account.deletionOnly || account.needsPlan || account.needsFactor || account.codeEmail != nil {
            NavigationStack {
                SignInView()
                    .onAppear { signingIn = true }
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Back") {
                                account.logout()
                                signingIn = false
                            }
                            .disabled(account.busy)
                        }
                    }
            }
        } else {
            GeometryReader { bounds in
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        HStack(spacing: 8) {
                            VayadMark().frame(width: 40, height: 40)
                            Text("Vayad").font(.title2.bold())
                            Spacer()
                            Button { reader = .help } label: {
                                Image(systemName: "questionmark.circle").frame(width: 44, height: 44)
                            }.buttonStyle(.plain).accessibilityLabel("Help Center")
                        }
                        Spacer(minLength: 2)
                        let wide = bounds.size.width >= 760 && !size.isAccessibilitySize
                        let layout = wide ? AnyLayout(HStackLayout(spacing: 36)) : AnyLayout(VStackLayout(spacing: 22))
                        layout {
                            VStack(spacing: 12) {
                                Text("Invoicing,\nminus the fuss.")
                                    .font(.largeTitle.bold()).multilineTextAlignment(.center)
                                    .accessibilityAddTraits(.isHeader)
                                FoxChase().frame(maxWidth: 440).frame(height: min(260, max(112, bounds.size.height * 0.29)))
                            }
                            .frame(maxWidth: .infinity)
                            VStack(spacing: 12) {
                                Button { signingIn = true } label: {
                                    Text("Sign in").frame(maxWidth: .infinity)
                                }.buttonStyle(VayadActionStyle(primary: true))
                                Button { previewingTemplates = true } label: {
                                    Text("Browse templates").frame(maxWidth: .infinity)
                                }.buttonStyle(VayadActionStyle())
                                Text("Sign in to create an invoice.")
                                    .foregroundStyle(Color.primary.opacity(0.76)).font(.callout).multilineTextAlignment(.center)
                            }
                            .frame(maxWidth: 400)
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
            .background {
                RadialGradient(colors: [Color.yellow.opacity(scheme == .dark ? 0.12 : 0.19), .clear],
                               center: .center, startRadius: 8, endRadius: 330).ignoresSafeArea()
            }
            .sheet(isPresented: $previewingTemplates) {
                NavigationStack {
                    TemplatesView(onOpenDraft: {
                        previewingTemplates = false
                        signingIn = true
                    })
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Done") { previewingTemplates = false }
                        }
                    }
                }
                .modifier(AppLockPrivacyCover())
                #if os(macOS)
                .frame(minWidth: 520, minHeight: 560)
                #endif
            }
            .sheet(item: $reader) { document in
                NavigationStack {
                    PolicyDraftView(document: document)
                        .toolbar {
                            ToolbarItem(placement: .confirmationAction) { Button("Done") { reader = nil } }
                        }
                }
                .modifier(AppLockPrivacyCover())
                #if os(macOS)
                .frame(minWidth: 500, minHeight: 580)
                #endif
            }
            .modifier(IntroGate())
        }
    }

    @ViewBuilder private var legal: some View {
        ForEach([PolicyDraftView.Document.terms, .privacy, .retention]) { document in
            Button(document.title) { reader = document }
                .buttonStyle(.plain).font(.footnote).foregroundStyle(Color.primary.opacity(0.78)).frame(minHeight: 44)
        }
    }
}
