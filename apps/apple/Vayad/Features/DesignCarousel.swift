import SwiftUI

/// One page of a design, or Vayad's own paper. A design outside the plan is shown without its colours.
struct DesignPaper: View {
    let design: TemplateSpec?
    let content: PaperContent
    var background = ""
    var isLocked = false
    var corner: CGFloat = 8

    var body: some View {
        Group {
            if let design { DesignPage(design: design, content: content, background: background) } else { StandardPage(content: content) }
        }
        .grayscale(isLocked ? 1 : 0)
        .clipShape(RoundedRectangle(cornerRadius: corner, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: corner, style: .continuous).strokeBorder(Look.hairline, lineWidth: 0.5) }
    }
}

/// The invoice designs side by side, with the next ones peeking in. Swipe or use the arrows, then "Use this".
struct DesignCarousel: View {
    let choices: [DesignChoice]
    /// The design in use, or nil when none of these is.
    let used: DesignChoice.ID?
    let content: PaperContent
    /// The picture behind the design in use.
    var background = ""
    let premium: Bool
    var signedOut = false
    /// The whole screen or sheet, and how much of its height the page can't have.
    let room: CGSize
    let around: CGFloat
    @Binding var shown: DesignChoice.ID?
    var isBusy = false
    let use: (DesignChoice) -> Void
    var customise: ((TemplateSpec) -> Void)?
    /// Offers "New invoice" under the design in use.
    var start: (() -> Void)?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private static let gap: CGFloat = 14, tall: CGFloat = 297 / 210

    private var index: Int { choices.firstIndex { $0.id == shown } ?? 0 }
    private var choice: DesignChoice { choices[index] }
    private func isLocked(_ choice: DesignChoice) -> Bool { choice.design != nil && !premium }
    private var width: CGFloat { max(150, min(room.width * 0.76, 432, max(184, (room.height - around) / Self.tall))) }

    var body: some View {
        VStack(spacing: 12) {
            pages
            caption.padding(.horizontal, 16)
            actions.padding(.horizontal, 16)
            if let own = choices.first(where: { $0.id == used }), own.isOwn, premium, choice.id != used {
                Text("Replaces your own design, \(own.name).").vayadFont(.footnote).foregroundStyle(Look.muted)
                    .multilineTextAlignment(.center).padding(.horizontal, 16)
            }
        }
        .sensoryFeedback(.selection, trigger: index)
    }

    private var pages: some View {
        ScrollView(.horizontal) {
            LazyHStack(spacing: Self.gap) {
                ForEach(choices) { item in
                    DesignPaper(design: item.design, content: content, background: item.id == used ? background : "", isLocked: isLocked(item))
                        .frame(width: width, height: width * Self.tall)
                        .scrollTransition(.interactive, axis: .horizontal) { page, phase in page.scaleEffect(phase.isIdentity ? 1 : 0.92) }
                        .contentShape(Rectangle())
                        .onTapGesture { go(to: item) }
                }
            }
            .scrollTargetLayout()
        }
        .contentMargins(.horizontal, max(0, (room.width - width) / 2), for: .scrollContent)
        .scrollTargetBehavior(.viewAligned)
        .scrollPosition(id: $shown, anchor: .center)
        .scrollIndicators(.hidden)
        .frame(height: width * Self.tall)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Invoice designs")
        .accessibilityValue(Text(verbatim: [choice.name, place, state].compactMap { $0 }.joined(separator: ", ")))
        .accessibilityAdjustableAction { step($0 == .increment ? 1 : -1) }
    }

    private var place: String { String(localized: "\(index + 1) of \(choices.count)") }
    private var state: String? {
        if choice.id == used { return String(localized: "In use") }
        return isLocked(choice) ? String(localized: "Premium") : nil
    }

    private var caption: some View {
        HStack(spacing: 4) {
            arrow("Previous design", .back, -1).disabled(index == 0)
            VStack(spacing: 1) {
                Text(verbatim: choice.name).vayadFont(.headline)
                HStack(spacing: 5) {
                    Text(verbatim: place).monospacedDigit()
                    if let state {
                        Text(verbatim: "·")
                        VayadIcon(choice.id == used ? .check : .lock, size: 14, relativeTo: .footnote)
                        Text(verbatim: state)
                    }
                }
                .vayadFont(.footnote).foregroundStyle(Look.muted)
            }
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .accessibilityHidden(true)
            arrow("Next design", .forward, 1).disabled(index == choices.count - 1)
        }
        .frame(maxWidth: 384)
    }

    private func arrow(_ name: LocalizedStringKey, _ icon: VayadIcon.Name, _ by: Int) -> some View {
        IconButton(name, icon: icon) { step(by) }.background(Look.surface, in: Circle())
    }

    private var actions: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) { buttons }.fixedSize(horizontal: true, vertical: false)
            VStack(spacing: 8) { buttons }
        }
        .frame(minHeight: Look.control)
        .disabled(isBusy)
    }

    @ViewBuilder private var buttons: some View {
        if isLocked(choice) {
            if signedOut {
                Button { use(choice) } label: { wide(Label("Sign in to see plans", icon: .lock)) }.buttonStyle(.vayadPrimary)
            } else {
                NavigationLink { PlanView() } label: { wide(Label("Unlock with Premium", icon: .lock)) }.buttonStyle(.vayadPrimary)
            }
        } else {
            if let design = choice.design, let customise {
                Button { customise(design) } label: { wide(Text("Customise")) }.buttonStyle(.vayadQuiet)
            }
            if choice.id != used {
                Button { use(choice) } label: { wide(signedOut ? Text("Sign in to use this") : Text("Use this")) }.buttonStyle(.vayadPrimary)
            } else if let start {
                Button(action: start) { wide(Text("New invoice")) }.buttonStyle(.vayadPrimary)
            }
        }
    }

    /// Buttons of one width, whatever they say.
    private func wide(_ label: some View) -> some View { label.frame(minWidth: 116) }

    private func step(_ by: Int) {
        let next = min(max(index + by, 0), choices.count - 1)
        go(to: choices[next])
    }

    private func go(to item: DesignChoice) {
        withAnimation(reduceMotion ? nil : .snappy) { shown = item.id }
    }
}
