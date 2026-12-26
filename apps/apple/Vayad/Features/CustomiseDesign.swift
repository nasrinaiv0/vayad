import SwiftUI

/// Changes how a design looks, with the page beside the controls. Where things stand on the page never changes.
struct CustomiseDesign: View {
    enum Part: CaseIterable { case colours, text, artwork }

    let base: TemplateSpec
    let content: PaperContent
    let background: String
    let logoColours: [String]
    /// Returns what went wrong, or nil.
    let save: (TemplateSpec) async -> String?
    /// Gets the changes that were not saved, or nil.
    let onClose: (TemplateSpec?) -> Void
    @State private var design: TemplateSpec
    @State private var part: Part
    @State private var isSaving = false
    @State private var problem = ""
    @State private var width: CGFloat = 0
    @ScaledMetric private var faceSize: CGFloat = 17
    @State private var isDone = false
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var textSize

    /// `start` is what an earlier visit left unsaved.
    init(base: TemplateSpec, start: TemplateSpec?, content: PaperContent, background: String, logoColours: [String], part: Part = .colours,
         save: @escaping (TemplateSpec) async -> String?, onClose: @escaping (TemplateSpec?) -> Void) {
        self.base = base
        self.content = content
        self.background = background
        self.logoColours = logoColours
        self.save = save
        self.onClose = onClose
        _design = State(initialValue: start ?? base)
        _part = State(initialValue: part)
    }

    private var isChanged: Bool { design != base }

    var body: some View {
        NavigationStack {
            layout
                .background(Look.canvas)
                .navigationTitle("Customise")
                #if os(iOS)
                .navigationBarTitleDisplayMode(.inline)
                #endif
                .sheetClose { dismiss() }
                .safeAreaInset(edge: .bottom, spacing: 0) { foot }
                .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        }
        .interactiveDismissDisabled(isSaving)
        .onDisappear { if !isDone { onClose(isChanged ? design : nil) } }
        .modifier(AppLockPrivacyCover())
        #if os(macOS)
        .frame(minWidth: 760, minHeight: 620)
        #endif
    }

    @ViewBuilder private var layout: some View {
        if width >= 700 {
            HStack(alignment: .top, spacing: 24) {
                page.frame(maxWidth: 340)
                ScrollView { controls }
            }
            .padding(24)
        } else if textSize.isAccessibilitySize {
            ScrollView {
                VStack(spacing: 20) {
                    page.frame(maxHeight: 260)
                    controls
                }
                .padding(16)
            }
        } else {
            VStack(spacing: 0) {
                page.frame(maxWidth: .infinity, maxHeight: 250).padding(.vertical, 14)
                ScrollView { controls.padding(16) }.background(Look.surface)
            }
        }
    }

    private var page: some View {
        DesignPaper(design: design, content: content, background: background)
            .accessibilityElement()
            .accessibilityLabel("\(base.name) with your changes")
    }

    private var controls: some View {
        VStack(alignment: .leading, spacing: 20) {
            Picker("What to change", selection: $part) {
                Text("Colours").tag(Part.colours)
                Text("Text").tag(Part.text)
                Text("Artwork").tag(Part.artwork)
            }
            .pickerStyle(.segmented).labelsHidden()
            switch part {
            case .colours: ColourPart(design: $design, logoColours: logoColours)
            case .text:
                ChipGroup("Headings", options: TemplateSpec.Typography.Display.allCases, label: \.label, choice: $design.typography.display) { face in
                    PaperFace(face).font(faceSize)
                }
                ChipGroup("Closing line", options: TemplateSpec.Closing.allCases, label: \.words, choice: $design.closing, narrowest: 260)
            case .artwork: artwork
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private var artwork: some View {
        ChipGroup("Style", options: TemplateSpec.Ornament.allCases, label: \.label, choice: $design.ornament)
        ChipGroup("Top corner", options: TemplateSpec.Header.allCases, label: \.label, choice: $design.header)
        // Without a picture or a logo there is nothing behind the words.
        if !background.isEmpty || !content.logo.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                PartHeading("Background", detail: background.isEmpty ? String(localized: "A faint outline of your logo") : String(localized: "Your picture"))
                Picker("Background strength", selection: $design.backdrop) {
                    Text("Off").tag(Optional(TemplateSpec.Backdrop.none))
                    Text("Soft").tag(Optional(TemplateSpec.Backdrop.soft))
                    // "Full" is how every design prints without this choice, so nothing is stored for it.
                    Text("Full").tag(TemplateSpec.Backdrop?.none)
                }
                .pickerStyle(.segmented).labelsHidden()
            }
        }
    }

    private var foot: some View {
        VStack(spacing: 8) {
            if !problem.isEmpty { Text(verbatim: problem).vayadFont(.footnote).foregroundStyle(Look.late).multilineTextAlignment(.center) }
            HStack(spacing: 8) {
                if isChanged {
                    Button { design = base } label: { Text("Start again").frame(maxWidth: .infinity) }.buttonStyle(.vayadQuiet)
                }
                Button { Task { await keep() } } label: { Text(isSaving ? "Saving…" : "Save").frame(maxWidth: .infinity) }.buttonStyle(.vayadPrimary)
            }
            .disabled(isSaving)
        }
        .frame(maxWidth: 560)
        .padding(.horizontal, 16).padding(.top, 10).padding(.bottom, 12)
        .frame(maxWidth: .infinity)
        .background(Look.surface)
    }

    private func keep() async {
        isSaving = true
        problem = ""
        var kept = design
        if isChanged { kept.name = kept.ownName }
        if let words = await save(kept) {
            problem = words
            AccessibilityNotification.Announcement(words).post()
        } else {
            isDone = true
            dismiss()
        }
        isSaving = false
    }
}

/// The name of one group of choices, with what is chosen at the other end.
private struct PartHeading: View {
    let title: LocalizedStringKey
    var detail = ""

