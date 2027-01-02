import SwiftUI

/// Questions by task, closed until asked. A search opens the only answer when there is just one.
struct HelpCenter: View {
    @State private var question = ""
    @State private var open: Set<String> = []

    private var topics: [HelpTopic] { HelpLibrary.find(question) }
    private var asked: String { question.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        let topics = topics
        SettingsForm {
            if topics.isEmpty {
                Section {
                    EmptyState("No answers for “\(asked)”", text: "Try one word, like “PDF” or “reminder”. Or write to us below.", button: "Clear search") { question = "" }
                }
                .listRowBackground(Color.clear)
            }
            ForEach(topics) { topic in
                SettingsGroup(title: Text(verbatim: topic.title)) {
                    ForEach(topic.answers) { answer in
                        DisclosureGroup(isExpanded: isOpen(answer)) {
                            ReadingBody(text: answer.body).padding(.vertical, 4)
                        } label: {
                            Text(verbatim: answer.heading).vayadFont(.body, .medium).foregroundStyle(Look.ink)
                                .frame(minHeight: 32, alignment: .leading)
                        }
                        .tint(Look.muted)
                    }
                }
            }
            person
        }
        #if os(iOS)
        .searchable(text: $question, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search help")
        #else
        .searchable(text: $question, prompt: "Search help")
        #endif
        .onChange(of: question) {
            let found = HelpLibrary.find(question).flatMap(\.answers)
            open = !asked.isEmpty && found.count == 1 ? Set(found.map(\.id)) : []
        }
        .task(id: question) { await sayCount() }
    }

    private var person: some View {
        SettingsGroup("Contact us") {
            ContactOptions()
            NavigationLink { SupportSettings(back: String(localized: "Help Center")) } label: { VayadRow("Report a problem", icon: .alertTriangle) }
        }
    }

    private func isOpen(_ answer: HelpAnswer) -> Binding<Bool> {
        Binding { open.contains(answer.id) } set: { opens in
            if opens { open.insert(answer.id) } else { open.remove(answer.id) }
        }
    }

    /// VoiceOver hears how many answers there are once the person stops typing.
    private func sayCount() async {
        guard !asked.isEmpty else { return }
        do { try await Task.sleep(for: .milliseconds(700)) } catch { return }
        let count = HelpLibrary.find(question).reduce(0) { $0 + $1.answers.count }
        guard count > 0 else { return }
        AccessibilityNotification.Announcement(count == 1 ? String(localized: "1 answer found") : String(localized: "\(count) answers found")).post()
    }
}

/// Account, billing, privacy and problem reports remain available before sign-in and on Free.
struct ContactOptions: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.openURL) private var openURL
    @State private var checking = false
    @State private var problem: SettingsAnswer?

    var body: some View {
        SettingsText("Everyone can report a problem or ask about account access, billing or privacy. Leave out passwords, codes and bank details.")
        Button { SupportMail.contact().map { openURL($0) } } label: {
            Label("Account, billing or privacy", icon: .mail)
        }.buttonStyle(.vayadQuiet)
        if account.premium, account.grant != nil {
            Button { checking = true } label: {
                Label("Personalized support", icon: .mail)
            }
            .buttonStyle(.vayadPrimary)
            .disabled(checking)
            .accessibilityHint("Checks your Premium plan and opens your email app.")
            .task(id: checking) {
                guard checking else { return }
                problem = nil
                defer { checking = false }
                let email = await account.personalizedSupport()
                guard !Task.isCancelled else { return }
                if let email { openURL(email) }
                else { problem = SettingsAnswer(words: String(localized: "Couldn’t verify Premium. You can still contact us about your account, billing or privacy."), isProblem: true) }
            }
        }
        if let problem { SettingsAnswerLine(answer: problem) }
    }
}
