import SwiftUI

/// What the widgets show, and what Siri understands.
struct WidgetSettingsView: View {
    @Bindable var owed: OwedStore
    let premium: Bool

    var body: some View {
        SettingsForm {
            Section {
                OwedCard(snapshot: preview, size: .medium)
                    .frame(maxWidth: 340).frame(minHeight: 128).fixedSize(horizontal: false, vertical: true).padding(16)
                    .background(Look.surface, in: Look.card)
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear).listRowInsets(EdgeInsets())
                    .accessibilityElement(children: .combine).accessibilityLabel("Widget preview with example figures")
            } footer: {
                Text("Example figures. Touch and hold your Home Screen to add a Vayad widget.").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
            SettingsGroup("Widgets") {
                VayadRow("New invoice", detail: "Opens a new invoice. Works on every plan.", icon: .invoice)
                VayadRow("Owed to you", detail: premium ? "Updates when you open Vayad" : "Part of Premium", icon: .wallet)
            }
            SettingsGroup(note: premium
                ? "Anyone who sees your Home Screen can read them, and Siri can say them when your phone is unlocked. The Lock Screen widget only shows how many."
                : "The owed figures are part of Premium.") {
                Toggle(isOn: $owed.showsAmounts) { Text("Show amounts").vayadFont(.body, .medium) }.tint(.green).disabled(!premium)
            }
            SettingsGroup("Ask Siri", note: "Siri asks you to unlock your device before it shows what is yours.") {
                VayadRow("“New invoice in Vayad”", icon: .invoice)
                VayadRow("“Who owes me in Vayad?”", icon: .wallet)
                VayadRow("“Open a client in Vayad”", icon: .clients)
            }
        }
        .innerPage("Widgets & Siri", backTo: String(localized: "Settings"))
    }

    private var preview: OwedSnapshot {
        var example = OwedSnapshot.example
        if owed.showsAmounts {
            example.amounts = [.init(currency: "PHP", due: Money.format(string: "18500.00", currency: "PHP"),
                                     overdue: Money.format(string: "4500.00", currency: "PHP"))]
        }
        return example
    }
}
