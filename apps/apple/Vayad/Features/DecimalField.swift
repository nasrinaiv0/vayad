import SwiftUI

/// A quantity, price or percentage typed with the device's own digits and decimal separator.
/// The draft keeps the service's plain format, while the field keeps exactly what was typed.
struct DecimalField: View {
    let title: LocalizedStringKey
    @Binding var value: String
    @Environment(\.locale) private var locale
    @State private var typed: String?

    init(_ title: LocalizedStringKey, value: Binding<String>) {
        self.title = title
        _value = value
    }

    var body: some View {
        TextField(title, text:Binding(
            get: { typed ?? Money.shown(value, locale:locale) },
            set: { typed = $0; value = Money.entry($0, locale:locale) }), prompt: Text(verbatim: ""))
            .decimalKeyboard()
            .onChange(of:value) {
                if let typed, Money.entry(typed, locale:locale) != value { self.typed = nil }
            }
    }
}

private extension View {
    /// `keyboardType` exists only on iOS; macOS uses the hardware keyboard.
    @ViewBuilder func decimalKeyboard() -> some View {
        #if os(iOS)
        self.keyboardType(.decimalPad)
        #else
        self
        #endif
    }
}
