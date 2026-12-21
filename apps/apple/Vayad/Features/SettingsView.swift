import SwiftUI

struct SettingsView: View {
    @AppStorage("vayad.theme") private var theme = "system"
    @AppStorage(DraftDefaults.currencyKey) private var homeCurrency = "PHP"
    @AppStorage(DraftDefaults.termsKey) private var paymentTermsDays = 30
    @State private var search = ""
    @State private var status: LoadState<SettingsStatus> = .loading
    @State private var statusAttempt = 0
    @Environment(\.dismiss) private var dismiss
    @Environment(DeviceAppLock.self) private var appLock
    @Environment(NativeAccount.self) private var account

    private struct SettingsStatus: Decodable {
        struct Provider: Decodable, Identifiable {
            let id: String
            let connectionAvailable: Bool
        }
        let capabilities: Capabilities
        let automationMode: String
        let providers: [Provider]
    }

    private struct Row: Identifiable {
        let title: String
        let icon: String
        let detail: String
        var id: String { title }

        init(_ title: String, _ icon: String, _ detail: String = "") {
            self.title = title
            self.icon = icon
            self.detail = detail
        }
    }

    private struct Group: Identifiable {
        let title: String
        let rows: [Row]
        var id: String { title }

        init(_ title: String, _ rows: [Row]) {
            self.title = title
            self.rows = rows
        }
    }

    private static let groups: [Group] = [
        Group("Account", [
            Row("Profile", "person", "Manage profile details in the web workspace."),
            Row("Business profiles", "building.2", "Manage your business defaults in the web workspace."),
            Row("Import & Export", "square.and.arrow.down", "Download or restore draft backups in the web workspace."),
            Row("Plan & Usage", "cylinder"),
            Row("Connected Accounts", "square.grid.2x2")
        ]),
        Group("Appearance", [
            Row("Theme", "paintpalette"),
            Row("Liquid Glass", "drop", "Native transparency follows your device accessibility settings."),
            Row("Text size & font", "textformat", "Text size follows your device’s Dynamic Type settings."),
            Row("Country or region", "mappin.circle", "The Philippines is the first planned region for issuance."),
            Row("Language", "globe", "English is available in this build."),
            Row("Home currency", "banknote")
        ]),
        Group("Invoice Preferences", [
            Row("Default invoice template", "doc.text", "Browse available previews in Templates. Draft template selection is unavailable in this build."),
            Row("Invoice numbering", "number", "Invoice numbers are assigned when issuance is enabled."),
            Row("Tax & discounts", "percent", "Draft totals use the rates you enter and are computed by the service."),
            Row("Payment terms", "calendar"),
            Row("Branding & logo", "photo", "Custom branding is unavailable in this build."),
            Row("Payment methods", "wallet.pass")
        ]),
        Group("Notifications", [
            Row("Push Notifications", "bell", "Push notifications are unavailable in this build."),
            Row("Email Notifications", "envelope", "Email notifications require an approved provider connection."),
            Row("In-App Alerts", "bubble.left", "Native alert preferences are unavailable in this build."),
            Row("Payment reminders", "clock")
        ]),
        Group("Security & Privacy", [
            Row("App Lock", "lock"),
            Row("Face ID / Fingerprint", "faceid"),
            Row("Security & Privacy", "checkmark.shield", "AI data sharing is off. The service calculates draft totals."),
            Row("Two-factor authentication", "key", "Two-factor enrollment is unavailable in this build."),
            Row("Active sessions", "iphone", "Session management is unavailable in this build."),
            Row("AI data sharing", "sparkles", "Off. Cloud AI is unavailable in this build."),
            Row("Clear records", "trash"),
            Row("Delete Account", "person.crop.circle.badge.minus", "Account deletion is unavailable in this build.")
        ]),
        Group("Invoice History", [
            Row("Show outstanding balances", "list.bullet", "Invoice history preferences are available on the web."),
            Row("Default date range", "calendar", "Invoice history preferences are available on the web.")
        ]),
        Group("Data & Sync", [
            Row("Cloud sync", "arrow.triangle.2.circlepath", "Account sync is unavailable in this native build."),
            Row("Backup & restore", "icloud.and.arrow.down", "Draft backups are available on the web."),
            Row("Storage management", "internaldrive", "Device settings are stored on this device."),
            Row("Offline access", "externaldrive", "Draft editing works offline. Calculating totals requires the service.")
        ]),
        Group("Automation & AI", [
            Row("Recurring invoices", "repeat", "Live recurring invoices are unavailable in this build."),
            Row("Automated reminders", "bell.badge"),
            Row("AI preferences", "sparkles", "The assistant can open common actions. Cloud AI is unavailable in this build."),
            Row("Automation history", "chart.line.uptrend.xyaxis", "Live automation history is unavailable in this build.")
        ]),
        Group("Support", [
            Row("Help Center", "lifepreserver", "For help with drafts, templates and account access, open the Help Center in the web workspace."),
            Row("Contact support", "bubble.left", "A support channel has not been configured."),
            Row("Report a problem", "ladybug", "Use the Report a problem panel on the web to copy diagnostics."),
            Row("Service status", "waveform.path")
        ]),
        Group("Legal", [
            Row("Terms of Service", "doc.text"),
            Row("Privacy Policy", "checkmark.shield"),
            Row("Data retention policy", "doc.badge.clock"),
            Row("Licenses & acknowledgments", "scale.3d", "The web workspace lists the current service and web dependencies.")
        ])
    ]

