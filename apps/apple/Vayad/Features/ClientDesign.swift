import SwiftUI

/// The design this client's invoices start with. Without one they follow the business design.
struct ClientDesignRow: View {
    let design: ClientDesign?
    let choose: () -> Void

    var body: some View {
        Button(action: choose) {
            HStack(spacing: 14) {
                DesignPaper(design: design?.design, content: .sample(seller: ""), corner: 4).frame(width: 46)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Invoice design").vayadFont(.footnote).foregroundStyle(Look.muted)
                    if let design { DesignName(design: design).vayadFont(.body, .semibold) } else { Text("Your business design").vayadFont(.body, .semibold) }
                    Text(design == nil ? "Follows your business design" : "Default for this client").vayadFont(.footnote).foregroundStyle(Look.muted)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                VayadIcon(.forward, size: 18).foregroundStyle(Look.muted)
            }
            .contentShape(Rectangle())
            .accessibilityElement(children: .combine)
        }
        .buttonStyle(.plain).card(padding: 12)
    }
}

/// Every design this client's invoices can start with. One tap chooses it.
struct ClientDesignSheet: View {
    let client: ClientCard
    let current: ClientDesign?
    let done: (LocalizedStringResource) -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var choices = [ClientDesign]()
    @State private var saving: ClientDesign?
    @State private var failed = false

    var body: some View {
        NavigationStack {
            SheetForm {
                Text("New invoices for \(client.name) start with this design.").vayadFont(.subheadline).foregroundStyle(Look.muted)
                if failed { Text("Could not change the design. Try again.").vayadFont(.subheadline).foregroundStyle(Look.late) }
                if choices.isEmpty { LoadingRows(label: "Loading designs…") } else {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 132), spacing: 14, alignment: .top)], spacing: 16) {
                        ForEach(choices, id: \.self) { tile($0) }
                    }
                }
            }
            .navigationTitle("Invoice design")
            .sheetClose { dismiss() }
        }
        .interactiveDismissDisabled(saving != nil)
        .presentationDragIndicator(.visible)
        .task { await load() }
    }

    private func tile(_ choice: ClientDesign) -> some View {
        Button { Task { await choose(choice) } } label: {
            VStack(spacing: 8) {
                DesignPaper(design: choice.design, content: .sample(seller: ""), background: choice.background ?? "")
                    .overlay {
                        if choice == current { RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(Look.link, lineWidth: 2.5).padding(-4) }
                    }
                DesignName(design: choice).vayadFont(.subheadline, .medium)
                if choice == current { Label("Default", icon: .check, size: 15).vayadFont(.footnote, .semibold).foregroundStyle(Look.link) }
                else if choice == saving { Text("Saving…").vayadFont(.footnote).foregroundStyle(Look.muted) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain).disabled(saving != nil)
        .accessibilityAddTraits(choice == current ? .isSelected : [])
    }

    /// The current and the business design come first, even when they were made with AI and are in no collection.
    private func load() async {
        guard let grant = account.grant else { return }
        let business = try? await account.service.businessProfile(grant)
        guard !Task.isCancelled else { return }
        let usual = ClientDesign(design: business?.design, background: business.flatMap { $0.background.isEmpty ? nil : $0.background })
        let collection = ((try? PremiumCollection.bundled()) ?? []).map { ClientDesign(design: $0) }
        var seen = Set<ClientDesign>()
        choices = ([current, usual, ClientDesign()].compactMap { $0 } + collection).filter { seen.insert($0).inserted }
    }

    private func choose(_ choice: ClientDesign) async {
        guard saving == nil, let grant = account.grant else { return }
        saving = choice
        failed = false
        defer { saving = nil }
        do {
            try await account.service.changeDesign(choice, of: client.id, grant: grant)
            dismiss()
            done("\(client.name) now uses \(choice.design?.name ?? String(localized: "Standard"))")
        } catch { failed = true }
    }
}

private struct DesignName: View {
    let design: ClientDesign

    var body: some View {
        if let name = design.design?.name { Text(verbatim: name) } else { Text("Standard") }
    }
}
