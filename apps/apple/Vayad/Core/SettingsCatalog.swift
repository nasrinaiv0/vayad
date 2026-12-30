import Foundation

/// The pages of Settings, with the names and in the order of the web and Android app
/// (apps/web/src/features/settings/settingsCatalog.ts). What this device can't do yet has no page here.
enum SettingsPage: String, CaseIterable, Identifiable, Sendable {
    case profile, logOut
    case business, paymentMethods, wording, invoiceDefaults, automation
    case appearance, region, notifications, widgets
    case appLock, twoFactor, devices, privacy
    case data, deleteAccount
    case help, support, terms, privacyPolicy, retention
    var id: Self { self }
}

enum SettingsSection: CaseIterable, Identifiable, Sendable {
    case account, invoicing, preferences, signIn, data, help
    var id: Self { self }

    var title: String {
        switch self {
        case .account: String(localized: "Account")
        case .invoicing: String(localized: "Invoicing")
        case .preferences: String(localized: "Preferences")
        case .signIn: String(localized: "Sign-in & privacy")
        case .data: String(localized: "Data & cloud")
        case .help: String(localized: "Help & legal")
        }
    }

    var pages: [SettingsPage] {
        switch self {
        case .account: [.profile, .logOut]
        case .invoicing: [.business, .paymentMethods, .wording, .invoiceDefaults, .automation]
        case .preferences: [.appearance, .region, .notifications, .widgets]
        case .signIn: [.appLock, .twoFactor, .devices, .privacy]
        case .data: [.data, .deleteAccount]
        case .help: [.help, .support, .terms, .privacyPolicy, .retention]
        }
    }
}

extension SettingsPage {
    var title: String {
        switch self {
        case .profile: String(localized: "Profile & plan")
        case .logOut: String(localized: "Log out")
        case .business: String(localized: "Business details & invoice design")
        case .paymentMethods: String(localized: "Payment methods")
        case .wording: String(localized: "Terms & policies")
        case .invoiceDefaults: String(localized: "Invoice defaults")
        case .automation: String(localized: "Automation & AI")
        case .appearance: String(localized: "Appearance")
        case .region: String(localized: "Language & region")
        case .notifications: String(localized: "Notifications")
        case .widgets: String(localized: "Widgets & Siri")
        case .appLock: String(localized: "App lock")
        case .twoFactor: String(localized: "Two-factor authentication")
        case .devices: String(localized: "Signed-in devices")
        case .privacy: String(localized: "Privacy & security")
        case .data: String(localized: "Data & storage")
        case .deleteAccount: String(localized: "Delete account")
        case .help: String(localized: "Help Center")
        case .support: String(localized: "Support & about")
        case .terms: String(localized: "Terms of Service")
        case .privacyPolicy: String(localized: "Privacy Policy")
        case .retention: String(localized: "Data retention policy")
        }
    }

    /// One short line about what the page is for. The index shows the current value instead where there is one.
    var purpose: String {
        switch self {
        case .profile: String(localized: "Name, email and plan")
        case .logOut: String(localized: "Invoices and contacts leave this device")
        case .business: String(localized: "Logo, contact details and look")
        case .paymentMethods: String(localized: "How clients pay you")
        case .wording: String(localized: "Wording printed on your invoices")
        case .invoiceDefaults: String(localized: "Title, due date and sender")
        case .automation: String(localized: "Schedules, reminders and Aries")
        case .appearance: String(localized: "Theme, local weather and motion")
        case .region: String(localized: "Country and currency")
        case .notifications: String(localized: "Alerts inside Vayad")
        case .widgets: String(localized: "Your Home Screen and Siri")
        case .appLock: String(localized: "Ask who it is when you come back")
        case .twoFactor: String(localized: "A second step at sign-in")
        case .devices: String(localized: "Sign out everywhere else")
        case .privacy: String(localized: "Copy, correct or erase your data")
        case .data: String(localized: "Copies, backup and this device")
        case .deleteAccount: String(localized: "Ask us to erase your account")
        case .help: String(localized: "Quick answers by topic")
        case .support: String(localized: "Write to us or report a problem")
        case .terms: String(localized: "The rules for using Vayad")
        case .privacyPolicy: String(localized: "What we collect and why")
        case .retention: String(localized: "How long records are kept")
        }
    }

    /// Everyday words people type when they look for this.
    fileprivate var keywords: String {
        switch self {
        case .profile: String(localized: "display name email address account premium free compare plans")
        case .logOut: String(localized: "sign out signout logout leave switch account")
        case .business: String(localized: "business name company address phone website tagline tax number tin email sender branding logo design template onboarding setup")
        case .paymentMethods: String(localized: "qr code bank transfer wallet gcash paypal pay scan account number")
        case .wording: String(localized: "terms conditions policy late payment changes refunds delivery deposit ownership wording ready-made legal text")
        case .invoiceDefaults: String(localized: "title heading tax invoice billing statement numbering tax discounts payment terms due net days vat rounding")
        case .automation: String(localized: "ai assistant aries openrouter provider consent permission reminder schedule recurring follow up automation chat")
        case .appearance: String(localized: "theme dark light night mode local weather location background motion animation reduce accessibility introduction film video")
        case .region: String(localized: "country currency money date format number locale formatting translate english")
        case .notifications: String(localized: "alerts follow-ups push email in-app bell overdue due soon remind")
        case .widgets: String(localized: "widget home screen lock screen shortcuts siri voice amounts owed")
        case .appLock: String(localized: "face id touch id fingerprint biometric passcode unlock lock protect")
        case .twoFactor: String(localized: "2fa mfa 2-step two-step authenticator app code password security protect hacked")
        case .devices: String(localized: "active sessions devices browsers lost stolen phone sign out other log out all")
        case .privacy: String(localized: "personal data permissions requests gdpr ccpa rights access export download correction rectify erasure block")
        case .data: String(localized: "sync synchronise cloud offline backup export download save copy file storage space clear erase records device data")
        case .deleteAccount: String(localized: "remove close cancel erase permanently account deletion quit")
        case .help: String(localized: "how to questions faq guide support tutorial learn")
        case .support: String(localized: "contact email us person human bug something is broken error crash not working problem feedback complaint diagnostics service status version licence license acknowledgments credits open source")
        case .terms: String(localized: "agreement conditions legal age")
        case .privacyPolicy: String(localized: "personal data legal cookies gdpr")
        case .retention: String(localized: "keep delete legal backups")
        }
    }

