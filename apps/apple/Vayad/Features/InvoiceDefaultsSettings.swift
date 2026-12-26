import SwiftUI

/// How a new invoice starts.
struct InvoiceDefaultsSettings: View {
    @AppStorage(DraftDefaults.currencyKey) private var homeCurrency = "PHP"
    @AppStorage(DraftDefaults.termsKey) private var paymentTermsDays = 30
    @Environment(NativeAccount.self) private var account

    var body: some View {
        SettingsForm {
            SettingsGroup("Template") { UsualTemplate(look: account.premium ? account.draft?.profile.profile?.look : nil) }
            if let draft = account.draft { UsualTitle(draft: draft) }
            SettingsGroup("Payment terms", note: "Sets the due date of new invoices.") {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Payment is due after").vayadFont(.subheadline, .medium).accessibilityHidden(true)
                    PaymentDaysPicker(days: $paymentTermsDays)
                }
                .padding(.vertical, 4)
            }
            SettingsGroup {
                NavigationLink { SettingsDestination(page: .region) } label: {
                    VayadRow("Home currency", detail: "New invoices start in \(homeCurrency)", icon: .globe)
                }
                if account.grant != nil {
                    NavigationLink { SettingsDestination(page: .business) } label: {
                        VayadRow("Sender and logo", detail: "In your business details", icon: .building)
                    }
                }
            }
            SettingsGroup("Numbers and tax", note: "Vayad doesn’t register invoices with a tax authority. Check what your country asks an invoice to show.") {
                FactRow("Invoice number", "Vayad counts on from your last one, and you can change it")
                FactRow("Discount", "Per item, as an amount or a percentage")
                FactRow("Tax", "Per item, included or added")
                FactRow("Rounding", "Half up on each line")
            }
        }
        .innerPage("Invoice defaults", backTo: String(localized: "Settings"))
    }
}

/// The design that new invoices start with, and the way to the others.
private struct UsualTemplate: View {
    let look: ClientDesign?

    var body: some View {
        HStack(spacing: 14) {
            DesignPaper(design: look?.design, content: .sample(seller: ""), background: look?.background ?? "", corner: 4)
                .frame(width: 46).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 6) {
                if let name = look?.design?.name { Text(verbatim: name).vayadFont(.body, .semibold) } else { Text("Standard").vayadFont(.body, .semibold) }
                Button("Browse templates") { AppRouter.shared.open(.templates) }.buttonStyle(.vayadQuiet)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, 4)
    }
}

/// The title that new invoices start with. Changing it on an invoice changes it here too.
private struct UsualTitle: View {
    let draft: DraftStore

    var body: some View {
        TitleChoice(title: draft.usualTitle, heading: "Title") { draft.usualTitle = $0 }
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
