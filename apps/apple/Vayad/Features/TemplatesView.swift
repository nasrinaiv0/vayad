import SwiftUI

/// The public catalog can only hand off to sign-in. The account workspace owns editing.
struct TemplatesView: View {
    let onOpenDraft: () -> Void
    @Environment(NativeAccount.self) private var account
    @State private var catalog = TemplateCatalog.standardOnly
    @State private var loading = true
    @State private var unavailable = false
    @State private var query = ""
    @State private var tier = "all"
    private let api = APIClient.live
    @Environment(\.dynamicTypeSize) private var typeSize
    private var columns: [GridItem] {
        [GridItem(typeSize.isAccessibilitySize ? .flexible() : .adaptive(minimum: 150), spacing: 12)]
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if loading {
                    ProgressView("Loading designs…").font(.callout)
                } else if unavailable {
                    Button("Refresh premium previews") { Task { await load() } }
                        .buttonStyle(VayadActionStyle())
                }
                let filter = Picker("Template type", selection: $tier) {
                    Text("All").tag("all"); Text("Free").tag("free"); Text("Premium").tag("premium")
                }
                if typeSize.isAccessibilitySize {
                    filter.pickerStyle(.menu)
                } else {
                    filter.pickerStyle(.segmented)
                }
                if !account.premium {
                    NavigationLink("Compare plans") { PlanView() }.tint(Color.primary)
                }
                let matches = visible(catalog.templates)
                if matches.isEmpty {
                    ContentUnavailableView {
                        Label("No matching templates", systemImage: "doc.text.magnifyingglass")
                    } description: {
                        Text("Try another name.")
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
        .navigationTitle("Templates")
        .navigationDestination(for: TemplateSelection.self) { template in
            details(template)
        }
        .searchable(text: $query, prompt: "Search designs")
        .task { if loading { await load() } }
        .refreshable { await load() }
    }

    private func visible(_ all: [TemplateSelection]) -> [TemplateSelection] {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return all.filter { (tier == "all" || $0.tier == tier) && (term.isEmpty || $0.name.localizedCaseInsensitiveContains(term)) }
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
            Text(template.tier == "free" ? "Included" : account.premium ? "Premium" : "Premium · Locked")
                .font(.caption).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }

    private func details(_ template: TemplateSelection) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(template.name).font(.title2.weight(.semibold)).accessibilityAddTraits(.isHeader)
                artwork(template)
                Text(template.tier == "free" ? "Included" : "Premium preview")
                    .font(.subheadline).foregroundStyle(.secondary)
                if template.tier == "free" {
                    Text(account.grant == nil ? "Sign in before you create a draft." : "Continue with your current draft.")
                        .fixedSize(horizontal: false, vertical: true)
                    Button(account.grant == nil ? "Sign in to use Standard" : "Open invoice draft",
                           systemImage: account.grant == nil ? "person.crop.circle" : "square.and.pencil",
                           action: onOpenDraft)
                        .buttonStyle(VayadActionStyle(primary: true))
                } else {
                    if account.premium {
                        Link("Use Premium designs on the web", destination:URL(string:"https://vayad.nasrinai.com/#templates")!).tint(Color.primary)
                    } else {
                        NavigationLink("Compare plans") { PlanView() }.tint(Color.primary)
                    }
                }
            }
            .frame(maxWidth: 480, alignment: .leading)
            .padding()
        }
        .navigationTitle("Template details")
    }

    private func load() async {
        loading = true
        defer { loading = false }
        do {
            let response: TemplateCatalog = try await api.get("/api/v1/designs/collection")
            guard !Task.isCancelled else { return }
            catalog = response
            unavailable = response.templates.count < 2
        } catch {
            if !Task.isCancelled { unavailable = true }
        }
    }
}

/// A scaled layout sketch based on public catalog fields. It never reads the user's invoice.
private struct TemplateArtwork: View {
    let design: TemplateSelection.Design

    private var accent: Color? {
        let hex = design.accent
        guard hex.count == 7, hex.first == "#",
              let rgb = UInt32(hex.dropFirst(), radix: 16) else { return nil }
        return Color(red: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255,
                     blue: Double(rgb & 255) / 255)
    }

    var body: some View {
        RoundedRectangle(cornerRadius: 14, style: .continuous)
            .fill(.fill.tertiary)
            .aspectRatio(1.3, contentMode: .fit)
            .overlay {
                if let accent {
                    Canvas { context, size in
                        // Use a 100 × 140 page at both thumbnail and detail sizes.
                        let scale = min(size.width / 120, size.height / 164)
                        context.translateBy(x: size.width / 2 - 50 * scale, y: size.height / 2 - 70 * scale)
                        context.scaleBy(x: scale, y: scale)
                        func block(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ color: Color) {
                            context.fill(Path(CGRect(x: x, y: y, width: w, height: h)), with: .color(color))
                        }
                        let serif = ["frame", "crest"].contains(design.layout)
                        let line = Color.gray.opacity(0.28)
                        block(0, 0, 100, 140, .white)
                        switch design.layout {
                        case "split": block(0, 0, 7, 140, accent)
                        case "frame":
                            block(4, 4, 92, 132, accent)
                            block(6, 6, 88, 128, .white)
                        case "banner": block(0, 0, 100, 14, accent)
                        case "crest": block(43, 4, 14, 10, accent)
                        default: break
                        }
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
