import SwiftUI

/// Saved drafts with search, order and period, and everything that can be done with one of them.
struct SavedDraftSection: View {
    @Bindable var list: SavedDraftList
    @Binding var start: DraftStart?
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @State private var deleting: SavedDraftList.Row?

    var body: some View {
        Section {
            folders
            if !list.rows.isEmpty { SavedDraftFilters(list: list) }
            StateView(state: list.state, loadingLabel: "Loading drafts…", retry: reload) { rows in
                if list.shown.isEmpty { nothing(rows) }
                ForEach(list.shown) { row in line(row) }
            }
            if !list.message.isEmpty { Text(list.message).vayadFont(.footnote).foregroundStyle(Look.late) }
            if list.hasMore {
                Button(list.busy ? "Loading…" : "Load older drafts") { act { await list.loadOlder($0, $1) } }
                    .buttonStyle(.vayadQuiet).disabled(list.busy).frame(maxWidth: .infinity)
            }
        } header: {
            Text("Drafts").vayadFont(.title3).foregroundStyle(Look.ink).textCase(nil)
        }
        .listRowBackground(Look.surface)
        .confirmationDialog("Delete this draft?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
                            titleVisibility: .visible, presenting: deleting) { row in
            Button("Delete draft", role: .destructive) { delete(row) }
            Button("Keep draft", role: .cancel) {}
        } message: { _ in
            Text("Delete this draft and its earlier revisions? This also cancels their schedules. Separate copies stay available.")
        }
    }

    private var folders: some View {
        Picker("Saved draft folder", selection: Binding(get: { list.folder }, set: { folder in act { await list.show(folder, $0, $1) } })) {
            Text("Active").tag(DraftFolder.active)
            Text("Archived").tag(DraftFolder.archived)
        }
        .pickerStyle(.segmented)
        .disabled(list.busy)
        .padding(.vertical, 4)
    }

    @ViewBuilder private func nothing(_ rows: [SavedDraftList.Row]) -> some View {
        if list.isFiltered {
            EmptyState("No matching drafts", text: "Try another client name, number or date range.", button: "Clear filters") { list.clearFilters() }
        } else if list.hasMore || !rows.isEmpty {
            EmptyState("No current drafts on this page")
        } else if list.folder == .archived {
            EmptyState("No archived drafts")
        } else {
            EmptyState("No saved drafts yet", text: "Drafts you save from the invoice review appear here.")
        }
    }

    // MARK: One draft

    private func line(_ row: SavedDraftList.Row) -> some View {
        HStack(spacing: 4) {
            Button { open(row) } label: { SavedDraftLine(row: row) }.buttonStyle(.plain)
            Menu { actions(row) } label: {
                VayadIcon(.moreVertical, size: 20).foregroundStyle(Look.muted)
                    .frame(width: Look.control, height: Look.control).contentShape(Rectangle())
            }
            .accessibilityLabel("More actions for \(name(row))")
        }
        .disabled(list.busy)
        .contextMenu { actions(row) }
        .swipeActions(edge: .trailing, allowsFullSwipe: true) { moveButton(row).tint(Look.sent) }
        .swipeActions(edge: .leading) {
            if row.draft.complete { copyButton(row).tint(Look.due) }
        }
    }

    @ViewBuilder private func actions(_ row: SavedDraftList.Row) -> some View {
        Button { open(row) } label: { Label("Open", systemSized: .eye) }
        if row.draft.complete { copyButton(row) }
        moveButton(row)
        // The service deletes a draft from its newest revision, together with the ones before it.
        if row.draft.complete, !row.draft.earlier, draft.capabilities?.draftPrivacy == true {
            Button(role: .destructive) { deleting = row } label: { Label("Delete", systemSized: .trash) }
        }
    }

    private func copyButton(_ row: SavedDraftList.Row) -> some View {
        Button { start = .copy(row.id) } label: { Label("Duplicate", systemSized: .copy) }
    }

    private func moveButton(_ row: SavedDraftList.Row) -> some View {
        Button { act { await list.move(row, $0, $1) } } label: {
            if list.folder == .active { Label("Archive", systemSized: .archive) } else { Label("Restore", systemSized: .unarchive) }
        }
    }

    private func name(_ row: SavedDraftList.Row) -> String { row.client.isEmpty ? String(localized: "No client yet") : row.client }

    private func open(_ row: SavedDraftList.Row) {
        // The draft in the editor may hold words that are not saved yet.
        start = row.draft.complete ? .saved(row.id) : .prices(row.draft)
    }

    // MARK: Asking the service

