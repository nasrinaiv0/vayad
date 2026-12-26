import Foundation
import Observation

/// Whether this account allowed Aries to send what a person writes to the AI provider. It is asked once for an account on
/// this device and gone after signing out. Turning it off works at once.
@MainActor @Observable
final class AiConsent {
    static let shared = AiConsent()
    static let key = "vayad.ariesConsent"

    private let defaults: UserDefaults
    private var person: String?

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        person = defaults.string(forKey: Self.key)
    }

    /// Another account on this device never inherits the choice.
    func allows(_ person: UUID) -> Bool { self.person == person.uuidString }

    func change(to allowed: Bool, for person: UUID) {
        if allowed {
            self.person = person.uuidString
            defaults.set(person.uuidString, forKey: Self.key)
        } else if allows(person) { forget() }
    }

    func forget() {
        person = nil
        defaults.removeObject(forKey: Self.key)
    }
}

extension NativeAccount {
    /// Leaves the account because the person asked for it. Their choice about AI goes too.
    func signOut() {
        AiConsent.shared.forget()
        logout()
    }
}
