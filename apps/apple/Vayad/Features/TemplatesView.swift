import SwiftUI

/// Every invoice design: Standard, which is free, and the premium ones. All of them can be looked at, and the service
/// decides who can use them. Before sign-in every button leads to `onOpenDraft`, which asks to sign in.
struct TemplatesView: View {
    let onOpenDraft: () -> Void
    /// Opens a chat that draws designs. Nil where the service offers none.
    var onDesign: (() -> Void)?
    @Environment(NativeAccount.self) private var account
    @State private var shown: DesignChoice.ID?

    var body: some View {
        if let draft = account.draft {
            OwnTemplates(onNewInvoice: onOpenDraft, onDesign: onDesign).environment(draft)
        } else {
            TemplateGallery(collection: PremiumCollection.shown, mine: [], used: nil, content: .sample(seller: ""), premium: false, signedOut: true,
                            shown: $shown) { _ in onOpenDraft() } own: {}
        }
    }
}

/// A design and the picture that belongs behind it.
private struct WornDesign: Equatable {
    var design: TemplateSpec?
    var background = ""
}

private struct OwnTemplates: View {
    let onNewInvoice: () -> Void
    let onDesign: (() -> Void)?
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @State private var shown: DesignChoice.ID?
    /// What was in use when this page opened. It stays in the row, so a change can be taken back.
    @State private var first: WornDesign?
    @State private var editing: Editing?
    /// Changes to a design that were not saved. They are kept while this page is there.
    @State private var unsaved: (base: TemplateSpec, design: TemplateSpec)?
    @State private var said: Said?
    @State private var saves = 0
    @State private var isSaving = false
    @State private var start: DraftStart?

    private struct Editing: Identifiable {
        let id = UUID()
        let base: TemplateSpec
    }
    private struct Said: Equatable {
        let id = UUID()
        let words: String
        var isProblem = false
    }

    private var profile: BusinessProfile? { account.premium ? draft.profile.profile : nil }
    private var current: WornDesign { WornDesign(design: profile?.design, background: profile?.background ?? "") }
    /// The trading name and logo only. Banking and contact details stay out of the gallery.
    private var sample: PaperContent {
        let name = profile?.name ?? ""
        return .sample(seller: name.isEmpty ? draft.senderName.trimmed : name, logo: profile?.logo ?? draft.logo?.dataURL ?? "")
    }

    var body: some View {
        content
            .startsDraft($start, onOpen: onNewInvoice)
            .safeAreaInset(edge: .bottom) {
                if let said {
                    NoteBar(text: said.words, icon: said.isProblem ? .alertCircle : .check) { self.said = nil }
                        .id(said.id).padding(.horizontal, 16).padding(.bottom, 8)
                }
            }
            .sensoryFeedback(.success, trigger: saves)
            .sheet(item: $editing) { editing in
                CustomiseDesign(base: editing.base, start: unsaved?.base == editing.base ? unsaved?.design : nil, content: sample,
                                background: editing.base == current.design ? current.background : "", logoColours: profile?.brandColours ?? []) { design in
                    // Changing the design in use keeps the picture behind it.
                    await wear(WornDesign(design: design, background: editing.base == current.design ? current.background : ""))
                } onClose: { design in
                    unsaved = design.map { (editing.base, $0) }
                    if design != nil { said = Said(words: String(localized: "Not saved yet. Open Customise to go on.")) }
                }
            }
            .task(id: account.premium) { await draft.follow(premium: account.premium, service: account.service) }
    }

    @ViewBuilder private var content: some View {
        if case .failed(let message) = draft.profile {
            ScrollView { ErrorState(message: message) { await draft.loadProfile() }.card().padding(16) }
                .background(Look.canvas).navigationTitle("Templates")
        } else if case .loading = draft.profile {
            ScrollView { LoadingRows(label: "Loading templates").padding(16) }.background(Look.canvas).navigationTitle("Templates")
        } else {
            TemplateGallery(collection: draft.designs, mine: [current.design, first?.design], used: place(of: current.design), content: sample,
                            background: current.background, premium: account.premium, isBusy: isSaving, shown: $shown) { choice in
                Task { await use(choice.design) }
            } customise: { editing = Editing(base: $0) } start: { start = .blank } own: { ownDesign }
                .onAppear {
                    guard first == nil else { return }
                    first = current
                    shown = place(of: current.design)
                }
        }
    }

    @ViewBuilder private var ownDesign: some View {
        if let onDesign {
            VayadRow("Design your own", detail: draft.capabilities?.aiBackgrounds == true ? "Describe a look. Aries draws the template and its background."
                     : "Describe a look. Aries draws the template.", icon: .aries) {
                Button("Design", action: onDesign).buttonStyle(.vayadQuiet)
            }
            .card().padding(.horizontal, 16)
        }
    }

