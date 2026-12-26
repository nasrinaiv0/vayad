import SwiftUI

/// One client: who they are, what they paid and owe, their history, and the design their invoices start with.
struct ClientProfileView: View {
    private enum Sheet: Identifiable {
        case settings, design, invoice, pay(ClientProfile.Estimate)
        var id: String {
            switch self {
            case .settings: "settings"
            case .design: "design"
            case .invoice: "invoice"
            case .pay(let estimate): estimate.id.uuidString
            }
        }
    }

    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @Environment(\.dismiss) private var dismiss
    @State private var page: ClientPage
    @State private var sheet: Sheet?
    @State private var notice: WorkNotice?
    @State private var start: DraftStart?
    @State private var removing = false
    @State private var scrolled = false
    /// Says on the page behind that this client is gone.
    private let tell: (WorkNotice) -> Void

    /// `isNew` when they were added a moment ago.
    init(id: UUID, name: String, isNew: Bool = false, tell: @escaping (WorkNotice) -> Void) {
        _page = State(initialValue: ClientPage(id: id, name: name))
        _notice = State(initialValue: isNew ? WorkNotice("Client added") : nil)
        self.tell = tell
    }

    var body: some View {
        ScrollView {
            VStack(spacing: Look.gap) { content }
                .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 24)
                .frame(maxWidth: 640).frame(maxWidth: .infinity)
        }
        .background(Look.canvas)
        .innerPage(verbatim: page.card.name, backTo: "Clients")
        .titleInBar(Text(verbatim: page.card.name), shown: scrolled)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                if page.shape == .ready, page.knowsWays {
                    Button { sheet = .settings } label: { VayadIcon(.sliders, size: 22) }
                        .accessibilityLabel("Client settings").help("Client settings")
                }
            }
        }
        .workNotice($notice)
        .task(id: account.premium) { await load() }
        .refreshable { await load() }
        .sheet(item: $sheet) { shown($0).modifier(AppLockPrivacyCover()) }
        .startsDraft($start) { sheet = .invoice }
        // The editor saves when it closes, and the new invoice belongs in this list.
        .onChange(of: draft.saved?.id) { if draft.saved != nil { Task { await load() } } }
    }

    @ViewBuilder private var content: some View {
        switch page.shape {
        case .loading: LoadingRows(label: "Loading client…")
        case .failed: ErrorState(message: String(localized: "This client could not be loaded."), retry: load)
        case .missing:
            EmptyState("Client not found", text: "They may have been deleted, or belong to another account.", button: "See all clients") { dismiss() }
        case .ready:
            ClientHeader(card: page.card, canEdit: page.knowsWays, edit: { sheet = .settings }) {
                start = .client(DraftClient(name: page.card.name, email: page.card.email, design: page.profile?.design))
            }
            .onGeometryChange(for: Bool.self) { $0.frame(in: .scrollView).minY < -90 } action: { scrolled = $0 }
            if let profile = page.profile { records(profile) } else { noHistory }
        }
    }

    @ViewBuilder private func records(_ profile: ClientProfile) -> some View {
        ClientMoney(profile: profile)
        if page.knowsWays, profile.estimates.contains(where: \.isOpen) {
            ClientReminders(profile: profile, client: page.card, settings: { sheet = .settings }) { notice = $0 }
        }
        ClientDesignRow(design: profile.design, usual: page.usual) { sheet = .design }
        ClientRecords(profile: profile, busy: removing, pay: { sheet = .pay($0) }, remove: { payment in Task { await remove(payment) } })
    }

    @ViewBuilder private var noHistory: some View {
        VStack(spacing: 8) {
            if account.premium {
                Text("History isn’t available yet").vayadFont(.title3).accessibilityAddTraits(.isHeader)
                Text("Payments and activity appear here once your account can save whole invoices.").vayadFont(.subheadline).foregroundStyle(Look.muted)
            } else {
                Text("See what they paid and owe").vayadFont(.title3).accessibilityAddTraits(.isHeader)
                Text("Premium keeps each client’s invoices, payments and own invoice design.").vayadFont(.subheadline).foregroundStyle(Look.muted)
                NavigationLink("Compare plans") { PlanView() }.buttonStyle(.vayadQuiet).padding(.top, 6)
            }
        }
        .multilineTextAlignment(.center).padding(.vertical, 12).card()
    }

    @ViewBuilder private func shown(_ sheet: Sheet) -> some View {
        switch sheet {
        case .settings:
            ClientEditor(card: page.card, isNew: false) { change in
                switch change {
                case .saved(let card):
                    page.show(saved: card)
                    notice = WorkNotice("Client saved")
                    Task { await load() }
                case .deleted:
                    dismiss()
                    tell(WorkNotice("Client deleted"))
                }
            }
        case .design:
            ClientDesignSheet(client: page.card, current: page.profile?.design, usual: page.usual) { words in
                notice = WorkNotice(words)
                Task { await load() }
            }
        case .invoice: NavigationStack { EditorView() }
        case .pay(let estimate):
            PaymentSheet(form: PaymentForm(estimate), client: page.card.id) { profile, payment in
                page.show(profile)
                notice = WorkNotice("Payment recorded") { Task { await remove(payment) } }
                Task { await account.refreshOwed() }
            }
        }
    }

    private func load() async {
        guard account.premium else { return page.show(device: DeviceClients.shared.all(account).first { $0.id == page.card.id }) }
        guard let grant = account.grant else { return }
        await page.load(account.service, grant)
    }

    private func remove(_ payment: UUID) async {
        guard !removing, let grant = account.grant else { return }
        removing = true
        defer { removing = false }
        do {
            page.show(try await account.service.removePayment(payment, of: page.card.id, grant: grant))
            notice = WorkNotice("Payment removed")
            await account.refreshOwed()
        } catch { notice = WorkNotice("Could not remove this payment. Try again.", isProblem: true) }
    }
}

