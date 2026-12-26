import SwiftUI

/// What an empty chat shows: one question, and the ways to begin that this account can use.
struct ChatWelcome: View {
    let isDesign: Bool
    let canDesign: Bool
    let hasAI: Bool
    let act: (ChatAct) -> Void
    @ScaledMetric private var fox: CGFloat = 96
    @Environment(\.dynamicTypeSize) private var typeSize

    private struct Idea: Identifiable {
        let id: String
        let name: LocalizedStringKey
        let words: String
    }

    var body: some View {
        ViewThatFits(in: .vertical) {
            content.frame(maxHeight: .infinity)
            ScrollView { content }.scrollDismissesKeyboard(.interactively)
        }
    }

    private var content: some View {
        VStack(spacing: 18) {
            Image(decorative: "VayadFox").resizable().scaledToFit().frame(width: min(fox, 150), height: min(fox, 150))
            VStack(spacing: 8) {
                Text(isDesign ? "Describe your invoice" : "What are you working on?")
                    .vayadFont(.title2, .bold).foregroundStyle(Look.ink).accessibilityAddTraits(.isHeader)
                if isDesign {
                    Text("Tell me the colors, mood or pattern. I’ll draw three templates you can change by chatting.")
                        .vayadFont(.subheadline).foregroundStyle(Look.inkSoft)
                }
            }
            if isDesign { ideas } else { starts }
            SmallPrint("Aries is an AI assistant, not a person. It can make mistakes.")
            if isDesign, typeSize.isAccessibilitySize { DesignNotice() }
        }
        .multilineTextAlignment(.center)
        .padding(.horizontal, 20).padding(.vertical, 16)
        .frame(maxWidth: 440).frame(maxWidth: .infinity)
    }

    private var starts: some View {
        VStack(spacing: 0) {
            StartRow(name: "Write an invoice", icon: .invoice) { act(.say(DeviceAnswer.Start.invoice.words)) }
            StartRow(name: "Write terms and policies", icon: .terms) { act(.writeTerms) }
            if canDesign { StartRow(name: "Design a template", icon: .palette) { act(.startDesign) } }
            StartRow(name: "Plan reminders", icon: .bellRing) { act(.say(DeviceAnswer.Start.reminders.words)) }
            if hasAI { StartRow(name: "Brainstorm with me", icon: .message) { act(.say(DeviceAnswer.Start.brainstorm.words)) } }
        }
        .background(Look.surface, in: Look.card)
        .clipShape(Look.card)
    }

    private var ideas: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 132), spacing: 8)], spacing: 8) {
            ForEach(looks) { look in
                Button(look.name) { act(.say(look.words)) }.buttonStyle(ChipStyle(isChosen: false))
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Ideas")
    }

    private var looks: [Idea] {
        [Idea(id: "botanical", name: "Botanical", words: String(localized: "Sage green leaves with fine gold lines")),
         Idea(id: "deco", name: "Art deco", words: String(localized: "Art deco, black and brass with fan shapes")),
         Idea(id: "watercolor", name: "Watercolor", words: String(localized: "Soft blue watercolor wash, light and airy")),
         Idea(id: "grid", name: "Studio grid", words: String(localized: "Clean geometric grid for a design studio"))]
    }
}

private struct StartRow: View {
    let name: LocalizedStringKey
    let icon: VayadIcon.Name
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 14) {
                VayadIcon(icon, size: 20).foregroundStyle(Look.inkSoft)
                Text(name).vayadFont(.body, .semibold).foregroundStyle(Look.ink).multilineTextAlignment(.leading)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 18).padding(.vertical, 10)
            .frame(minHeight: 54)
            .contentShape(Rectangle())
        }
        .buttonStyle(RowPress())
    }
}

/// A row of a card darkens while it is pressed, like a row of a list.
private struct RowPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.background(configuration.isPressed ? Look.raised : Color.clear)
    }
}
