import SwiftUI

struct SettingsView: View {
    @AppStorage("vayad.theme") private var theme = "system"
    @AppStorage("vayad.reduceMotion") private var lessMotion = false
    @AppStorage(DraftDefaults.currencyKey) private var homeCurrency = "PHP"
    @AppStorage(DraftDefaults.termsKey) private var paymentTermsDays = 30
    @Environment(\.dismiss) private var dismiss
    @Environment(DeviceAppLock.self) private var appLock
    @Environment(NativeAccount.self) private var account
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(DraftStore.self) private var draft
    @State private var search = ""

    private enum Page: String, CaseIterable, Identifiable {
        case profile = "Profile & plan"
        case defaults = "Invoice defaults"
        case automation = "Reminder preview"
        case service = "Connections & service"
        case display = "Appearance"
        case security = "Privacy & security"
        case clear = "Data on this device"
        case help = "Help & support"
        case legal = "Terms, privacy & retention"
        case delete = "Delete account"

        var id: String { rawValue }
        var icon: String {
            switch self {
            case .profile: "person.crop.circle"
            case .defaults: "doc.text"
            case .automation: "calendar.badge.clock"
            case .service: "link"
            case .display: "circle.lefthalf.filled"
            case .security: "lock.shield"
            case .clear: "internaldrive"
            case .help: "questionmark.circle"
            case .legal: "doc.plaintext"
            case .delete: "person.crop.circle.badge.minus"
            }
        }
        var keywords: String {
            switch self {
            case .profile: "account sign out remove billing compare subscription"
            case .defaults: "business name currency payment terms discount tax"
            case .automation: "automation scheduled email"
            case .service: "connected accounts service status payments email provider"
            case .display: "theme light dark system reduce motion animations text size"
            case .security: "privacy requests app lock biometric Face ID Touch ID fingerprint access correction erase"
            case .clear: "storage clear local records draft"
            case .help: "contact report problem licenses acknowledgments"
            case .legal: "data retention privacy policy terms of service"
            case .delete: "deletion close account"
            }
        }
    }

    private var groups: [(String, [Page])] {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        let pages: [(String, [Page])] = [
            ("Workspace", [.profile, .defaults, .automation, .service]),
            ("Preferences", [.display, .security, .clear]),
            ("Privacy & help", [.help, .legal, .delete])
        ]
        return pages.compactMap { title, group in
            let matches = group.filter {
                if $0 == .automation && !account.premium { return false }
                return query.isEmpty || "\(title) \($0.rawValue) \($0.keywords)".localizedCaseInsensitiveContains(query)
            }
            return matches.isEmpty ? nil : (title, matches)
        }
    }

