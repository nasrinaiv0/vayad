import SwiftUI

/// Previewing a billing interval must never change access.
struct PlanView: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var annual = true

    var body: some View {
        List {
            Section {
                VStack(spacing:12) {
                    FoxChase().frame(maxWidth:320).frame(height:120).id(annual)
                    Text("Vayad Premium").font(.title.bold())
                    Picker("Billing period", selection:$annual) {
                        Text("Annual").tag(true)
                        Text("Monthly").tag(false)
                    }.pickerStyle(.segmented)
                    Text(account.premium ? "Premium is active." : "Your account is on Free.").font(.callout.weight(.semibold))
                    Text("Plan preview only. No payment is taken.").font(.caption).foregroundStyle(.secondary)
                }
                .frame(maxWidth:.infinity)
                .listRowBackground(Color.yellow.opacity(0.12))
                .animation(reduced ? nil : .easeInOut(duration:0.35), value:annual)
            }
            Section("Compare plans") {
                Grid(alignment:.leading, horizontalSpacing:12, verticalSpacing:14) {
                    GridRow {
                        Text("Features")
                        Text("Free")
                        Text(annual ? "Annual" : "Monthly")
                    }.font(.subheadline.bold())
                    row("Accounts", "1", "Up to 3")
                    row("PDF", "Download", "Download & share")
                    row("Designs", "Standard", "All designs")
                    row("Storage", "Device", "Device & cloud")
                    ForEach(["Automation","AI","Business profile","Archive","Support"], id:\.self) { feature in
                        row(feature, "—", "Included")
                    }
                }.font(.callout)
            }
            Link("Open the Vayad workspace", destination:URL(string:"https://vayad.nasrinai.com/#premium")!)
        }
        .navigationTitle("Plans")
    }

    private func row(_ label:String, _ free:String, _ paid:String) -> some View {
        GridRow {
            Text(label)
            Text(free).foregroundStyle(.secondary).accessibilityLabel(free == "—" ? "Not included" : free)
            Text(paid).fontWeight(.semibold)
        }.accessibilityElement(children:.combine)
    }
}
