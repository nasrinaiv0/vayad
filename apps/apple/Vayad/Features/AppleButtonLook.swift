import AuthenticationServices
import SwiftUI

/// Apple's button keeps the colours it was made with, so a black one would vanish when the app turns dark.
/// It is made again for the other look, but never while Apple's page is open: the system also changes the look for a
/// moment when the person leaves the app, and a new button would lose Apple's answer.
private struct AppleButtonLook: ViewModifier {
    let isOpen: Bool
    @Environment(\.colorScheme) private var scheme
    @State private var held: ColorScheme?

    func body(content: Content) -> some View {
        let shown = held ?? scheme
        content
            .signInWithAppleButtonStyle(shown == .dark ? .white : .black)
            .id(shown)
            .onChange(of: isOpen) { held = isOpen ? scheme : nil }
    }
}

extension View {
    /// White on a dark page and black on a light one, as Apple asks.
    func appleButtonLook(whileOpen isOpen: Bool) -> some View { modifier(AppleButtonLook(isOpen: isOpen)) }
}
