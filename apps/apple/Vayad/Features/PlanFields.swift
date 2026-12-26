import SwiftUI

/// A field that opens a menu. A choice that isn't possible now stays in the menu and can't be tapped.
struct ChoiceField<Value: Hashable>: View {
    let name: LocalizedStringKey
    /// The name is written above the field, or only read aloud when the page already says it.
    var showsName = true
    let choices: [Value]
    let current: Value?
    /// What the field says when the current value is none of the choices.
    var words: String?
    let label: (Value) -> String
    var allowed: (Value) -> Bool = { _ in true }
    let choose: (Value) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if showsName { Text(name).vayadFont(.subheadline, .medium).foregroundStyle(Look.inkSoft).accessibilityHidden(true) }
            Menu {
                ForEach(choices, id: \.self) { choice in
                    Toggle(isOn: Binding(get: { choice == current }, set: { _ in choose(choice) })) { Text(verbatim: label(choice)) }
                        .disabled(choice != current && !allowed(choice))
                }
            } label: {
                HStack(spacing: 8) {
                    Text(verbatim: current.map(label) ?? words ?? "").vayadFont(.body).multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    VayadIcon(.chevronDown, size: 18).foregroundStyle(Look.muted)
                }
                .foregroundStyle(Look.ink)
                .padding(.horizontal, 14).padding(.vertical, 8).frame(minHeight: 48)
                .background(Look.raised, in: RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(name).accessibilityValue(Text(verbatim: current.map(label) ?? words ?? ""))
        }
    }
}

/// A whole number. While it is empty or outside its range there is no value, and the field says what fits.
struct CountField: View {
    let name: LocalizedStringKey
    let range: ClosedRange<Int>
    @Binding var value: Int?
    @State private var typed: String

    init(name: LocalizedStringKey, range: ClosedRange<Int>, value: Binding<Int?>) {
        self.name = name
        self.range = range
        _value = value
        _typed = State(initialValue: value.wrappedValue.map { String($0) } ?? "")
    }

    var body: some View {
        NamedField(name: name, problem: value == nil ? Text("Use a number from \(range.lowerBound) to \(range.upperBound).") : nil) {
            TextField(name, text: $typed).wholeNumbers()
                .onChange(of: typed) { value = Int(typed.trimmingCharacters(in: .whitespaces)).flatMap { range.contains($0) ? $0 : nil } }
                // A value that changed from outside replaces what was typed.
                .onChange(of: value) { if let value, Int(typed) != value { typed = String(value) } }
        }
    }
}

private extension View {
    /// `keyboardType` exists only on iOS.
    @ViewBuilder func wholeNumbers() -> some View {
        #if os(iOS)
        keyboardType(.numberPad)
        #else
        self
        #endif
    }
}
