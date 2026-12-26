import AVFoundation
import Combine

/// The introduction's picture and sound, and its clock. Both are in one file, which tools/film/picture.mjs draws from the
/// website's film, so every device shows the same one.
@MainActor final class IntroReel: ObservableObject {
    /// A jump winds through the film for this long, so that even a jump is no cut.
    static let skim: TimeInterval = 0.64
    static var file: URL? { Bundle.main.url(forResource: "introduction", withExtension: "mp4") }

    let player: AVPlayer
    private var speaking: Task<Void, Never>?

    init() {
        player = AVPlayer(playerItem: Self.file.map { AVPlayerItem(url: $0) })
        player.actionAtItemEnd = .pause
        player.allowsExternalPlayback = false
        player.isMuted = true
        listen(false)
    }

    var now: TimeInterval {
        let time = player.currentTime().seconds
        return time.isFinite ? min(IntroScene.length, max(0, time)) : 0
    }
    /// The system can stop it, for a call or when headphones are taken off.
    var stopped: Bool { player.rate == 0 }
    var over: Bool { now > IntroScene.length - 0.1 }

    func play() {
        speaking?.cancel()
        player.play()
    }

    func hold() {
        speaking?.cancel()
        player.pause()
    }

    func jump(to time: TimeInterval) async {
        _ = await player.seek(to: Self.moment(time), toleranceBefore: .zero, toleranceAfter: .zero)
    }

    /// Winds to a moment. Returns false if something else happened first.
    func wind(to target: TimeInterval) async -> Bool {
        hold()
        let from = now, begin = Date.now
        while true {
            let part = Date.now.timeIntervalSince(begin) / Self.skim
            guard part < 1, !Task.isCancelled else { break }
            // The file has a complete frame every half second. The nearest one is there at once.
            _ = await player.seek(to: Self.moment(from + (target - from) * Self.ease(part)),
                                  toleranceBefore: Self.moment(0.25), toleranceAfter: Self.moment(0.25))
            try? await Task.sleep(for: .milliseconds(16))
        }
        guard !Task.isCancelled else { return false }
        await jump(to: target)
        return !Task.isCancelled
    }

    /// Reads one scene aloud while its still picture is on the screen.
    func speak(_ scene: IntroScene) {
        hold()
        speaking = Task {
            await jump(to: scene.start)
            guard !Task.isCancelled else { return }
            player.play()
            do { try await Task.sleep(for: .seconds(scene.end - scene.start - 0.25)) } catch { return }
            player.pause()
        }
    }

    /// Someone who asked for the sound wants to hear it, also with the silent switch on. A silent film leaves the music
    /// of other apps alone.
    func listen(_ on: Bool) {
        player.isMuted = !on
        #if os(iOS)
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(on ? .playback : .ambient, mode: .default, options: on ? .duckOthers : [])
        if on { try? session.setActive(true) }
        #endif
    }

    func leave() {
        hold()
        #if os(iOS)
        guard !player.isMuted else { return }
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        #endif
    }

    /// One finished picture, for someone who steps through the film or asked for less motion.
    static func picture(at time: TimeInterval) async -> CGImage? {
        guard let file else { return nil }
        let drawer = AVAssetImageGenerator(asset: AVURLAsset(url: file))
        drawer.requestedTimeToleranceBefore = .zero
        drawer.requestedTimeToleranceAfter = .zero
        return try? await drawer.image(at: moment(time)).image
    }

    /// Away quickly and in softly.
    nonisolated static func ease(_ part: Double) -> Double {
        part < 0.5 ? 4 * part * part * part : 1 - pow(2 - 2 * part, 3) / 2
    }

    nonisolated private static func moment(_ time: TimeInterval) -> CMTime {
        CMTime(seconds: time, preferredTimescale: 600)
    }
}
