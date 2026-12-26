import Foundation
import LocalAuthentication
import Security

/// What reopens an account: the provider's renewal token and whose it is.
struct SavedSession: Codable, Equatable, Sendable {
    let refreshToken: String
    let person: UUID
    var appleIdentifier: String?
}

protocol SessionVault: Sendable {
    /// Answers without asking for Face ID.
    var holdsSession: Bool { get }
    /// Replaces what was saved. False when this device cannot protect it, and then nothing is kept.
    func save(_ session: SavedSession) -> Bool
    /// Asks for Face ID, Touch ID or the passcode, unless `context` has just passed that check.
    func open(_ context: LAContext?) async throws -> SavedSession?
    func erase()
}

/// One Keychain item that never leaves this device, needs a passcode, and opens only after the device's own check.
struct KeychainVault: SessionVault {
    private static let flag = "vayad.savedSignIn"
    private var query: [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "com.nasrinai.vayad.session",
         kSecAttrAccount: "personal", kSecUseDataProtectionKeychain: true]
    }

    /// Keychain items outlive the app. The flag does not, so a reinstall starts signed out.
    init() { if !holdsSession { erase() } }

    var holdsSession: Bool { UserDefaults.standard.bool(forKey: Self.flag) }

    func save(_ session: SavedSession) -> Bool {
        // Changing a protected item would ask for Face ID. Deleting and adding does not.
        erase()
        guard let data = try? JSONEncoder().encode(session),
              let access = SecAccessControlCreateWithFlags(
                nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .userPresence, nil) else { return false }
        let item = query.merging([kSecAttrAccessControl: access, kSecValueData: data]) { $1 }
        guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { return false }
        UserDefaults.standard.set(true, forKey: Self.flag)
        return true
    }

    func open(_ context: LAContext?) async throws -> SavedSession? {
        let verified = context ?? LAContext()
        defer { verified.invalidate() }
        let reason = String(localized: "Open your Vayad account")
        verified.localizedReason = reason
        if context == nil {
            guard try await verified.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)
            else { throw LAError(.authenticationFailed) }
        }
        let item = query.merging([kSecReturnData: true, kSecUseAuthenticationContext: verified]) { $1 }
        var found: CFTypeRef?
        switch SecItemCopyMatching(item as CFDictionary, &found) {
        case errSecSuccess: return (found as? Data).flatMap { try? JSONDecoder().decode(SavedSession.self, from: $0) }
        case errSecItemNotFound: return nil
        default: throw LAError(.authenticationFailed)
        }
    }

    func erase() {
        SecItemDelete(query as CFDictionary)
        UserDefaults.standard.removeObject(forKey: Self.flag)
    }
}

/// The Mac app keeps its sign-in in memory only.
struct NoVault: SessionVault {
    var holdsSession: Bool { false }
    func save(_ session: SavedSession) -> Bool { false }
    func open(_ context: LAContext?) async throws -> SavedSession? { nil }
    func erase() {}
}
