import SwiftUI

/// The currency new drafts start in, and how amounts and dates look with it.
struct RegionSettings: View {
    @AppStorage(DraftDefaults.currencyKey) private var homeCurrency = "PHP"

    var body: some View {
        SettingsForm {
            SettingsGroup("How it looks") {
                FactRow("Amount", verbatim: Money.format(string: "1234567.89", currency: homeCurrency))
                FactRow("Date", verbatim: Date.now.formatted(date: .long, time: .omitted))
            }
            SettingsGroup("Home currency", note: "New drafts start in this currency. Older ones keep theirs.") {
                DraftCurrencyPicker(selection: $homeCurrency)
            }
            SettingsGroup(note: "Dates follow the language and region of your device. Vayad’s menus are in English.") {}
        }
        .innerPage("Language & region", backTo: String(localized: "Settings"))
    }
}
