import SwiftUI

/// A place for the page that saves up to three ways to be paid. The page itself replaces this file.
struct PaymentMethodsScreen: View {
    var body: some View {
        SettingsForm {
            Section { EmptyState("Payment methods", text: "Add how clients pay you on the invoice itself for now.") }.listRowBackground(Color.clear)
        }
        .innerPage("Payment methods", backTo: String(localized: "Settings"))
    }
}
