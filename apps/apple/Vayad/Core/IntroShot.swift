import Foundation

/// Which scene is on, and what the film does. The rules are the website's (useFilm.ts).
struct IntroShot: Equatable {
    enum Mode {
        /// Nobody started it yet.
        case waiting
        case playing
        /// Stopped in the middle.
        case held
        /// On its way to another scene.
        case winding
        /// One finished picture for each scene, for someone who steps through a stopped film or asked for less motion.
        case still
    }

    private(set) var scene: IntroScene
    private(set) var mode = Mode.waiting
    /// False with reduced motion or a screen reader. Then nothing changes until the person moves on.
    private(set) var moves = true

    init(scene: IntroScene = .open) { self.scene = scene }

    var stands: Bool { mode == .held || mode == .still }
    var runs: Bool { mode == .playing || mode == .winding }

    mutating func allow(motion: Bool) {
        moves = motion
        if !motion { mode = .still }
    }

    mutating func start() {
        if mode == .waiting { mode = .playing }
    }

    mutating func pause() {
        if runs { mode = .held }
    }

    /// A finished picture has nothing left to show, so its scene starts again.
    mutating func play() {
        guard moves, stands else { return }
        mode = mode == .still ? .winding : .playing
    }

    mutating func go(to next: IntroScene) {
        guard mode != .waiting else { return }
        mode = moves && !stands ? .winding : .still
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
