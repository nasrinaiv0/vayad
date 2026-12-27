import SwiftUI

/// The whole message: the person's words on top, and below them the facts that Vayad keeps right. An invoice and a
/// reminder share it.
struct MessageLetter: View {
    @Binding var words: String
    let message: InvoiceMessage
    let app: SendWay.App
    let client: ClientCard
    /// Opens with the keyboard, for someone who came to change the words.
    var startsTyping = false
    @FocusState private var isTyping: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Your message").fieldName()
                letter
            }
            if case .open(let opening) = way, message.changes(words, in: app, to: client) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Your client reads").vayadFont(.footnote, .medium).foregroundStyle(Look.inkSoft)
                    Text(verbatim: opening.text).vayadFont(.body).textSelection(.enabled)
                }
                .accessibilityElement(children: .combine)
            }
            if let note { Text(verbatim: note).vayadFont(.footnote).foregroundStyle(way.opens ? Look.muted : Look.late) }
        }
        .onAppear { if startsTyping { isTyping = true } }
    }

    private var letter: some View {
        VStack(alignment: .leading, spacing: 12) {
            TextField("Your message", text: $words, prompt: Text(verbatim: ""), axis: .vertical).textFieldStyle(.plain).lineLimit(3...12).focused($isTyping)
                .onChange(of: words) { words = words.fitted(to: ReminderDraft.longest) }
            Divider().overlay(Look.hairline)
            VStack(alignment: .leading, spacing: 8) {
                Text(verbatim: message.added(app, to: client)).foregroundStyle(Look.inkSoft)
                Label("Vayad adds this part.", icon: .lock, size: 15).vayadFont(.footnote).foregroundStyle(Look.muted)
            }
            .accessibilityElement(children: .combine)
        }
        .vayadFont(.body)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Look.raised, in: RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous))
    }

    private var way: SendWay { message.way(app, to: client, saying: words) }
    private var note: String? {
        switch way {
        case .missing(let missing): missing.words
        case .phoneOnly: String(localized: "This app opens only on a phone. Choose another app.")
        case .open(let opening): message.note(app, opening, hasWindow: app == .sms && TextMessageSheet.isAvailable)
        }
    }
}
