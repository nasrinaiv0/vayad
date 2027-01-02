import AVFoundation
import SwiftUI

/// The film's picture. The stage, 36 by 42 units, is as large as the space allows. What flies past leaves the stage, so
/// the picture is 72 by 84 units with the stage in its middle, and reaches behind the words.
struct IntroPicture: View {
    let player: AVPlayer
    let moves: Bool
    /// Shown instead of the moving picture.
    let still: CGImage?

    var body: some View {
        GeometryReader { space in
            let unit = min(space.size.width / 36, space.size.height / 42)
            ZStack {
                if moves { IntroScreen(player: player) }
                else if let still { Image(decorative: still, scale: 1).resizable() }
            }
            .frame(width: 72 * unit, height: 84 * unit)
            .position(x: space.size.width / 2, y: space.size.height / 2)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

#if os(iOS)
private struct IntroScreen: UIViewRepresentable {
    final class Screen: UIView {
        override static var layerClass: AnyClass { AVPlayerLayer.self }
    }

    let player: AVPlayer

    func makeUIView(context: Context) -> Screen {
        let screen = Screen()
        if let film = screen.layer as? AVPlayerLayer {
            film.player = player
            film.videoGravity = .resize
        }
        return screen
    }

    func updateUIView(_ screen: Screen, context: Context) {}
}
#else
private struct IntroScreen: NSViewRepresentable {
    let player: AVPlayer

    func makeNSView(context: Context) -> NSView {
        let film = AVPlayerLayer(player: player)
        film.videoGravity = .resize
        let screen = NSView()
        screen.layer = film
        screen.wantsLayer = true
        return screen
    }

    func updateNSView(_ screen: NSView, context: Context) {}
}
#endif
