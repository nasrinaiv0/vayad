import CryptoKit
import Foundation

/// Serialise access across all scenes. A slot identifies a device association, never a login.
@MainActor
struct AccountSlots {
    let defaults: UserDefaults
    private let saltKey = "vayad.accountSalt.v1"
    private let idsKey = "vayad.accountSlots.v1"
    private let managedKey = "vayad.accountSlots.managed"
    init(defaults: UserDefaults = .standard) { self.defaults = defaults }

    private func digest(_ id: UUID) -> String {
        let salt = defaults.string(forKey:saltKey) ?? UUID().uuidString
        defaults.set(salt, forKey:saltKey)
        return SHA256.hash(data:Data((salt + id.uuidString).utf8)).map { String(format:"%02x", $0) }.joined()
    }

    func reserve(_ id: UUID, paid: Bool, cleanStart: Bool = false) -> Bool {
        let hash = digest(id)
        var slots = defaults.stringArray(forKey:idsKey) ?? []
        // Earlier versions forgot the session and all files but left the device permanently full.
        // Never reclaim a place during renewal, a lock, or while someone has work here.
        if cleanStart && (!paid || !defaults.bool(forKey: managedKey)) { slots = [] }
        let limit = paid ? 3 : 1
        if let index = slots.firstIndex(of: hash) {
            guard index < limit else { return false }
        } else {
            guard slots.count < limit else { return false }
            slots.append(hash)
        }
        defaults.set(slots, forKey: idsKey)
        defaults.set(true, forKey: managedKey)
        return true
    }

    func remove(_ id: UUID) {
        let hash = digest(id)
        let slots = defaults.stringArray(forKey:idsKey) ?? []
        let remaining = slots.filter { $0 != hash }
        if remaining.isEmpty { clear() } else { defaults.set(remaining, forKey: idsKey) }
    }

    func clear() {
        for key in [saltKey, idsKey, managedKey] { defaults.removeObject(forKey: key) }
    }
}
