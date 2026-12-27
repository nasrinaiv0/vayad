import SwiftUI

/// Three templates made from a description: look at one, add a background, then make it the invoice design.
struct DesignReply: View {
    let message: ChatMessage.ID
    let designs: ChatMessage.Designs
    let canReport: Bool
    let act: (ChatAct) -> Void
    @Environment(DraftStore.self) private var draft
    @State private var isSaving = false
    @State private var answer: SettingsAnswer?
    @State private var uses = 0

    private static let width: CGFloat = 320, tall: CGFloat = 297 / 210

    var body: some View {
        if let design = designs.shown {
            VStack(alignment: .leading, spacing: 14) {
                intro.vayadFont(.body).foregroundStyle(Look.ink)
                DesignPaper(design: design, content: sample, background: background, isLocked: !draft.premium)
                    .opacity(isPainting ? 0.5 : 1).overlay { if isPainting { ProgressView() } }
                    .aspectRatio(1 / Self.tall, contentMode: .fit).frame(maxWidth: Self.width)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(Text("\(design.name) invoice design preview"))
                choices
                actions(design)
                if !background.isEmpty { SmallPrint("This background was made with AI.") }
                if case .failed(let words) = picture { SettingsAnswerLine(answer: SettingsAnswer(words: words, isProblem: true)) }
                if let answer { SettingsAnswerLine(answer: answer) }
                if draft.chatReach.paint != nil { left }
                MoreForAnswer(name: "More for this design", reports: reports(design))
            }
            .sensoryFeedback(.success, trigger: uses)
            .onChange(of: picture) {
                if !background.isEmpty { AccessibilityNotification.Announcement(String(localized: "Background added")).post() }
            }
        }
    }

    private var intro: Text {
        designs.made.isMadeByAI ? Text("Here are three designs. Tell me what to change, or use one.") : Text(verbatim: designs.made.note + ".")
    }

    private var sample: PaperContent {
        let own = draft.profile.profile, name = own?.name ?? ""
        return .sample(seller: name.isEmpty ? draft.senderName.trimmed : name, logo: own?.logo ?? draft.logo?.dataURL ?? "")
    }

    private var choices: some View {
        VStack(spacing: 0) {
            ForEach(Array(designs.made.designs.enumerated()), id: \.offset) { index, design in
                Button { choose(index) } label: { DesignRow(design: design, isChosen: index == designs.index) }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(index == designs.index ? .isSelected : [])
            }
        }
        .background(Look.surface, in: Look.card)
        .frame(maxWidth: Self.width)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Designs")
    }

    @ViewBuilder private func actions(_ design: TemplateSpec) -> some View {
        if draft.premium {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Look.gap) { buttons(for: design) }
                VStack(alignment: .leading, spacing: Look.gap) { buttons(for: design) }
            }
        } else {
            Button("Compare plans") { act(.plans) }.buttonStyle(.vayadPrimary)
        }
    }

    @ViewBuilder private func buttons(for design: TemplateSpec) -> some View {
        Button(isSaving ? "Saving…" : "Use for my invoices") { Task { await use(design) } }.buttonStyle(.vayadPrimary).disabled(isSaving || isPainting)
        if draft.chatReach.paint != nil {
            HStack(spacing: 4) {
                Button { paint(design) } label: {
                    Label(isPainting ? "Painting background…" : background.isEmpty ? "Add a background" : "Try another background",
                          icon: background.isEmpty ? .imageAdd : .refresh, size: 18)
                }
                .buttonStyle(.vayadQuiet).disabled(isPainting)
                if !background.isEmpty {
                    IconButton("Remove background", icon: .trash) {
                        answer = nil
                        pictures.erase(place)
                    }
                }
            }
        }
    }

    private var left: some View {
        let most = DesignPictures.mostInAMonth
        return Group {
            if let remaining = pictures.remaining { Text("\(remaining) of \(most) AI backgrounds left this month.") }
            else { Text("You can make \(most) AI backgrounds a month. Each try that makes one counts.") }
        }
        .vayadFont(.footnote).foregroundStyle(Look.muted)
    }

    private func reports(_ design: TemplateSpec) -> [MoreForAnswer.Report] {
        guard canReport else { return [] }
        let words = AnswerReport.words(for: design, look: designs.look)
        return (designs.made.isMadeByAI ? [.init(id: .design, name: "Report this design") { act(.report(.design, words)) }] : [])
            + (background.isEmpty ? [] : [.init(id: .background, name: "Report this background") { act(.report(.background, words)) }])
    }

    // MARK: The background

    private var pictures: DesignPictures { draft.chats.pictures }
    private var place: DesignPictures.Place { .init(message: message, index: designs.index) }
    private var picture: DesignPictures.Picture? { pictures.picture(place) }
    private var background: String { picture?.address ?? "" }
    private var isPainting: Bool { picture == .painting }

    private func paint(_ design: TemplateSpec) {
        answer = nil
        draft.chats.whenDesignsAllowed(draft.chatReach) { [pictures, place, look = designs.look] reach in
            guard let paint = reach.paint else { return }
            Task { await pictures.paint(place) { try await paint(look, design) } }
        }
    }

    private func choose(_ index: Int) {
        answer = nil
        act(.choose(index, in: message))
    }

    private func use(_ design: TemplateSpec) async {
        guard !isSaving else { return }
        isSaving = true
        answer = nil
        defer { isSaving = false }
        do {
            try await draft.useForNewInvoices(design, background: background)
            uses += 1
            answer = SettingsAnswer(words: String(localized: "\(design.name) is now your invoice design."))
        } catch { answer = SettingsAnswer(words: error.localizedDescription, isProblem: true) }
    }
}

private struct DesignRow: View {
    let design: TemplateSpec
    let isChosen: Bool

    var body: some View {
        HStack(spacing: 12) {
            HStack(spacing: -6) {
                ForEach([design.palette.primary, design.palette.metal, design.palette.paper], id: \.self) { ink in
                    Circle().fill(Color(hex: ink)).overlay { Circle().strokeBorder(Look.hairlineStrong, lineWidth: 1) }.frame(width: 18, height: 18)
                }
            }
            .accessibilityHidden(true)
            Text(verbatim: design.name).vayadFont(.callout, .medium).foregroundStyle(Look.ink).multilineTextAlignment(.leading)
            Spacer(minLength: 0)
            if isChosen { VayadIcon(.check, size: 18).foregroundStyle(Look.ink) }
        }
        .padding(.horizontal, 16).padding(.vertical, 8)
        .frame(minHeight: Look.control)
        .contentShape(Rectangle())
    }
}
