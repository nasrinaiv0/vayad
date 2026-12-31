import SwiftUI

/// How far the film is, one bar for each scene.
struct IntroProgress: View {
    let shot: IntroShot
    let clock: () -> TimeInterval

    var body: some View {
        TimelineView(.animation(paused: !shot.runs || !shot.moves)) { _ in
            let time = !shot.moves || shot.mode == .still ? shot.scene.end : clock()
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
