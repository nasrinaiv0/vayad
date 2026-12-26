import SwiftUI

/// The person's own terms and policies, printed on every new invoice.
struct WordingSettings: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var form = BusinessForm()
    @State private var answer: SettingsAnswer?
    @State private var choosing = false
    @State private var leaving = false

    /// Someone without business details can still write terms.
    private var hasChanges: Bool { form.phase == .ready && form.profile.policies != form.saved.policies }

    var body: some View {
        SettingsForm {
            switch form.phase {
            case .loading:
                Section { LoadingRows(label: "Loading your terms", count: 3) }.listRowBackground(Color.clear)
            case .failed:
                Section {
                    ErrorState(message: String(localized: "We couldn’t load your terms. Check your connection and try again."), retry: load)
                }
                .listRowBackground(Color.clear)
            case .ready: words
            }
        }
        .safeAreaInset(edge: .bottom) {
            if hasChanges || answer != nil {
                SaveBar(title: "Save terms", isSaving: form.isSaving, isReady: hasChanges, answer: answer) { save() }
            }
        }
        .innerPage("Terms & policies", backTo: String(localized: "Settings"), action: hasChanges ? { leaving = true } : nil)
        .modifier(UnsavedQuestion(isPresented: $leaving, save: { save(thenLeave: true) }, leave: { dismiss() }))
        .task { await load() }
        .onChange(of: form.profile.policies) { if hasChanges, !form.isSaving { answer = nil } }
        .sheet(isPresented: $choosing) {
            TermsSheet(text: form.profile.policies, business: form.profile.category) { form.profile.policies = $0 }
                .modifier(AppLockPrivacyCover())
        }
    }

    private var words: some View {
        SettingsGroup(note: "Ready-made wording is general, not legal advice.") {
            VStack(alignment: .leading, spacing: 6) {
                SettingsField("Terms and policies on your invoices", text: $form.profile.policies,
                              prompt: "For example, when payment is due and how changes are agreed.", lines: 6...14)
                Text("\(form.profile.policies.utf16.count) of \(TermsWording.longest) characters. Printed on every new invoice, and you can change them there.")
                    .vayadFont(.footnote).foregroundStyle(Look.muted)
            }
            Button { choosing = true } label: { VayadRow("Choose ready-made wording", icon: .fileAdd, opens: true) }.buttonStyle(.plain)
        }
    }

    private func load() async { if let grant = account.grant { await form.load(account.service, grant) } }

    private func save(thenLeave: Bool = false) {
        guard !form.isSaving, let grant = account.grant else { return }
        answer = nil
        Task {
            do {
                try await form.save(account.service, grant)
                answer = SettingsAnswer(words: String(localized: "Terms saved."))
                if thenLeave { dismiss() }
            } catch {
                answer = SettingsAnswer(words: String(localized: "Your terms weren’t saved. Check your connection and try again."), isProblem: true)
            }
        }
    }
}
