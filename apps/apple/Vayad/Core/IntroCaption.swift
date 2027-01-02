import Foundation

/// The sentence on the screen at one moment. Its words appear as they are spoken, each at its place in the sentence.
struct IntroCaption: Equatable {
    struct Word: Equatable {
        let text: String
        let opacity: Double
    }

    let words: [Word]
    /// The first line under a title that needs a plan carries the tag.
    let premium: Bool

    /// A word is there a moment before it is spoken, as a reader expects.
    private static let early = 0.1
    private static let appears = 0.42
    private static let leaves = 0.24

    /// The large or the small sentence at this moment, if there is one.
    static func shown(_ kind: IntroLine.Kind, at time: TimeInterval) -> IntroCaption? {
        let scene = IntroScene.at(time + early)
        guard let place = scene.said.lastIndex(where: { $0.kind == kind && $0.at - early <= time }) else { return nil }
        let line = scene.said[place]
        // Ends with the next sentence of its kind. A small one also ends with the next title.
        let after = scene.said[(place + 1)...].first { $0.kind == .title || kind == .line }
        let out = (after?.at ?? (scene.next == nil ? IntroScene.length + 1 : scene.end)) - 0.3
        let left = 1 - share(of: time - out, in: leaves)
        guard left > 0 else { return nil }
        var before = 0
        let length = line.text.count
        let words = line.text.split(separator: " ").map { word in
            let speaks = line.at + (line.until - line.at) * Double(before) / Double(length) - early
            before += word.count + 1
            let progress = left * share(of: time - speaks, in: appears)
            // A paused frame should never leave a word too dim to read on black.
            return Word(text: String(word), opacity: progress > 0 ? 0.82 + 0.18 * progress : 0)
        }
        return IntroCaption(words: words, premium: kind == .line && scene.premium && place > 0 && scene.said[place - 1].text.hasPrefix(scene.title))
    }

    private static func share(of time: TimeInterval, in length: TimeInterval) -> Double {
        min(1, max(0, time / length))
    }
}
