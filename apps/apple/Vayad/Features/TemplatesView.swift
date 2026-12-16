import SwiftUI

/// The native client can browse the public catalog. Applying a design needs a verified session.
struct TemplatesView: View {
    let onOpenDraft: () -> Void
    @Environment(NativeAccount.self) private var account
    @State private var state: LoadState<TemplateCatalog> = .loading
    @State private var query = ""
    @State private var tier = "all"
    private let api = APIClient.live
    @Environment(\.dynamicTypeSize) private var typeSize
    private var columns: [GridItem] {
        [GridItem(typeSize.isAccessibilitySize ? .flexible() : .adaptive(minimum: 150), spacing: 12)]
    }

    var body: some View {
        ScrollView {
            StateView(state: state, loadingLabel: "Loading templates…", retry: load) { catalog in
                VStack(alignment: .leading, spacing: 14) {
                    Text("Explore invoice designs and open your standard draft.")
                        .font(.callout).foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                    let filter = Picker("Template type", selection: $tier) {
                        Text("All").tag("all"); Text("Free").tag("free"); Text("Premium").tag("premium")
                    }
                    if typeSize.isAccessibilitySize {
                        filter.pickerStyle(.menu)
                    } else {
                        filter.pickerStyle(.segmented)
                    }
                    if !account.premium {
                        NavigationLink("Compare plans") { PlanView() }
                    }
                    let matches = visible(catalog.templates)
                    if matches.isEmpty {
                        ContentUnavailableView {
                            Label("No matching templates", systemImage: "doc.text.magnifyingglass")
                        } description: {
                            Text("Try a different name or template ID.")
                        } actions: {
                            if !query.isEmpty || tier != "all" {
                                Button("Clear filters") { query = ""; tier = "all" }
                                    .buttonStyle(VayadActionStyle())
                            }
                        }
                    } else {
                        LazyVGrid(columns: columns, spacing: 12) {
                            ForEach(matches) { template in
                                NavigationLink(value: template) { tile(template) }
                                    .buttonStyle(.plain)
                                    .accessibilityHint("Opens template details")
                            }
                        }
                    }
                }
                .padding(.horizontal)
            }
        }
        .navigationTitle("Templates")
        .navigationDestination(for: TemplateSelection.self) { template in
            details(template)
        }
        .searchable(text: $query, prompt: "Templates or template ID")
        .task { if case .loading = state { await load() } }
        .refreshable { await load() }
    }

    private func visible(_ all: [TemplateSelection]) -> [TemplateSelection] {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return all.filter { (tier == "all" || $0.tier == tier) && (term.isEmpty || ($0.name + " " + $0.id).localizedCaseInsensitiveContains(term)) }
    }

    private func artwork(_ template: TemplateSelection) -> some View {
        let premium = template.tier != "free"
        let locked = premium && !account.premium
        return TemplateArtwork(design:template.design)
            .saturation(locked ? 0 : 1)
            .brightness(locked ? -0.16 : 0)
            .overlay(alignment:.topTrailing) {
                if premium {
                    Image(systemName:"crown.fill")
                        .font(.system(size:16, weight:.semibold))
                        .foregroundStyle(.yellow)
                        .shadow(color:.yellow.opacity(0.6), radius:4)
                        .frame(width:34, height:34)
                        .background(.black.opacity(0.9), in:Circle())
                        .shadow(color:.orange.opacity(0.48), radius:9)
                        .padding(9)
                        .accessibilityHidden(true)
                }
            }
    }