    /// The parts of a page that people look for by name.
    fileprivate var parts: [String] {
        switch self {
        case .profile: [String(localized: "Plan & usage"), String(localized: "Remove from this device")]
        case .business: [String(localized: "Branding & logo"), String(localized: "Contact details"), String(localized: "Bank details")]
        case .invoiceDefaults: [String(localized: "Title"), String(localized: "Payment terms"), String(localized: "Tax & discounts"), String(localized: "Invoice numbering")]
        case .automation: [String(localized: "AI answers"), String(localized: "Automated reminders")]
        case .appearance: [String(localized: "Theme"), String(localized: "Local weather"), String(localized: "Reduce motion"), String(localized: "Introduction film")]
        case .region: [String(localized: "Country or region"), String(localized: "Home currency")]
        case .notifications: [String(localized: "In-app notifications"), String(localized: "Overdue"), String(localized: "Due soon")]
        case .widgets: [String(localized: "Show amounts"), String(localized: "Ask Siri")]
        case .data: [String(localized: "Export a copy"), String(localized: "Cloud sync"), String(localized: "Storage on this device"), String(localized: "Clear records")]
        case .support: [String(localized: "Contact us"), String(localized: "Report a problem"), String(localized: "Service status"), String(localized: "Licenses & acknowledgments")]
        default: []
        }
    }
}

/// A page that answers a search, with the part of it that was asked for when there is one.
struct SettingsMatch: Equatable, Identifiable {
    let page: SettingsPage
    var part: String?
    var id: SettingsPage { page }
}

struct SettingsMatches: Equatable, Identifiable {
    let section: SettingsSection
    let matches: [SettingsMatch]
    var id: SettingsSection { section }
}

/// Finds settings the way the web app does (apps/web/src/features/settings/findSettings.ts).
enum SettingsSearch {
    /// Who is asking. A search never leads to a page this person can't use.
    struct Asker {
        var signedIn = true
        var premium = true
        var hasWidgets = true
    }

    /// Every page without a question, or the ones that match all the words of it.
    static func find(_ question: String, for asker: Asker = Asker()) -> [SettingsMatches] {
        let asked = askedWords(question)
        return SettingsSection.allCases.compactMap { section in
            let matches = section.pages.compactMap { page -> SettingsMatch? in
                guard asker.offers(page) else { return nil }
                return asked.isEmpty ? SettingsMatch(page: page) : match(page, asked)
            }
            return matches.isEmpty ? nil : SettingsMatches(section: section, matches: matches)
        }
    }

    private static func match(_ page: SettingsPage, _ asked: [String]) -> SettingsMatch? {
        if covers(asked, page.title) { return SettingsMatch(page: page) }
        if let part = page.parts.first(where: { covers(asked, $0) }) { return SettingsMatch(page: page, part: part) }
        return covers(asked, [page.title, page.purpose, page.keywords].joined(separator: " ")) ? SettingsMatch(page: page) : nil
    }

    /// Words that say nothing about which setting is meant, as in "how do I turn off sounds".
    private static let smallWords = Set(("a an and are at can change do does edit find for from get how i in is it me my of off on or our please see set " +
        "setting settings show the their this to turn use vayad want what when where with you your").split(separator: " ").map(String.init))

    static func words(_ text: String) -> [String] {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil).lowercased()
            .split { !$0.isLetter && !$0.isNumber }.map(String.init)
    }

    /// "Log out" and "sign out" must keep their second word, so small words are dropped only when others remain.
    static func askedWords(_ question: String) -> [String] {
        let all = words(question)
        let telling = all.filter { !smallWords.contains($0) }
        return telling.isEmpty ? all : telling
    }

    /// The start of a word is enough, and "sounds" finds "sound".
    static func covers(_ asked: [String], _ text: String) -> Bool {
        let offered = words(text)
        return asked.allSatisfy { word in
            let start = word.count > 3 && word.hasSuffix("s") ? String(word.dropLast()) : word
            return offered.contains { $0.hasPrefix(start) }
        }
    }
}

private extension SettingsSearch.Asker {
    func offers(_ page: SettingsPage) -> Bool {
        switch page {
        case .logOut, .business, .paymentMethods, .twoFactor, .devices, .deleteAccount: signedIn
        case .wording, .automation, .notifications: signedIn && premium
        case .widgets: hasWidgets
        default: true
        }
    }
}
