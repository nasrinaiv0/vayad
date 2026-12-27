import SwiftUI

/// Adds, changes or deletes one client. Free contacts stay on this device. Premium keeps them in the account.
struct ClientEditor: View {
    enum Change { case saved(ClientCard), deleted }
    private enum Work { case save, delete }

    let card: ClientCard
    let isNew: Bool
    let done: (Change) -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var form: ClientForm
    @State private var problem: ClientForm.Problem?
    @State private var failure: LocalizedStringKey?
    @State private var working: Work?
    @State private var deleting = false
    @State private var choosesCountry = false
    @State private var showsMore: Bool

    init(card: ClientCard, isNew: Bool, done: @escaping (Change) -> Void) {
        self.card = card
        self.isNew = isNew
        self.done = done
        _form = State(initialValue: ClientForm(card))
        _showsMore = State(initialValue: !(card.messenger + card.instagram + card.telegram + card.channel).isEmpty || card.opted_out)
    }

    var body: some View {
        NavigationStack {
            SheetForm {
                NamedField(name: "Client name", problem: words(.name)) {
                    TextField("Client name", text: $form.name, prompt: Text(verbatim: "")).textContentType(.organizationName)
                }
                NamedField(name: "Email address (optional)", problem: words(.email)) {
                    TextField("Email address (optional)", text: $form.email, prompt: Text(verbatim: "")).textContentType(.emailAddress).typesAddress(.email)
                }
                phone
                more
                if !isNew {
                    Button { deleting = true } label: { Text(working == .delete ? "Deleting…" : "Delete client").frame(maxWidth: .infinity) }
                        .buttonStyle(.vayadDanger)
                }
            }
            .selectsNumbers()
            .formFoot {
                if let failure { Text(failure).vayadFont(.subheadline).foregroundStyle(Look.late) }
                Button { Task { await save() } } label: { Text(working == .save ? "Saving…" : "Save client").frame(maxWidth: .infinity) }
                    .buttonStyle(.vayadPrimary)
            }
            .disabled(working != nil)
            .navigationTitle(isNew ? "Add client" : "Client settings")
            .sheetClose { dismiss() }
            .navigationDestination(isPresented: $choosesCountry) { CallingCodeList(region: $form.region) }
            .confirmationDialog("Delete this client?", isPresented: $deleting, titleVisibility: .visible) {
                Button("Delete client", role: .destructive) { Task { await delete() } }
                Button("Keep client", role: .cancel) {}
            } message: { Text("Your invoices keep the name. You can’t undo this.") }
        }
        .interactiveDismissDisabled(working != nil || form != ClientForm(card))
        .presentationDragIndicator(.visible)
    }

    private var phone: some View {
        NamedField(name: "Phone (optional)", note: Text("For WhatsApp, Telegram and text messages."), problem: words(.phone)) {
            PhoneEntry(name: "Phone (optional)", region: form.region, number: $form.number) { choosesCountry = true }
        }
    }

