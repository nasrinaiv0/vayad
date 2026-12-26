import Foundation

/// The steps before the first invoice, in the order and with the words of the web and Android app
/// (apps/web/src/features/onboarding). Nothing is saved before the last step.
struct SetupFlow: Equatable {
    enum Step: Equatable, Sendable {
        /// With Premium: the business, saved in the account.
        case use, identity, contact, payment, design, done
        /// With Free: a name and two choices, on this device.
        case sender, invoice, ready
    }

    let steps: [Step]
    private(set) var index: Int
    /// The way the last step went, for the movement between pages.
    private(set) var isForward = true

    /// Someone who has a business already starts with its details.
    static func premium(hasBusiness: Bool) -> SetupFlow {
        SetupFlow(steps: [.use, .identity, .contact, .payment, .design, .done], index: hasBusiness ? 1 : 0)
    }
    static let free = SetupFlow(steps: [.sender, .invoice, .ready], index: 0)

    private init(steps: [Step], index: Int) {
        self.steps = steps
        self.index = index
    }

    var step: Step { steps[index] }
    /// The last page only says that everything is ready.
    var count: Int { steps.count - 1 }
    var number: Int { min(index + 1, count) }
    var isFirst: Bool { index == 0 }
    var isLast: Bool { index == steps.count - 1 }

    mutating func forward() {
        guard !isLast else { return }
        index += 1
        isForward = true
    }

    /// False when there is no step before this one, so the page closes.
    mutating func back() -> Bool {
        guard index > 0, step != .done else { return false }
        index -= 1
        isForward = false
        return true
    }

    /// What Vayad says while the person is on this step. It is fixed text, so a name or an address is never read aloud.
    func guide(hasChosen: Bool = true, hasDesigns: Bool = true) -> String {
        switch step {
        case .use: hasChosen ? String(localized: "Tap Continue to add your details.") : String(localized: "Choose business or personal use, then tap Continue.")
        case .identity: String(localized: "Use the name clients will see.")
        case .contact: String(localized: "Add contact details or tap Continue to skip.")
        case .payment: String(localized: "Add payment details and terms, or tap Continue.")
        case .design:
            hasDesigns ? String(localized: "Pick a favourite, then tap Use this design.") : String(localized: "Finish with the standard layout. You can choose a design later.")
        case .done: String(localized: "Setup complete. Tap Start invoicing.")
        case .sender: String(localized: "Enter your name for the invoice, then tap Continue.")
        case .invoice: String(localized: "Choose your currency and when payment is due, then tap Finish setup.")
        case .ready: String(localized: "Setup complete. Tap Start invoicing. Add a client and items, then check your invoice.")
        }
    }

    var progress: String { String(localized: "Step \(number) of \(count)") }
}

/// Which accounts have been through setup on this device, so it isn't offered after every sign-in.
@MainActor
struct SetupRecord {
    static let key = "vayad.setupDone"
    private static let most = 12
    let defaults: UserDefaults
    init(defaults: UserDefaults = .standard) { self.defaults = defaults }

    func isDone(_ person: UUID) -> Bool { known.contains(person.uuidString) }

    /// Finished, or skipped on purpose.
    func finish(_ person: UUID) {
        guard !isDone(person) else { return }
        defaults.set(Array((known + [person.uuidString]).suffix(Self.most)), forKey: Self.key)
    }

    func forget(_ person: UUID) { defaults.set(known.filter { $0 != person.uuidString }, forKey: Self.key) }

    private var known: [String] { defaults.stringArray(forKey: Self.key) ?? [] }
}
