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
    var limit = ChatQuestion.questionLimit
    /// What happens to the words, when that has to be said where they are written.
    var note: LocalizedStringKey?
    /// Takes the place of Send while Aries works.
    var stop: (() -> Void)?
    let onSend: (String) -> Void
    @ViewBuilder let accessory: () -> Accessory
    @State private var sent = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.verticalSizeClass) private var height
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            field
            if let note { SmallPrint(note).padding(.horizontal, 14).padding(.bottom, 10) }
        }
        .padding(4)
        .modifier(ComposerSurface())
        .padding(.horizontal, 12).padding(.bottom, 6)
        .onChange(of: text) { if text.utf16.count > limit { text = text.cut(to: limit) } }
        .sensoryFeedback(.impact(weight: .light), trigger: sent)
    }

    private var field: some View {
        HStack(alignment: .bottom, spacing: 4) {
            accessory()
            // The system's hint colour is too faint on the bar.
            TextField(text: $text, prompt: Text(prompt).foregroundStyle(Look.muted), axis: .vertical) { Text("Message") }
                .textFieldStyle(.plain)
                .vayadFont(.body).foregroundStyle(Look.ink).tint(Look.ink)
                // With little room the words scroll in the bar, so what they are about stays on the screen.
                .lineLimit(1...(height == .compact || typeSize.isAccessibilitySize ? 2 : 6))
                .padding(.vertical, 12).padding(.leading, 12)
                .accessibilityLabel("Message")
            // Two buttons, so a press on Stop never becomes a press on Send.
            if let stop { StopButton(stop: stop) } else { sendButton }
        }
    }

    private var sendButton: some View {
        let inactive = text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return Button {
            let message = text
            text = ""
            sent += 1
            onSend(message)
        } label: {
            VayadIcon(.plane, size: 20)
                .padding(7)
                .background(inactive ? AnyShapeStyle(.fill.tertiary) : AnyShapeStyle(Look.accent), in: Circle())
                .foregroundStyle(inactive ? Look.muted : Look.onAccent)
                .scaleEffect(inactive && !reduceMotion ? 0.94 : 1)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.16), value: inactive)
                .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(inactive)
        .accessibilityLabel("Send")
    }
}

private struct StopButton: View {
    let stop: () -> Void

    var body: some View {
        Button(action: stop) {
            RoundedRectangle(cornerRadius: 3.5, style: .continuous).fill(Look.canvas).frame(width: 12, height: 12)
                .padding(11)
                .background(Look.ink, in: Circle())
                .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Stop")
    }
}

/// The message bar above the tab bar. Sending opens the conversation in its own sheet.
struct AssistantComposer: View {
    var onSend: (String) -> Void
    var onNewInvoice: () -> Void
    /// Nil where designs from a description aren't offered.
    var onDesign: (() -> Void)?
    var onAddClient: () -> Void
    var onTemplates: () -> Void
    @State private var text = ""
    /// A search field on the page is in use. The bar's own field grows with its words, so it is never this one.
    @State private var isPageTyping = false
    @Environment(\.verticalSizeClass) private var height

    var body: some View {
        VStack(spacing: 0) {
            // A phone on its side has no room for the keyboard, the results and this bar.
            if !(isPageTyping && height == .compact) { bar.frame(maxWidth: 704) }
        }
        #if os(iOS)
        .onReceive(NotificationCenter.default.publisher(for: UITextField.textDidBeginEditingNotification)) { _ in isPageTyping = true }
        .onReceive(NotificationCenter.default.publisher(for: UITextField.textDidEndEditingNotification)) { _ in isPageTyping = false }
        #endif
    }

    private var bar: some View {
        MessageBar(text: $text, prompt: "Ask Aries…", onSend: onSend) {
            Menu {
                Button(action: onNewInvoice) { Label("New invoice", systemSized: .invoice) }
                if let onDesign { Button(action: onDesign) { Label("Design a template", systemSized: .palette) } }
                Button(action: onAddClient) { Label("Add client", systemSized: .personAdd) }
                Button(action: onTemplates) { Label("Browse templates", systemSized: .grid) }
            } label: {
                VayadIcon(.add)
                    .foregroundStyle(Look.ink)
                    .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .menuStyle(.button).buttonStyle(.plain)
            .accessibilityLabel("Create")
        }
    }
}