    var body: some View {
        Form {
            if groups.isEmpty {
                Text("No settings found. Try “currency” or “privacy”.").foregroundStyle(.secondary)
            }
            ForEach(groups, id: \.0) { group in
                Section(group.0) {
                    ForEach(group.1) { page in
                        NavigationLink {
                            detail(page)
                        } label: {
                            Label(page.rawValue, systemImage: page.icon)
                                .symbolRenderingMode(.hierarchical)
                                .foregroundStyle(page == .delete ? Color.red : Color.primary)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            }
        }
        .formStyle(.grouped)
        .navigationTitle("Settings")
        .searchable(text: $search, prompt: "Search settings")
        .toolbar {
            #if os(iOS)
            ToolbarItem(placement: .cancellationAction) {
                Button { dismiss() } label: { Label("Close settings", systemImage: "xmark") }
            }
            #endif
        }
    }

    @ViewBuilder private func detail(_ page: Page) -> some View {
        switch page {
        case .profile:
            AccountDetails().navigationTitle(page.rawValue)
        case .defaults:
            Form {
                Section {
                    TextField("Business name", text: Binding(get: { draft.senderName }, set: {
                        draft.senderName = String($0.prefix(80))
                    }))
                } header: { Text("Current session") }
                Section {
                    Picker("Currency", selection: $homeCurrency) {
                        ForEach(DraftDefaults.currencies, id: \.self) { Text($0).tag($0) }
                    }
                    Picker("Payment terms", selection: $paymentTermsDays) {
                        ForEach(DraftDefaults.terms, id: \.self) { Text("\($0) days").tag($0) }
                    }
                } header: { Text("New drafts") } footer: {
                    Text("Currency and payment terms stay on this device. Existing totals stay unchanged. Edit tax and discounts on each line.")
                }
            }.formStyle(.grouped).navigationTitle(page.rawValue)
        case .automation:
            ReminderPreviewView()
        case .service:
            ServiceStatusView()
        case .display:
            Form {
                Section {
                    Picker("Theme", selection: $theme) {
                        Text("System").tag("system")
                        Text("Light").tag("light")
                        Text("Dark").tag("dark")
                    }
                    Toggle("Reduce motion", isOn: $lessMotion)
                } footer: {
                    Text(reduceMotion ? "Your device already reduces motion." :
                            "Use your device settings for text size and transparency.")
                }
            }.formStyle(.grouped).navigationTitle(page.rawValue)
        case .security:
            Form {
                Section {
                    Toggle("App lock", isOn: Binding(get: { appLock.enabled }, set: { value in
                        Task { await appLock.changeEnabled(to: value) }
                    }))
                    .disabled(appLock.authenticating)
                    if let message = appLock.message { Text(message).foregroundStyle(.secondary) }
                } footer: {
                    Text("Unlock Vayad with your device’s biometric or passcode check when you return.")
                }
                if let grant = account.grant {
                    Section {
                        NavigationLink("Privacy requests") { PrivacyCenter(grant: grant) }
                        NavigationLink("Privacy Policy") { PolicyDraftView(document: .privacy) }
                    } footer: { Text("Request a copy, correct data or follow the status of an erasure request.") }
                }
            }.formStyle(.grouped).navigationTitle(page.rawValue)
        case .clear:
            LocalRecordsView().navigationTitle(page.rawValue)
        case .help:
            Form {
                Section {
                    NavigationLink("Help Center") { PolicyDraftView(document: .help) }
                    Link("support@nasrinai.com", destination: URL(string: "mailto:support@nasrinai.com")!)
                    Link("dpo@nasrinai.com", destination: URL(string: "mailto:dpo@nasrinai.com")!)
                } footer: { Text("Describe the problem without passwords, codes or client information.") }
                Section("About Vayad") {
                    LabeledContent("Operator", value: "NasrinAI")
                    LabeledContent("Version", value: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "—")
                    if let url = Bundle.main.url(forResource: "LICENSE-UNICODE", withExtension: "txt"),
                       let license = try? String(contentsOf: url, encoding: .utf8) {
                        NavigationLink("Currency data license") {
                            ScrollView { Text(license).font(.footnote).textSelection(.enabled).padding() }
                                .navigationTitle("Unicode")
                        }
                    }
                }
            }.formStyle(.grouped).navigationTitle(page.rawValue)
        case .legal:
            PolicyDraftView(document: .terms)
        case .delete:
            if let grant = account.grant { PrivacyCenter(grant: grant, deletionOnly: true) }
        }
    }
}

private struct ServiceStatusView: View {
    private struct Report: Decodable {
        struct Provider: Decodable, Identifiable {
            let id: String
            let connectionAvailable: Bool
        }
        let capabilities: Capabilities
        let automationMode: String
        let providers: [Provider]
    }

    @State private var status: LoadState<Report> = .loading
    @State private var attempt = 0

    var body: some View {
        Form {
            switch status {
            case .loading: ProgressView("Checking service availability…")
            case .failed(let message):
                Text(message)
                Button("Try again") { attempt += 1 }
            case .empty: Text("No service information.")
            case .ready(let report):
                Section("Service availability") {
                    LabeledContent("Invoice issuance", value: report.capabilities.issuance ? "On" : "Off")
                    LabeledContent("Email sending", value: report.capabilities.emailLive ? "On" : "Off")
                    LabeledContent("Payments", value: report.capabilities.paymentsLive ? "On" : "Off")
                    LabeledContent("Automation", value: report.automationMode == "preview-only" ? "Preview" : report.automationMode)
                }
                Section {
                    ForEach(report.providers) { provider in
                        let names = ["gmail": "Gmail", "outlook": "Outlook", "paymongo": "PayMongo", "maya": "Maya Checkout"]
                        LabeledContent(names[provider.id] ?? provider.id, value: provider.connectionAvailable ? "Available" : "Off")
                    }
                } header: { Text("Providers") } footer: {
                    Text("Availability describes the service. A provider may still require setup for your account.")
                }
            }
        }
        .formStyle(.grouped)
        .navigationTitle("Connections & service")
        .task(id: attempt) {
            do {
                status = .loading
                let result: Report = try await APIClient.live.get("/api/v1/settings/status")
                if !Task.isCancelled { status = .ready(result) }
            } catch {
                if !Task.isCancelled { status = .failed("Couldn’t check availability. Try again when you’re online.") }
            }
        }
    }
}

private struct LocalRecordsView: View {
    @Environment(DraftStore.self) private var draft
    @State private var confirm = false
    @State private var cleared = false

    var body: some View {
        Form {
            Text("Clear the current draft, including the sender and client names. This leaves contacts, device preferences and cloud records in place.")
            Button("Clear draft", role: .destructive) { confirm = true }
            if cleared { Text("Device draft cleared.") }
        }
        .formStyle(.grouped)
        .alert("Clear this draft?", isPresented: $confirm) {
            Button("Cancel", role: .cancel) {}
            Button("Clear draft", role: .destructive) {
                draft.senderName = ""
                draft.reset()
                cleared = true
            }
        }
    }
}

/// Use the open draft’s dates and the server’s scheduling engine.
struct ReminderPreviewView: View {
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @State private var attempt = 0
    struct Occurrence: Decodable, Hashable { let stepName: String; let local: String; let utc: String; let note: String }
    struct Preview: Decodable { let digest: String; let occurrences: [Occurrence] }
    @State private var state: LoadState<Preview> = .loading

    var body: some View {
        List {
            switch state {
            case .loading: ProgressView()
            case .empty: EmptyView()
            case .failed(let message):
                Label(message, systemImage: "exclamationmark.triangle")
                Button("Try again") { attempt += 1 }
            case .ready(let preview):
                Section {
                    ForEach(preview.occurrences, id: \.self) { o in
                        VStack(alignment: .leading) {
                            Text(o.stepName).bold()
                            Text("\(Dates.instant(o.local, timeZone: "Asia/Manila")) local · \(o.utc.prefix(16).replacingOccurrences(of: "T", with: " ")) UTC").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                } header: { Text("Due " + draft.dueDate.formatted(date:.abbreviated, time:.omitted)) } footer: {
                    Text("Preview only. Live sending is off, so nothing is sent to clients.")
                }
            }
        }
        .navigationTitle("Automated reminders")
        .task(id:"\(attempt)-\(draft.issueDate.timeIntervalSince1970)-\(draft.termsDays)-\(account.premium)") {
            guard account.premium, let grant = account.grant else { state = .empty; return }
            state = .loading
            do {
                let raw = try await AccountService.workspace("/api/v1/automation/group-collection/template", grant:grant)
                let rule = try JSONDecoder().decode(AnyCodable.self, from: raw)
                let request = PreviewRequest(rule:rule, issue_date:Self.day(draft.issueDate),
                                             due_date:Self.day(draft.dueDate), approved_at:Date().ISO8601Format())
                let body = try JSONEncoder().encode(request)
                let data = try await AccountService.workspace("/api/v1/automation/preview", grant:grant, body:body)
                guard !Task.isCancelled, account.premium, account.grant?.access_token == grant.access_token else { return }
                let decoder = JSONDecoder()
                decoder.keyDecodingStrategy = .convertFromSnakeCase
                state = .ready(try decoder.decode(Preview.self, from:data))
            } catch { if !Task.isCancelled { state = .failed(error.localizedDescription) } }
        }
    }

    private static func day(_ date: Date) -> String {
        let format = DateFormatter()
        format.locale = Locale(identifier:"en_US_POSIX")
        format.calendar = Calendar(identifier:.gregorian)
        format.dateFormat = "yyyy-MM-dd"
        return format.string(from:date)
    }

    private struct PreviewRequest: Encodable {
        let rule: AnyCodable
        let issue_date: String
        let due_date: String
        let approved_at: String
    }
}

/// Pass-through JSON value so the server-defined rule can be echoed back unchanged.
struct AnyCodable: Codable, Sendable {
    let value: JSONValue
    init(from decoder: Decoder) throws { value = try JSONValue(from: decoder) }
    func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
}

enum JSONValue: Codable, Sendable {
    case string(String), number(Double), integer(Int), bool(Bool), array([JSONValue]), object([String: JSONValue]), null

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Int.self) { self = .integer(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode([JSONValue].self) { self = .array(v) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .integer(let v): try c.encode(v)
        case .bool(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        case .null: try c.encodeNil()
        }
    }
}

struct AccountSheet: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            AccountDetails()
                .navigationTitle("Your account")
                .toolbar { ToolbarItem(placement:.confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }
}

private struct AccountDetails: View {
    @Environment(NativeAccount.self) private var account
    @State private var remove = false
    @State private var logout = false
    var body: some View {
        Form {
            Section {
                HStack {
                    VStack(alignment:.leading, spacing:6) {
                        Text(account.premium ? "Premium" : "Free").font(.headline)
                        Text(account.grant?.user.email ?? "Personal account").font(.subheadline)
                            .foregroundStyle(.secondary).textSelection(.enabled)
                    }
                    Spacer()
                    Image("VayadFox").resizable().scaledToFit().frame(width:78).accessibilityHidden(true)
                }.listRowBackground(Color.yellow.opacity(0.12))
                NavigationLink { PlanView() } label: {
                    Label(account.premium ? "Your plan" : "Compare plans", systemImage:"crown.fill")
                }
            }
            Section {
                Button("Sign out", role: .destructive) { logout = true }
                Button("Remove from this device") { remove = true }
            } footer: {
                Text("Signing out clears the open draft and local contacts. Removing this account also frees its slot on this device.")
            }
        }
        .formStyle(.grouped)
        .confirmationDialog("Sign out and clear this session?", isPresented: $logout, titleVisibility: .visible) {
            Button("Sign out", role: .destructive) { account.logout() }
            Button("Cancel", role: .cancel) {}
        }
        .confirmationDialog("Remove this account from this device?", isPresented:$remove, titleVisibility:.visible) {
            Button("Remove and log out", role:.destructive) { account.removeFromDevice() }
            Button("Cancel", role:.cancel) {}
        } message: {
            Text("This frees a spot and clears local data. The account itself stays open.")
        }
    }
}
