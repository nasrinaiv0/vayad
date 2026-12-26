import SwiftUI

/// Five steps with Premium. The account gets the details when the design is chosen.
struct BusinessSetup: View {
    let grant: AccountService.Grant
    let start: () -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var form = BusinessForm()
    @State private var flow: SetupFlow?
    @State private var use: BusinessProfile.Use?
    @State private var design: TemplateSpec?
    @State private var answer: SettingsAnswer?
    @State private var choosingTerms = false

    var body: some View {
        if let flow {
            step(flow)
        } else {
            SettingsForm { Section { waiting }.listRowBackground(Color.clear) }
                .sheetTitle(Text("Set up Vayad")).sheetClose { dismiss() }
                .task { await load() }
        }
    }

    @ViewBuilder private var waiting: some View {
        if form.phase == .failed {
            ErrorState(message: String(localized: "We couldn’t load your details. Check your connection and try again."), retry: load)
        } else {
            LoadingRows(label: "Loading your details")
        }
    }

    private func step(_ flow: SetupFlow) -> some View {
        SetupPage(flow: flow, guide: flow.guide(hasChosen: use != nil, hasDesigns: !designs.isEmpty), button: button(flow), isBusy: form.isSaving,
                  isReady: flow.step != .use || use != nil, answer: answer, back: back, skip: skip, next: next) {
            content(flow.step)
        }
        .sheet(isPresented: $choosingTerms) {
            TermsSheet(text: form.profile.policies, business: form.profile.category) { form.profile.policies = $0 }
                .modifier(AppLockPrivacyCover())
        }
    }

    @ViewBuilder private func content(_ step: SetupFlow.Step) -> some View {
        switch step {
        case .use:
            SetupHeading("How will you use Vayad?", lead: "Choose the details you want on your invoices.")
            SettingsGroup {
                SetupChoice(title: "For a business", detail: "Logo, business details and branded invoices", icon: .building, isChosen: use == .business) { choose(.business) }
                SetupChoice(title: "For personal use", detail: "Freelance work, side projects or one-off bills", icon: .person, isChosen: use == .personal) { choose(.personal) }
            }
        case .identity:
            SetupHeading(form.profile.use == .business ? "Your business" : "Your details", lead: "Your logo or name tops every invoice.")
            MarkGroup(form: form, isInSetup: true) { answer = $0 }
        case .contact:
            SetupHeading("How clients reach you", lead: "Optional. Shown on every invoice.")
            ReachGroup(form: form, isInSetup: true)
        case .payment:
            SetupHeading("How clients pay you", lead: "Optional. Up to three ways, printed on every invoice.")
            PayGroup(form: form)
            SettingsGroup("Terms and policies") {
                SettingsField("Your wording", text: $form.profile.policies, prompt: "Late payment, changes, refunds", lines: 3...8)
                Button { choosingTerms = true } label: { VayadRow("Choose ready-made terms", icon: .fileAdd, opens: true) }.buttonStyle(.plain)
            }
        case .design:
            SetupHeading("Your premium design", lead: form.profile.brandColours.isEmpty ? "Change it any time in Templates." : "In your logo’s colours. Change it any time in Templates.")
            DesignChoices(designs: designs, chosen: $design)
        default:
            SetupHeading("You’re all set", lead: form.profile.name.isEmpty ? "Your invoice profile is ready. You can edit it any time in Settings."
                : "Your invoice profile is ready for \(form.profile.name). You can edit it any time in Settings.")
        }
    }

    /// The person's own design first, then the collection in the logo's colours.
    private var designs: [TemplateSpec] {
        let colours = form.profile.brandColours
        let collection = Self.collection.map { colours.isEmpty ? $0 : $0.branded(colours) }
        guard let own = form.saved.design, !collection.contains(own) else { return collection }
        return [own] + collection
    }
    private static let collection = (try? PremiumCollection.bundled()) ?? []

    private func button(_ flow: SetupFlow) -> LocalizedStringKey {
        switch flow.step {
        case .design: designs.isEmpty ? "Finish setup" : "Use this design"
        case .done: "Start invoicing"
        default: "Continue"
        }
    }

