import SwiftUI

/// Wording to choose from, and Aries for a text of one's own. What is chosen lands where it can still be edited.
struct TermsSheet: View {
    let text: String
    let onUse: (String) -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var writer: TermsWriter
    @State private var canWrite = false

    init(text: String, business: BusinessCategory, country: String = UserDefaults.standard.string(forKey: LocalCountry.key) ?? LocalCountry.first,
         onUse: @escaping (String) -> Void) {
        self.text = text
        self.onUse = onUse
        _writer = State(initialValue: TermsWriter(business: business, country: country))
    }

    var body: some View {
        NavigationStack {
            SettingsForm {
                if canWrite, let grant = account.grant {
                    SettingsGroup {
                        NavigationLink { WriteTermsPage(writer: writer, grant: grant, text: text, onUse: use) } label: {
                            VayadRow("Write mine with Aries", detail: "Three quick choices", icon: .aries)
                        }
                    }
                }
                TermsOptions(options: TermsWording.readyMade, text: text, onUse: use)
            }
            .sheetTitle(Text("Terms & policies"))
            .sheetClose { dismiss() }
            .task { await look() }
        }
        .presentationDetents([.large])
    }

    private func use(_ words: String) {
        onUse(words)
        dismiss()
    }

    /// Aries is offered only when the service can answer. Everyone else keeps the ready-made wording.
    private func look() async {
        guard account.premium, let grant = account.grant else { return }
        canWrite = (try? await account.service.capabilities(grant))?.aiAssistant == true
    }
}

/// Texts with one button each. "Add below mine" shows when there is a text already.
struct TermsOptions: View {
    let options: [AnswerCard.Terms]
    let text: String
    let onUse: (String) -> Void

    private var current: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        ForEach(options, id: \.self) { option in
            SettingsGroup {
                VStack(alignment: .leading, spacing: 10) {
                    Text(verbatim: option.title).vayadFont(.headline).foregroundStyle(Look.ink).accessibilityAddTraits(.isHeader)
                    Text(verbatim: option.text).vayadFont(.callout).foregroundStyle(Look.inkSoft).fixedSize(horizontal: false, vertical: true)
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: Look.gap) { buttons(option) }
                        VStack(alignment: .leading, spacing: Look.gap) { buttons(option) }
                    }
                }
                .padding(.vertical, 4)
            }
        }
        SettingsGroup(note: "General wording, not legal advice. You can edit it after you add it.") {}
    }

    @ViewBuilder private func buttons(_ option: AnswerCard.Terms) -> some View {
        Button(current == option.text ? "In use" : "Use this") { onUse(option.text) }
            .buttonStyle(.vayadQuiet).accessibilityHint(option.title)
        if let both = TermsWording.adding(option.text, below: text) {
            Button("Add below mine") { onUse(both) }.buttonStyle(.vayadQuiet).accessibilityHint(option.title)
        }
    }
}

/// Three choices, the person's consent, and up to three texts from Aries.
private struct WriteTermsPage: View {
    @Bindable var writer: TermsWriter
    let grant: AccountService.Grant
    let text: String
    let onUse: (String) -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var consent = AiConsent.shared
    @State private var reporting = false

    var body: some View {
        SettingsForm {
            switch writer.step {
            case .choose: choices
            case .ask:
                SettingsGroup("Let Aries AI answer?") {
                    AiConsentQuestion { allow() } later: { writer.stop() }
                }
            case .write:
                SettingsGroup {
                    VStack(spacing: Look.gap) {
                        ProgressView()
                        Text("Writing your terms…").vayadFont(.headline)
                        Button("Stop") { writer.stop() }.buttonStyle(.vayadQuiet)
                    }
                    .frame(maxWidth: .infinity).padding(.vertical, 12)
                }
            case .pick(let options): picks(options)
            }
        }
        .formFoot(on: Look.canvas, isShown: isChoosing) {
            if let problem = writer.problem {
                SettingsAnswerLine(answer: SettingsAnswer(words: String(localized: "\(problem) The ready-made wording still works."), isProblem: true))
            } else if !writer.brief.isReady {
                Text("Choose a deposit or something to cover.").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
            Button { write(allowed: consent.allows(grant.user.id)) } label: { Text("Write my terms").frame(maxWidth: .infinity) }
                .buttonStyle(.vayadPrimary).disabled(!writer.brief.isReady)
        }
        .innerPage("Write mine with Aries", backTo: String(localized: "Terms & policies"), action: back)
    }

    private var isChoosing: Bool { if case .choose = writer.step { true } else { false } }

    @ViewBuilder private var choices: some View {
        SettingsGroup("How much is paid before you start?") {
            Picker("How much is paid before you start?", selection: $writer.brief.deposit) {
                ForEach(TermsBrief.Deposit.allCases, id: \.self) { Text(verbatim: $0.title).tag($0) }
            }
            .modifier(FewChoices())
        }
        SettingsGroup("What should it cover?") {
            ForEach(TermsBrief.Subject.allCases, id: \.self) { subject in
                CheckRow(title: subject.title, isOn: writer.brief.subjects.contains(subject)) { toggle(subject) }
            }
        }
        SettingsGroup("How should it sound?") {
            Picker("How should it sound?", selection: $writer.brief.tone) {
                ForEach(TermsBrief.Tone.allCases, id: \.self) { Text(verbatim: $0.title).tag($0) }
            }
            .modifier(FewChoices())
        }
    }

    @ViewBuilder private func picks(_ options: [AnswerCard.Terms]) -> some View {
        SettingsGroup(note: "Written by AI. Check it before you use it.") {}
        TermsOptions(options: options, text: text, onUse: onUse)
        SettingsGroup {
            Button { reporting = true } label: { VayadRow("Report this wording", icon: .alertCircle, opens: true) }.buttonStyle(.plain)
                .sheet(isPresented: $reporting) {
                    ReportSheet(feature: .terms, answer: options.map { $0.title + "\n" + $0.text }.joined(separator: "\n\n"), grant: grant)
                        .modifier(AppLockPrivacyCover())
                }
        }
    }

    private func toggle(_ subject: TermsBrief.Subject) {
        if writer.brief.subjects.contains(subject) { writer.brief.subjects.remove(subject) } else { writer.brief.subjects.insert(subject) }
    }

    private func allow() {
        consent.change(to: true, for: grant.user.id)
        write(allowed: true)
    }

    private func write(allowed: Bool) {
        let service = account.service, grant = grant
        writer.start(allowed: allowed) { brief in try await service.writeTerms(brief, grant: grant) }
    }

    private func back() {
        if writer.step == .choose { dismiss() } else { writer.stop() }
    }
}

/// Segments, and a list at the text sizes that don't fit in them.
private struct FewChoices: ViewModifier {
    @Environment(\.dynamicTypeSize) private var textSize

    func body(content: Content) -> some View {
        if textSize.isAccessibilitySize { content.pickerStyle(.menu).labelsHidden() } else { content.pickerStyle(.segmented).labelsHidden() }
    }
}

/// One line that is on or off, with a check mark.
struct CheckRow: View {
    let title: String
    let isOn: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: Look.gap) {
                Text(verbatim: title).vayadFont(.body).foregroundStyle(Look.ink)
                Spacer(minLength: 0)
                VayadIcon(.check, size: 20).foregroundStyle(Look.ink).opacity(isOn ? 1 : 0)
            }
            .frame(minHeight: Look.control).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityAddTraits(isOn ? [.isSelected] : [])
    }
}
