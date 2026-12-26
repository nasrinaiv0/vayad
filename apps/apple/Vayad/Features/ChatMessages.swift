import SwiftUI

/// The messages of a chat, what Aries is doing, and the question before anything goes to the AI provider.
struct ChatMessages: View {
    let chats: ChatStore
    let reach: ChatReach
    /// A signed-in person can report what AI wrote.
    let canReport: Bool
    let act: (ChatAct) -> Void
    /// On an iPad a line stays short enough to read. The message bar under it is as wide.
    static let widest: CGFloat = 580
    private static let question = "question"
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize

    /// What decides where the conversation stands.
    private struct Moment: Equatable {
        let last: ChatMessage.ID?, work: ChatStore.Work?, asks: Bool
    }

    private var messages: [ChatMessage] { chats.current.messages }
    private var isDesign: Bool { chats.current.mode == .design && reach.draw != nil }

    var body: some View {
        ScrollViewReader { page in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 24) {
                    ForEach(messages) { message in row(message) }
                    ending
                    if isDesign, typeSize.isAccessibilitySize { DesignNotice() }
                }
                .padding(.horizontal, 16).padding(.vertical, 20)
                .frame(maxWidth: Self.widest).frame(maxWidth: .infinity)
            }
            .modifier(StartsAtTheEnd())
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: Moment(last: messages.last?.id, work: chats.work, asks: chats.asksAboutAI(reach))) {
                // The last question moves to the top, or as far as the conversation is long, so an answer reads from its start.
                guard let asked = messages.last(where: \.isPerson)?.id else { return }
                withAnimation(reduceMotion ? nil : .easeOut(duration: 0.25)) { page.scrollTo(asked, anchor: .top) }
            }
            // The button of a design can stand far above the question.
            .onChange(of: chats.asksAboutDesigns) { _, asks in
                if asks { withAnimation(reduceMotion ? nil : .easeOut(duration: 0.25)) { page.scrollTo(Self.question, anchor: .bottom) } }
            }
        }
        .onChange(of: messages.last?.id) { announce() }
    }

    private func row(_ message: ChatMessage) -> some View {
        MessageRow(message: message, isLatest: message.id == messages.last?.id, isBusy: chats.work != nil,
                   isFirstByAI: message.id == messages.first(where: \.isWrittenByAI)?.id, offersAI: chats.offersAI(reach), canReport: canReport, act: act)
    }

    @ViewBuilder private var ending: some View {
        if let work = chats.work {
            Working(work: work)
        } else if chats.asksAboutAI(reach) {
            question("Let Aries AI answer?", .answers) { act(.allowAI) } later: { act(.notNow) }
        } else if chats.asksAboutDesigns {
            question("Let AI make the design?", .designs) { act(.allowDesigns) } later: { act(.noDesigns) }.id(Self.question)
        } else if chats.isUnanswered(reach) {
            VStack(alignment: .leading, spacing: 12) {
                Text("This wasn’t answered yet.").vayadFont(.body).foregroundStyle(Look.ink)
                Button("Answer it now") { act(.again) }.buttonStyle(.vayadQuiet)
            }
        }
    }

    private func question(_ title: LocalizedStringKey, _ use: AiConsent.Use, allow: @escaping () -> Void, later: @escaping () -> Void) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(title).vayadFont(.title3).foregroundStyle(Look.ink).accessibilityAddTraits(.isHeader)
            AiConsentQuestion(use, allow: allow, later: later)
        }
        .card().frame(maxWidth: 520)
    }

    /// Someone who hears the screen learns that the answer is there.
    private func announce() {
        guard let last = messages.last, !last.isPerson else { return }
        if case .designs = last.content { return AccessibilityNotification.Announcement(String(localized: "Three designs are ready.")).post() }
        AccessibilityNotification.Announcement(last.text).post()
    }
}

/// A long chat opens at its newest message, and a short one begins at the top.
private struct StartsAtTheEnd: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 18.0, macOS 15.0, *) {
            content.defaultScrollAnchor(.bottom).defaultScrollAnchor(.top, for: .alignment)
        } else { content.defaultScrollAnchor(.bottom) }
    }
}

/// Says that Aries is busy, and with what.
private struct Working: View {
    let work: ChatStore.Work

    var body: some View {
        HStack(spacing: 10) {
            ProgressView().controlSize(.small)
            words.vayadFont(.body).foregroundStyle(Look.inkSoft)
        }
        .frame(minHeight: 28)
        .accessibilityElement(children: .combine)
    }

    private var words: Text {
        switch work {
        case .reading: Text("Reading on this device…")
        case .thinking: Text("Thinking…")
        case .designing: Text("Creating designs…")
        }
    }
}

private struct MessageRow: View {
    let message: ChatMessage
    let isLatest: Bool
    let isBusy: Bool
    let isFirstByAI: Bool
    let offersAI: Bool
    let canReport: Bool
    let act: (ChatAct) -> Void

