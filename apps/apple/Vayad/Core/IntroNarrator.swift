import AVFoundation

/// Reads the introduction aloud, one recording per scene. The words are the ones on the screen, and nothing sounds
/// before someone turns the sound on.
@MainActor final class IntroNarrator {
    private var player: AVAudioPlayer?
    private var take: Int?
    private var fading: Task<Void, Never>?
    private var finished = false

    /// Reads a scene's words, or carries on in the same sentence. Returns the seconds they still need, 0 without a recording.
    func read(_ scene: IntroScene, take: Int) -> TimeInterval {
        fading?.cancel()
        if self.take == take {
            guard let player, !finished else { return 0 }
            player.setVolume(1, fadeDuration: 0.04)
            player.play()
            return player.duration - player.currentTime
        }
        stop()
        self.take = take
        guard let file = Bundle.main.url(forResource: scene.recording, withExtension: "m4a"),
              let next = try? AVAudioPlayer(contentsOf: file), next.play() else { return 0 }
        player = next
        return next.duration
    }

    /// Falls silent in the middle of a sentence, without a click, and remembers the place.
    func hold() {
        guard let player else { return }
        finished = finished || !player.isPlaying
        fading?.cancel()
        fading = Self.fade(player) { $0.pause() }
    }

    /// Falls silent for good. The next scene begins with its own words.
    func stop() {
        if let player { _ = Self.fade(player) { $0.stop() } }
        player = nil
        take = nil
        finished = false
    }

    private static func fade(_ player: AVAudioPlayer, then end: @escaping @MainActor (AVAudioPlayer) -> Void) -> Task<Void, Never> {
        player.setVolume(0, fadeDuration: 0.12)
        return Task { @MainActor in
            do { try await Task.sleep(for: .seconds(0.12)) } catch { return }
            end(player)
        }
    }

    /// Someone who just tapped the sound button wants to hear it, also with the silent switch on. A sound that was left
    /// on from last time respects that switch.
    func prepare(asked: Bool) {
        #if os(iOS)
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(asked ? .playback : .ambient, mode: .default, options: asked ? .duckOthers : [])
        try? session.setActive(true)
        #endif
    }

    /// Gives music from other apps its volume back.
    func leave() {
        stop()
        #if os(iOS)
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        #endif
    }
}

extension IntroScene {
    /// The file with this scene's words. The second scene has a file of its own here, because its words differ from the website's.
    var recording: String { String(describing: self) }
}
