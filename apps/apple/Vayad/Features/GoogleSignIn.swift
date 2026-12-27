import AuthenticationServices
import CryptoKit
import SwiftUI

/// "Continue with Google", for the same accounts as the button of that name in the web app.
struct GoogleSignIn: View {
    @Binding var isOpen: Bool
    @Environment(NativeAccount.self) private var account
    @Environment(\.webAuthenticationSession) private var browser
    @State private var trip: (state: String, work: Task<Void, Never>)?

    var body: some View {
        Button(action: open) { GoogleSignInFace() }
            .buttonStyle(GoogleButtonLook())
            .onDisappear {
                guard let trip else { return }
                trip.work.cancel()
                account.cancelGoogleSignIn(trip.state)
                self.trip = nil
                isOpen = false
            }
    }

    private func open() {
        guard trip == nil else { return }
        let request = account.beginGoogleSignIn()
        guard let address = GoogleSignInAttempt.address(challenge: request.challenge) else {
            account.cancelGoogleSignIn(request.state)
            account.message = Self.unfinished
            return
        }
        isOpen = true
        trip = (request.state, Task { await sign(in: address, request.state) })
    }

    /// The system's own sign-in page, which Vayad can't read. It hands back the one address that starts with the
    /// app's own scheme, and only to this request. The scheme needs no entry in Info.plist for that.
    /// The page keeps nothing: logging out of Vayad leaves no Google session behind on a shared iPad, the person
    /// chooses the Google Account each time, and the system doesn't have to ask whether Vayad may share Safari's data.
    @MainActor private func sign(in address: URL, _ state: String) async {
        defer {
            if trip?.state == state {
                trip = nil
                isOpen = false
            }
        }
        do {
            let returned = try await browser.authenticate(using: address, callbackURLScheme: GoogleSignInAttempt.callbackScheme,
                                                          preferredBrowserSession: .ephemeral)
            guard !Task.isCancelled, trip?.state == state else { return }
            // The page is closed, and the rest belongs to the account. This button leaves the screen while the account
            // opens, and that must not stop the work: a stopped plan check would end on "Try again".
            trip = nil
            isOpen = false
            await account.completeGoogleSignIn(state: state, returned: returned)
        } catch {
            account.cancelGoogleSignIn(state)
            // Closing the page is a choice, not a failure.
            if !Task.isCancelled, (error as? ASWebAuthenticationSessionError)?.code != .canceledLogin {
                account.message = Self.unfinished
            }
        }
    }

    private static var unfinished: String { String(localized: "Google sign-in didn’t finish. Try again or use email.") }
}

extension GoogleSignInAttempt.Request {
    /// What the account service gets in place of the verifier until the code comes back.
    var challenge: String { GoogleSignInAttempt.encoded(Data(SHA256.hash(data: Data(verifier.utf8)))) }
}

/// Google's mark and words with the room a button gives them. Apple's button above takes its size from this too,
/// so large text makes both grow and Apple's is never the smaller one.
struct GoogleSignInFace: View {
    static let shape = RoundedRectangle(cornerRadius: 25, style: .continuous)
    /// Apple draws its words at about 0.38 of the button's height in the system's medium weight. The same letters here make the two read as a pair.
    @ScaledMetric(relativeTo: .body) private var letters: CGFloat = 19
    @ScaledMetric(relativeTo: .body) private var mark: CGFloat = 18

    var body: some View {
        HStack(spacing: 6) {
            GoogleMark().frame(width: mark, height: mark)
            Text("Continue with Google")
        }
        .font(.system(size: letters, weight: .medium))
        .multilineTextAlignment(.center)
        .padding(.horizontal, 18).padding(.vertical, 10)
        .frame(maxWidth: .infinity, minHeight: 50)
    }
}

/// The page's own surface, so that Google's four colors stay as they are.
private struct GoogleButtonLook: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorSchemeContrast) private var contrast

    func makeBody(configuration: Configuration) -> some View {
        let shape = GoogleSignInFace.shape
        configuration.label
            .foregroundStyle(Look.ink)
            .background(configuration.isPressed ? Look.pressed : Look.surface, in: shape)
            .overlay(shape.strokeBorder(contrast == .increased ? Look.muted : Look.hairlineStrong, lineWidth: 1))
            .contentShape(shape)
            .opacity(isEnabled ? 1 : 0.5)
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.98 : 1)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.14), value: configuration.isPressed)
    }
}

/// Google's mark, drawn from its paths. The words beside it name the button.
private struct GoogleMark: View {
    private static let parts = GoogleMarkArt.parts.map { (colour: Color(hex: $0.colour), steps: SVGPath.steps($0.path)) }

    var body: some View {
        Canvas { context, size in
            let place = CGAffineTransform(scaleX: size.width / GoogleMarkArt.box, y: size.height / GoogleMarkArt.box)
            for part in Self.parts { context.fill(Path(part.steps, place), with: .color(part.colour)) }
        }
        .accessibilityHidden(true)
    }
}
