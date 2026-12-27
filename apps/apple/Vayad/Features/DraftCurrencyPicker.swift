import SwiftUI

/// The editor, first-run setup and Settings share the same offline catalog.
/// Choosing a different unit never converts an existing balance.
struct DraftCurrencyPicker: View {
    @Binding var selection: String
    @State private var choosing = false

    var body: some View {
        Button { choosing = true } label: {
            LabeledContent("Currency") {
                HStack(spacing: 6) {
                    Text(verbatim: selection)
                    VayadIcon(.forward, size: 18)
                }
            }
            .frame(minHeight: Look.control)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Currency")
        .accessibilityValue(selection)
        .sheet(isPresented: $choosing) {
            NavigationStack { CurrencyList(selection: $selection) }
                .modifier(AppLockPrivacyCover())
                .presentationDetents([.large])
                #if os(macOS)
                .frame(minWidth: 390, minHeight: 480)
                #endif
        }
    }
}

private struct CurrencyList: View {
    @Binding var selection: String
    @Environment(\.dismiss) private var dismiss
    @State private var search = ""

    private var options: [LocalCurrency] {
        let term = search.trimmed
        return LocalCurrency.available.filter {
            term.isEmpty || $0.code.localizedCaseInsensitiveContains(term) || $0.name.localizedCaseInsensitiveContains(term)
        }
    }

    var body: some View {
        List {
            Section {
                SearchBox("Search currencies", words: $search)
                if options.isEmpty { EmptyState("No matching currencies", button: "Clear search") { search = "" } }
                ForEach(options) { currency in
                    Button { selection = currency.code; dismiss() } label: {
                        VayadRow(verbatim: currency.name, detail: currency.code) {
                            if selection == currency.code { VayadIcon(.check, size: 20).foregroundStyle(Look.link) }
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(selection == currency.code ? .isSelected : [])
                }
            }
            .listRowBackground(Look.surface)
        }
        .scrollContentBackground(.hidden)
        .readingWidth()
        .background(Look.canvas)
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle("Currency")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .sheetClose { dismiss() }
    }
}
