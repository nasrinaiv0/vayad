import SwiftUI

/// Vayad's introduction: one shot of forty-five seconds with music and a narrator, shown once to someone new. The picture
/// and the sound are the website's own. The words and the controls around them belong to this device.
struct IntroFilm: View {
    static let seenKey = "vayad.film.seen"
    let onEnd: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver
    @Environment(\.accessibilitySwitchControlEnabled) private var switchControl
    @Environment(\.scenePhase) private var phase
    @AppStorage("vayad.reduceMotion") private var lessMotion = false
    @StateObject private var reel = IntroReel()
    @State private var shot: IntroShot
    @State private var sound = false
    @State private var picture: CGImage?
    @AccessibilityFocusState private var onWords: Bool

    init(from scene: IntroScene = .open, onEnd: @escaping () -> Void) {
        self.onEnd = onEnd
        _shot = State(initialValue: IntroShot(scene: scene))
    }

    /// Without motion, or with a screen reader, a scene waits until the person moves on.
    private var moves: Bool { !(reduced || lessMotion || voiceOver || switchControl) }
    /// The scene whose words are read while its picture stands still.
    private var aloud: IntroScene? { sound && !shot.moves && phase == .active ? shot.scene : nil }
    /// What the player has to do. While it plays, a new scene is nothing it has to know about.
    private struct Job: Equatable { let mode: IntroShot.Mode; let scene: IntroScene?; let moves: Bool; let on: Bool }

    var body: some View {
        GeometryReader { bounds in
            let beside = bounds.size.width > bounds.size.height && (bounds.size.width >= 900 || bounds.size.height <= 520)
            VStack(spacing: 4) {
                top
                let layout = beside ? AnyLayout(HStackLayout(spacing: 32)) : AnyLayout(VStackLayout(spacing: 14))
                layout {
                    if beside { side(leading: true) }
                    IntroPicture(player: reel.player, still: shot.mode == .still && !shot.moves ? picture : nil)
                        // The picture is larger than its place, so the place itself takes the taps.
                        .overlay { Color.clear.contentShape(Rectangle()).gesture(press(width: bounds.size.width * (beside ? 0.5 : 1))) }
                        .padding(.horizontal, beside ? 0 : -20)
                        .zIndex(-1)
                    if !beside { side(leading: false) }
                }
                .frame(maxWidth: 1240, maxHeight: .infinity)
                .zIndex(-1)
            }
            .padding(.horizontal, 20).padding(.vertical, 10)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background { Color.black.ignoresSafeArea() }
        .foregroundStyle(.white)
        .environment(\.colorScheme, .dark)
        .sensoryFeedback(.selection, trigger: shot.scene)
        #if os(iOS)
        .statusBarHidden()
        #endif
        .onAppear { UserDefaults.standard.set(true, forKey: Self.seenKey) }
        .onDisappear { reel.leave() }
        .onChange(of: moves, initial: true) { shot.allow(motion: moves) }
        // A screen reader doesn't speak over the narrator.
        .onChange(of: shot.scene) { onWords = !sound }
        .onChange(of: aloud) { if let aloud { reel.speak(aloud) } else if !shot.moves { reel.hold() } }
        .task(id: Job(mode: shot.mode, scene: shot.mode == .playing ? nil : shot.scene, moves: shot.moves, on: phase == .active)) { await follow() }
    }

    // MARK: Parts

    private var top: some View {
        VStack(alignment: .trailing, spacing: 2) {
            IntroProgress(shot: shot) { reel.now }
            Button("Skip", action: end)
                .buttonStyle(.plain).font(.callout.weight(.semibold)).foregroundStyle(.white.opacity(0.74))
                .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                .keyboardShortcut(.cancelAction)
        }
    }

    private func side(leading: Bool) -> some View {
        VStack(alignment: leading ? .leading : .center, spacing: 16) {
            IntroWords(shot: shot, leading: leading) { reel.now }.accessibilityFocused($onWords)
            IntroControls(shot: shot, sound: sound, begin: begin, toggle: toggle, listen: listen, next: next, back: back)
        }
        .frame(maxWidth: leading ? 440 : .infinity, alignment: leading ? .leading : .center)
    }

    // MARK: Moving through the film

    /// Keeps the player on what the film does.
    private func follow() async {
        switch shot.mode {
        case .still where !shot.moves:
            let next = await IntroReel.picture(at: shot.scene.still)
            guard !Task.isCancelled, let next else { return }
            withAnimation(.easeOut(duration: 0.2)) { picture = next }
        case .still:
            reel.hold()
            await reel.jump(to: shot.scene.still)
        case .playing where phase == .active:
            reel.play()
            await watch()
        case .winding where phase == .active:
            if await reel.wind(to: shot.scene.start) { shot.arrive() }
        case .waiting, .held, .playing, .winding:
            reel.hold()
        }
    }

    /// Goes along with the film: the scene that is on, its end, and a stop that came from the system, for a call.
    private func watch() async {
        while true {
            do { try await Task.sleep(for: .milliseconds(80)) } catch { return }
            if reel.over { end(); return }
            if reel.stopped { shot.pause(); return }
            shot.reach(reel.now)
        }
    }

    private func begin(withSound: Bool) {
        sound = withSound
        reel.listen(withSound)
        shot.start()
    }

    private func listen() {
        sound.toggle()
        reel.listen(sound)
    }

    private func toggle() {
        if shot.stands { shot.play() } else { shot.pause() }
    }

    private func next() {
        if shot.mode == .waiting { begin(withSound: false); return }
        guard let scene = shot.scene.next else { end(); return }
        shot.go(to: scene)
    }

    private func back() {
        if let scene = shot.scene.previous { shot.go(to: scene) }
    }

    private func end() {
        reel.leave()
        onEnd()
    }

    /// A swipe either way, or a tap: the left part steps back, as in any story.
    private func press(width: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 0).onEnded { drag in
            guard shot.mode != .waiting else { return }
            let x = drag.translation.width, y = drag.translation.height
            if abs(x) > 44, abs(x) > abs(y) {
                if x < 0 { next() } else { back() }
            } else if hypot(x, y) < 10 {
                if drag.location.x < width * 0.3 { back() } else { next() }
            }
        }
    }
}
