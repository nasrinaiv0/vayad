import SwiftUI

struct PrivacyCenter: View {
    let grant: AccountService.Grant
    var deletionOnly = false
    @Environment(NativeAccount.self) private var account
    @State private var records: [PrivacyRecord] = []
    @State private var available = false
    @State private var loaded = false
    @State private var busy = false
    @State private var failure = false
    @State private var message = ""
    @State private var proposal: PrivacyAction?
    @State private var confirming = false

    private var validSession: Bool {
        guard let current = account.deletionGrant ?? account.grant else { return false }
        return current.user.id == grant.user.id &&
            (account.deletionGrant == nil || deletionOnly)
    }

    var body: some View {
        Form {
            if let email = grant.user.email {
                Section("Signed in as") { Text(email).textSelection(.enabled) }
            }
            Section {
                if busy { ProgressView("Checking your requests…") }
                if !message.isEmpty { Text(message).font(.callout) }
                if failure {
                    Text("We couldn’t verify the latest status. Refresh before trying again.")
                } else if loaded && !available {
                    Text("Online requests are closed. Email NasrinAI’s privacy officer for help.")
                } else if loaded {
                    ForEach(deletionOnly ? [PrivacyKind.deletion] : PrivacyKind.allCases) { kind in
                        let open = records.contains(where: { $0.kind == kind && $0.open })
                        Button(kind.title, role: kind == .deletion ? .destructive : nil) {
                            proposal = .submit(kind)
                            confirming = true
                        }.disabled(open || busy)
                        if open { Text("Request already open").font(.footnote).foregroundStyle(.secondary) }
                    }
                }
                Button("Refresh status") { Task { await load() } }.tint(Color.primary).disabled(busy)
            } header: {
                Text("Privacy requests")
            } footer: {
                Text("A request starts a review. Account deletion is separate from clearing this device or cancelling subscriptions.")
            }
            if !records.isEmpty {
                Section("Recent requests") {
                    ForEach(records) { record in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(record.kind.title).font(.headline)
                            if let date = record.date {
                                Text("\(record.status.title) · \(date.formatted(date: .abbreviated, time: .omitted))")
                                    .font(.footnote).foregroundStyle(.secondary)
                            }
                            if record.kind == .deletion && record.open && grant.user.usesApple {
                                AppleDisconnectRow(request: record.id, grant: grant, service: account.service,
                                                   validSession: { validSession })
                            }
                            if record.status == .received {
                                Button("Cancel request") {
                                    proposal = .cancel(record.id)
                                    confirming = true
                                }
                                .buttonStyle(.borderless).tint(Color.primary)
                                .frame(minHeight: 44)
                                .disabled(busy)
                            }
                        }
                    }
                }
            }
            Section {
                NavigationLink("How deletion works") { PolicyDraftView(document: .deletion) }
                NavigationLink("Privacy and retention") { PolicyDraftView(document: .privacy) }
                Link("dpo@nasrinai.com", destination: URL(string: "mailto:dpo@nasrinai.com")!).tint(Color.primary)
            } footer: {
                Text("Never send passwords, codes, invoices or bank details by email.")
            }
        }
        .formStyle(.grouped)
        .navigationTitle(deletionOnly ? "Delete account" : "Privacy requests")
        .task(id: grant.user.id) { await load() }
        .alert("Confirm request", isPresented: $confirming, presenting: proposal) { action in
            switch action {
            case .submit(let kind):
                Button(kind == .deletion ? "Request account deletion" : "Submit request",
                       role: kind == .deletion ? .destructive : nil) { Task { await apply(action) } }
            case .cancel:
                Button("Cancel request", role: .destructive) { Task { await apply(action) } }
            case .history: EmptyView()
            }
            Button("Go back", role: .cancel) {}
        } message: { action in
            switch action {
            case .submit(.deletion):
                Text("NasrinAI will review deletion of this account and eligible data. Export what you need first. Some records may be retained as required by law.")
            case .submit(let kind):
                Text("Send “\(kind.title)” to NasrinAI for the signed-in account?")
            case .cancel:
                Text("Withdraw this request before review starts?")
            case .history: EmptyView()
            }
        }
    }

    @MainActor private func load() async {
        guard !busy, validSession else { return }
        busy = true
        defer { busy = false }
        await refresh()
    }

    @MainActor private func refresh() async {
        failure = false
        loaded = false
        available = false
        records = []
        do {
            let service = account.service
            let access = try await service.privacyAvailable(grant: grant)
            guard validSession, !Task.isCancelled else { return }
            let rows = try await service.privacyRecords(.history(deletionOnly: deletionOnly), grant: grant)
            guard validSession, !Task.isCancelled else { return }
            available = access
            records = rows
            loaded = true
        } catch {
            if validSession && !Task.isCancelled { failure = true }
        }
    }

    @MainActor private func apply(_ action: PrivacyAction) async {
        guard !busy, validSession, loaded else { return }
        switch action {
        case .submit(let kind):
            guard available, (!deletionOnly || kind == .deletion),
                  !records.contains(where: { $0.kind == kind && $0.open }) else { return }
        case .cancel(let id):
            guard records.contains(where: { $0.id == id && $0.status == .received }) else { return }
        case .history: return
        }
        busy = true
        defer { busy = false }
        message = ""
        do {
            let service = account.service
            _ = try await service.validate(grant)
            guard validSession, !Task.isCancelled else { return }
            _ = try await service.privacyRecords(action, grant: grant)
            guard validSession else { return }
            if case .cancel = action { message = "Request cancelled." }
            else { message = "Request received. Check its status here." }
        } catch {
            guard validSession else { return }
            message = "We couldn’t confirm this change. Check the latest status below."
        }
        await refresh()
    }
}