    @ViewBuilder private func tile(_ template: TemplateSelection) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            artwork(template)
            Text(template.name).font(.subheadline.weight(.medium)).fixedSize(horizontal: false, vertical: true)
            let code = Text(template.id).fontDesign(.monospaced)
            let access = Group {
                if template.tier == "free" { Text("Free") } else {
                    Text("Premium").accessibilityLabel(account.premium ? "Premium" : "Premium, locked")
                }
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 4) { code; Text("·"); access }
                VStack(alignment: .leading, spacing: 2) { code; access }
            }
            .font(.caption).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }

    private func details(_ template: TemplateSelection) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(template.name).font(.title2.weight(.semibold)).accessibilityAddTraits(.isHeader)
                artwork(template)
                Text([template.id, template.design?.layout.capitalized].compactMap { $0 }.joined(separator: " · "))
                    .font(.subheadline).foregroundStyle(.secondary)
                if template.tier == "free" {
                    Text("Open the standard invoice draft with your current edits. To apply this design, sign in to Vayad on the web.")
                        .fixedSize(horizontal: false, vertical: true)
                    Button("Open invoice draft", systemImage: "square.and.pencil", action: onOpenDraft)
                        .buttonStyle(VayadActionStyle(primary: true))
                } else {
                    if account.premium {
                        Link("Use Premium designs on the web", destination:URL(string:"https://vayad.nasrinai.com/#templates")!)
                    } else {
                        NavigationLink("Compare plans") { PlanView() }
                    }
                }
            }
            .frame(maxWidth: 480, alignment: .leading)
            .padding()
        }
        .navigationTitle("Template details")
    }

    private func load() async {
        do {
            let catalog: TemplateCatalog = try await api.get("/api/v1/templates")
            if !Task.isCancelled { state = .ready(catalog) }
        } catch {
            if !Task.isCancelled { state = .failed(error.localizedDescription) }
        }
    }
}

/// A scaled layout sketch based on public catalog fields. It never reads the user's invoice.
private struct TemplateArtwork: View {
    let design: TemplateSelection.Design?

    private var accent: Color? {
        guard let hex = design?.accent, hex.count == 7, hex.first == "#",
              let rgb = UInt32(hex.dropFirst(), radix: 16) else { return nil }
        return Color(red: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255,
                     blue: Double(rgb & 255) / 255)
    }

    var body: some View {
        RoundedRectangle(cornerRadius: 14, style: .continuous)
            .fill(.fill.tertiary)
            .aspectRatio(1.3, contentMode: .fit)
            .overlay {
                if let design, let accent {
                    Canvas { context, size in
                        // Use a 100 × 140 page at both thumbnail and detail sizes.
                        let scale = min(size.width / 120, size.height / 164)
                        context.translateBy(x: size.width / 2 - 50 * scale, y: size.height / 2 - 70 * scale)
                        context.scaleBy(x: scale, y: scale)
                        func block(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ color: Color) {
                            context.fill(Path(CGRect(x: x, y: y, width: w, height: h)), with: .color(color))
                        }
                        let luxury = design.layout == "luxury"
                        let serif = luxury || design.layout == "editorial"
                        let line = Color.gray.opacity(0.28)
                        block(0, 0, 100, 140, .white)
                        block(0, 0, 100, luxury || design.layout == "geometric" ? 12 : 3,
                              luxury ? .black.opacity(0.85) : accent)
                        if design.layout == "sidebar" { block(0, 0, 7, 140, accent) }
                        let heading = Text("Invoice")
                            .font(.system(size: 12, weight: .semibold, design: serif ? .serif : .default))
                            .foregroundColor(accent)
                        context.draw(heading, at: CGPoint(x: 12, y: 19), anchor: .topLeading)
                        block(12, 40, 34, 4, line)
                        block(55, 40, 33, 4, line)
                        block(12, 54, 76, 8, accent)
                        for y: CGFloat in [70, 82, 94] {
                            block(12, y, 42, 3, line)
                            block(68, y, 20, 3, line)
                        }
                        block(55, 110, 33, 7, accent)
                    }
                } else {
                    Image(systemName: "doc.richtext").font(.largeTitle).foregroundStyle(.secondary)
                }
            }
            .accessibilityHidden(true)
    }
}
