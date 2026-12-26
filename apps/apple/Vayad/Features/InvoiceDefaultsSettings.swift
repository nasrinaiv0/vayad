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
            }
            if let draft = account.draft { SenderGroup(draft: draft) }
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

/// The name and the logo at the top of an invoice.
private struct SenderGroup: View {
    @Bindable var draft: DraftStore

    var body: some View {
        SettingsGroup("Sender and logo", note: "Your name is printed at the top of an invoice that has no logo.") {
            LogoPicker(logo: $draft.logo)
            VStack(alignment: .leading, spacing: 6) {
                Text("Your name or your business").vayadFont(.footnote).foregroundStyle(Look.muted).accessibilityHidden(true)
                TextField("Your name or your business", text: $draft.senderName, prompt: Text("Your business"))
                    .textContentType(.organizationName).textFieldStyle(.plain).vayadFont(.body).frame(minHeight: Look.control).submitLabel(.done)
                    .onChange(of: draft.senderName) { if draft.senderName.count > 80 { draft.senderName = String(draft.senderName.prefix(80)) } }
            }
        }
    }
}