    private func place(of design: TemplateSpec?) -> DesignChoice.ID {
        let choices = DesignChoice.all(mine: [current.design, first?.design], collection: draft.designs)
        return choices[choices.place(of: design)].id
    }

    /// The design of this visit's start gets its picture back.
    private func use(_ design: TemplateSpec?) async {
        let returns = design != nil && design == first?.design
        if let problem = await wear(WornDesign(design: design, background: returns ? first?.background ?? "" : "")) { said = Said(words: problem, isProblem: true) }
    }

    /// Returns what went wrong, or nil.
    private func wear(_ next: WornDesign) async -> String? {
        guard !isSaving else { return String(localized: "Another change is still being saved. Try again in a moment.") }
        isSaving = true
        defer { isSaving = false }
        do {
            try await draft.useForNewInvoices(next.design, background: next.background)
            unsaved = nil
            shown = place(of: next.design)
            saves += 1
            let name = next.design?.name ?? String(localized: "Standard")
            said = Said(words: String(localized: "\(name) is now your invoice design"))
            return nil
        } catch { return error.localizedDescription }
    }
}

/// The designs one by one, or all at once.
private struct TemplateGallery<Own: View>: View {
    let collection: [TemplateSpec]
    let mine: [TemplateSpec?]
    let used: DesignChoice.ID?
    let content: PaperContent
    var background = ""
    let premium: Bool
    var signedOut = false
    var isBusy = false
    @Binding var shown: DesignChoice.ID?
    let use: (DesignChoice) -> Void
    var customise: ((TemplateSpec) -> Void)?
    var start: (() -> Void)?
    /// What stands below the designs.
    @ViewBuilder var own: () -> Own
    @State private var seesAll = false
    @State private var room = CGSize.zero

    var body: some View {
        let choices = DesignChoice.all(mine: mine, collection: collection)
        ScrollView {
            VStack(spacing: 14) {
                Beside {
                    subtitle.vayadFont(.subheadline).foregroundStyle(Look.muted)
                } trailing: {
                    Button(seesAll ? "One by one" : "See all") { seesAll.toggle() }.buttonStyle(.vayadQuiet)
                }
                .padding(.horizontal, 20)
                if seesAll {
                    DesignGrid(choices: choices, used: used, content: content, background: background, premium: premium) { choice in
                        shown = choice.id
                        seesAll = false
                    }
                    .padding(.horizontal, 16)
                } else if room != .zero {
                    DesignCarousel(choices: choices, used: used, content: content, background: background, premium: premium, signedOut: signedOut, room: room,
                                   around: 420, shown: $shown, isBusy: isBusy, use: use, customise: customise, start: start)
                }
                own()
            }
            .padding(.vertical, 8)
        }
        .background(Look.canvas)
        .navigationTitle("Templates")
        // The whole height, so the pages keep their size while the title folds away.
        .onGeometryChange(for: CGSize.self) { space in
            CGSize(width: space.size.width, height: space.size.height + space.safeAreaInsets.top + space.safeAreaInsets.bottom)
        } action: { room = $0 }
    }

    private var subtitle: Text {
        if signedOut { return Text("Preview any design. Sign in to create an invoice.") }
        return premium ? Text("Standard and \(collection.count) premium designs") : Text("Standard is free. Premium adds \(collection.count) more.")
    }
}

/// Every design at once. Choosing one opens it in the row, where it can be used.
struct DesignGrid: View {
    let choices: [DesignChoice]
    let used: DesignChoice.ID?
    let content: PaperContent
    let background: String
    let premium: Bool
    let open: (DesignChoice) -> Void
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: textSize.isAccessibilitySize ? 240 : 150, maximum: 260), spacing: 16, alignment: .top)], spacing: 18) {
            ForEach(choices) { choice in
                Button { open(choice) } label: { tile(choice, isLocked: choice.design != nil && !premium) }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(choice.id == used ? .isSelected : [])
            }
        }
    }

    private func tile(_ choice: DesignChoice, isLocked: Bool) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            DesignPaper(design: choice.design, content: content, background: choice.id == used ? background : "", isLocked: isLocked)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: choice.name).vayadFont(.subheadline, .semibold)
                if choice.id == used || isLocked {
                    HStack(spacing: 4) {
                        VayadIcon(choice.id == used ? .check : .lock, size: 14, relativeTo: .footnote)
                        Text(choice.id == used ? "In use" : "Premium")
                    }
                    .vayadFont(.footnote).foregroundStyle(Look.muted)
                }
            }
            .padding(.horizontal, 2)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