    private func act(_ work: @escaping (AccountService, AccountService.Grant) async -> Void) {
        guard let grant = account.grant else { return }
        Task { await work(account.service, grant) }
    }

    private func reload() async {
        guard let grant = account.grant else { return }
        await list.load(account.service, grant)
    }

    private func delete(_ row: SavedDraftList.Row) {
        guard let grant = account.grant else { return }
        Task { if await list.delete(row, account.service, grant) { draft.forget(row.id) } }
    }
}

/// One saved draft: who it is for, its number and day, and the total.
struct SavedDraftLine: View {
    let row: SavedDraftList.Row

    var body: some View {
        VayadRow(title, detail: detail, icon: .invoice) {
            if let amount = row.amount { Text(verbatim: amount).monospacedDigit().foregroundStyle(Look.ink) }
        }
    }

    private var title: Text {
        if !row.client.isEmpty { return Text(verbatim: row.client) }
        guard !row.draft.complete else { return Text("No client yet") }
        let count = row.draft.items.count
        return count == 1 ? Text("\(row.draft.currency) draft · 1 item") : Text("\(row.draft.currency) draft · \(count) items")
    }

    private var detail: Text {
        let day = Dates.long(row.day), when = row.number.isEmpty ? day : row.number + " · " + day
        if row.draft.earlier { return Text("\(when) · Earlier revision, opens as a copy") }
        return row.draft.complete ? Text(verbatim: when) : Text("\(when) · Items only")
    }
}

/// The search field with the order and the period beside it.
private struct SavedDraftFilters: View {
    @Bindable var list: SavedDraftList

    var body: some View {
        HStack(spacing: 4) {
            HStack(spacing: 8) {
                VayadIcon(.search, size: 19).foregroundStyle(Look.muted)
                TextField("Find drafts", text: $list.words)
                    .textFieldStyle(.plain).autocorrectionDisabled().submitLabel(.search)
                if !list.words.isEmpty {
                    Button { list.words = "" } label: { VayadIcon(.close, size: 16).foregroundStyle(Look.muted).frame(width: 32, height: Look.control) }
                        .buttonStyle(.plain).accessibilityLabel("Clear search")
                }
            }
            .padding(.leading, 12).frame(minHeight: Look.control)
            .background(Look.raised, in: RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous))
            Menu {
                Picker("Sort by", selection: $list.order) {
                    Text("Most recent").tag(SavedDraftList.Order.recent)
                    Text("Highest amount").tag(SavedDraftList.Order.amount)
                    Text("Due soonest").tag(SavedDraftList.Order.due)
                }
                Picker("Saved", selection: $list.period) {
                    Text("All time").tag(SavedDraftList.Period.all)
                    Text("Last 30 days").tag(SavedDraftList.Period.month)
                    Text("Last 90 days").tag(SavedDraftList.Period.quarter)
                }
                if list.hasEarlier, list.folder == .active { Toggle("Show earlier revisions", isOn: $list.showsEarlier) }
            } label: {
                VayadIcon(.arrowsUpDown, size: 20).foregroundStyle(list.period == .all ? Look.ink : Look.link)
                    .frame(width: Look.control, height: Look.control).contentShape(Rectangle())
            }
            .accessibilityLabel("Sort and filter")
        }
    }
}

/// Says that a draft moved, and moves it back.
struct UndoMove: View {
    let list: SavedDraftList
    @Environment(NativeAccount.self) private var account
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Group {
            if let moved = list.moved {
                HStack(spacing: Look.gap) {
                    VayadIcon(moved.to == .archived ? .archive : .unarchive, size: 20)
                    Text(moved.to == .archived ? "Draft archived. Schedules stay unchanged." : "Draft restored")
                        .vayadFont(.callout, .medium).frame(maxWidth: .infinity, alignment: .leading)
                    Button("Undo") { undo() }.vayadFont(.callout, .semibold).frame(minHeight: Look.control)
                }
                .padding(.horizontal, 18).padding(.vertical, 4)
                .vayadGlass(in: RoundedRectangle(cornerRadius: 26, style: .continuous))
                .padding(.horizontal, 16).padding(.bottom, 8)
                .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
                .task(id: moved) {
                    AccessibilityNotification.Announcement(moved.to == .archived ? "Draft archived. Undo is at the bottom." : "Draft restored").post()
                    do { try await Task.sleep(for: .seconds(8)) } catch { return }
                    list.forgetMove()
                }
            }
        }
        .animation(reduceMotion ? nil : .snappy(duration: 0.25), value: list.moved)
    }

    private func undo() {
        guard let grant = account.grant else { return }
        Task { await list.undo(account.service, grant) }
    }
}
