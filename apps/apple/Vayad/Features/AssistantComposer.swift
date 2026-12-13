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

/// Native composer pinned above the tab bar. It grows as you type (vertical TextField) and
/// reveals a toolbar row when focused. The assistant is offline and rule-based: it only
/// proposes drafts for review; nothing is issued or sent automatically.
struct AssistantComposer: View {
    var onNewInvoice: () -> Void
    var onTemplates: () -> Void
    @State private var text = ""
    @State private var reply: String?
    @FocusState private var focused: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var expanded: Bool { focused || !text.isEmpty }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            TextField("Ask AI or create an invoice…", text: $text, axis: .vertical)
                .lineLimit(expanded ? 1...5 : 1...1)
                .focused($focused)
                .submitLabel(.send)
                .onSubmit(send)
                .accessibilityLabel("Ask AI or create an invoice")
            if expanded {
                HStack(spacing: 14) {
                    createMenu
                    Label { Text("Assistant ").foregroundStyle(.secondary) + Text("Offline").bold() } icon: {
                        Image("AriesBot").renderingMode(.template).resizable().frame(width: 20, height: 20).foregroundStyle(.tint)
                    }
                    .font(.subheadline)
                    Spacer()
                    sendButton
                }
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .padding(.horizontal, 16).padding(.vertical, expanded ? 14 : 12)
        .modifier(ComposerSurface(expanded: expanded))
        .padding(.horizontal, 12).padding(.bottom, 6)
        .animation(reduceMotion ? nil : .spring(response: 0.32, dampingFraction: 0.82), value: expanded)
        .alert("Assistant", isPresented: Binding(get: { reply != nil }, set: { if !$0 { reply = nil } })) {
            Button("New invoice") { onNewInvoice() }
            Button("OK", role: .cancel) {}
        } message: { Text(reply ?? "") }
    }

    private var createMenu: some View {
        Menu {
            Button("New invoice", systemImage: "doc.badge.plus", action: onNewInvoice)
            Button("Browse templates", systemImage: "square.stack", action: onTemplates)
        } label: { Image(systemName: "plus").font(.title3) }
        .accessibilityLabel("Create")
    }

    private var sendButton: some View {
        Button(action: send) {
            Image(systemName: "arrow.up").font(.headline)
                .frame(width: 34, height: 34)
                .background(text.trimmingCharacters(in: .whitespaces).isEmpty ? AnyShapeStyle(.fill.tertiary) : AnyShapeStyle(.tint), in: Circle())
                .foregroundStyle(text.trimmingCharacters(in: .whitespaces).isEmpty ? Color.secondary : Color.black)
        }
        .buttonStyle(.plain)
        .disabled(text.trimmingCharacters(in: .whitespaces).isEmpty)
        .accessibilityLabel("Send")
        .sensoryFeedback(.impact(weight: .light), trigger: reply)
    }

    private func send() {
        let prompt = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prompt.isEmpty else { return }
        text = ""
        focused = false
        reply = prompt.localizedCaseInsensitiveContains("invoice")
            ? "I can start a draft for you to review. Totals are calculated by the Vayad service."
            : "I can't answer that offline yet. Try \u{201C}Create a consulting invoice for Horizon Studio\u{201D}."
    }
}
