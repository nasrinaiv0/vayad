import SwiftUI

/// Vayad's introduction: five short scenes on a dark stage, played once for someone new.
struct IntroFilm: View {
    static let seenKey = "vayad.film.seen"
    /// The quiet after a sentence before the next scene.
    private static let breath = 0.5
    let onEnd: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver
    @Environment(\.accessibilitySwitchControlEnabled) private var switchControl
    @Environment(\.scenePhase) private var phase
    @AppStorage("vayad.reduceMotion") private var lessMotion = false
    @State private var clock = IntroClock(now: .now)
    @State private var pausedByPerson = false
    @AppStorage("vayad.film.sound") private var soundKept = false
    @State private var sound = false
    @State private var narrator = IntroNarrator()
    @AccessibilityFocusState private var onWords: Bool

    /// Without motion, or with a screen reader, a scene waits until the person moves on.
    private var still: Bool { reduced || lessMotion || voiceOver || switchControl }
    /// The voice stops with a paused film. Still scenes have no pause, so there only leaving the app stops it.
    private var reading: Bool { sound && (still ? phase == .active : !clock.held) }
    private struct Take: Equatable { let number: Int; let running: Bool; let length: TimeInterval }
    private struct Reading: Equatable { let take: Int; let on: Bool }

    var body: some View {
        GeometryReader { bounds in
            let beside = bounds.size.width > bounds.size.height && bounds.size.width >= 540
            TimelineView(.animation(paused: still || clock.held)) { tick in
                let time = still ? clock.scene.still : clock.time(at: tick.date)
                VStack(spacing: 4) {
                    top(time)
                    let layout = beside ? AnyLayout(HStackLayout(spacing: 32)) : AnyLayout(VStackLayout(spacing: 14))
                    layout {
                        if beside { words(leading: true) }
                        IntroStage(scene: clock.scene, from: clock.from, time: time, still: still)
                            .contentShape(Rectangle())
                            .gesture(press(width: bounds.size.width * (beside ? 0.5 : 1)))
                        if !beside { words(leading: false) }
                    }
                    .frame(maxWidth: 1180, maxHeight: .infinity)
                }
                .padding(.horizontal, 20).padding(.vertical, 10)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background { IntroHouse(still: still) }
        .foregroundStyle(.white)
        .environment(\.colorScheme, .dark)
        .sensoryFeedback(.selection, trigger: clock.scene)
        #if os(iOS)
        .statusBarHidden()
        #endif
        .onAppear {
            UserDefaults.standard.set(true, forKey: Self.seenKey)
            if soundKept { narrator.prepare(asked: false); sound = true }
        }
        .onDisappear { narrator.leave() }
        .onChange(of: phase, initial: true) { settle() }
        .onChange(of: still) { settle() }
        // A screen reader doesn't speak over the narrator.
        .onChange(of: clock.scene) { onWords = !reading }
        .onChange(of: Reading(take: clock.take, on: reading)) { narrate() }
        .task(id: Take(number: clock.take, running: !clock.held, length: clock.length)) {
            guard !clock.held else { return }
            do { try await Task.sleep(for: .seconds(clock.length - clock.time(at: .now))) } catch { return }
            next()
        }
    }

    // MARK: Parts

    private func top(_ time: TimeInterval) -> some View {
        VStack(alignment: .trailing, spacing: 2) {
            HStack(spacing: 5) {
                ForEach(IntroScene.allCases) { scene in
                    let share = filled(scene, time)
                    Capsule().fill(.white.opacity(0.24)).frame(height: 3)
                        .overlay { Rectangle().fill(.white).scaleEffect(x: share, anchor: .leading) }
                        .clipShape(Capsule())
                }
            }
            .accessibilityElement()
            .accessibilityLabel("Scene \(clock.scene.rawValue + 1) of \(IntroScene.allCases.count)")
            Button("Skip", action: end)
                .buttonStyle(.plain).font(.callout.weight(.semibold)).foregroundStyle(.white.opacity(0.74))
                .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                .keyboardShortcut(.cancelAction)
        }
    }

    /// How much of a scene's bar is filled.
    private func filled(_ scene: IntroScene, _ time: TimeInterval) -> CGFloat {
        if scene.rawValue < clock.scene.rawValue || (scene == clock.scene && still) { return 1 }
        return scene == clock.scene ? CGFloat(time / clock.length) : 0
    }

    private func words(leading: Bool) -> some View {
        let scene = clock.scene
        return VStack(alignment: leading ? .leading : .center, spacing: 14) {
            VStack(alignment: leading ? .leading : .center, spacing: 8) {
                Text(scene.title).font(.largeTitle.bold()).tracking(-0.8).lineLimit(2).minimumScaleFactor(0.6)
                    .accessibilityAddTraits(.isHeader)
                if scene.premium {
                    Text("Premium").font(.caption.bold()).foregroundStyle(.black)
                        .padding(.horizontal, 9).padding(.vertical, 2).background(Color("AccentColor"), in: Capsule())
                }
                // Two lines are kept for every scene, so nothing below moves.
                Text(scene.text).font(.callout).foregroundStyle(.white.opacity(0.76)).lineLimit(2...5).minimumScaleFactor(0.7)
            }
            .multilineTextAlignment(leading ? .leading : .center)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityElement(children: .combine)
            .accessibilityFocused($onWords)
            .id(scene)
            .transition(.opacity)
            controls
        }
        .frame(maxWidth: leading ? 380 : .infinity)
    }

    private var controls: some View {
        HStack(spacing: 10) {
            if still {
                round("chevron.backward", "Previous scene", back).disabled(clock.scene.previous == nil)
            } else {
                round(clock.held ? "play.fill" : "pause.fill", clock.held ? "Play" : "Pause") {
                    pausedByPerson = !clock.held
                    settle()
                }
            }
            round(sound ? "speaker.wave.2.fill" : "speaker.slash.fill", sound ? "Turn sound off" : "Turn sound on", listen)
            Button(action: next) { Text(clock.scene.next == nil ? "Get started" : "Next").frame(maxWidth: .infinity) }
                .buttonStyle(VayadActionStyle(primary: true))
                .keyboardShortcut(.rightArrow, modifiers: [])
        }
        .frame(maxWidth: 440)
        .background {
            // The left arrow key steps back even while the pause button is showing.
            Button("", action: back).keyboardShortcut(.leftArrow, modifiers: []).buttonStyle(.plain).opacity(0).accessibilityHidden(true)
        }
    }

    private func round(_ symbol: String, _ label: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).font(.body.weight(.semibold)).frame(width: 46, height: 46)
                .background(.white.opacity(0.13), in: Circle()).contentShape(Circle())
        }
        .buttonStyle(.plain).accessibilityLabel(label)
    }

