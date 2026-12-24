import SwiftUI

/// The tab bar and toolbar already use the system appearance. Apply only
/// one surface to the composer so its field and controls share the same glass.
private struct ComposerSurface: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    let expanded: Bool

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: expanded ? 26 : 30, style: .continuous)
        let fallback = content.background(
            reduceTransparency ? AnyShapeStyle(.background.secondary) : AnyShapeStyle(.regularMaterial),
            in: shape
        )
        #if os(iOS) && compiler(>=6.2)
        if #available(iOS 26.0, *), !reduceTransparency {
            content.glassEffect(.regular, in: shape)
        } else {
            fallback
        }
        #else
        fallback
        #endif
    }
}

/// A message field that grows with its text. Return adds a line: a vertical TextField without onSubmit
/// never sends, so only the Send button does. On a Mac keyboard, Option-Return adds the line.
struct MessageBar<Accessory: View>: View {
    @Binding var text: String
    let prompt: LocalizedStringKey
    let onSend: (String) -> Void
    @ViewBuilder let accessory: () -> Accessory
    @State private var sent = 0
    @FocusState private var focused: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var expanded: Bool { focused || !text.isEmpty }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            TextField(prompt, text: $text, axis: .vertical)
                .textFieldStyle(.plain)
                .lineLimit(expanded ? 1...6 : 1...1)
                .focused($focused)
                .accessibilityLabel("Message")
            if expanded {
                HStack(spacing: 8) {
                    accessory()
                    Label { Text("Assistant offline").fontWeight(.medium) } icon: {
                        Image("VayadFox").resizable().scaledToFit().frame(width: 28, height: 28)
                    }
                    .font(.subheadline)
                    Spacer(minLength: 0)
                    sendButton
                }
                .transition(reduceMotion ? AnyTransition.identity : .offset(y: 4).combined(with: .opacity))
            }
        }
        .padding(.horizontal, 16).padding(.vertical, expanded ? 14 : 12)
        .modifier(ComposerSurface(expanded: expanded))
        .padding(.horizontal, 12).padding(.bottom, 6)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: expanded)
    }

    private var sendButton: some View {
        let inactive = text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return Button {
            let message = text
            text = ""
            sent += 1
            onSend(message)
        } label: {
            Image(systemName: "paperplane.fill").font(.body.weight(.medium))
                .padding(7)
                .frame(minWidth: 34, minHeight: 34)
                .background(inactive ? AnyShapeStyle(.fill.tertiary) : AnyShapeStyle(.tint), in: Circle())
                .foregroundStyle(inactive ? Color.secondary : Color.black)
                .scaleEffect(inactive && !reduceMotion ? 0.94 : 1)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.16), value: inactive)
                .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(inactive)
        .accessibilityLabel("Send")
        .sensoryFeedback(.impact(weight: .light), trigger: sent)
    }
}

/// The message bar above the tab bar. Sending opens the conversation in its own sheet.
struct AssistantComposer: View {
    var onSend: (String) -> Void
    var onNewInvoice: () -> Void
    var onTemplates: () -> Void
    @State private var text = ""

    var body: some View {
        MessageBar(text: $text, prompt: "Ask AI or create an invoice…", onSend: onSend) {
            Menu {
                Button("New invoice", systemImage: "doc.badge.plus", action: onNewInvoice)
                Button("Browse templates", systemImage: "square.stack", action: onTemplates)
            } label: {
                Image(systemName: "plus").font(.title3.weight(.medium))
                    .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .accessibilityLabel("Create")
        }
    }
}