    var body: some View {
        Form {
            if visibleGroups.isEmpty {
                Text("No settings match your search.").foregroundStyle(.secondary)
            }
            ForEach(visibleGroups) { group in
                Section(group.title) {
                    ForEach(group.rows) { row in
                        NavigationLink {
                            detail(row).navigationTitle(row.title)
                        } label: {
                            Label(row.title, systemImage: row.icon)
                                .symbolRenderingMode(.hierarchical)
                                .foregroundStyle(row.title == "Clear records" || row.title == "Delete Account" ? Color.red : Color.primary)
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
        .task(id: statusAttempt) {
            guard account.premium else { return }
            status = .loading
            do {
                let result: SettingsStatus = try await APIClient.live.get("/api/v1/settings/status")
                if !Task.isCancelled { status = .ready(result) }
            } catch {
                if !Task.isCancelled { status = .failed("Vayad could not verify service availability.") }
            }
        }
    }

    private var visibleGroups: [Group] {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        let free = Set(["Profile", "Plan & Usage", "Theme", "Liquid Glass", "Text size & font", "Language", "Home currency",
                        "Tax & discounts", "Payment terms", "App Lock", "Face ID / Fingerprint", "Security & Privacy",
                        "Two-factor authentication", "Clear records", "Delete Account", "Storage management", "Offline access"])

        return Self.groups.compactMap { group in
            let rows = group.rows.filter { row in
                (account.premium || group.title == "Legal" || free.contains(row.title)) &&
                (query.isEmpty || "\(group.title) \(row.title)".localizedCaseInsensitiveContains(query))
            }
            return rows.isEmpty ? nil : Group(group.title, rows)
        }
    }

    @ViewBuilder private func detail(_ row: Row) -> some View {
        switch row.title {
        case "Theme":
            Form {
                Picker("Theme", selection: $theme) {
                    Text("System").tag("system")
                    Text("Light").tag("light")
                    Text("Dark").tag("dark")
                }
            }.formStyle(.grouped)
        case "Home currency":
            Form {
                Picker("Home currency", selection: $homeCurrency) {
                    ForEach(DraftDefaults.currencies, id: \.self) { Text($0).tag($0) }
                }
                Text("Applied to new drafts on this device.").foregroundStyle(.secondary)
            }.formStyle(.grouped)
        case "Payment terms":
            Form {
                Picker("Payment terms", selection: $paymentTermsDays) {
                    ForEach(DraftDefaults.terms, id: \.self) { Text("\($0) days").tag($0) }
                }
                Text("Applied to new drafts on this device.").foregroundStyle(.secondary)
            }.formStyle(.grouped)
        case "Payment reminders", "Automated reminders":
            ReminderPreviewView()
        case "Profile": AccountDetails()
        case "Plan & Usage": PlanView()
        case "Service status", "Connected Accounts", "Payment methods":
            statusDetail(for: row.title)
        case "Clear records":
            LocalRecordsView()
        case "App Lock", "Face ID / Fingerprint":
            Form {
                Toggle("App Lock", isOn:Binding(get:{ appLock.enabled }, set:{ value in
                    Task { await appLock.changeEnabled(to:value) }
                }))
                .toggleStyle(.switch)
                .disabled(appLock.authenticating)
                Text("Require your device’s authentication before opening Vayad after it moves to the background. The system may use biometrics or a device credential.")
                if let message = appLock.message { Text(message).foregroundStyle(.secondary) }
            }.formStyle(.grouped)
        case "Terms of Service": PolicyDraftView(document: .terms)
        case "Privacy Policy": PolicyDraftView(document: .privacy)
        case "Data retention policy": PolicyDraftView(document: .retention)
        default:
            Form { Text(row.detail) }.formStyle(.grouped)
        }
    }

    private func statusDetail(for title: String) -> some View {
        Form {
            switch status {
            case .loading: ProgressView("Checking service status…")
            case .failed(let message):
                Text(message)
                Button("Try again") { statusAttempt += 1 }
                    .buttonStyle(VayadActionStyle())
            case .empty: Text("Service status is unavailable.")
            case .ready(let info):
                if title == "Connected Accounts" || title == "Payment methods" {
                    ForEach(info.providers.filter { title != "Payment methods" || ["paymongo", "maya"].contains($0.id) }) { provider in
                        let names = ["gmail": "Gmail", "outlook": "Microsoft Outlook", "paymongo": "PayMongo", "maya": "Maya Checkout"]
                        LabeledContent(names[provider.id] ?? provider.id, value: provider.connectionAvailable ? "Available" : "Unavailable")
                    }
                } else {
                    LabeledContent("Mode", value: info.capabilities.mode)
                    LabeledContent("Invoice issuance", value: info.capabilities.issuance ? "On" : "Off")
                    LabeledContent("Email sending", value: info.capabilities.emailLive ? "On" : "Off")
                    LabeledContent("Payments", value: info.capabilities.paymentsLive ? "On" : "Off")
                    LabeledContent("Automation", value: info.automationMode == "preview-only" ? "Preview and dry run" : info.automationMode)
                }
            }
        }.formStyle(.grouped)
    }
}

private struct LocalRecordsView: View {
    @Environment(DraftStore.self) private var draft
    @State private var confirm = false
    @State private var cleared = false

    var body: some View {
        Form {
            Text("Clear the invoice draft currently open on this device.")
            Button("Clear draft", role: .destructive) { confirm = true }
            if cleared { Text("Device draft cleared.") }
        }
        .formStyle(.grouped)
        .alert("Clear this draft?", isPresented: $confirm) {
            Button("Cancel", role: .cancel) {}
            Button("Clear draft", role: .destructive) {
                draft.reset()
                cleared = true
            }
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
                if account.premium {
                    Button("Use another account", systemImage:"person.crop.circle.badge.plus") { account.logout() }
                }
                Button("Log out", systemImage:"rectangle.portrait.and.arrow.right", role:.destructive) { account.logout() }
                Button("Remove from this device") { remove = true }
            } footer: {
                Text("Logging out clears the current draft and local contacts. Download your PDF first.")
            }
        }
        .formStyle(.grouped)
        .confirmationDialog("Remove this account from this device?", isPresented:$remove, titleVisibility:.visible) {
            Button("Remove and log out", role:.destructive) { account.removeFromDevice() }
            Button("Cancel", role:.cancel) {}
        } message: {
            Text("This frees a spot and clears local data. The account itself stays open.")
        }
    }
}
