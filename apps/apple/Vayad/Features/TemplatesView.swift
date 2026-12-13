import SwiftUI

/// Template catalog from the same entitlement-safe API as the web app. Premium designs are
/// preview-only; free designs open their sample PDF.
struct TemplatesView: View {
    @State private var state: LoadState<TemplateCatalog> = .loading
    @State private var query = ""
    @State private var tier = "all"
    private let api = APIClient.live
    private let columns = [GridItem(.adaptive(minimum: 150), spacing: 12)]

    var body: some View {
        ScrollView {
            StateView(state: state, loadingLabel: "Loading templates…", retry: load) { catalog in
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("CATALOG TARGET").font(.caption2.weight(.semibold)).foregroundStyle(.secondary)
                        Text("240+ Categories").font(.title2.bold())
                        Text("2,400+ templates planned · \(catalog.templates.count) previews today, \(catalog.futureCount) in review")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(18)
                    .background(.tint.opacity(0.14), in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                    Picker("Tier", selection: $tier) {
                        Text("All").tag("all"); Text("Free").tag("free"); Text("Premium").tag("premium")
                    }
                    .pickerStyle(.segmented)
                    LazyVGrid(columns: columns, spacing: 12) {
                        ForEach(visible(catalog.templates)) { template in tile(template) }
                    }
                }
                .padding(.horizontal)
            }
        }
        .navigationTitle("Templates")
        .searchable(text: $query, prompt: "Templates or template ID")
        .task { await load() }
        .refreshable { await load() }
    }

    private func visible(_ all: [TemplateSelection]) -> [TemplateSelection] {
        all.filter { (tier == "all" || $0.tier == tier) && (query.isEmpty || ($0.name + " " + $0.id).localizedCaseInsensitiveContains(query)) }
    }

    @ViewBuilder private func tile(_ template: TemplateSelection) -> some View {
        let content = VStack(alignment: .leading, spacing: 8) {
            RoundedRectangle(cornerRadius: 14, style: .continuous).fill(.fill.tertiary)
                .aspectRatio(0.8, contentMode: .fit)
                .overlay(Image(systemName: "doc.richtext").font(.largeTitle).foregroundStyle(.secondary))
            Text(template.name).font(.subheadline.weight(.semibold)).lineLimit(1)
            HStack(spacing: 4) {
                Text(template.id).font(.caption.monospaced())
                Text("·")
                if template.tier == "premium" { Label("Premium", systemImage: "lock.fill").labelStyle(.titleAndIcon) } else { Text("Free") }
            }
            .font(.caption).foregroundStyle(.secondary)
        }
        if template.tier == "free" {
            Link(destination: api.baseURL.appending(path: "/api/v1/templates/\(template.id)/sample.pdf")) { content }
                .buttonStyle(.plain)
                .accessibilityHint("Opens the free sample PDF")
        } else {
            content.accessibilityHint("Preview only. Premium templates are locked.")
        }
    }

    private func load() async {
        do { state = .ready(try await api.get("/api/v1/templates")) } catch { state = .failed(error.localizedDescription) }
    }
}
