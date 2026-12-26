import SwiftUI

/// How far the film is, one bar for each scene.
struct IntroProgress: View {
    let shot: IntroShot
    let clock: () -> TimeInterval

    var body: some View {
        TimelineView(.animation(paused: !shot.runs)) { _ in
            let time = shot.mode == .still ? shot.scene.end : clock()
            HStack(spacing: 5) {
                ForEach(IntroScene.allCases) { scene in
                    let share = min(1, max(0, (time - scene.start) / (scene.end - scene.start)))
                    Capsule().fill(.white.opacity(0.24)).frame(height: 3)
                        .overlay { Rectangle().fill(.white).scaleEffect(x: share, anchor: .leading) }
                        .clipShape(Capsule())
                }
            }
        }
        .accessibilityElement()
        .accessibilityLabel("Scene \(shot.scene.rawValue + 1) of \(IntroScene.allCases.count)")
    }
}

/// The buttons under the film. Before it starts there are two ways to begin, with and without sound.
struct IntroControls: View {
    let shot: IntroShot
    let sound: Bool
    let begin: (_ withSound: Bool) -> Void
    let toggle: () -> Void
    let listen: () -> Void
    let next: () -> Void
    let back: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            if shot.mode == .waiting {
                Button { begin(false) } label: {
                    Text("Without sound").font(.callout.weight(.semibold)).foregroundStyle(.white.opacity(0.76))
                        .frame(minHeight: 52).padding(.horizontal, 12).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                Button { begin(true) } label: {
                    Label("Play with sound", systemImage: "speaker.wave.2.fill").lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity)
                }
                .buttonStyle(IntroNextStyle())
                .keyboardShortcut(.defaultAction)
            } else {
                if shot.moves {
                    round(shot.stands ? "play.fill" : "pause.fill", shot.stands ? "Play" : "Pause", toggle)
                } else {
                    round("chevron.backward", "Previous scene", back).disabled(shot.scene.previous == nil)
                }
                round(sound ? "speaker.wave.2.fill" : "speaker.slash.fill", sound ? "Turn sound off" : "Turn sound on", listen)
                Button(action: next) { Text(shot.scene.next == nil ? "Get started" : "Next").frame(maxWidth: .infinity) }
                    .buttonStyle(IntroNextStyle())
                    .keyboardShortcut(.rightArrow, modifiers: [])
            }
        }
        .frame(maxWidth: 440)
        // The buttons stand under a film. Larger words would break them in the middle.
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .background {
            // The left arrow key steps back even while the pause button is showing.
            Button("", action: back).keyboardShortcut(.leftArrow, modifiers: []).buttonStyle(.plain).opacity(0).accessibilityHidden(true)
        }
    }

    private func round(_ symbol: String, _ label: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).font(.title3.weight(.semibold)).frame(width: 52, height: 52)
                .background(.white.opacity(0.13), in: Circle()).contentShape(Circle())
        }
        .buttonStyle(.plain).accessibilityLabel(label)
    }
}

/// The one yellow button of the film.
private struct IntroNextStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduced

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.bold()).foregroundStyle(.black)
            .padding(.horizontal, 14).frame(minHeight: 52)
            .background(Color("AccentColor"), in: Capsule()).contentShape(Capsule())
            .scaleEffect(configuration.isPressed && !reduced ? 0.97 : 1)
            .animation(.spring(response: 0.28, dampingFraction: 0.72), value: configuration.isPressed)
    }
}
