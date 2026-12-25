import SwiftUI

/// One quiet surface without a stroke. System glass always draws a bright rim, so the bar uses system material instead.
private struct ComposerSurface: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: 26, style: .continuous)
        content
            .background(.fill.quaternary, in: shape)
            .background(reduceTransparency ? AnyShapeStyle(.background) : AnyShapeStyle(.regularMaterial), in: shape)
    }
}

/// A message field that grows with its text. Return adds a line: a vertical TextField without onSubmit
/// never sends, so only the Send button does, and it is always in view. On a Mac keyboard, Option-Return adds the line.
struct MessageBar<Accessory: View>: View {
    @Binding var text: String
    let prompt: LocalizedStringKey
    let onSend: (String) -> Void
    @ViewBuilder let accessory: () -> Accessory
    @State private var sent = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        HStack(alignment: .bottom, spacing: 4) {
            accessory()
            // The system's hint colour is too faint on a grey bar.
            TextField(text: $text, prompt: Text(prompt).foregroundStyle(Color.primary.opacity(0.65)), axis: .vertical) { Text("Message") }
                .textFieldStyle(.plain)
                .tint(Color.primary)
                .lineLimit(1...6)
                .padding(.vertical, 12).padding(.leading, 12)
                .accessibilityLabel("Message")
            sendButton
        }
        .padding(4)
        .modifier(ComposerSurface())
        .padding(.horizontal, 12).padding(.bottom, 6)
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
                .background(inactive ? AnyShapeStyle(.fill.tertiary) : AnyShapeStyle(Look.accent), in: Circle())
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
                    .foregroundStyle(Color.primary)
                    .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .menuStyle(.button).buttonStyle(.plain)
            .accessibilityLabel("Create")
        }
    }
}
