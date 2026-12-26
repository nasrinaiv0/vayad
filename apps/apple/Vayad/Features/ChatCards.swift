import SwiftUI

/// What an answer suggests, with one button. Nothing happens before the person presses it.
struct ChatCardView: View {
    let card: ChatCard
    let isByAI: Bool
    /// Only the newest card has the main button, so one thing at a time stands out.
    let isLatest: Bool
    let act: (ChatAct) -> Void

    var body: some View {
        switch card {
        case .invoice(let idea): InvoiceCard(idea: idea, isByAI: isByAI, isLatest: isLatest) { act(.leave(.invoice(idea))) }
        case .blankInvoice: Button("New invoice") { act(.leave(.newInvoice)) }.buttonStyle(VayadActionStyle(primary: isLatest))
        case .terms(let options): TermsCards(options: options) { act(.leave(.terms($0))) }
        case .design(let look):
            CardFrame(title: "Invoice design", button: "See designs", isLatest: isLatest) { act(.design(look)) } content: {
                Text(verbatim: look).vayadFont(.body).foregroundStyle(Look.ink).fixedSize(horizontal: false, vertical: true)
            } note: { DesignNotice() }
        case .reminders(let steps):
            CardFrame(title: "Reminder plan", button: "Open Automation", isLatest: isLatest) { act(.leave(.page(.automation))) } content: {
                ReminderSteps(steps: steps)
            } note: { SmallPrint("Nothing is scheduled from this chat.") }
        case .page(let page): Button(name(of: page)) { act(.leave(.page(page))) }.buttonStyle(.vayadQuiet)
        }
    }

    private func name(of page: AnswerCard.Page) -> LocalizedStringKey {
        switch page {
        case .invoices: "Show invoices"
        case .clients: "Show clients"
        case .templates: "Browse templates"
        case .automation: "Open Automation"
        }
    }
}

/// One card for everything an answer suggests: what it is, the button, and a note when something needs saying first.
private struct CardFrame<Content: View, Note: View>: View {
    let title: LocalizedStringKey
    let button: LocalizedStringKey
    let isLatest: Bool
    let action: () -> Void
    @ViewBuilder let content: () -> Content
    @ViewBuilder let note: () -> Note

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).vayadFont(.footnote, .semibold).foregroundStyle(Look.muted).accessibilityAddTraits(.isHeader)
            content()
            Button(action: action) { Text(button).frame(maxWidth: .infinity) }.buttonStyle(VayadActionStyle(primary: isLatest))
            note()
        }
        .card().frame(maxWidth: 460, alignment: .leading)
    }
}

private struct ReminderSteps: View {
    let steps: [AnswerCard.Reminder]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(steps.enumerated()), id: \.offset) { _, step in
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Circle().fill(Look.ink).frame(width: 7, height: 7).accessibilityHidden(true)
                    Text(verbatim: step.words).vayadFont(.body).foregroundStyle(Look.ink)
                }
            }
        }
    }
}

/// The invoice as Aries understood it. What is missing is asked, never made up.
private struct InvoiceCard: View {
    let idea: InvoiceIdea
    let isByAI: Bool
    let isLatest: Bool
    let use: () -> Void
    @Environment(DraftStore.self) private var draft
    @Environment(NativeAccount.self) private var account
    @State private var amount = Amount.none

    private enum Amount: Equatable { case none, loading, ready(String), unavailable }

    var body: some View {
        CardFrame(title: "Invoice", button: "Use this", isLatest: isLatest, action: use) {
            client.vayadFont(.title3).foregroundStyle(Look.ink)
            ForEach(Array(idea.items.enumerated()), id: \.offset) { _, item in line(item) }
            if let days = idea.termsDays { Text(verbatim: DraftForm.terms(days)).vayadFont(.callout).foregroundStyle(Look.inkSoft) }
            if !idea.checks.isEmpty { questions }
        } note: { note }
        .task(id: idea) { await addUp() }
    }

    private var client: Text { idea.client.isEmpty ? Text("No client yet") : Text(verbatim: idea.client) }

    private func line(_ item: InvoiceIdea.Item) -> some View {
        Beside(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 2) {
                if !item.description.isEmpty { Text(verbatim: item.description).vayadFont(.body, .medium).foregroundStyle(Look.ink) }
                Text(verbatim: idea.sum(of: item, usual: draft.currency)).vayadFont(.footnote).foregroundStyle(Look.muted)
            }
        } trailing: { total }
        .accessibilityElement(children: .combine)
    }

    /// Only an answer of the AI service is added up here, and it always has one line.
    @ViewBuilder private var total: some View {
        switch amount {
        case .none: EmptyView()
        case .loading: ProgressView().controlSize(.small)
        case .ready(let words): Text(verbatim: words).vayadFont(.headline).foregroundStyle(Look.ink)
        case .unavailable: Text(verbatim: "—").vayadFont(.headline).foregroundStyle(Look.muted).accessibilityHidden(true)
        }
    }

    private var questions: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(idea.checks, id: \.self) { check in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    VayadIcon(.help, size: 16, relativeTo: .callout).foregroundStyle(Look.muted).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 3 }
                    Text(verbatim: check.question).vayadFont(.callout).foregroundStyle(Look.inkSoft).fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }

    private var note: some View {
        switch amount {
        case .ready, .loading: SmallPrint("Before tax. You can change everything in the editor.")
        case .unavailable: SmallPrint("The total couldn’t load. The editor works it out again.")
        case .none: SmallPrint("The editor adds it up, and you can change everything there.")
        }
    }

    /// What was read on this device stays here until the person uses it, so the editor adds it up then.
    private func addUp() async {
        guard isByAI, let grant = account.grant, idea.lines(usual: draft.currency) != nil else { return }
        amount = .loading
        do {
            let sum = try await account.service.subtotal(of: idea, usual: draft.currency, grant: grant)
            amount = sum.map { .ready($0) } ?? .none
        } catch { if !Task.isCancelled { amount = .unavailable } }
    }
}

/// Wording to choose from. The text lands where it can still be edited, in place of the text there or below it.
private struct TermsCards: View {
    let options: [AnswerCard.Terms]
    let use: (String) -> Void
    @Environment(DraftStore.self) private var draft

    var body: some View {
        VStack(alignment: .leading, spacing: Look.gap) {
            ForEach(options, id: \.self) { option in card(option) }
            SmallPrint("General wording, not legal advice. It goes on your open invoice, where you can edit it.")
        }
        .frame(maxWidth: 520, alignment: .leading)
    }

    private func card(_ option: AnswerCard.Terms) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(verbatim: option.title).vayadFont(.headline).foregroundStyle(Look.ink).accessibilityAddTraits(.isHeader)
            Text(verbatim: option.text).vayadFont(.callout).foregroundStyle(Look.inkSoft).textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Look.gap) { buttons(option) }
                VStack(alignment: .leading, spacing: Look.gap) { buttons(option) }
            }
        }
        .card()
    }

    @ViewBuilder private func buttons(_ option: AnswerCard.Terms) -> some View {
        let own = draft.fields.policies
        Button(own.trimmed == option.text ? "In use" : "Use this") { use(option.text) }
            .buttonStyle(.vayadQuiet).accessibilityHint(option.title)
        if let both = TermsWording.adding(option.text, below: own) {
            Button("Add below mine") { use(both) }.buttonStyle(.vayadQuiet).accessibilityHint(option.title)
        }
    }
}