    var body: some View {
        if case .person(let words) = message.content {
            PersonBubble(words: words)
        } else {
            VStack(alignment: .leading, spacing: 12) {
                content
                if isFirstByAI { SmallPrint("Written by AI. Check it before you use it.") }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text(verbatim: "Aries"))
        }
    }

    @ViewBuilder private var content: some View {
        switch message.content {
        case .person: EmptyView()
        case .answer(let answer):
            AnswerRow(answer: answer, isLatest: isLatest, isBusy: isBusy, offersAI: offersAI && isLatest, canReport: canReport, act: act)
        case .designs(let designs):
            DesignReply(message: message.id, designs: designs, canReport: canReport, act: act)
        case .problem(let words, let retry):
            Text(verbatim: words).vayadFont(.body).foregroundStyle(Look.ink)
            if let retry, isLatest { Button("Try again") { again(retry) }.buttonStyle(.vayadQuiet).disabled(isBusy) }
        }
    }

    private func again(_ retry: ChatMessage.Retry) {
        switch retry {
        case .ask: act(.again)
        case .design(let look): act(.design(look))
        }
    }
}

private struct PersonBubble: View {
    let words: String

    var body: some View {
        Text(verbatim: words).vayadFont(.body).foregroundStyle(Look.ink)
            .textSelection(.enabled)
            .padding(.horizontal, 16).padding(.vertical, 10)
            .background(Look.pressed, in: UnevenRoundedRectangle(
                topLeadingRadius: 22, bottomLeadingRadius: 22, bottomTrailingRadius: 6, topTrailingRadius: 22, style: .continuous))
            .padding(.leading, 48)
            .frame(maxWidth: .infinity, alignment: .trailing)
            .accessibilityLabel(Text("You: \(words)"))
    }
}

private struct AnswerRow: View {
    let answer: ChatMessage.Answer
    let isLatest: Bool
    let isBusy: Bool
    let offersAI: Bool
    let canReport: Bool
    let act: (ChatAct) -> Void

    var body: some View {
        if let note = answer.note { SmallPrint(verbatim: note) }
        AnswerWords(text: answer.text)
        if answer.source == .reader { SmallPrint("Read by Apple Intelligence on this device.") }
        if answer.nothingDone { SmallPrint(verbatim: AnswerCard.nothingDone) }
        if let card = answer.card {
            ChatCardView(card: card, isByAI: answer.source == .model, isLatest: isLatest, act: act).disabled(isBusy)
        } else if offersAI, answer.source == .device {
            Button("Ask Aries AI") { act(.askAI) }.buttonStyle(.vayadQuiet)
        }
        if answer.source == .model { MoreForAnswer(words: answer.words, reports: canReport ? [.init(id: .chat, name: "Report this") { act(.report(.chat, answer.words)) }] : []) }
    }
}

private struct AnswerWords: View {
    let text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(AnswerBlock.read(text).enumerated()), id: \.offset) { _, block in
                switch block {
                case .text(let words): Text(verbatim: words)
                case .list(let items): list(items)
                }
            }
        }
        .vayadFont(.body).foregroundStyle(Look.ink).lineSpacing(3)
        .textSelection(.enabled)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func list(_ items: [String]) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(verbatim: "•").foregroundStyle(Look.muted).accessibilityHidden(true)
                    Text(verbatim: item)
                }
            }
        }
    }
}

/// Copy or report something that AI made.
struct MoreForAnswer: View {
    struct Report: Identifiable {
        let id: AnswerReport.Feature
        let name: LocalizedStringKey
        let send: () -> Void
    }
    var name: LocalizedStringKey = "More for this answer"
    var words: String?
    let reports: [Report]
    @State private var copies = 0
    @State private var isCopied = false

    var body: some View {
        if words != nil || !reports.isEmpty {
            HStack(spacing: 4) {
                Menu {
                    if let words { Button { copy(words) } label: { Label("Copy", systemSized: .copy) } }
                    ForEach(reports) { report in Button(action: report.send) { Label(report.name, systemSized: .flag) } }
                } label: {
                    VayadIcon(.more, size: 20).foregroundStyle(Look.muted)
                        .frame(minWidth: Look.control, minHeight: Look.control).contentShape(Rectangle())
                }
                .menuStyle(.button).buttonStyle(.plain)
                .accessibilityLabel(name)
                if isCopied { SmallPrint("Copied") }
            }
            .padding(.leading, -12).padding(.vertical, -8)
            .sensoryFeedback(.success, trigger: copies)
            .task(id: copies) {
                guard copies > 0 else { return }
                try? await Task.sleep(for: .seconds(2))
                if !Task.isCancelled { isCopied = false }
            }
        }
    }

    private func copy(_ words: String) {
        Clipboard.copy(words)
        copies += 1
        isCopied = true
        AccessibilityNotification.Announcement(String(localized: "Copied")).post()
    }
}
