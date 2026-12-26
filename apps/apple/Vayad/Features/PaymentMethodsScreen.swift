import SwiftUI

/// How clients can pay: up to three ways, printed one below the other on new invoices. Every change is saved at once.
struct PaymentMethodsScreen: View {
    /// Opened from an invoice, which then follows the changes too.
    var changesInvoice = false
    @Environment(NativeAccount.self) private var account

    var body: some View {
        Group {
            if let draft = account.draft { OwnMethods(changesInvoice: changesInvoice).environment(draft) } else { Color.clear }
        }
        .background(Look.canvas)
        .innerPage("Payment methods")
    }
}

/// In setup nothing is in the account yet. The methods wait with the name and the rest until the last step saves them.
struct SetupPaymentMethods: View {
    let form: BusinessForm

    var body: some View {
        PaymentMethodList(business: form.profile) { form.profile.paymentMethods = $0 }
            .background(Look.canvas)
            .innerPage("Payment methods")
    }
}

private struct OwnMethods: View {
    let changesInvoice: Bool
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @State private var name = ""
    @State private var isSaving = false
    @State private var problem = ""

    var body: some View {
        Group {
            if account.premium, case .ready(let business) = draft.profile, draft.hasBusinessName {
                PaymentMethodList(business: business, saved: String(localized: "Payment methods saved"), save: save)
            } else {
                MethodPage { waiting }
            }
        }
        .task(id: account.premium) { await draft.follow(premium: account.premium, service: account.service) }
    }

    @ViewBuilder private var waiting: some View {
        if !account.premium {
            locked
        } else if case .failed(let message) = draft.profile {
            ErrorState(message: message) { await draft.loadProfile() }.card()
        } else if case .loading = draft.profile {
            LoadingRows(label: "Loading your payment methods", count: 2)
        } else {
            nameFirst
        }
    }

    /// What it does, and one way to get it. Methods from an earlier plan stay in the profile and aren't printed.
    private var locked: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label("QR codes and more ways to pay", icon: .lock).vayadFont(.headline)
            Text("With Premium, an invoice can show up to three payment methods, each with its own QR code. On Free, you can write how to pay you on the invoice itself.")
            Text("Had Premium before? The methods you saved come back with it.")
            NavigationLink { PlanView() } label: { Text("Compare plans") }.buttonStyle(.vayadQuiet)
        }
        .vayadFont(.callout)
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private var nameFirst: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Add your name or logo first. Then your payment methods print on every new invoice.").vayadFont(.callout)
            FieldRow("Your name or your business", text: $name, prompt: "NasrinAI Software Development", kind: .name)
            if !problem.isEmpty { Text(verbatim: problem).vayadFont(.subheadline).foregroundStyle(Look.late) }
            Button("Save") { Task { await keepName() } }.buttonStyle(.vayadPrimary).disabled(isSaving || name.trimmed.isEmpty)
        }
        .card()
    }

    private func keepName() async {
        isSaving = true
        problem = ""
        defer { isSaving = false }
        do { try await draft.changeBusiness { $0.name = name.trimmed } } catch { problem = error.localizedDescription }
    }

    private func save(_ next: [PaymentMethod]) async throws {
        let before = draft.profile.profile?.paymentMethods ?? []
        try await draft.changeBusiness { $0.paymentMethods = next }
        if changesInvoice { draft.fields.follow(saved: before, to: next) }
    }
}

private struct MethodPage<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) { content() }
                .frame(maxWidth: 640, alignment: .leading)
                .padding(16)
                .frame(maxWidth: .infinity)
        }
    }
}

/// The methods, and what can be done about them. `save` gets the whole list after every change.
private struct PaymentMethodList: View {
    let business: BusinessProfile?
    /// Said after a change that shows in no other way. Nil while nothing goes to the account.
    var saved: String?
    let save: ([PaymentMethod]) async throws -> Void
    @State private var editing: Editing?
    @State private var said: Said?
    @State private var isSaving = false

    private struct Editing: Identifiable {
        let id = UUID()
        /// The place of the method in the list, or nil for a new one.
        let index: Int?
        let method: PaymentMethod?
    }
    private struct Said {
        let id = UUID()
        let words: String
        var isProblem = false
        /// The list from before, when it can come back.
        var undo: [PaymentMethod]?
    }

    private var methods: [PaymentMethod] { business?.paymentMethods ?? [] }

    var body: some View {
        MethodPage { list }
            .safeAreaInset(edge: .bottom) { if let said { note(said) } }
            .sheet(item: $editing) { editing in
                PaymentMethodForm(method: editing.method) { method in
                    var next = methods
                    if let index = editing.index, next.indices.contains(index) { next[index] = method } else { next.append(method) }
                    return await take(next, says: saved)
                }
            }
    }

