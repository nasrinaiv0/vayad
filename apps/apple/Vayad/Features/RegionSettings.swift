import SwiftUI

/// The country, the currency, and how dates and amounts look.
struct RegionSettings: View {
    @AppStorage(LocalCountry.key) private var country = LocalCountry.first
    @AppStorage(DraftDefaults.currencyKey) private var homeCurrency = "PHP"
    /// What people pay with in the country that was just chosen. Nothing changes until the person says so.
    @State private var suggested: LocalCurrency?
    @State private var answer: SettingsAnswer?

    var body: some View {
        SettingsForm {
            SettingsGroup("Country or territory", note: "Used when Aries writes terms for you. It doesn’t register your invoices or collect payments.") {
                NavigationLink { CountryPage(country: $country) } label: {
                    VayadRow(verbatim: LocalCountry.name(of: country), icon: .globe)
                }
                if let answer { SettingsAnswerLine(answer: answer) }
            }
            if let suggested, suggested.code != homeCurrency {
                SettingsGroup("Suggested for this country") {
                    FactRow("Home currency", verbatim: "\(suggested.code) · \(suggested.name)")
                    Button("Use this") { use(suggested) }.buttonStyle(.vayadPrimary)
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
        .onChange(of: country) { (suggested, answer) = (LocalCurrency.used(in: country), nil) }
    }

    private func use(_ currency: LocalCurrency) {
        homeCurrency = currency.code
        suggested = nil
        answer = SettingsAnswer(words: String(localized: "Saved. New invoices start in \(currency.code)."))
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
        .searchPage($query, "Search countries")
        .innerPage("Country or territory", backTo: String(localized: "Language & region"))
    }
}
