import SwiftUI

/// How a new invoice starts.
struct InvoiceDefaultsSettings: View {
    @AppStorage(DraftDefaults.currencyKey) private var homeCurrency = "PHP"
    @AppStorage(DraftDefaults.termsKey) private var paymentTermsDays = 30
    @Environment(NativeAccount.self) private var account

    var body: some View {
        SettingsForm {
            SettingsGroup("Payment terms", note: "Sets the due date of new drafts.") {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Payment is due after").vayadFont(.subheadline, .medium).accessibilityHidden(true)
                    PaymentDaysPicker(days: $paymentTermsDays)
                }
                .padding(.vertical, 4)
            }
            SettingsGroup {
                NavigationLink { SettingsDestination(page: .region) } label: {
                    VayadRow("Home currency", detail: "New drafts start in \(homeCurrency)", icon: .globe)
                }
                if account.grant != nil {
                    NavigationLink { SettingsDestination(page: .business) } label: {
                        VayadRow("Sender and logo", detail: "In your business details", icon: .building)
                    }
                }
            }
            SettingsGroup("Numbers and tax", note: "Check your local tax rules. Vayad doesn’t file or verify taxes, and it can’t issue tax invoices.") {
                FactRow("Draft number", "You choose it. Vayad issues no official numbers.")
                FactRow("Discount", "Per item, as an amount or a percentage")
                FactRow("Tax", "Per item, included or added")
                FactRow("Rounding", "Half up on each line")
            }
        }
        .innerPage("Invoice defaults", backTo: String(localized: "Settings"))
    }
}

/// 7, 14, 30 or 60 days: segments, and a list when the text is too large for them.
struct PaymentDaysPicker: View {
    @Binding var days: Int
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        if textSize.isAccessibilitySize { picker.pickerStyle(.menu) } else { picker.pickerStyle(.segmented) }
    }

    private var picker: some View {
        Picker("Payment is due after", selection: $days) {
            ForEach(DraftDefaults.terms, id: \.self) { Text("\($0) days").tag($0) }
        }
        .labelsHidden()
    }
}