    private func note(_ said: Said) -> some View {
        NoteBar(text: said.words, icon: said.isProblem ? .alertCircle : .check,
                undo: said.undo.map { list in { change(list, says: saved) } }) { self.said = nil }
            .id(said.id).padding(.horizontal, 16).padding(.bottom, 8)
    }

    @ViewBuilder private var list: some View {
        Text("Up to three, one below the other, on every new invoice.").vayadFont(.subheadline).foregroundStyle(Look.muted)
        if let bank = business.flatMap(PaymentMethod.init(bankOf:)) { bankOffer(bank) }
        ForEach(Array(methods.enumerated()), id: \.offset) { index, method in
            PaymentMethodCard(method: method, index: index, count: methods.count) {
                editing = Editing(index: index, method: method)
            } move: { move(index, by: $0) } remove: { remove(index) }
        }
        .disabled(isSaving)
        if methods.count < PaymentMethod.most {
            Button { editing = Editing(index: nil, method: nil) } label: {
                Label(methods.isEmpty ? "Add a payment method" : "Add another", icon: .plus).frame(maxWidth: .infinity)
            }
            .buttonStyle(.vayadQuiet).disabled(isSaving)
        } else {
            small("Three is the most one invoice can show.")
        }
        small("Clients pay you directly. Vayad prints your codes and never handles the money.")
        if business?.design == nil, methods.contains(where: { $0.code != nil }) {
            small("The Standard design prints the details without the QR codes. The premium designs print both.")
        }
    }

    private func small(_ words: LocalizedStringKey) -> some View {
        Text(words).vayadFont(.footnote).foregroundStyle(Look.muted).fixedSize(horizontal: false, vertical: true)
    }

    private func bankOffer(_ bank: PaymentMethod) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                let name = business?[.bankName] ?? ""
                (name.isEmpty ? Text("Your bank details") : Text(verbatim: name)).vayadFont(.headline)
                Text(methods.isEmpty ? "Printed until you add a method." : "Not printed while you use the methods below.")
                    .vayadFont(.subheadline).foregroundStyle(Look.muted)
            }
            Button("Add as a method") { change([bank] + methods, says: saved) }
                .buttonStyle(.vayadQuiet).disabled(isSaving)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private func remove(_ index: Int) {
        guard methods.indices.contains(index) else { return }
        var next = methods
        let gone = next.remove(at: index)
        change(next, says: String(localized: "\(gone.name) removed"), undo: methods)
    }

    private func move(_ index: Int, by step: Int) {
        let place = index + step
        guard methods.indices.contains(index), methods.indices.contains(place) else { return }
        var next = methods
        next.swapAt(index, place)
        change(next, says: String(localized: "\(next[place].name) is now \(place + 1) of \(next.count)"))
    }

    private func change(_ next: [PaymentMethod], says words: String?, undo: [PaymentMethod]? = nil) {
        Task {
            if let problem = await take(next, says: words, undo: undo) { said = Said(words: problem, isProblem: true) }
        }
    }

    /// Returns what went wrong, or nil.
    private func take(_ next: [PaymentMethod], says words: String?, undo: [PaymentMethod]? = nil) async -> String? {
        guard !isSaving else { return String(localized: "Another change is still being saved. Try again in a moment.") }
        isSaving = true
        defer { isSaving = false }
        do {
            try await save(next)
            said = words.map { Said(words: $0, undo: undo) }
            return nil
        } catch { return error.localizedDescription }
    }
}

/// One way to pay, as it is printed, with what can be done about it.
private struct PaymentMethodCard: View {
    let method: PaymentMethod
    let index, count: Int
    let edit: () -> Void
    let move: (Int) -> Void
    let remove: () -> Void
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        let layout = textSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12)) : AnyLayout(HStackLayout(alignment: .top, spacing: 14))
        VStack(alignment: .leading, spacing: 8) {
            layout {
                if let code = method.code { PayCodeImage(code: code, name: method.name) }
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: method.name).vayadFont(.headline)
                    if !method.details.isEmpty { Text(verbatim: method.details).vayadFont(.callout).foregroundStyle(Look.inkSoft) }
                    if let code = method.code { PayCodeFacts(code: code) }
                }
                .accessibilityElement(children: .combine)
            }
            HStack(spacing: 2) {
                Button(action: edit) { Label("Edit", icon: .pencil, size: 18) }
                    .buttonStyle(.plain).vayadFont(.callout, .semibold).frame(minHeight: Look.control)
                    .accessibilityLabel("Edit \(method.name)")
                Spacer(minLength: 0)
                if count > 1 {
                    IconButton("Move \(method.name) up", icon: .chevronUp) { move(-1) }.disabled(index == 0)
                    IconButton("Move \(method.name) down", icon: .chevronDown) { move(1) }.disabled(index == count - 1)
                }
                IconButton("Remove \(method.name)", icon: .trash, action: remove)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }
}
