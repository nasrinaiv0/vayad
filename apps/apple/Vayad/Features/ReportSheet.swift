import SwiftUI

/// Tells Vayad that something AI wrote is wrong. The words travel with the report, and nothing else about the account.
struct ReportSheet: View {
    let feature: AnswerReport.Feature
    let answer: String
    let grant: AccountService.Grant
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var reason: AnswerReport.Reason?
    @State private var note = ""
    @State private var isSending = false
    @State private var isSent = false
    @State private var problem: SettingsAnswer?

    var body: some View {
        NavigationStack {
            SettingsForm { if isSent { thanks } else { question } }
                .formFoot(on: Look.canvas, isShown: !isSent) {
                    if let problem { SettingsAnswerLine(answer: problem) }
                    Button(action: send) { Text(isSending ? "Sending…" : "Send report").frame(maxWidth: .infinity) }
                        .buttonStyle(.vayadPrimary).disabled(reason == nil || isSending)
                }
                .sheetTitle(Text(verbatim: feature.name))
                .sheetClose { dismiss() }
        }
        .presentationDetents([.medium, .large])
        .interactiveDismissDisabled(isSending)
    }

    private var thanks: some View {
        SettingsGroup {
            VStack(alignment: .leading, spacing: 14) {
                SettingsAnswerLine(answer: SettingsAnswer(words: String(localized: "Report sent. Thank you, we read every report.")))
                Button { dismiss() } label: { Text("Done").frame(maxWidth: .infinity) }.buttonStyle(.vayadPrimary)
            }
            .padding(.vertical, 6)
        }
    }

    @ViewBuilder private var question: some View {
        SettingsGroup("What is wrong with it?") {
            ForEach(AnswerReport.Reason.allCases, id: \.self) { one in
                CheckRow(title: one.title, isOn: reason == one) { reason = one }
            }
        }
        .disabled(isSending)
        SettingsGroup(title: nil, note: Text(verbatim: feature.sent)) {
            SettingsField("Anything to add? (optional)", text: $note, lines: 2...4).disabled(isSending)
                .onChange(of: note) { note = note.cut(to: AnswerReport.noteLimit) }
        }
    }

    private func send() {
        guard let reason, !isSending else { return }
        isSending = true
        problem = nil
        let report = AnswerReport(feature, answer: answer, reason: reason, note: note.trimmingCharacters(in: .whitespacesAndNewlines))
        Task {
            defer { isSending = false }
            do {
                try await account.service.report(report, grant: grant)
                isSent = true
            } catch {
                problem = SettingsAnswer(words: AnswerReport.problem(error), isProblem: true)
            }
        }
    }
}
