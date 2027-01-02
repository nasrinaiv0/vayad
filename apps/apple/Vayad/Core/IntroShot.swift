import Foundation

/// Which scene is on, and what the film does. The rules are the website's (useFilm.ts).
struct IntroShot: Equatable {
    enum Mode {
        case playing
        /// Stopped in the middle.
        case held
        /// On its way to another scene.
        case winding
        /// One finished picture for each scene, for someone who steps through a stopped film or asked for less motion.
        case still
    }

    private(set) var scene: IntroScene
    private(set) var mode = Mode.playing
    /// Reduced motion keeps the clock and substitutes still pictures for movement.
    private(set) var moves = true

    init(scene: IntroScene = .open) { self.scene = scene }

    var stands: Bool { mode == .held || mode == .still }
    var runs: Bool { mode == .playing || mode == .winding }

    mutating func allow(motion: Bool) {
        moves = motion
    }

    mutating func pause() {
        if runs { mode = .held }
    }

    /// A finished picture has nothing left to show, so its scene starts again.
    mutating func play() {
        guard stands else { return }
        mode = mode == .still ? .winding : .playing
    }

    mutating func go(to next: IntroScene) {
        mode = stands ? .still : .winding
        scene = next
    }

    /// The film arrived where it was winding to.
    mutating func arrive() {
        if mode == .winding { mode = .playing }
    }

    /// The film played on into another scene.
    mutating func reach(_ time: TimeInterval) {
        let on = IntroScene.at(time)
        if mode == .playing, on.rawValue > scene.rawValue { scene = on }
    }
}
