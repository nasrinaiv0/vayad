import CryptoKit
import Foundation

/// Serialise access across all scenes. A slot identifies a device association, never a login.
@MainActor
struct AccountSlots {
    let defaults: UserDefaults
    private let saltKey = "vayad.accountSalt.v1"
    private let idsKey = "vayad.accountSlots.v1"
    private let managedKey = "vayad.accountSlots.managed"
    private let activeKey = "vayad.accountSlots.active"
    init(defaults: UserDefaults = .standard) { self.defaults = defaults }

    private func digest(_ id: UUID) -> String {
        let salt = defaults.string(forKey:saltKey) ?? UUID().uuidString
        defaults.set(salt, forKey:saltKey)
        return SHA256.hash(data:Data((salt + id.uuidString).utf8)).map { String(format:"%02x", $0) }.joined()
    }

    /// Check capacity without changing the active account while the user decides.
    func canAdd(_ id: UUID, paid: Bool) -> Bool {
        let ids = defaults.stringArray(forKey: idsKey) ?? []
        return !paid || ids.count < 3 || ids.contains(digest(id))
    }

    func reserve(_ id: UUID, paid: Bool, cleanStart: Bool = false, restoring: Bool = false) -> Bool {
        let hash = digest(id)
        var slots = defaults.stringArray(forKey:idsKey) ?? []
        // A verified workspace keeps its own spot on downgrade, even if it was second or third.
        // An older, empty installation can recover from a logout that left the device full.
        if !paid && (restoring || cleanStart) { slots = [hash] }
        else if cleanStart && !defaults.bool(forKey: managedKey) { slots = [] }
        let limit = paid ? 3 : 1
        if let index = slots.firstIndex(of: hash) {
            guard index < limit else { return false }
        } else {
            guard slots.count < limit else { return false }
            slots.append(hash)
        }
        defaults.set(slots, forKey: idsKey)
        defaults.set(true, forKey: managedKey)
        defaults.set(hash, forKey: activeKey)
        return true
    }

    func isActive(_ id: UUID) -> Bool {
        guard let active = defaults.string(forKey: activeKey) else { return false }
        return active == digest(id)
    }

    /// The Keychain can still be locked. Release only the outgoing association.
    func leave(_ id: UUID?, keepSpot: Bool) {
        if keepSpot { defaults.removeObject(forKey: activeKey) }
        else if let id { remove(id) }
        else if let active = defaults.string(forKey: activeKey) { remove(hash: active) }
    }

    func remove(_ id: UUID) { remove(hash: digest(id)) }

    private func remove(hash: String) {
        let slots = defaults.stringArray(forKey:idsKey) ?? []
        let remaining = slots.filter { $0 != hash }
        if defaults.string(forKey: activeKey) == hash { defaults.removeObject(forKey: activeKey) }
        if remaining.isEmpty { clear() } else { defaults.set(remaining, forKey: idsKey) }
    }

    private func clear() {
        for key in [saltKey, idsKey, managedKey, activeKey] { defaults.removeObject(forKey: key) }
    }
}