/// The name, the ways to reach them, and the one thing to do next.
private struct ClientHeader: View {
    let card: ClientCard
    let canEdit: Bool
    let edit: () -> Void
    let invoice: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(spacing: 6) {
            ClientAvatar(name: card.name, side: 64)
            Text(verbatim: card.name).vayadFont(.title2, .bold).lineLimit(typeSize.isAccessibilitySize ? nil : 4).accessibilityAddTraits(.isHeader).padding(.top, 4)
            if !card.email.isEmpty { Text(verbatim: card.email).vayadFont(.subheadline).foregroundStyle(Look.muted).textSelection(.enabled) }
            if !card.phone.isEmpty { Text(verbatim: PhoneNumber.shown(card.phone)).vayadFont(.subheadline).foregroundStyle(Look.muted).textSelection(.enabled) }
            if card.opted_out { StatusChip("Wants no reminders") }
            if card.ways.isEmpty {
                if canEdit { Button("Add a way to reach them", action: edit).buttonStyle(CardLink()) }
            } else { ClientWays(card: card).padding(.vertical, 6) }
            Button(action: invoice) { Label("New invoice", icon: .plus, size: 18).frame(minWidth: 180) }.buttonStyle(.vayadPrimary)
        }
        .multilineTextAlignment(.center)
        .padding(.horizontal, 12).padding(.bottom, 8).frame(maxWidth: .infinity)
    }
}

/// One button for each app that opens a chat with this client. Nothing is written there.
private struct ClientWays: View {
    let card: ClientCard
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let columns = [GridItem(.adaptive(minimum: typeSize.isAccessibilitySize ? 150 : 76, maximum: 170), spacing: 8)]
        LazyVGrid(columns: columns, spacing: 8) {
            ForEach(card.ways, id: \.self) { app in
                if let chat = card.chat(app) {
                    Link(destination: chat) {
                        VStack(spacing: 4) {
                            VayadIcon(app.icon, size: 22)
                            Text(verbatim: app.label).vayadFont(.caption, .medium).lineLimit(2)
                        }
                        .frame(maxWidth: .infinity, minHeight: 60).padding(.horizontal, 4)
                        .background(Look.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    }
                    .foregroundStyle(Look.ink)
                    .accessibilityHint("Opens the app. Nothing is sent.")
                }
            }
        }
        .frame(maxWidth: CGFloat(max(card.ways.count, 1)) * (typeSize.isAccessibilitySize ? 170 : 100))
    }
}

extension AutomationRule.Channel {
    /// Neutral icons with the app's name beside them. The marks of other companies have rules of their own.
    var icon: VayadIcon.Name {
        switch self {
        case .email: .mail
        case .sms: .phone
        case .instagram: .camera
        case .telegram: .paperPlane
        case .whatsapp, .messenger, .viber, .line: .message
        }
    }
}