    init(_ title: LocalizedStringKey, detail: String = "") {
        self.title = title
        self.detail = detail
    }

    var body: some View {
        Beside(alignment: .firstTextBaseline) {
            Text(title).vayadFont(.headline).accessibilityAddTraits(.isHeader)
        } trailing: { Text(verbatim: detail).vayadFont(.footnote).foregroundStyle(Look.muted) }
    }
}

/// A few choices side by side, on as many rows as they need.
private struct ChipGroup<Option: Hashable>: View {
    let title: LocalizedStringKey
    let options: [Option]
    let label: KeyPath<Option, String>
    @Binding var choice: Option
    let font: (Option) -> Font
    @ScaledMetric private var narrowest: CGFloat

    init(_ title: LocalizedStringKey, options: [Option], label: KeyPath<Option, String>, choice: Binding<Option>, narrowest: CGFloat = 100,
         font: @escaping (Option) -> Font = { _ in .vayad(.callout, .medium) }) {
        self.title = title
        self.options = options
        self.label = label
        _choice = choice
        self.font = font
        _narrowest = ScaledMetric(wrappedValue: narrowest)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            PartHeading(title)
            LazyVGrid(columns: [GridItem(.adaptive(minimum: min(narrowest, 280)), spacing: 8)], spacing: 8) {
                ForEach(options, id: \.self) { option in
                    let isChosen = option == choice
                    Button { choice = option } label: {
                        Text(verbatim: option[keyPath: label]).font(font(option)).multilineTextAlignment(.center)
                            .padding(.horizontal, 12).padding(.vertical, 8)
                            .frame(maxWidth: .infinity, minHeight: Look.control)
                            .foregroundStyle(isChosen ? Look.onAccent : Look.ink)
                            .background(isChosen ? Look.accent : Look.raised, in: RoundedRectangle(cornerRadius: Look.control / 2, style: .continuous))
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(isChosen ? .isSelected : [])
                }
            }
        }
        .sensoryFeedback(.selection, trigger: choice)
    }
}

/// Colours from the logo, from a small set, or picked by hand. Words on them always stay readable.
private struct ColourPart: View {
    @Binding var design: TemplateSpec
    let logoColours: [String]
    /// What was picked, before a colour that is hard to read on was moved.
    @State private var picked: Picked?
    @Environment(\.self) private var environment

    private struct Picked { var main, line: String }
    private struct Swatch: Identifiable {
        let name: String
        let palette: TemplateSpec.Palette
        var id: String { name }
    }

    private var swatches: [Swatch] {
        let own = design.logoPalette(logoColours).map { [Swatch(name: String(localized: "From your logo"), palette: $0)] } ?? []
        return own + TemplateSpec.pairs.map { Swatch(name: $0.name, palette: design.palette.picked(main: $0.main, line: $0.line).palette) }
    }

    var body: some View {
        let swatches = swatches, chosen = swatches.first { $0.palette.looksLike(design.palette) }
        VStack(alignment: .leading, spacing: 10) {
            PartHeading("Colours", detail: chosen?.name ?? String(localized: "Your own"))
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 46), spacing: 4)], alignment: .leading, spacing: 6) {
                ForEach(swatches) { swatch in
                    Button {
                        picked = nil
                        design.palette = swatch.palette
                    } label: { dot(swatch.palette, isChosen: swatch.name == chosen?.name) }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text(verbatim: swatch.name))
                    .accessibilityAddTraits(swatch.name == chosen?.name ? .isSelected : [])
                }
            }
            .sensoryFeedback(.selection, trigger: chosen?.name)
        }
        VStack(alignment: .leading, spacing: 4) {
            ColorPicker("Main colour", selection: colour(\.main), supportsOpacity: false).frame(minHeight: Look.control)
            ColorPicker("Line colour", selection: colour(\.line), supportsOpacity: false).frame(minHeight: Look.control)
            if let picked, design.palette.picked(main: picked.main, line: picked.line).adjusted {
                Text("Adjusted a little, so the words on it stay easy to read.").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
        }
        .vayadFont(.callout)
    }

    private func dot(_ palette: TemplateSpec.Palette, isChosen: Bool) -> some View {
        Circle().fill(Color(hex: palette.primary))
            .overlay(alignment: .bottom) { Color(hex: palette.metal).frame(height: 13) }
            .clipShape(Circle())
            .overlay { Circle().strokeBorder(Look.hairline, lineWidth: 1) }
            .frame(width: 34, height: 34)
            .padding(4)
            .overlay { Circle().strokeBorder(isChosen ? Look.ink : .clear, lineWidth: 2) }
            .frame(minWidth: Look.control, minHeight: 48)
            .contentShape(Rectangle())
    }

    private func colour(_ part: WritableKeyPath<Picked, String>) -> Binding<Color> {
        let now = picked ?? Picked(main: design.palette.primary, line: design.palette.metal)
        return Binding { Color(hex: now[keyPath: part]) } set: { new in
            var next = now
            next[keyPath: part] = hex(new)
            picked = next
            design.palette = design.palette.picked(main: next.main, line: next.line).palette
        }
    }

    private func hex(_ colour: Color) -> String {
        let parts = colour.resolve(in: environment)
        return "#" + [parts.red, parts.green, parts.blue].map { String(format: "%02X", Int((min(max($0, 0), 1) * 255).rounded())) }.joined()
    }
}