    // MARK: Moving through the scenes

    private func next() {
        guard let scene = clock.scene.next else { end(); return }
        clock.show(scene, at: .now)
    }

    private func back() {
        clock.show(clock.scene.previous ?? .open, at: .now)
    }

    private func end() {
        narrator.stop()
        onEnd()
    }

    /// Turns the voice on, from the start of this scene's words, or off. Someone who asks for it wants the film to play.
    private func listen() {
        sound.toggle()
        soundKept = sound
        guard sound else { narrator.stop(); return }
        narrator.prepare(asked: true)
        pausedByPerson = false
        settle()
    }

    /// Reads the scene that is on. A scene waits for its words, so nobody is cut off.
    private func narrate() {
        guard reading else { narrator.hold(); clock.stay(for: 0, at: .now); return }
        let left = narrator.read(clock.scene, take: clock.take)
        clock.stay(for: left > 0 ? left + Self.breath : 0, at: .now)
    }

    private func settle() {
        if still || pausedByPerson || phase != .active { clock.hold(at: .now) } else { clock.resume(at: .now) }
    }

    /// A swipe either way, or a tap: the left part steps back, as in any story.
    private func press(width: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 0).onEnded { drag in
            let x = drag.translation.width, y = drag.translation.height
            if abs(x) > 44, abs(x) > abs(y) {
                if x < 0 { next() } else { back() }
            } else if hypot(x, y) < 10 {
                if drag.location.x < width * 0.3 { back() } else { next() }
            }
        }
    }
}
