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

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        let enabled = defaults.bool(forKey: Self.key)
        self.enabled = enabled
        self.locked = enabled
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
        await authenticate(reason: "Unlock Vayad") {
            self.verified = self.context
            self.locked = false
        }
    }

    func changeEnabled(to value: Bool) async {
        guard !locked, value != enabled else { return }
        await authenticate(reason: value ? "Turn on App Lock for Vayad" : "Turn off App Lock for Vayad") {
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
            message = "Set up device authentication in system settings, then try again."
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
            else { message = "Authentication was unsuccessful. Try again." }
        } catch {
            if context === attempt { message = "Authentication was cancelled or unavailable. Try again." }
        }
    }
}

struct ProtectedAppScene<Content: View>: View {
    @Environment(DeviceAppLock.self) private var lock
    @Environment(\.scenePhase) private var scenePhase
    @ViewBuilder let content: () -> Content

    var body: some View {
        Group {
            if lock.locked {
                VStack(spacing: 16) {
                    Image(systemName: "lock.shield").font(.largeTitle).accessibilityHidden(true)
                    Text("Vayad is locked").font(.headline)
                    Button(lock.authenticating ? "Unlocking…" : "Unlock Vayad") { Task { await lock.unlock() } }
                        .buttonStyle(VayadActionStyle(primary: true)).disabled(lock.authenticating)
                    if let message = lock.message { Text(message).font(.callout).foregroundStyle(.secondary) }
                }
                .padding(24)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(.background)
            } else {
                content().scrollIndicators(.hidden, axes:.vertical)
            }
        }
        .modifier(AppLockPrivacyCover())
        .onChange(of: scenePhase, initial: true) { _, phase in
            if phase == .background { lock.protectInBackground() }
        }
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
                if covered { Color.black.ignoresSafeArea().accessibilityHidden(true) }
            }
    }
}
