import CryptoKit
import Foundation

/// Serialise access across all scenes. A slot identifies a device association, never a login.
@MainActor
struct AccountSlots {
    let defaults: UserDefaults
    private let saltKey = "vayad.accountSalt.v1"
    private let idsKey = "vayad.accountSlots.v1"
    init(defaults: UserDefaults = .standard) { self.defaults = defaults }

    private func digest(_ id: UUID) -> String {
        let salt = defaults.string(forKey:saltKey) ?? UUID().uuidString
        defaults.set(salt, forKey:saltKey)
        return SHA256.hash(data:Data((salt + id.uuidString).utf8)).map { String(format:"%02x", $0) }.joined()
    }

    func reserve(_ id: UUID, paid: Bool) -> Bool {
        let hash = digest(id)
        let slots = defaults.stringArray(forKey:idsKey) ?? []
        let limit = paid ? 3 : 1
        if let index = slots.firstIndex(of:hash) { return index < limit }
        guard slots.count < limit else { return false }
        defaults.set(slots + [hash], forKey:idsKey)
        return true
    }

    func remove(_ id: UUID) {
        let hash = digest(id)
        let slots = defaults.stringArray(forKey:idsKey) ?? []
        defaults.set(slots.filter { $0 != hash }, forKey:idsKey)
    }
}
