import SwiftUI

/// What the introduction says. While it plays, the words appear as the narrator speaks them. Otherwise a scene has its
/// title and its text at once, and so has a screen reader.
struct IntroWords: View {
    let shot: IntroShot
    let leading: Bool
    /// The film's time. It is read again for every frame.
    let clock: () -> TimeInterval

    var body: some View {
        ZStack(alignment: leading ? .leading : .center) {
            switch shot.mode {
            case .waiting:
                paragraph("Welcome to Vayad", "A 45-second film about your work, and being paid for it.")
            case .still:
                paragraph(shot.scene.title, shot.scene.text, premium: shot.scene.premium).id(shot.scene).transition(.opacity)
            case .playing, .held, .winding:
                TimelineView(.animation(paused: !shot.runs)) { _ in spoken(at: clock()) }
                    .opacity(shot.mode == .winding ? 0 : 1)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(shot.scene.title). \(shot.scene.text)")
            }
        }
        .frame(maxWidth: leading ? 420 : 480, alignment: leading ? .leading : .center)
        .multilineTextAlignment(leading ? .leading : .center)
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .animation(.easeOut(duration: 0.18), value: shot)
    }

    private func paragraph(_ title: String, _ text: String, premium: Bool = false) -> some View {
        VStack(alignment: leading ? .leading : .center, spacing: 8) {
            large(Text(title)).accessibilityAddTraits(.isHeader)
            if premium { tag }
            small(Text(text)).foregroundStyle(.white.opacity(0.76))
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .combine)
    }

    /// Both sentences keep their room, so the picture has the same size from the first word to the last.
    private func spoken(at time: TimeInterval) -> some View {
        let title = IntroCaption.shown(.title, at: time), line = IntroCaption.shown(.line, at: time)
        return VStack(alignment: leading ? .leading : .center, spacing: 8) {
            ZStack(alignment: leading ? .bottomLeading : .bottom) {
                large(Text(verbatim: "M\nM")).hidden()
                if let title { large(Text(Self.lit(title, 1))) }
            }
            ZStack(alignment: leading ? .topLeading : .top) {
                small(Text(verbatim: "M\nM\nM")).hidden()
                if let line {
                    VStack(alignment: leading ? .leading : .center, spacing: 6) {
                        if line.premium { tag.opacity(line.words.first?.opacity ?? 1) }
                        small(Text(Self.lit(line, 0.76)))
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: leading ? .leading : .center)
    }

    private static func lit(_ caption: IntroCaption, _ light: Double) -> AttributedString {
        var sentence = AttributedString()
        for word in caption.words {
            var part = AttributedString(sentence.characters.isEmpty ? word.text : " " + word.text)
            part.swiftUI.foregroundColor = Color.white.opacity(light * word.opacity)
            sentence += part
        }
        return sentence
    }

    private func large(_ text: Text) -> some View {
        text.font(.largeTitle.bold()).tracking(-0.8).lineLimit(2).minimumScaleFactor(0.6)
    }

    private func small(_ text: Text) -> some View {
        text.font(.body).lineLimit(8).minimumScaleFactor(0.7).frame(maxWidth: 340, alignment: leading ? .leading : .center)
    }

    private var tag: some View {
        Text("Premium").font(.caption.bold()).foregroundStyle(.black)
            .padding(.horizontal, 9).padding(.vertical, 2).background(Color("AccentColor"), in: Capsule())
    }
}
