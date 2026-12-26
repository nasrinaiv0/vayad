import SwiftUI

/// The number of this invoice. A new invoice gets the next one by itself, and any other can be typed.
struct NumberPage: View {
    @Environment(DraftStore.self) private var draft
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        Form {
            Section {
                FieldRow(Text("Invoice number"), text: number, prompt: prompt, kind: .code, problem: used)
            } footer: { hint }
            .listRowBackground(Look.surface)
            if let next = draft.offeredNumber {
                Section {
                    Button {
                        draft.use(number: next)
                        dismiss()
                    } label: {
                        Text(draft.isNumberUsed ? "Use \(next)" : "Add number \(next)").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.vayadPrimary)
                }
                .listRowBackground(Color.clear).listRowInsets(EdgeInsets())
            }
        }
        .editorPage("Invoice number")
        .task { await draft.countInvoices() }
    }

    private var number: Binding<String> {
        Binding { draft.fields.number } set: { draft.use(number: $0.fitted(to: InvoiceNumber.most)) }
    }

    /// The number that a new invoice gets when nothing is typed.
    private var prompt: Text { Text(verbatim: draft.isNew ? draft.nextNumber ?? "" : "") }

    private var used: Text? { draft.isNumberUsed ? Text("\(draft.usedNumber) is already used. Choose another number.") : nil }

    private var hint: some View {
        Group {
            if draft.isNumberUsed { EmptyView() }
            else if !draft.fields.number.trimmed.isEmpty { Text("The next invoice counts on from this number.") }
            else if draft.isNew { Text("The number is added when you save.") }
            else { Text("This invoice has no number.") }
        }
        .vayadFont(.footnote)
    }
}

/// The title of this invoice. The next new one starts with it too.
struct TitlePage: View {
    @Environment(DraftStore.self) private var draft

    var body: some View {
        Form { TitleChoice(title: draft.fields.title, note: "New invoices start with this title.") { draft.use(title: $0) } }
            .editorPage("Title")
    }
}

/// What is printed above the number: one of three usual titles, or the person's own words. Nil is the first one.
struct TitleChoice: View {
    let heading: LocalizedStringKey?
    let note: LocalizedStringKey?
    let choose: (String?) -> Void
    @State private var picked: String
    /// The field keeps a space at the end while it is typed. The invoice gets the words without it.
    @State private var words: String
    @FocusState private var isWriting: Bool

    private static let usual = [InvoiceWords.title, "Tax invoice", "Billing statement"], own = ""

    init(title: String?, heading: LocalizedStringKey? = nil, note: LocalizedStringKey? = nil, choose: @escaping (String?) -> Void) {
        self.heading = heading
        self.note = note
        self.choose = choose
        let isUsual = title.map { Self.usual.contains($0) } ?? true
        _picked = State(initialValue: isUsual ? title ?? InvoiceWords.title : Self.own)
        _words = State(initialValue: isUsual ? "" : title ?? "")
    }

    var body: some View {
        Section {
            Picker("Title", selection: $picked) {
                ForEach(Self.usual, id: \.self) { Text(verbatim: $0).tag($0) }
                Text("Your own words").tag(Self.own)
            }
            .pickerStyle(.inline).labelsHidden()
            .onChange(of: picked) { _, now in
                tell()
                // The field comes onto the page first.
                if now == Self.own { Task { isWriting = true } }
            }
            if picked == Self.own {
                FieldRow("Your own words", text: $words, prompt: "Invoice", focus: $isWriting)
                    .onChange(of: words) { _, typed in
                        words = typed.fitted(to: InvoiceWords.titleLimit)
                        tell()
                    }
            }
        } header: {
            if let heading { Text(heading).vayadFont(.headline).foregroundStyle(Look.ink).textCase(nil) }
        } footer: {
            VStack(alignment: .leading, spacing: 4) {
                if let note { Text(note) }
                Text("Some countries require certain words on an invoice.")
            }
            .vayadFont(.footnote).foregroundStyle(Look.muted)
        }
        .listRowBackground(Look.surface)
    }

    private func tell() {
        let title = picked == Self.own ? words.trimmed : picked
        choose(title.isEmpty || title == InvoiceWords.title ? nil : title)
    }
}
