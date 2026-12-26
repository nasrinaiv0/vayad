import SwiftUI

/// When it is issued, when it is due, and the currency of every amount.
struct DatesPage: View {
    @Environment(DraftStore.self) private var draft

    var body: some View {
        @Bindable var draft = draft
        Form {
            Section {
                DatePicker("Issue date", selection: $draft.issueDate, displayedComponents: .date).frame(minHeight: Look.control)
                Picker("Payment terms", selection: $draft.termsDays) {
                    ForEach(DraftContent.terms, id: \.self) { days in Text(verbatim: DraftForm.terms(days)).tag(days) }
                }
                .frame(minHeight: Look.control)
                LabeledContent("Due", value: Dates.long(draft.form.due)).frame(minHeight: Look.control)
            } footer: {
                if let asked = draft.askedDays { Text("You asked for \(asked) days. This is the next choice Vayad has.") }
            }
            .listRowBackground(Look.surface)
            Section { DraftCurrencyPicker(selection: $draft.currency) } footer: {
                Text("Prices keep their numbers. Vayad does not convert them.")
            }
            .listRowBackground(Look.surface)
        }
        .editorPage("Dates and currency")
    }
}

/// Notes, and terms and policies.
struct NotesPage: View {
    @Environment(DraftStore.self) private var draft
    @State private var choosesTerms = false

    var body: some View {
        @Bindable var draft = draft
        Form {
            Section {
                FieldRow("Notes", text: $draft.notes, prompt: "A thank-you or anything your client should know", lines: 3...8)
            }
            .listRowBackground(Look.surface)
            Section {
                FieldRow("Terms and policies", text: $draft.fields.policies, prompt: "Such as when payment is due", lines: 4...12)
                Button { choosesTerms = true } label: { VayadRow("Choose ready-made terms", icon: .fileAdd, opens: true) }.buttonStyle(.plain)
            }
            .listRowBackground(Look.surface)
        }
        .editorPage("Notes and terms")
        .sheet(isPresented: $choosesTerms) {
            TermsSheet(text: draft.fields.policies, business: draft.profile.profile?.category ?? .other) { draft.fields.policies = $0 }
                .modifier(AppLockPrivacyCover())
        }
    }
}

/// How the client pays: the saved methods, on or off for this invoice, and a line of the person's own.
struct PayPage: View {
    @Environment(DraftStore.self) private var draft

    private var saved: [PaymentMethod] { draft.profile.profile?.paymentMethods ?? [] }
    private var listed: [PaymentMethod] { saved + draft.fields.methods.filter { !saved.contains($0) } }

    var body: some View {
        @Bindable var draft = draft
        Form {
            if draft.premium {
                if !listed.isEmpty {
                    Section { ForEach(listed, id: \.self) { method in row(method) } }.listRowBackground(Look.surface)
                }
                Section {
                    NavigationLink { PaymentMethodsScreen(changesInvoice: true) } label: {
                        Label(saved.isEmpty ? "Add a payment method" : "Edit payment methods", icon: saved.isEmpty ? .plus : .pencil).frame(minHeight: Look.control)
                    }
                } footer: { Text("Saved to your business for every new invoice.") }
                .listRowBackground(Look.surface)
                Section {
                    FieldRow("Anything else about paying", text: extra, prompt: "Bank details or a reference to use", lines: 3...8)
                }
                .listRowBackground(Look.surface)
            } else {
                Section {
                    FieldRow("Payment instructions", text: $draft.fields.payment, prompt: "Bank details or a reference to use", lines: 3...8)
                }
                .listRowBackground(Look.surface)
                Section {
                    Label(draft.fields.methods.isEmpty ? "QR codes and saved payment methods are part of Premium."
                          : "Your saved payment methods stay with this invoice. They print again with Premium.", icon: .lock)
                        .vayadFont(.subheadline).foregroundStyle(Look.inkSoft)
                    NavigationLink("Compare plans") { PlanView() }.frame(minHeight: Look.control)
                }
                .listRowBackground(Look.surface)
            }
        }
        .editorPage("How to pay")
    }

    private func row(_ method: PaymentMethod) -> some View {
        let on = draft.fields.methods.contains(method), full = !on && draft.fields.methods.count >= PaymentMethod.most
        return Toggle(isOn: Binding { on } set: { use(method, $0) }) {
            VayadRow(Text(verbatim: method.name), detail: detail(method, full: full), icon: method.code == nil ? .card : .qrCode)
        }
        .disabled(full)
    }

    private func detail(_ method: PaymentMethod, full: Bool) -> Text {
        if full { return Text("Three is the most one invoice can show.") }
        return method.details.isEmpty ? Text("Prints a QR code") : Text(verbatim: method.details)
    }

    /// The order stays the one of the saved list.
    private func use(_ method: PaymentMethod, _ on: Bool) {
        let used = draft.fields.methods
        draft.fields.pay(with: listed.filter { $0 == method ? on : used.contains($0) }, extra: draft.fields.extraWords)
    }

    private var extra: Binding<String> {
        Binding { draft.fields.extraWords } set: { text in
            draft.fields.pay(with: draft.fields.methods, extra: text.fitted(to: draft.fields.extraLimit))
        }
    }
}

/// Who the invoice is from, its numbers, and fields of the person's own.
struct SenderPage: View {
    @Environment(DraftStore.self) private var draft
    /// The name of a field that was typed but not added yet.
    @State private var newField = ""
    @State private var logo: InvoiceLogo?

    private var names: [String] { draft.fields.custom.keys.sorted() }
    private var free: Bool { !newField.trimmed.isEmpty && !names.contains(newField.trimmed) && names.count < 16 }

    var body: some View {
        @Bindable var draft = draft
        Form {
            Section {
                FieldRow("Draft number", text: $draft.fields.number, kind: .code)
                FieldRow("Reference", text: $draft.fields.reference, kind: .code)
            } footer: { Text("These details change on this invoice only.") }
            .listRowBackground(Look.surface)
            Section("Sender") {
                LogoPicker(logo: Binding { logo } set: { logo = $0; draft.useLogo($0) })
                FieldRow("Business name or your name", text: $draft.fields.sender.name, kind: .name)
                PartyFields(party: $draft.fields.sender)
            }
            .listRowBackground(Look.surface)
            Section("Custom fields") {
                ForEach(names, id: \.self) { name in
                    FieldRow(Text(verbatim: name), text: value(name))
                        .swipeActions { Button(role: .destructive) { draft.fields.custom[name] = nil } label: { Label("Remove", systemSized: .trash) } }
                }
                if names.count < 16 {
                    FieldRow("New field name", text: $newField).onSubmit(add)
                    Button("Add custom field", action: add).disabled(!free).frame(minHeight: Look.control)
                }
            }
            .listRowBackground(Look.surface)
        }
        .onAppear { logo = draft.fields.look.logo_png.flatMap { DraftImage.logo($0) }.flatMap { InvoiceLogo($0) } }
        .editorPage("Sender and references")
    }

    private func value(_ name: String) -> Binding<String> {
        Binding { draft.fields.custom[name] ?? "" } set: { draft.fields.custom[name] = $0.fitted(to: 1000) }
    }

    private func add() {
        guard free else { return }
        draft.fields.custom[newField.trimmed.fitted(to: 64)] = ""
        newField = ""
    }
}
