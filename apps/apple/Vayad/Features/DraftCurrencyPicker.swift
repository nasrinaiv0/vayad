import SwiftUI

/// The editor, first-run setup and Settings share the same offline catalog.
/// Choosing a different unit never converts an existing balance.
struct DraftCurrencyPicker: View {
    @Binding var selection: String
    @State private var choosing = false
    @State private var search = ""

    private var options: [LocalCurrency] {
        let term = search.trimmingCharacters(in:.whitespacesAndNewlines)
        return LocalCurrency.available.filter {
            term.isEmpty || $0.code.localizedCaseInsensitiveContains(term) || $0.name.localizedCaseInsensitiveContains(term)
        }
    }

    var body: some View {
        Button {
            search = ""
            choosing = true
        } label: {
            LabeledContent("Currency") {
                HStack(spacing:6) {
                    Text(selection).monospaced()
                    Image(systemName:"magnifyingglass").imageScale(.small).accessibilityHidden(true)
                }
            }
            .frame(minHeight:44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Currency")
        .accessibilityValue(selection)
        .sheet(isPresented:$choosing) {
            NavigationStack {
                List(options) { currency in
                    Button {
                        selection = currency.code
                        choosing = false
                    } label: {
                        HStack(spacing:12) {
                            Text(currency.code).font(.body.monospaced().weight(.medium))
                            Text(currency.name).multilineTextAlignment(.leading)
                            Spacer(minLength:0)
                            if selection == currency.code {
                                Image(systemName:"checkmark").accessibilityHidden(true)
                            }
                        }
                        .frame(minHeight:44)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(selection == currency.code ? .isSelected : [])
                }
                .navigationTitle("Currency")
                .searchable(text:$search, prompt:"Name or code")
                .overlay {
                    if options.isEmpty { ContentUnavailableView.search(text:search) }
                }
                .toolbar {
                    ToolbarItem(placement:.cancellationAction) { Button("Cancel") { choosing = false } }
                }
            }
            .modifier(AppLockPrivacyCover())
            #if os(macOS)
            .frame(minWidth:390, minHeight:480)
            #endif
        }
    }
}
