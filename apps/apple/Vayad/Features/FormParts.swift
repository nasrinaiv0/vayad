import SwiftUI

/// A text field with its name above it, so the name stays while someone types.
struct FieldRow: View {
    enum Kind { case words, name, email, phone, web, code }

    private let title: Text
    @Binding private var text: String
    private let prompt: Text
    private let lines: ClosedRange<Int>?
    private let kind: Kind
    private let focus: FocusState<Bool>.Binding?

    /// `lines` lets a long text grow inside the field.
    init(_ title: LocalizedStringKey, text: Binding<String>, prompt: LocalizedStringKey = "", lines: ClosedRange<Int>? = nil, kind: Kind = .words,
         focus: FocusState<Bool>.Binding? = nil) {
        self.init(Text(title), text: text, prompt: Text(prompt), lines: lines, kind: kind, focus: focus)
    }

    /// For a hint that depends on what is chosen.
    init(_ title: LocalizedStringKey, text: Binding<String>, hint: String, lines: ClosedRange<Int>? = nil) {
        self.init(Text(title), text: text, prompt: Text(verbatim: hint), lines: lines)
    }

    init(_ title: Text, text: Binding<String>, prompt: Text = Text(verbatim: ""), lines: ClosedRange<Int>? = nil, kind: Kind = .words,
         focus: FocusState<Bool>.Binding? = nil) {
        self.title = title
        _text = text
        self.prompt = prompt
        self.lines = lines
        self.kind = kind
        self.focus = focus
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            title.vayadFont(.footnote).foregroundStyle(Look.muted).accessibilityHidden(true)
            Group { if let focus { field.focused(focus) } else { field } }
                .textFieldStyle(.plain).vayadFont(.body).typing(kind).accessibilityLabel(title)
        }
        .frame(minHeight: Look.control)
        .padding(.vertical, 3)
    }

    @ViewBuilder private var field: some View {
        if let lines {
            TextField(text: $text, prompt: prompt, axis: .vertical) { title }.lineLimit(lines)
        } else {
            TextField(text: $text, prompt: prompt) { title }
        }
    }
}

/// A number with its name above it.
struct NumberRow: View {
    let title: LocalizedStringKey
    @Binding var value: String

    init(_ title: LocalizedStringKey, value: Binding<String>) {
        self.title = title
        _value = value
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).vayadFont(.footnote).foregroundStyle(Look.muted).accessibilityHidden(true)
            DecimalField(title, value: $value).textFieldStyle(.plain).vayadFont(.body).monospacedDigit().accessibilityLabel(title)
        }
        .frame(minHeight: Look.control)
        .padding(.vertical, 3)
    }
}

/// One of a few choices side by side. The chosen one is filled.
struct ChipStyle: ButtonStyle {
    let isChosen: Bool
    var font = Font.vayad(.callout, .medium)

    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(font).multilineTextAlignment(.center)
            .padding(.horizontal, 12).padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: Look.control)
            .foregroundStyle(isChosen ? Look.onAccent : Look.ink)
            .background(isChosen ? Look.accent : Look.raised, in: RoundedRectangle(cornerRadius: Look.control / 2, style: .continuous))
            .opacity(configuration.isPressed ? 0.7 : 1)
            .contentShape(Rectangle())
            .accessibilityAddTraits(isChosen ? .isSelected : [])
    }
}

extension View {
    /// The right keyboard for a field. The Mac has only one.
    @ViewBuilder fileprivate func typing(_ kind: FieldRow.Kind) -> some View {
        #if os(iOS)
        switch kind {
        case .words: self
        case .name: textContentType(.organizationName).textInputAutocapitalization(.words)
        case .email: keyboardType(.emailAddress).textContentType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
        case .phone: keyboardType(.phonePad).textContentType(.telephoneNumber)
        case .web: keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
        case .code: autocorrectionDisabled()
        }
        #else
        self
        #endif
    }

    /// One page of the editor: a form on Vayad's canvas with a visible way back.
    func editorPage(_ title: LocalizedStringKey) -> some View {
        formStyle(.grouped)
            .scrollContentBackground(.hidden)
            .background(Look.canvas)
            .scrollDismissesKeyboard(.interactively)
            .innerPage(title)
    }

    /// Entering a number selects it, so typing replaces the 0. A number pad has no Return key, so it gets "Done".
    func selectsNumbers() -> some View {
        #if os(iOS)
        onReceive(NotificationCenter.default.publisher(for: UITextField.textDidBeginEditingNotification)) { note in
            guard let field = note.object as? UITextField, field.keyboardType == .decimalPad else { return }
            DispatchQueue.main.async { field.selectAll(nil) }
        }
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") {
                    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes { scene.windows.forEach { $0.endEditing(true) } }
                }
            }
        }
        #else
        self
        #endif
    }
}

/// The contact details printed under a name, for the sender and for the client.
struct PartyFields: View {
    @Binding var party: DraftContent.Party

    var body: some View {
        FieldRow("Address", text: $party.address, lines: 2...5)
        FieldRow("Email", text: $party.email, kind: .email)
        FieldRow("Phone", text: $party.phone, kind: .phone)
        FieldRow("Tax ID", text: $party.tax_id, kind: .code)
        FieldRow("Website", text: $party.website, kind: .web)
    }
}

/// A search field for the top of a list.
struct SearchBox: View {
    let prompt: LocalizedStringKey
    @Binding var words: String

    init(_ prompt: LocalizedStringKey, words: Binding<String>) {
        self.prompt = prompt
        _words = words
    }

    var body: some View {
        HStack(spacing: 8) {
            VayadIcon(.search, size: 19).foregroundStyle(Look.muted)
            TextField(prompt, text: $words).textFieldStyle(.plain).autocorrectionDisabled().submitLabel(.search)
            if !words.isEmpty {
                Button { words = "" } label: { VayadIcon(.close, size: 16).foregroundStyle(Look.muted).frame(width: 32, height: Look.control) }
                    .buttonStyle(.plain).accessibilityLabel("Clear search")
            }
        }
        .padding(.leading, 12).frame(minHeight: Look.control)
        .background(Look.raised, in: RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous))
    }
}

/// A short word at the bottom about something that just happened, with a way to take it back. It leaves by itself.
struct NoteBar: View {
    let text: String
    let icon: VayadIcon.Name
    var undo: (() -> Void)?
    let done: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        HStack(spacing: Look.gap) {
            VayadIcon(icon, size: 20)
            // It can hold a long name. VoiceOver hears all of it.
            Text(verbatim: text).vayadFont(.callout, .medium).lineLimit(typeSize.isAccessibilitySize ? 6 : 3).frame(maxWidth: .infinity, alignment: .leading)
            if let undo { Button("Undo", action: undo).vayadFont(.callout, .semibold).frame(minHeight: Look.control) }
        }
        .padding(.horizontal, 18).padding(.vertical, undo == nil ? 12 : 4)
        .vayadGlass(in: RoundedRectangle(cornerRadius: 26, style: .continuous))
        .frame(maxWidth: 480)
        // The page behind it needs the room at the largest sizes.
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
        .task {
            AccessibilityNotification.Announcement(undo == nil ? text : text + " " + String(localized: "Undo is at the bottom of the page.")).post()
            do { try await Task.sleep(for: .seconds(undo == nil ? 5 : 8)) } catch { return }
            done()
        }
    }
}
