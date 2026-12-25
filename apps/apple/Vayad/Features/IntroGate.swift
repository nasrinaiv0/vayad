import SwiftUI

/// The lights go down on a black stage.
struct IntroHouse: View {
    let still: Bool
    @State private var dark = false

    var body: some View {
        ZStack {
            #if os(iOS)
            Color(uiColor: .systemBackground)
            #else
            Color(nsColor: .windowBackgroundColor)
            #endif
            IntroIris(open: dark || still ? 1 : 0).fill(.black)
        }
        .ignoresSafeArea()
        .onAppear { withAnimation(.timingCurve(0.6, 0, 0.2, 1, duration: 0.9)) { dark = true } }
    }
}

/// A circle that covers its whole space when open.
private struct IntroIris: Shape {
    var open: CGFloat
    var animatableData: CGFloat { get { open } set { open = newValue } }
    func path(in rect: CGRect) -> Path {
        let radius = hypot(rect.width, rect.height) * open
        return Path(ellipseIn: CGRect(x: rect.midX - radius, y: rect.midY - radius, width: radius * 2, height: radius * 2))
    }
}

private struct IntroIrisCut: ViewModifier {
    let open: CGFloat
    func body(content: Content) -> some View { content.clipShape(IntroIris(open: open)) }
}

/// Shows the film before the public page the first time Vayad opens on this device.
struct IntroGate: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var playing = !UserDefaults.standard.bool(forKey: IntroFilm.seenKey)

    /// The film closes like an iris, or fades when motion is reduced.
    private var leaving: AnyTransition {
        if reduced { return .opacity }
        let iris = AnyTransition.modifier(active: IntroIrisCut(open: 0), identity: IntroIrisCut(open: 1))
        return .asymmetric(insertion: .identity, removal: iris)
    }

    func body(content: Content) -> some View {
        ZStack {
            if !playing { content.transition(.identity) }
            if playing {
                IntroFilm {
                    withAnimation(reduced ? .easeOut(duration: 0.2) : .timingCurve(0.6, 0, 0.2, 1, duration: 0.62)) { playing = false }
                }
                .transition(leaving)
                .zIndex(1)
            }
        }
    }
}

/// Plays the introduction again from Settings.
struct IntroReplay: View {
    @State private var playing = false

    var body: some View {
        Button("Watch the introduction") { playing = true }
        #if os(iOS)
            .fullScreenCover(isPresented: $playing) { IntroFilm { playing = false }.fontDesign(.rounded) }
        #else
            .sheet(isPresented: $playing) { IntroFilm { playing = false }.fontDesign(.rounded).frame(minWidth: 760, minHeight: 520) }
        #endif
    }
}
