import SwiftUI

struct WidgetSettingsView: View {
    @Bindable var owed: OwedStore
    let premium: Bool

    var body: some View {
        Form {
            Section {
                OwedCard(snapshot: preview, size: .medium)
                    .frame(maxWidth: 340).frame(height: 128).padding(16)
                    .background(.background, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear).listRowInsets(EdgeInsets())
                    .accessibilityElement(children: .combine).accessibilityLabel("Widget preview with example figures")
            } footer: { Text("Example figures. Touch and hold your Home Screen to add a Vayad widget.") }
            Section {
                Toggle("Show amounts", isOn: $owed.showsAmounts).disabled(!premium)
            } footer: {
                Text(premium ? "Anyone who sees your Home Screen can read them, and Siri can say them when your phone is unlocked. The Lock Screen widget only shows how many. Figures update when you open Vayad."
                        : "The owed figures are part of Premium. The New invoice widget works on every plan.")
            }
            Section("Ask Siri") {
                ForEach(["New invoice in Vayad", "Who owes me in Vayad?", "Open a client in Vayad"], id: \.self) { Text("“\($0)”") }
            }
        }
        .formStyle(.grouped)
        .navigationTitle("Widgets & Siri")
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
