#if os(iOS)
import AppIntents

/// Siri and Shortcuts. Every action needs an unlocked phone, and none can save, send or issue anything.
struct NewInvoiceIntent: AppIntent {
    static var title: LocalizedStringResource = "New invoice"
    static var description = IntentDescription("Opens a new invoice in Vayad for you to fill in.")
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }
    static var openAppWhenRun: Bool = true
    @available(iOS 26.0, *) static var supportedModes: IntentModes { .foreground }

    @MainActor func perform() async throws -> some IntentResult {
        AppRouter.shared.open(.newInvoice)
        return .result()
    }
}

struct OpenClientIntent: AppIntent {
    static var title: LocalizedStringResource = "Open a client"
    static var description = IntentDescription("Finds a client in Vayad and opens their page.")
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }
    static var openAppWhenRun: Bool = true
    @available(iOS 26.0, *) static var supportedModes: IntentModes { .foreground }

    @Parameter(title: "Client", requestValueDialog: "Which client?")
    var name: String

    @MainActor func perform() async throws -> some IntentResult {
        AppRouter.shared.open(.client(String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(120))))
        return .result()
    }
}

/// Reads the same small file as the widget. Without permission to show amounts, the answer waits in Vayad.
struct WhoOwesMeIntent: AppIntent {
    static var title: LocalizedStringResource = "Who owes me"
    static var description = IntentDescription("Says what is due and overdue, or opens Vayad when amounts are hidden.")
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }

    @MainActor func perform() async throws -> some IntentResult & ProvidesDialog {
        if let answer = OwedAnswer.spoken(OwedFile.shared.read()) { return .result(dialog: "\(answer)") }
        AppRouter.shared.open(.owed)
        if #available(iOS 26.0, *) {
            try await continueInForeground(alwaysConfirm: false)
            return .result(dialog: "Here is Vayad.")
        }
        return .result(dialog: "Open Vayad to see who owes you.")
    }
}

struct VayadShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: NewInvoiceIntent(), phrases: ["New invoice in \(.applicationName)", "Create an invoice in \(.applicationName)"],
                    shortTitle: "New invoice", systemImageName: "doc.badge.plus")
        AppShortcut(intent: WhoOwesMeIntent(), phrases: ["Who owes me in \(.applicationName)", "What am I owed in \(.applicationName)"],
                    shortTitle: "Who owes me", systemImageName: "clock.badge.exclamationmark")
        AppShortcut(intent: OpenClientIntent(), phrases: ["Open a client in \(.applicationName)", "Find a client in \(.applicationName)"],
                    shortTitle: "Open a client", systemImageName: "person.crop.circle")
    }
}
#endif
