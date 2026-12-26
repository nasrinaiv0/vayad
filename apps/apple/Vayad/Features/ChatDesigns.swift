import SwiftUI

/// Three templates made from a description: look at one, then make it the invoice design.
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
                DesignPaper(design: design, content: sample, isLocked: !draft.premium)
                    .aspectRatio(1 / Self.tall, contentMode: .fit).frame(maxWidth: Self.width)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(Text("\(design.name) invoice design preview"))
                choices
                actions(design)
                if let answer { SettingsAnswerLine(answer: answer) }
                if designs.made.isMadeByAI, canReport {
                    MoreForAnswer(name: "More for this design", reportName: "Report this design") {
                        act(.report(.design, AnswerReport.words(for: design, look: designs.look)))
                    }
                }
            }
            .sensoryFeedback(.success, trigger: uses)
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
            Button(isSaving ? "Saving…" : "Use for my invoices") { Task { await use(design) } }.buttonStyle(.vayadPrimary).disabled(isSaving)
        } else {
            Button("Compare plans") { act(.plans) }.buttonStyle(.vayadPrimary)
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
            try await draft.useForNewInvoices(design)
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
