import Foundation
import Observation

/// What this account allowed Aries to send to the AI provider: the words of a chat, and the looks for designs. Each is
/// asked once for an account on this device and gone after signing out. Turning one off works at once.
@MainActor @Observable
final class AiConsent {
    enum Use: String, CaseIterable, Sendable {
        case answers = "vayad.ariesConsent", designs = "vayad.designConsent"
    }
    static let shared = AiConsent()

    private let defaults: UserDefaults
    private var people: [Use: String]

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        people = Dictionary(uniqueKeysWithValues: Use.allCases.compactMap { use in defaults.string(forKey: use.rawValue).map { (use, $0) } })
    }

    /// Another account on this device never inherits the choice.
    func allows(_ person: UUID, _ use: Use = .answers) -> Bool { people[use] == person.uuidString }

    func change(to allowed: Bool, for person: UUID, _ use: Use = .answers) {
        if allowed {
            people[use] = person.uuidString
            defaults.set(person.uuidString, forKey: use.rawValue)
        } else if allows(person, use) { forget(use) }
    }

    func forget() { Use.allCases.forEach(forget) }

    /// Someone signed in. A choice that another account left behind goes.
    func keep(only person: UUID) { Use.allCases.filter { !allows(person, $0) }.forEach(forget) }

    private func forget(_ use: Use) {
        people[use] = nil
        defaults.removeObject(forKey: use.rawValue)
    }
}

extension NativeAccount {
    /// Leaves the account because the person asked for it.
    func signOut() { logout() }
}
