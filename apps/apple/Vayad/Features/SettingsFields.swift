import SwiftUI

/// A text field with its name above it, so the name stays while a person types.
struct SettingsField: View {
    enum Kind { case words, email, phone, website, digits }

    private let name: LocalizedStringKey
    private let prompt: LocalizedStringKey?
    private let kind: Kind
    private let lines: ClosedRange<Int>
    @Binding private var text: String
    @FocusState private var isTyping: Bool

    init(_ name: LocalizedStringKey, text: Binding<String>, prompt: LocalizedStringKey? = nil, kind: Kind = .words, lines: ClosedRange<Int> = 1...1) {
        self.name = name
        self.prompt = prompt
        self.kind = kind
        self.lines = lines
        _text = text
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(name).vayadFont(.footnote).foregroundStyle(Look.muted).accessibilityHidden(true)
            field
                .focused($isTyping).textFieldStyle(.plain).vayadFont(.body).foregroundStyle(Look.ink)
                .frame(minHeight: 36).modifier(TypingKind(kind: kind))
        }
        .contentShape(Rectangle())
        .onTapGesture { isTyping = true }
    }

    @ViewBuilder private var field: some View {
        let hint = prompt.map { Text($0) }
        if lines.upperBound > 1 {
            TextField(name, text: $text, prompt: hint, axis: .vertical).lineLimit(lines)
        } else {
            TextField(name, text: $text, prompt: hint)
        }
    }
}

/// The keyboard that fits what is typed.
private struct TypingKind: ViewModifier {
    let kind: SettingsField.Kind

    func body(content: Content) -> some View {
        #if os(iOS)
        switch kind {
        case .words: content
        case .email: content.keyboardType(.emailAddress).textContentType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
        case .phone: content.keyboardType(.phonePad).textContentType(.telephoneNumber)
        case .website: content.keyboardType(.URL).textContentType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
        case .digits: content.keyboardType(.numbersAndPunctuation).autocorrectionDisabled()
        }
        #else
        content
        #endif
    }
}

/// The one button of a page with fields, above the keyboard. It stays while something waits to be saved.
struct SaveBar: View {
    let title: LocalizedStringKey
    let isSaving: Bool
    var isReady = true
    let answer: SettingsAnswer?
    let action: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let answer { SettingsAnswerLine(answer: answer) }
            if isReady || isSaving {
                Button(action: action) { Text(isSaving ? "Saving…" : title).frame(maxWidth: .infinity) }
                    .buttonStyle(.vayadPrimary).disabled(isSaving)
            }
        }
        .frame(maxWidth: 640, alignment: .leading)
        .padding(.horizontal, 16).padding(.vertical, 10)
        .frame(maxWidth: .infinity)
        .background(Look.canvas)
    }
}

/// Asks before a page with unsaved words closes.
struct UnsavedQuestion: ViewModifier {
    @Binding var isPresented: Bool
    let save: () -> Void
    let leave: () -> Void

    func body(content: Content) -> some View {
        content.confirmationDialog("Save your changes?", isPresented: $isPresented, titleVisibility: .visible) {
            Button("Save", action: save)
            Button("Don’t save", role: .destructive, action: leave)
            Button("Keep editing", role: .cancel) {}
        }
    }
}
