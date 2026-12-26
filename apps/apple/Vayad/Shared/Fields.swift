import SwiftUI

extension View {
    /// The box of every field, choice and search: one height, corner, fill and inner space. A mistake draws its edge red.
    func fieldBox(isWrong: Bool = false, trailing: CGFloat = 14) -> some View {
        let box = RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous)
        return padding(.leading, 14).padding(.trailing, trailing)
            .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
            .background(Look.raised, in: box)
            .overlay { if isWrong { box.strokeBorder(Look.late, lineWidth: 1.5) } }
    }
}

/// A name above its box, like the forms of the web app, so the name stays while someone types. The field itself keeps
/// the name for VoiceOver. `problem` replaces the note and makes the box red.
///
///     NamedField(name: "Client name", problem: isEmpty ? Text("Enter a client name.") : nil) {
///         TextField("Client name", text: $name, prompt: Text(verbatim: ""))
///     }
struct NamedField<Field: View>: View {
    private let name: Text
    private let note: Text?
    private let problem: Text?
    private let field: () -> Field

    init(name: LocalizedStringKey, note: Text? = nil, problem: Text? = nil, @ViewBuilder field: @escaping () -> Field) {
        self.init(Text(name), note: note, problem: problem, field: field)
    }

    init(_ name: Text, note: Text? = nil, problem: Text? = nil, @ViewBuilder field: @escaping () -> Field) {
        self.name = name
        self.note = note
        self.problem = problem
        self.field = field
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            name.fieldName()
            field().textFieldStyle(.plain).vayadFont(.body).foregroundStyle(Look.ink).fieldBox(isWrong: problem != nil)
            if let problem { problem.vayadFont(.footnote).foregroundStyle(Look.late) }
            else if let note { note.vayadFont(.footnote).foregroundStyle(Look.muted) }
        }
    }
}

extension Text {
    /// The words above a box. The box says them to VoiceOver.
    func fieldName() -> some View {
        vayadFont(.footnote, .medium).foregroundStyle(Look.inkSoft).accessibilityHidden(true)
    }
}

/// A day in the same box as the other fields.
struct DateField: View {
    let name: LocalizedStringKey
    @Binding var day: Date
    var days: ClosedRange<Date> = Date.distantPast...Date.distantFuture

    var body: some View {
        NamedField(name: name) { DatePicker(name, selection: $day, in: days, displayedComponents: .date).labelsHidden() }
    }
}

extension View {
    /// A long list to choose one thing from: the page's own colour, and a search field that stays.
    func searchPage(_ words: Binding<String>, _ prompt: LocalizedStringKey) -> some View {
        #if os(iOS)
        let place = SearchFieldPlacement.navigationBarDrawer(displayMode: .always)
        #else
        let place = SearchFieldPlacement.automatic
        #endif
        return scrollContentBackground(.hidden).readingWidth().background(Look.canvas).searchable(text: words, placement: place, prompt: Text(prompt))
    }
}

/// The search of the list under it. It says what it searches, so it needs no name above it.
struct SearchBox: View {
    private let prompt: LocalizedStringKey
    @Binding private var words: String

    init(_ prompt: LocalizedStringKey, words: Binding<String>) {
        self.prompt = prompt
        _words = words
    }

    var body: some View {
        HStack(spacing: 8) {
            VayadIcon(.find, size: 18).foregroundStyle(Look.muted)
            TextField(prompt, text: $words, prompt: Text(prompt).foregroundStyle(Look.muted))
                .textFieldStyle(.plain).vayadFont(.body).autocorrectionDisabled().submitLabel(.search)
            if !words.isEmpty { IconButton("Clear search", icon: .close) { words = "" } }
        }
        .fieldBox(trailing: words.isEmpty ? 14 : 2)
    }
}

#if DEBUG
#Preview("Fields") {
    ScrollView {
        VStack(alignment: .leading, spacing: 16) {
            SearchBox("Search clients", words: .constant(""))
            NamedField(name: "Client name") { TextField("Client name", text: .constant("Dirk"), prompt: Text(verbatim: "")) }
            NamedField(name: "Email address", problem: Text("Check the email address.")) {
                TextField("Email address", text: .constant("dirk@"), prompt: Text(verbatim: "client@example.com").foregroundStyle(Look.muted))
            }
            DateField(name: "Due date", day: .constant(Date()))
        }
        .card().padding()
    }
    .background(Look.canvas)
    .vayadLook()
}
#endif
