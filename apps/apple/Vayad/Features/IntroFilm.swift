import AVFoundation
import SwiftUI

/// The same film on first use and on replay. The bundled video carries the music and narration.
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
    @State private var muted = false
    @State private var ended = false
    @State private var picture: CGImage?
    @FocusState private var focused: Bool
    @AccessibilityFocusState private var onWords: Bool

    init(from scene: IntroScene = .open, onEnd: @escaping () -> Void) {
        self.onEnd = onEnd
        _shot = State(initialValue: IntroShot(scene: scene))
    }

    private var assisted: Bool { voiceOver || switchControl }
    private var moves: Bool { !(reduced || lessMotion || assisted) }
    private var enabled: Bool { phase == .active && !ended }
    private struct Job: Equatable { let mode: IntroShot.Mode; let scene: IntroScene?; let moves: Bool; let active: Bool }
    private var job: Job {
        Job(mode: shot.mode, scene: shot.mode == .playing ? nil : shot.scene, moves: moves, active: enabled)
    }

    var body: some View {
        GeometryReader { bounds in
            let beside = bounds.size.width > bounds.size.height && (bounds.size.width >= 900 || bounds.size.height <= 520)
            VStack(spacing: 4) {
                IntroProgress(shot: shot) { reel.now }
                let layout = beside ? AnyLayout(HStackLayout(spacing: 32)) : AnyLayout(VStackLayout(spacing: 14))
                layout {
                    if beside { side(leading: true) }
                    IntroPicture(player: reel.player, moves: moves, still: picture)
                        .padding(.horizontal, beside ? 0 : -20)
                        .zIndex(-1)
                    if !beside { side(leading: false) }
                }
                .frame(maxWidth: 1240, maxHeight: .infinity)
                .zIndex(-1)
            }
            .padding(.horizontal, 20).padding(.vertical, 14)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .contentShape(Rectangle())
            .gesture(press)
        }
        .background { Color.black.ignoresSafeArea() }
        .foregroundStyle(.white)
        .environment(\.colorScheme, .dark)
        .focusable()
        .focusEffectDisabled()
        .focused($focused)
        .onKeyPress(phases: .down) { key in
            guard key.modifiers.isEmpty else { return .ignored }
            switch key.key {
            case .escape: end()
            case .return, .space: toggle()
            case .leftArrow: back()
            case .rightArrow: next()
            case "m": listen()
            default: return .ignored
            }
            return .handled
        }
        #if os(iOS)
        .statusBarHidden()
        #endif
        .onAppear {
            UserDefaults.standard.set(true, forKey: Self.seenKey)
            focused = true
        }
        .onDisappear { if !ended { reel.leave() } }
        .onChange(of: moves, initial: true) { shot.allow(motion: moves) }
        .onChange(of: assisted, initial: true) {
            if assisted {
                // Let people read and step at their own pace without talking over VoiceOver.
                shot.pause()
                muted = voiceOver
                reel.player.isMuted = muted
                onWords = true
            }
        }
        .onChange(of: shot.scene) { onWords = assisted && (muted || shot.stands) }
        .task(id: moves ? nil : shot.scene) {
            guard !moves else { picture = nil; return }
            let frame = await IntroReel.picture(at: shot.scene.still)
            if !Task.isCancelled { picture = frame }
        }
        .task(id: job) { await follow() }
    }

    private var hint: LocalizedStringKey {
        #if os(macOS)
        shot.stands ? "Space to resume · Esc to skip" : "Space to pause · Esc to skip"
        #else
        shot.stands ? "Tap to resume · Swipe up to skip" : "Tap to pause · Swipe up to skip"
        #endif
    }

    private func side(leading: Bool) -> some View {
        VStack(alignment: leading ? .leading : .center, spacing: 16) {
            IntroWords(shot: shot, leading: leading) { reel.now }
                .accessibilityFocused($onWords)
                .accessibilityHint("Activate to pause or resume. Use Actions to change scenes, mute or skip.")
                .accessibilityAction { toggle() }
                .accessibilityAction(.escape) { end() }
                .accessibilityAction(named: "Skip introduction") { end() }
                .accessibilityAction(named: "Previous scene") { back() }
                .accessibilityAction(named: "Next scene") { next() }
                .accessibilityAction(named: muted ? Text("Turn sound on") : Text("Turn sound off")) { listen() }
            Text(hint)
                .font(.footnote)
                .foregroundStyle(.white.opacity(0.72))
                .opacity(shot.scene == .open || shot.stands ? 1 : 0)
                .accessibilityHidden(true)
        }
        .frame(maxWidth: leading ? 440 : .infinity, alignment: leading ? .leading : .center)
    }

    private func follow() async {
        guard !Task.isCancelled else { return }
        guard enabled else { reel.hold(); return }
        guard !reel.unavailable else { end(); return }
        switch shot.mode {
        case .still:
            reel.hold()
            if moves { await reel.jump(to: shot.scene.still) }
        case .held:
            reel.hold()
        case .playing:
            reel.play()
            await watch()
        case .winding:
            if moves {
                if await reel.wind(to: shot.scene.start) { shot.arrive() }
            } else {
                reel.hold()
                await reel.jump(to: shot.scene.start)
                if !Task.isCancelled { shot.arrive() }
            }
        }
    }

    /// Respect interruptions and bail out of an unreadable file instead of blocking sign-in.
    private func watch() async {
        var last = reel.now, stalled = 0
        while !Task.isCancelled {
            do { try await Task.sleep(for: .milliseconds(80)) } catch { return }
            if reel.over || reel.unavailable { end(); return }
            let time = reel.now
            if reel.stopped && time > 0 { shot.pause(); return }
            stalled = time == last ? stalled + 1 : 0
            if stalled >= 75 { end(); return }
            last = time
            shot.reach(time)
        }
    }

    private func listen() {
        muted.toggle()
        reel.player.isMuted = muted
    }

    private func toggle() {
        if shot.stands { shot.play() } else { shot.pause() }
    }

    private func next() {
        guard let scene = shot.scene.next else { end(); return }
        shot.go(to: scene)
    }

    private func back() {
        if let scene = shot.scene.previous { shot.go(to: scene) }
    }

    private func end() {
        guard !ended else { return }
        ended = true
        reel.leave()
        onEnd()
    }

    private var press: some Gesture {
        DragGesture(minimumDistance: 0).onEnded { drag in
            let x = drag.translation.width, y = drag.translation.height
            if abs(x) > 44, abs(x) > abs(y) {
                if x < 0 { next() } else { back() }
            } else if y < -44 {
                end()
            } else if hypot(x, y) < 10 {
                toggle()
            }
        }
    }
}
