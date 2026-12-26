import SwiftUI

/// Every setting, in the order and with the names of the web and Android app. Each page has one purpose.
struct SettingsView: View {
    @AppStorage("vayad.theme") private var theme = "system"
    @AppStorage(DraftDefaults.currencyKey) private var homeCurrency = "PHP"
    @AppStorage(LocalCountry.key) private var country = LocalCountry.first
    @AppStorage(DraftDefaults.termsKey) private var paymentTermsDays = 30
    @Environment(NativeAccount.self) private var account
    @Environment(DeviceAppLock.self) private var appLock
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var leaving = false

    private var asker: SettingsSearch.Asker {
        #if os(iOS)
        return SettingsSearch.Asker(signedIn: account.grant != nil, premium: account.premium)
        #else
        return SettingsSearch.Asker(signedIn: account.grant != nil, premium: account.premium, hasWidgets: false)
        #endif
    }

    var body: some View {
        let found = SettingsSearch.find(query, for: asker)
        SettingsForm {
            if found.isEmpty {
                Section {
                    EmptyState("No settings match “\(query)”", text: "Try one word, like “logo” or “dark”.", button: "Clear search") { query = "" }
                }
                .listRowBackground(Color.clear)
            }
            ForEach(found) { group in
                SettingsGroup(title: Text(verbatim: group.section.title)) {
                    ForEach(group.matches) { row($0) }
                }
            }
        }
        .navigationTitle("Settings")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search settings")
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                NavigationLink { SettingsDestination(page: .help) } label: { VayadIcon(.help, size: 22) }.accessibilityLabel("Help")
            }
        }
        .sheetClose { dismiss() }
        #else
        .searchable(text: $query, prompt: "Search settings")
        #endif
        .logOutQuestion(isPresented: $leaving)
    }

    @ViewBuilder private func row(_ match: SettingsMatch) -> some View {
        if match.page == .logOut {
            Button { leaving = true } label: { label(match) }.buttonStyle(.plain)
        } else {
            NavigationLink { SettingsDestination(page: match.page) } label: { label(match) }
        }
    }

    private func label(_ match: SettingsMatch) -> some View {
        let isDelete = match.page == .deleteAccount
        return VayadRow(Text(verbatim: match.page.title).foregroundStyle(isDelete ? Look.late : Look.ink),
                        detail: Text(verbatim: detail(of: match)), icon: match.page.icon, tone: isDelete ? .late : .neutral)
    }

    /// The part that was searched for, then what the setting is now, and otherwise what the page is for.
    private func detail(of match: SettingsMatch) -> String {
        if let part = match.part { return part }
        return (query.isEmpty ? value(of: match.page) : nil) ?? match.page.purpose
    }

    private func value(of page: SettingsPage) -> String? {
        switch page {
        case .profile:
            guard let person = account.grant?.user else { return nil }
            let plan = account.premium ? String(localized: "Premium") : String(localized: "Free")
            return person.email.map { "\(plan) · \($0)" } ?? plan
        case .invoiceDefaults: return String(localized: "Due in \(paymentTermsDays) days")
        case .appearance:
            switch theme {
            case "light": return String(localized: "Light")
            case "dark": return String(localized: "Dark")
            default: return String(localized: "Follows your device")
            }
        case .notifications: return account.notices.isOn(.all) ? String(localized: "On inside Vayad") : String(localized: "Off")
        case .region: return "\(LocalCountry.name(of: country)) · \(homeCurrency)"
        case .appLock: return appLock.enabled ? String(localized: "On") : String(localized: "Off")
        default: return nil
        }
    }
}

extension SettingsPage {
    /// The icon of the same row in the web app.
    var icon: VayadIcon.Name {
        switch self {
        case .profile: .person
        case .logOut: .signOut
        case .business: .building
        case .paymentMethods: .qrCode
        case .wording: .fileEdit
        case .invoiceDefaults: .invoice
        case .automation: .workflow
        case .appearance: .palette
        case .region: .globe
        case .notifications: .bell
        case .widgets: .grid
        case .appLock: .lock
        case .twoFactor: .key
        case .devices: .smartphone
        case .privacy: .shieldCheck
        case .data: .database
        case .deleteAccount: .personRemove
        case .help: .lifebuoy
        case .support: .message
        case .terms: .terms
        case .privacyPolicy: .shield
        case .retention: .archive
        }
    }
}

/// The page behind a row.
struct SettingsDestination: View {
    let page: SettingsPage
    @Environment(NativeAccount.self) private var account

    var body: some View {
        switch page {
        case .profile, .logOut: ProfileSettings()
        case .business: BusinessSettings()
        case .paymentMethods: PaymentMethodsScreen()
        case .wording: WordingSettings()
        case .invoiceDefaults: InvoiceDefaultsSettings()
        case .automation: AutomationSettings()
        case .appearance: AppearanceSettings()
        case .region: RegionSettings()
        case .notifications: NotificationSettings(notices: account.notices)
        case .widgets: WidgetSettingsView(owed: account.owed, premium: account.premium)
        case .appLock: AppLockSettings()
        case .twoFactor: TwoFactorSettings()
        case .devices: DevicesSettings()
        case .privacy: PrivacySettings()
        case .data: DataSettings()
        case .deleteAccount: if let grant = account.grant { PrivacyCenter(grant: grant, deletionOnly: true) }
        case .help: PolicyDraftView(document: .help)
        case .support: SupportSettings()
        case .terms: PolicyDraftView(document: .terms)
        case .privacyPolicy: PolicyDraftView(document: .privacy)
        case .retention: PolicyDraftView(document: .retention)
        }
    }
}

#if DEBUG
#Preview("Settings") {
    NavigationStack { SettingsView() }
        .environment(NativeAccount()).environment(DeviceAppLock()).vayadLook()
}
#endif
