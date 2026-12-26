import SwiftUI

/// Who gets reminders: all of the person's clients, or the ones they choose from their own list.
struct PlanClients: View {
    let studio: PlanStudio
    let button: LocalizedStringKey
    let done: () -> Void
    @Environment(NativeAccount.self) private var account
    @State private var all: Bool
    /// In the order they were chosen. They stay chosen while "All my clients" is on, so switching it off brings them back.
    @State private var chosen: [UUID]
    @State private var names: [UUID: String] = [:]
    @State private var words = ""
    @State private var list = ClientList()
    @State private var adding: ClientCard?

    init(studio: PlanStudio, button: LocalizedStringKey, done: @escaping () -> Void) {
        self.studio = studio
        self.button = button
        self.done = done
        let chosen: [UUID] = if case .chosen(let ids) = studio.people { ids } else { [] }
        _all = State(initialValue: studio.people == .all)
        _chosen = State(initialValue: chosen)
    }

    var body: some View {
        SheetForm {
            Text("Choose who gets reminders. You see every invoice before anything starts.").vayadFont(.subheadline).foregroundStyle(Look.muted)
            Toggle("All my clients", isOn: $all).tint(.green).vayadFont(.body, .medium).frame(minHeight: Look.control)
            if !all { clients }
        }
        .formFoot {
            Button(action: save) { Text(button).frame(maxWidth: .infinity) }
                .buttonStyle(.vayadPrimary).disabled(!all && chosen.isEmpty)
        }
        .navigationTitle("Choose clients")
        .task(id: words) {
            if !words.isEmpty { do { try await Task.sleep(for: .milliseconds(250)) } catch { return } }
            await load()
        }
        .sheet(item: $adding) { card in
            ClientEditor(card: card, isNew: true) { change in
                guard case .saved(let new) = change else { return }
                choose(new.id, new.name)
                Task { await load() }
            }
            .modifier(AppLockPrivacyCover())
        }
    }

    @ViewBuilder private var clients: some View {
        switch list.state {
        case .loading: LoadingRows(label: "Loading clients", count: 3)
        case .failed(let message): ErrorState(message: message) { await load() }
        case .empty where words.isEmpty:
            EmptyState("No clients yet", text: "Add the people you invoice, then choose who gets reminders.", button: "Add your first client") { adding = ClientCard() }
        case .empty:
            search
            Text("No matches.").vayadFont(.footnote).foregroundStyle(Look.muted)
        case .ready(let rows):
            VStack(alignment: .leading, spacing: 10) {
                if rows.count > 8 || !words.isEmpty || list.hasMore { search }
                if !chosen.isEmpty { count }
                CardRows(rows: rows) { row($0) }
                if list.hasMore { Button(list.loadingMore ? "Loading…" : "Show more", action: more).buttonStyle(.vayadQuiet).disabled(list.loadingMore) }
            }
        }
    }

    private var search: some View { SearchBox("Search clients", words: $words) }

    private var count: some View {
        Beside {
            Text(chosen.count == 1 ? "1 client chosen" : "\(chosen.count) clients chosen").vayadFont(.footnote).foregroundStyle(Look.muted)
        } trailing: {
            Button("Clear") { chosen = [] }.buttonStyle(CardLink())
        }
    }

    private func row(_ client: Contact) -> some View {
        let isOn = chosen.contains(client.id)
        return Button { choose(client.id, client.name) } label: {
            HStack(spacing: Look.gap) {
                ClientAvatar(name: client.name)
                VStack(alignment: .leading, spacing: 1) {
                    Text(verbatim: client.name).vayadFont(.body, .medium).foregroundStyle(Look.ink).lineLimit(3)
                    if !client.email.isEmpty { Text(verbatim: client.email).vayadFont(.footnote).foregroundStyle(Look.muted) }
                }
                Spacer(minLength: 0)
                ChoiceMark(isOn: isOn)
            }
            .frame(minHeight: Look.control).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine).accessibilityAddTraits(isOn ? .isSelected : [])
    }

    private func choose(_ id: UUID, _ name: String) {
        names[id] = name
        if let place = chosen.firstIndex(of: id) { chosen.remove(at: place) } else { chosen.append(id) }
    }

    private func save() {
        studio.choose(all ? .all : .chosen(chosen), names: names)
        done()
    }

    private func load() async {
        if let grant = account.grant { await list.load(matching: words, account.service, grant) }
    }

    private func more() {
        guard let grant = account.grant else { return }
        Task { await list.more(matching: words, account.service, grant) }
    }
}

/// The round mark of a row that can be chosen together with others.
struct ChoiceMark: View {
    let isOn: Bool

    var body: some View {
        VayadIcon(.check, size: 16).foregroundStyle(Look.surface).opacity(isOn ? 1 : 0)
            .frame(width: 26, height: 26)
            .background(isOn ? Look.link : .clear, in: Circle())
            .overlay { Circle().strokeBorder(isOn ? .clear : Look.hairlineStrong, lineWidth: 1.5) }
            .accessibilityHidden(true)
    }
}
