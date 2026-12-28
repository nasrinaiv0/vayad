import SwiftUI
import UniformTypeIdentifiers

enum PrivacyMail {
    static let link = URL(string: "mailto:dpo@nasrinai.com?subject=Vayad%20privacy%20request")!
}

/// One row for each thing a person can ask. A row with an open request shows how far it is.
struct AskUsGroups: View {
    let desk: PrivacyDesk
    @Binding var chosen: PrivacyKind?
    let retry: () async -> Void

    var body: some View {
        if let said = desk.said { SettingsGroup { SettingsAnswerLine(answer: SettingsAnswer(words: said.words, isProblem: said.isProblem)) } }
        SettingsGroup("Ask us") {
            switch desk.phase {
            case .loading: LoadingRows(label: "Checking your requests", count: 3)
            case .failed: ErrorState(message: String(localized: "We couldn’t check your requests. You can also email dpo@nasrinai.com."), retry: retry)
            case .ready: rows
            }
        }
        if !desk.earlier.isEmpty {
            SettingsGroup("Earlier requests") {
                ForEach(desk.earlier) { request in
                    VayadRow(Text(verbatim: request.kind.title), detail: request.received.map { Text($0, format: .dateTime.day().month().year()) }) {
                        RequestBadge(request: request)
                    }
                }
            }
        }
    }

    @ViewBuilder private var rows: some View {
        ForEach(PrivacyKind.questions.filter { desk.isTaking || desk.open($0) != nil }) { row($0, desk.open($0)) }
        if let deletion = desk.open(.deletion) {
            NavigationLink { SettingsDestination(page: .deleteAccount) } label: {
                VayadRow(Text(verbatim: deletion.kind.title)) { RequestBadge(request: deletion) }
            }
        }
        if !desk.isTaking { RequestsClosed() }
    }

    private func row(_ kind: PrivacyKind, _ request: PrivacyRequest?) -> some View {
        Button { chosen = kind } label: {
            VayadRow(Text(verbatim: kind.title), detail: detail(kind, request), opens: request == nil) {
                if let request { RequestBadge(request: request) }
            }
        }
        .buttonStyle(.plain)
    }

    private func detail(_ kind: PrivacyKind, _ request: PrivacyRequest?) -> Text {
        guard let due = request?.due else { return Text(verbatim: kind.purpose) }
        return Text("We aim to finish by \(due.formatted(date: .long, time: .omitted))")
    }
}

struct RequestBadge: View {
    let request: PrivacyRequest

    var body: some View {
        StatusChip(verbatim: request.badge, tone: request.isOpen ? (request.on_hold ? .due : .accent) : .neutral)
    }
}

/// Where an open request stands, when it should be done and whom to write to.
struct RequestProgress: View {
    let request: PrivacyRequest
    let email: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            RequestBadge(request: request)
            ForEach(request.progress(email: email), id: \.self) { SettingsText(verbatim: $0) }
            if !request.canBeCancelled || request.isLate() {
                Link(request.isLate() ? "Ask us why it is late" : "Email us", destination: PrivacyMail.link)
                    .vayadFont(.callout, .semibold).foregroundStyle(Look.link).frame(minHeight: Look.control)
            }
        }
        .padding(.vertical, 4)
    }
}

/// What a request is for, before it is sent. The same place shows how far it is afterwards.
struct RequestSheet: View {
    let kind: PrivacyKind
    let grant: AccountService.Grant
    let desk: PrivacyDesk
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            SettingsForm {
                SettingsGroup {
                    if kind != .deletion, let open = desk.open(kind) {
                        RequestProgress(request: open, email: grant.user.email)
                        if open.canBeCancelled {
                            Button("Cancel this request") { act { await desk.cancel(open, $0, grant) } }.buttonStyle(.vayadQuiet).disabled(desk.isBusy)
                        }
                    } else if kind != .deletion {
                        SettingsText(verbatim: kind.explanation)
                        if let email = grant.user.email {
                            SettingsText("A person answers it. We aim to finish within 30 days and will email \(email).")
                        } else {
                            SettingsText("A person answers it. We aim to finish within 30 days and will email you.")
                        }
                        Button { act { await desk.send(kind, $0, grant) } } label: {
                            Text(desk.isBusy ? "Sending…" : "Send this request").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.vayadPrimary).disabled(desk.isBusy)
                    }
                }
            }
            .sheetTitle(Text(verbatim: kind.title))
            .sheetClose { dismiss() }
        }
        .presentationDetents([.medium, .large])
        .interactiveDismissDisabled(desk.isBusy)
    }

    /// The answer shows on the page behind, so the sheet closes when it is there.
    private func act(_ work: @escaping (AccountService) async -> Void) {
        let service = account.service
        Task {
            await work(service)
            dismiss()
        }
    }
}

/// The app takes no requests right now. A person always answers by email.
struct RequestsClosed: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            SettingsText("Requests are closed in the app right now. Email us and we will handle it there.")
            Link("Email us", destination: PrivacyMail.link).vayadFont(.callout, .semibold).foregroundStyle(Look.link).frame(minHeight: Look.control)
        }
    }
}

struct RequestsFailed: View {
    let retry: () async -> Void

    var body: some View {
        SettingsGroup {
            ErrorState(message: String(localized: "We couldn’t check your requests."), retry: retry)
            Link("Email us", destination: PrivacyMail.link).vayadFont(.callout, .semibold).foregroundStyle(Look.link).frame(minHeight: Look.control)
        }
    }
}

/// Everything saved to the account as one file, kept where the person chooses.
struct PersonalCopyButton: View {
    let grant: AccountService.Grant
    @Environment(NativeAccount.self) private var account
    @State private var file: RecordsFile?
    @State private var saving = false
    @State private var isPreparing = false
    @State private var answer: SettingsAnswer?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Button(isPreparing ? "Preparing download…" : "Download personal records", action: prepare)
                .buttonStyle(.vayadQuiet).disabled(isPreparing)
            if let answer { SettingsAnswerLine(answer: answer) }
        }
        .fileExporter(isPresented: $saving, document: file, contentType: .json, defaultFilename: PersonalRecords.name) { result in
            file = nil
            switch result {
            case .success: answer = SettingsAnswer(words: String(localized: "Your copy is saved. Keep the file private."))
            case .failure: answer = SettingsAnswer(words: String(localized: "The file wasn’t saved. Try again."), isProblem: true)
            }
        }
    }

    private func prepare() {
        guard account.isOpen(for: grant), account.grant?.login == grant.login,
              let permit = account.draft?.exportPermit, permit.isValid else { return }
        isPreparing = true
        answer = nil
        Task {
            defer { isPreparing = false }
            do {
                let data = try await account.service.personalRecords(grant)
                // Nobody else gets this file when the account changed in the meantime.
                guard account.isOpen(for: grant), account.grant?.login == grant.login, permit.isValid else { return }
                file = RecordsFile(data: data, permit: permit)
                saving = true
            } catch {
                answer = SettingsAnswer(words: PersonalRecords.problem(error), isProblem: true)
            }
        }
    }
}

struct RecordsFile: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    let data: Data
    let permit: DraftExportPermit

    init(data: Data, permit: DraftExportPermit) {
        self.data = data
        self.permit = permit
    }
    init(configuration: ReadConfiguration) throws { throw CocoaError(.fileReadUnsupportedScheme) }

    /// The file picker can outlive a workspace lock or sign-out.
    func checkedFile() throws -> FileWrapper {
        try permit.whileValid { FileWrapper(regularFileWithContents: data) }
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { try checkedFile() }
}
