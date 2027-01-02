import Foundation
import LocalAuthentication
import Observation
import Security
import SwiftUI

enum DeviceUnlock: Equatable {
    case owner, passcode

    /// A passcode tap asks for that credential even when Face ID is available.
    /// Apple draws the keypad, checks the code and enforces retry delays.
    static func evaluate(_ context: LAContext, _ method: Self, _ reason: String) async throws -> Bool {
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            if let error { throw error }
            throw LAError(.authenticationFailed)
        }
        #if os(iOS)
        if method == .passcode {
            guard let access = SecAccessControlCreateWithFlags(
                nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .devicePasscode, nil
            ) else { throw LAError(.authenticationFailed) }
            return try await context.evaluateAccessControl(access, operation: .useItem, localizedReason: reason)
        }
        context.localizedFallbackTitle = String(localized: "Use device passcode")
        #endif
        return try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)
    }
}

@MainActor
@Observable
final class DeviceAppLock {
    typealias Evaluation = @MainActor (LAContext, DeviceUnlock, String) async throws -> Bool
    private let evaluate: Evaluation
    private static let key = "vayad.deviceAppLock"
    private let defaults: UserDefaults
    private var context: LAContext?
    /// The check that just opened Vayad. A saved sign-in uses it once, so nobody is asked twice.
    @ObservationIgnored private var verified: LAContext?
    private(set) var enabled: Bool
    private(set) var locked: Bool
    private(set) var message: String?

    /// Vayad starts locked. Only a test starts after the first unlock.
    init(defaults: UserDefaults = .standard, startsLocked: Bool = true, evaluate: @escaping Evaluation = DeviceUnlock.evaluate) {
        self.evaluate = evaluate
        self.defaults = defaults
        let enabled = defaults.bool(forKey: Self.key)
        self.enabled = enabled
        self.locked = enabled && startsLocked
    }

    var authenticating: Bool { context != nil }

    func takeVerified() -> LAContext? {
        defer { verified = nil }
        return verified
    }

    func protectInBackground() {
        takeVerified()?.invalidate()
        guard enabled || authenticating else { return }
        context?.invalidate()
        context = nil
        locked = enabled
        message = nil
    }

    func unlock(using method: DeviceUnlock = .owner) async {
        guard locked else { return }
        await authenticate(using: method, reason: String(localized: "Unlock Vayad")) {
            self.verified = self.context
            self.locked = false
        }
    }

    /// App lock may already have checked this exact launch. Consume that success once.
    func authorizeSavedSession(using method: DeviceUnlock) async -> LAContext? {
        guard !locked, !authenticating else { return nil }
        if let passed = takeVerified() { return passed }
        await authenticate(using: method, reason: String(localized: "Open your Vayad account")) {
            self.verified = self.context
        }
        return takeVerified()
    }

    func changeEnabled(to value: Bool) async {
        guard !locked, value != enabled else { return }
        await authenticate(reason: value ? String(localized: "Turn on App lock for Vayad") : String(localized: "Turn off App lock for Vayad")) {
            self.defaults.set(value, forKey: Self.key)
            self.enabled = value
            self.locked = false
        }
    }

    private func authenticate(using method: DeviceUnlock = .owner, reason: String, onSuccess: () -> Void) async {
        guard context == nil else { return }
        message = nil
        let attempt = LAContext()
        context = attempt
        defer {
            if context === attempt { context = nil }
            if verified !== attempt { attempt.invalidate() }
        }
        do {
            let verified = try await evaluate(attempt, method, reason)
            guard context === attempt else { return }
            if verified { onSuccess() }
            else { message = String(localized: "That didn’t work. Try again.") }
        } catch {
            guard context === attempt else { return }
            switch (error as? LAError)?.code {
            case .userCancel, .systemCancel, .appCancel: break
            case .passcodeNotSet:
                message = String(localized: "Set a passcode in your device’s settings first, then try again.")
            default:
                message = String(localized: "Vayad couldn’t confirm it’s you. Try again.")
            }
        }
    }
}

/// Nothing is made before the first unlock. On iPhone and iPad a later lock covers what is open and keeps it, because the
/// person comes back to it from WhatsApp or another app. A Mac window stays open beside those, so there it is made anew.
struct ProtectedAppScene<Content: View>: View {
    @Environment(DeviceAppLock.self) private var lock
    @Environment(\.scenePhase) private var scenePhase
    @ViewBuilder let content: () -> Content
    #if os(iOS)
    @State private var window = LockWindow()
    /// The person has been inside, so there is something to keep.
    @State private var wasOpen = false
    private var isCovered: Bool { lock.locked && wasOpen }
    #else
    private let isCovered = false
    #endif

    var body: some View {
        Group {
            if lock.locked && !isCovered {
                LockPage()
            } else {
                content().scrollIndicators(.hidden, axes:.vertical)
                    .modifier(AppLockPrivacyCover())
                    // Whatever starts when Vayad comes forward waits for the unlock, and the cover stays until then.
                    .environment(\.scenePhase, lock.locked && scenePhase == .active ? .inactive : scenePhase)
            }
        }
        .onChange(of: scenePhase, initial: true) { _, phase in
            if phase == .background { lock.protectInBackground() }
        }
        #if os(iOS)
        .background { LockWindowPlace(window: window) }
        .onChange(of: lock.locked, initial: true) {
            if !lock.locked { wasOpen = true }
            window.show(isCovered ? lock : nil)
        }
        #endif
    }
}

struct AppLockPrivacyCover: ViewModifier {
    @Environment(DeviceAppLock.self) private var lock
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        let covered = lock.enabled && scenePhase != .active
        content
            .accessibilityHidden(covered)
            .allowsHitTesting(!covered)
            .overlay {
                if covered { LockCover() }
            }
    }
}
