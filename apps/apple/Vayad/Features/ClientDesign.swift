import SwiftUI

/// The design this client's invoices start with. Without one they follow the business design.
struct ClientDesignRow: View {
    let design: ClientDesign?
    let choose: () -> Void

    var body: some View {
        Button(action: choose) {
            HStack(spacing: 14) {
                DesignPaper(design: design?.design).frame(width: 46)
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
                DesignPaper(design: choice.design)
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

/// A small page with a design's own colours and blocks. It shows no one's details.
struct DesignPaper: View {
    let design: TemplateSpec?

    var body: some View {
        Canvas { context, size in
            let unit = size.width / 100
            func block(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ colour: Color) {
                context.fill(Path(CGRect(x: x * unit, y: y * unit, width: w * unit, height: h * unit)), with: .color(colour))
            }
            let ink = paint(design?.palette.ink, 0x222222), line = ink.opacity(0.22)
            let primary = paint(design?.palette.primary, 0x222222), metal = paint(design?.palette.metal, 0x8A8A8A)
            block(0, 0, 100, 141, paint(design?.palette.paper, 0xFFFFFF))
            context.fill(head(unit), with: .color(primary))
            block(10, 12, 34, 5, design?.header == .full || design?.header == .arched ? metal : primary)
            for row in 0..<3 { block(10, 44 + CGFloat(row) * 6, 30 - CGFloat(row) * 6, 2.5, line) }
            block(10, 70, 80, 7, design?.table == .solid || design == nil ? primary : metal.opacity(0.6))
            for row in 0..<3 {
                block(10, 82 + CGFloat(row) * 7, 44, 2.5, line)
                block(74, 82 + CGFloat(row) * 7, 16, 2.5, line)
            }
            block(54, 106, 36, 9, primary)
            if let footer = design?.footer { block(0, footer == .line ? 134 : 130, 100, footer == .line ? 1.5 : 11, footer == .line ? metal : primary) }
        }
        .aspectRatio(100 / 141, contentMode: .fit)
        .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 6, style: .continuous).strokeBorder(Look.hairlineStrong, lineWidth: 0.5) }
        .accessibilityHidden(true)
    }

    /// The shape at the top of the page.
    private func head(_ unit: CGFloat) -> Path {
        Path { path in
            guard let header = design?.header, header != .none else { return }
            path.move(to: .zero)
            path.addLine(to: CGPoint(x: 100 * unit, y: 0))
            switch header {
            case .angled:
                path.addLine(to: CGPoint(x: 100 * unit, y: 26 * unit))
                path.addLine(to: CGPoint(x: 58 * unit, y: 0))
            case .arched:
                path.addLine(to: CGPoint(x: 100 * unit, y: 22 * unit))
                path.addQuadCurve(to: CGPoint(x: 0, y: 22 * unit), control: CGPoint(x: 50 * unit, y: 40 * unit))
            case .full, .none:
                path.addLine(to: CGPoint(x: 100 * unit, y: 30 * unit))
                path.addLine(to: CGPoint(x: 0, y: 30 * unit))
            }
            path.closeSubpath()
        }
    }

    private func paint(_ hex: String?, _ standard: UInt32) -> Color {
        let value = hex.flatMap { UInt32($0.dropFirst(), radix: 16) } ?? standard
        return Color(red: Double(value >> 16 & 255) / 255, green: Double(value >> 8 & 255) / 255, blue: Double(value & 255) / 255)
    }
}