    private func load() async {
        await form.load(account.service, grant, name: account.draft?.senderName ?? "", logo: account.draft?.logo?.dataURL ?? "")
        guard form.phase == .ready else { return }
        if form.isNew, form.profile[.email].isEmpty { form.profile[.email] = grant.user.shownEmail }
        if !form.isNew { use = form.profile.use }
        design = form.profile.design
        flow = .premium(hasBusiness: !form.isNew)
    }

    private func choose(_ next: BusinessProfile.Use) {
        use = next
        form.profile.change(to: next)
    }

    private func next() {
        guard let flow else { return }
        answer = nil
        switch flow.step {
        case .identity, .contact:
            if let problem = form.profile.problem { return answer = SettingsAnswer(words: problem, isProblem: true) }
            self.flow?.forward()
            if self.flow?.step == .design { pick() }
        case .payment:
            self.flow?.forward()
            pick()
        case .design: finish()
        case .done: start()
        default: self.flow?.forward()
        }
    }

    /// Starts with the design in use, and otherwise with the first one.
    private func pick() {
        let shown = designs
        if let design, shown.contains(design) { return }
        let name = design?.name
        design = shown.first { $0.name == name } ?? shown.first
    }

    private func finish() {
        // A picture belongs to the design it was made for.
        if design != form.profile.design { form.profile.design = design }
        Task {
            do {
                try await form.save(account.service, grant)
                account.draft?.carry(form.profile)
                SetupRecord().finish(grant.user.id)
                flow?.forward()
            } catch {
                answer = SettingsAnswer(words: String(localized: "Your details weren’t saved. Check your connection and try again."), isProblem: true)
            }
        }
    }

    private func back() {
        answer = nil
        if flow?.back() != true { dismiss() }
    }

    private func skip() {
        SetupRecord().finish(grant.user.id)
        dismiss()
    }
}

/// The designs as small samples of their colours and lines. The whole page is in Templates.
private struct DesignChoices: View {
    let designs: [TemplateSpec]
    @Binding var chosen: TemplateSpec?
    private let columns = [GridItem(.adaptive(minimum: 104, maximum: 180), spacing: Look.gap)]

    var body: some View {
        Section {
            LazyVGrid(columns: columns, spacing: 16) {
                ForEach(designs, id: \.self) { design in
                    Button { chosen = design } label: { card(design) }
                        .buttonStyle(.plain).accessibilityLabel(Text(verbatim: design.name))
                        .accessibilityAddTraits(design == chosen ? [.isSelected] : [])
                }
            }
        }
        .listRowBackground(Color.clear).listRowInsets(EdgeInsets())
    }

    private func card(_ design: TemplateSpec) -> some View {
        VStack(spacing: 6) {
            DesignSample(palette: design.palette)
                .overlay { RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(design == chosen ? Look.ink : Look.hairlineStrong, lineWidth: design == chosen ? 2.5 : 1) }
            HStack(spacing: 4) {
                if design == chosen { VayadIcon(.check, size: 16) }
                Text(verbatim: design.name).vayadFont(.footnote, .semibold).lineLimit(2).multilineTextAlignment(.center)
            }
            .foregroundStyle(Look.ink)
        }
        .contentShape(Rectangle())
    }
}

/// A tiny page: a heading band, a few lines and a total in the colours of one design.
private struct DesignSample: View {
    let palette: TemplateSpec.Palette

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            colour(palette.primary).frame(height: 26)
            colour(palette.metal).frame(height: 3)
            VStack(alignment: .leading, spacing: 7) {
                ForEach([1.0, 0.8, 0.9], id: \.self) { share in line(share) }
                Spacer(minLength: 0)
                colour(palette.primary).frame(width: 46, height: 12).frame(maxWidth: .infinity, alignment: .trailing)
            }
            .padding(10)
        }
        .aspectRatio(210.0 / 297.0, contentMode: .fit)
        .background(colour(palette.paper))
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .accessibilityHidden(true)
    }

    private func line(_ share: Double) -> some View {
        colour(palette.ink).opacity(0.28).frame(height: 4).scaleEffect(x: CGFloat(share), anchor: .leading)
    }

    private func colour(_ hex: String) -> Color {
        let parts = HexColour.channels(hex).map { $0 / 255 }
        return Color(.sRGB, red: parts[0], green: parts[1], blue: parts[2], opacity: 1)
    }
}
