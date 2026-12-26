import SwiftUI

/// The groups of one page of Settings, on the page's own colour.
struct SettingsForm<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        Form { content() }
            .formStyle(.grouped)
            .scrollContentBackground(.hidden)
            .readingWidth()
            // Behind the keyboard too, so a sheet with a search field has one colour.
            .background { Look.canvas.ignoresSafeArea() }
            .scrollDismissesKeyboard(.interactively)
    }
}

extension View {
    /// The name of a sheet, small and in the middle.
    func sheetTitle(_ title: Text) -> some View {
        #if os(iOS)
        return navigationTitle(title).navigationBarTitleDisplayMode(.inline)
        #else
        return navigationTitle(title)
        #endif
    }
}

/// Rows that belong together, with their name above and one sentence below when it helps.
struct SettingsGroup<Content: View>: View {
    private let title: Text?
    private let note: Text?
    private let content: () -> Content

    init(_ title: LocalizedStringKey? = nil, note: LocalizedStringKey? = nil, @ViewBuilder content: @escaping () -> Content) {
        self.init(title: title.map { Text($0) }, note: note.map { Text($0) }, content: content)
    }

    init(title: Text?, note: Text? = nil, @ViewBuilder content: @escaping () -> Content) {
        self.title = title
        self.note = note
        self.content = content
    }

    var body: some View {
        Section {
            content()
        } header: {
            if let title { title.vayadFont(.headline).foregroundStyle(Look.ink).textCase(nil) }
        } footer: {
            if let note { note.vayadFont(.footnote).foregroundStyle(Look.muted) }
        }
        .listRowBackground(Look.surface)
    }
}

/// One fact: what it is, and how it is now. The answer moves below its name at the largest text sizes.
struct FactRow: View {
    private let name: Text
    private let value: Text

    init(_ name: LocalizedStringKey, _ value: LocalizedStringKey) {
        self.name = Text(name)
        self.value = Text(value)
    }

    init(_ name: LocalizedStringKey, verbatim value: String) {
        self.name = Text(name)
        self.value = Text(verbatim: value)
    }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: 16) {
                name.vayadFont(.subheadline).foregroundStyle(Look.muted).lineLimit(1)
                Spacer(minLength: 0)
                value.vayadFont(.subheadline, .medium).lineLimit(1)
            }
            VStack(alignment: .leading, spacing: 2) {
                name.vayadFont(.subheadline).foregroundStyle(Look.muted)
                value.vayadFont(.subheadline, .medium)
            }
        }
        .foregroundStyle(Look.ink)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// Longer words in a group, in the size people read.
struct SettingsText: View {
    private let words: Text

    init(_ words: LocalizedStringKey) { self.words = Text(words) }
    init(verbatim words: String) { self.words = Text(verbatim: words) }

    var body: some View {
        words.vayadFont(.callout).foregroundStyle(Look.inkSoft).fixedSize(horizontal: false, vertical: true)
    }
}

/// What came of something the person just did. VoiceOver reads it at once.
struct SettingsAnswer: Equatable {
    var words: String
    var isProblem = false
}

struct SettingsAnswerLine: View {
    let answer: SettingsAnswer

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            VayadIcon(answer.isProblem ? .alertCircle : .checkCircle, size: 18)
            Text(verbatim: answer.words).vayadFont(.subheadline).fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(answer.isProblem ? Look.late : Look.paid)
        .accessibilityElement(children: .combine)
        .onAppear { say() }
        .onChange(of: answer) { say() }
    }

    private func say() { AccessibilityNotification.Announcement(answer.words).post() }
}
