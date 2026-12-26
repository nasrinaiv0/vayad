import Foundation
import LocalAuthentication
import Observation
import SwiftUI

@MainActor
@Observable
final class DeviceAppLock {
    private static let key = "vayad.deviceAppLock"
    private let defaults: UserDefaults
    private var context: LAContext?
    /// The check that just opened Vayad. A saved sign-in uses it once, so nobody is asked twice.
    @ObservationIgnored private var verified: LAContext?
    private(set) var enabled: Bool
    private(set) var locked: Bool
    private(set) var message: String?

    /// Vayad starts locked. Only a test starts after the first unlock.
    init(defaults: UserDefaults = .standard, startsLocked: Bool = true) {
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

    func unlock() async {
        guard locked else { return }
        await authenticate(reason: String(localized: "Unlock Vayad")) {
            self.verified = self.context
            self.locked = false
        }
    }

    func changeEnabled(to value: Bool) async {
        guard !locked, value != enabled else { return }
        await authenticate(reason: value ? String(localized: "Turn on App lock for Vayad") : String(localized: "Turn off App lock for Vayad")) {
            self.defaults.set(value, forKey: Self.key)
            self.enabled = value
            self.locked = false
        }
    }

    private func authenticate(reason: String, onSuccess: () -> Void) async {
        guard context == nil else { return }
        message = nil
        let attempt = LAContext()
        guard attempt.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else {
            message = String(localized: "Set a passcode in your device’s settings first, then try again.")
            return
        }
        context = attempt
        defer {
            if context === attempt { context = nil }
            if verified !== attempt { attempt.invalidate() }
        }
        do {
            let verified = try await attempt.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)
            guard context === attempt else { return }
            if verified { onSuccess() }
            else { message = String(localized: "That didn’t work. Try again.") }
        } catch {
            if context === attempt { message = String(localized: "The check was cancelled or isn’t available. Try again.") }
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