    @ViewBuilder private var more: some View {
        DisclosureGroup(isExpanded: $showsMore) {
            VStack(alignment: .leading, spacing: 16) {
                Text("Type a username or paste a link to their profile.").vayadFont(.footnote).foregroundStyle(Look.muted)
                NamedField(name: "Messenger username", problem: words(.messenger)) { handle("Messenger username", $form.messenger) }
                NamedField(name: "Instagram username", problem: words(.instagram)) { handle("Instagram username", $form.instagram) }
                NamedField(name: "Telegram username", problem: words(.telegram)) { handle("Telegram username", $form.telegram) }
                ChoiceField(name: "They like best", choices: [ClientCard.App?.none] + ClientCard.App.allCases.map(Optional.some), current: form.preferred,
                            label: { $0?.label ?? String(localized: "No preference") }) { form.preferred = $0 }
                Toggle(isOn: $form.noReminders) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Don’t send reminders").vayadFont(.body)
                        Text("Vayad prepares no reminders for this client.").vayadFont(.footnote).foregroundStyle(Look.muted)
                    }
                }
                .tint(.green).frame(minHeight: Look.control)
            }
            .padding(.top, 12)
        } label: { Text("More ways to reach them").vayadFont(.body, .medium).foregroundStyle(Look.ink).frame(minHeight: Look.control) }
        .tint(Look.link)
    }

    private func handle(_ name: LocalizedStringKey, _ text: Binding<String>) -> some View {
        TextField(name, text: text, prompt: Text(verbatim: "@dirk").foregroundStyle(Look.muted)).typesAddress(.plain)
    }

    private func words(_ field: ClientForm.Problem) -> Text? {
        guard problem == field else { return nil }
        switch field {
        case .name: return Text("Enter a client name.")
        case .email: return Text("Check the email address.")
        case .phone: return Text("Check the phone number and its country.")
        case .messenger, .instagram, .telegram: return Text("Paste their profile link or type their username.")
        }
    }

    private func save() async {
        problem = nil
        failure = nil
        switch form.card() {
        case .failure(let found):
            problem = found
            if [.messenger, .instagram, .telegram].contains(found) { showsMore = true }
        case .success(let card):
            await run(.save, "Could not save this client. Your entries are still here.") { service, grant in
                if isNew { try await service.addCard(card, grant: grant) } else { try await service.changeCard(card, grant: grant) }
                return .saved(card)
            } onDevice: { .saved(DeviceClients.shared.save(card, account)) }
        }
    }

    private func delete() async {
        await run(.delete, "Could not delete this client. Try again, or ask for deletion in Settings, Privacy & security.") { service, grant in
            try await service.deleteContact(card.id, grant: grant)
            return .deleted
        } onDevice: {
            DeviceClients.shared.remove(card.id, account)
            return .deleted
        }
    }

    private func run(_ work: Work, _ problem: LocalizedStringKey, inAccount: (AccountService, AccountService.Grant) async throws -> Change,
                     onDevice: () -> Change) async {
        guard working == nil else { return }
        working = work
        defer { working = nil }
        do {
            let change: Change
            if account.premium, let grant = account.grant { change = try await inAccount(account.service, grant) } else { change = onDevice() }
            dismiss()
            done(change)
        } catch { failure = problem }
    }
}

/// A phone number behind the code of its country.
struct PhoneEntry: View {
    let name: LocalizedStringKey
    let region: String
    @Binding var number: String
    let chooseCountry: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Button(action: chooseCountry) {
                HStack(spacing: 4) {
                    Text(verbatim: PhoneNumber.code(of: region)).vayadFont(.body, .medium)
                    VayadIcon(.chevronDown, size: 16).foregroundStyle(Look.muted)
                }
                .frame(minHeight: Look.control).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Country code \(PhoneNumber.code(of: region))")
            TextField(name, text: $number, prompt: Text(verbatim: "")).textContentType(.telephoneNumber).typesAddress(.phone)
        }
    }
}

/// The country in front of a phone number.
struct CallingCodeList: View {
    @Binding var region: String
    var place = String(localized: "Client")
    @State private var query = ""
    @Environment(\.dismiss) private var dismiss
    @Environment(\.locale) private var locale

    var body: some View {
        List {
            ForEach(matches, id: \.self) { code in
                Button {
                    region = code
                    dismiss()
                } label: {
                    HStack {
                        Text(verbatim: name(code)).foregroundStyle(Look.ink)
                        Spacer(minLength: 8)
                        Text(verbatim: PhoneNumber.code(of: code)).foregroundStyle(Look.muted)
                        if code == region { VayadIcon(.check, size: 18).foregroundStyle(Look.link) }
                    }
                    .vayadFont(.body).frame(minHeight: Look.control).contentShape(Rectangle())
                }
                .accessibilityAddTraits(code == region ? .isSelected : [])
            }
            .listRowBackground(Look.surface)
            if matches.isEmpty {
                EmptyState("No country matches “\(query)”", text: "Try the start of its name, or its number.", button: "Clear search") { query = "" }
                    .listRowBackground(Color.clear)
            }
        }
        .searchPage($query, "Search countries")
        .innerPage("Country code", backTo: place)
    }

    private var matches: [String] {
        let words = query.trimmingCharacters(in: .whitespaces)
        return PhoneNumber.regions.filter { words.isEmpty || name($0).localizedStandardContains(words) || PhoneNumber.code(of: $0).contains(words) }
            .sorted { name($0).localizedCompare(name($1)) == .orderedAscending }
    }

    private func name(_ region: String) -> String { locale.localizedString(forRegionCode: region) ?? region }
}

enum AddressKind { case email, phone, plain }

extension View {
    /// Addresses and usernames are typed as they are, on the keyboard that has their signs.
    @ViewBuilder func typesAddress(_ kind: AddressKind) -> some View {
        #if os(iOS)
        autocorrectionDisabled().textInputAutocapitalization(.never)
            .keyboardType(kind == .email ? .emailAddress : kind == .phone ? .phonePad : .URL)
        #else
        autocorrectionDisabled()
        #endif
    }
}
