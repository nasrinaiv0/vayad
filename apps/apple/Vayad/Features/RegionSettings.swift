import SwiftUI

/// The country, the currency, and how dates and amounts look.
struct RegionSettings: View {
    @AppStorage(LocalCountry.key) private var country = LocalCountry.first
    @AppStorage(DraftDefaults.currencyKey) private var homeCurrency = "PHP"

    var body: some View {
        SettingsForm {
            SettingsGroup("Country or territory", note: "Used when Aries writes terms for you. It doesn’t register your invoices or collect payments.") {
                NavigationLink { CountryPage(country: $country) } label: {
                    VayadRow(verbatim: LocalCountry.name(of: country), icon: .globe)
                }
            }
            SettingsGroup("Home currency", note: "New invoices start in this currency. Older ones keep theirs.") {
                DraftCurrencyPicker(selection: $homeCurrency)
            }
            SettingsGroup("How it looks", note: "Dates follow the language and region of your device. Vayad’s menus are in English.") {
                FactRow("Amount", verbatim: Money.format(string: "1234567.89", currency: homeCurrency))
                FactRow("Date", verbatim: Date.now.formatted(date: .long, time: .omitted))
            }
        }
        .innerPage("Language & region", backTo: String(localized: "Settings"))
    }
}

/// Every country of the catalog, with search. Choosing one goes back.
struct CountryPage: View {
    @Binding var country: String
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    var body: some View {
        let found = LocalCountry.matching(query)
        List {
            if found.isEmpty {
                EmptyState("No country matches “\(query)”", text: "Try the start of its name, or its two-letter code.", button: "Clear search") { query = "" }
                    .listRowBackground(Color.clear)
            }
            ForEach(found) { one in
                CheckRow(title: one.name, isOn: one.code == country) {
                    country = one.code
                    dismiss()
                }
                .listRowBackground(Look.surface)
            }
        }
        .scrollContentBackground(.hidden).background(Look.canvas)
        #if os(iOS)
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search country or code")
        #else
        .searchable(text: $query, prompt: "Search country or code")
        #endif
        .innerPage("Country or territory", backTo: String(localized: "Language & region"))
    }
}
