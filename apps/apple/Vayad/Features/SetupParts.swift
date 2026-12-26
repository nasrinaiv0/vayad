import AVFoundation
import SwiftUI

/// One step of setup: Back and the progress above, the step in the middle, and one button below.
struct SetupPage<Content: View>: View {
    let flow: SetupFlow
    let guide: String
    let button: LocalizedStringKey
    var isBusy = false
    var isReady = true
    var answer: SettingsAnswer?
    let back: () -> Void
    let skip: () -> Void
    let next: () -> Void
    @ViewBuilder let content: () -> Content
    @Environment(\.dynamicTypeSize) private var textSize
    @Environment(\.verticalSizeClass) private var height
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage("vayad.reduceMotion") private var lessMotion = false

    var body: some View {
        SettingsForm {
            if height != .compact {
                Section {
                    FoxChase().frame(maxWidth: 300).frame(height: 132).frame(maxWidth: .infinity).id(flow.isLast).accessibilityHidden(true)
                }
                .listRowBackground(Color.clear).listRowInsets(EdgeInsets())
            }
            content()
            if wordsScroll { Section { said }.listRowBackground(Color.clear) }
        }
        .animation(reduceMotion || lessMotion ? nil : .snappy(duration: 0.3), value: flow.step)
        .selectsNumbers()
        .formFoot(on: Look.canvas) { footer }
        .toolbar { bar }
        .sheetTitle(Text("Set up Vayad"))
        .interactiveDismissDisabled(isBusy || !(flow.isFirst || flow.isLast))
        .onChange(of: flow.step) { AccessibilityNotification.Announcement(flow.progress).post() }
    }

    @ToolbarContentBuilder private var bar: some ToolbarContent {
        #if os(iOS)
        ToolbarItem(placement: .topBarLeading) { BackButton(inBar: true, action: back).disabled(isBusy) }
        ToolbarItem(placement: .topBarTrailing) { if flow.isFirst { Button("Skip for now", action: skip).disabled(isBusy) } }
        #else
        ToolbarItem(placement: .cancellationAction) { Button("Back", action: back).disabled(isBusy) }
        ToolbarItem(placement: .primaryAction) { if flow.isFirst { Button("Skip for now", action: skip).disabled(isBusy) } }
        #endif
    }

    @ViewBuilder private var footer: some View {
        SetupProgress(flow: flow)
        if let answer { SettingsAnswerLine(answer: answer) }
        if !wordsScroll { said.frame(maxWidth: .infinity, alignment: .leading) }
        Button(action: next) { Text(isBusy ? "Saving…" : button).frame(maxWidth: .infinity) }
            .buttonStyle(.vayadPrimary).disabled(isBusy || !isReady)
    }

    /// With very large text, and on a phone on its side, the words move with the page, so they never cover it.
    private var wordsScroll: Bool { textSize.isAccessibilitySize || height == .compact }

    private var said: some View { SetupGuide(words: guide, progress: flow.isLast ? nil : flow.progress) }
}

/// One bar for each step, filled up to this one.
private struct SetupProgress: View {
    let flow: SetupFlow

    var body: some View {
        HStack(spacing: 6) {
            ForEach(0..<flow.count, id: \.self) { step in
                Capsule().fill(step < flow.number ? Look.accent : Look.hairlineStrong).frame(height: 5)
            }
        }
        .accessibilityElement(children: .ignore).accessibilityLabel(Text(verbatim: flow.progress))
    }
}

/// What to do on this step, in words and aloud when the person asks for it.
private struct SetupGuide: View {
    let words: String
    let progress: String?
    @State private var isReading = false
    @State private var speech = AVSpeechSynthesizer()

    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            IconButton(isReading ? "Stop reading aloud" : "Read steps aloud", icon: isReading ? .volume : .mute) { isReading.toggle() }
            Text(verbatim: words).vayadFont(.subheadline).foregroundStyle(Look.inkSoft).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onChange(of: isReading) { read() }
        .onChange(of: words) { read() }
        .onDisappear { speech.stopSpeaking(at: .immediate) }
    }

    private func read() {
        speech.stopSpeaking(at: .immediate)
        guard isReading else { return }
        let line = AVSpeechUtterance(string: [progress, words].compactMap { $0 }.joined(separator: ". "))
        line.voice = AVSpeechSynthesisVoice(language: "en-US")
        speech.speak(line)
    }
}

/// The question of a step and one sentence about it.
struct SetupHeading: View {
    private let title: LocalizedStringKey
    private let lead: LocalizedStringKey

    init(_ title: LocalizedStringKey, lead: LocalizedStringKey) {
        self.title = title
        self.lead = lead
    }

    var body: some View {
        Section {
            VStack(spacing: 6) {
                Text(title).vayadFont(.title, .bold).foregroundStyle(Look.ink).accessibilityAddTraits(.isHeader)
                Text(lead).vayadFont(.body).foregroundStyle(Look.inkSoft)
            }
            .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity)
        }
        .listRowBackground(Color.clear).listRowInsets(EdgeInsets())
    }
}

/// One of a few answers, with its icon and a check mark when it is chosen.
struct SetupChoice: View {
    let title: LocalizedStringKey
    let detail: LocalizedStringKey
    let icon: VayadIcon.Name
    let isChosen: Bool
    let choose: () -> Void

    var body: some View {
        Button(action: choose) {
            HStack(spacing: Look.gap) {
                IconTile(icon, tone: isChosen ? .accent : .neutral)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).vayadFont(.headline).foregroundStyle(Look.ink)
                    Text(detail).vayadFont(.subheadline).foregroundStyle(Look.muted).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                VayadIcon(.checkCircle, size: 22).foregroundStyle(Look.ink).opacity(isChosen ? 1 : 0)
            }
            .padding(.vertical, 6).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityAddTraits(isChosen ? [.isSelected] : [])
    }
}
