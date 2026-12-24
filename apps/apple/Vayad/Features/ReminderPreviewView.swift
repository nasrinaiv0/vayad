import SwiftUI

/// A personal preview. Business collection controls require a separately
/// authorized workspace and never run in this screen.
struct ReminderPreviewView: View {
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @State private var attempt = 0
    @State private var template: LoadState<ReminderPlan> = .loading

    var body: some View {
        Group {
            if account.premium, let grant = account.grant {
                content.task(id: attempt) { await load(grant) }
            } else {
                NavigationLink("Compare plans") { PlanView() }.tint(Color.primary)
            }
        }
        .navigationTitle("Automation")
    }

    @ViewBuilder private var content: some View {
        switch template {
        case .loading: ProgressView("Loading reminders")
        case .empty, .failed:
            ContentUnavailableView {
                Label("Schedule unavailable", systemImage: "calendar.badge.exclamationmark")
            } description: {
                Text("Check your connection and access, then try again.")
            } actions: { Button("Try again") { attempt += 1 }.tint(Color.primary) }
        case .ready(let plan):
            let source = ReminderSource(issue: draft.issueDate, due: draft.dueDate, currency: draft.currency)
            ReminderWorkspace(plan: plan, source: source).id(source)
        }
    }

    @MainActor private func load(_ grant: AccountService.Grant) async {
        if case .ready = template { return }
        template = .loading
        do {
            let data = try await AccountService.workspace("/api/v1/automation/group-collection/template", grant: grant)
            guard !Task.isCancelled, account.premium, account.isOpen(for: grant) else { return }
            template = .ready(try ReminderPlan(template: data))
        } catch {
            if !Task.isCancelled { template = .failed(error.localizedDescription) }
        }
    }
}

private struct ReminderSource: Hashable {
    let issue, due: Date
    let currency: String
}

struct ReminderSetup: Equatable {
    var plan: ReminderPlan
    var issue, due: Date
    var trial: ReminderTrial?
}

enum ReminderSheet: Identifiable {
    case dates, time(Int), limits, scenario(ReminderTrial.Situation?)

    var id: String {
        switch self {
        case .dates: "Invoice dates"
        case .time(let index): ReminderMap.labels[index]
        case .limits: "Reminder settings"
        case .scenario: "Test a payment"
        }
    }
}

private struct ReminderWorkspace: View {
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @Environment(\.scenePhase) private var phase
    @Environment(\.timeZone) private var deviceZone
    @Environment(\.locale) private var locale
    @State private var setup: ReminderSetup
    @State private var sheet: ReminderSheet?
    @State private var attempt = 0
    @State private var response: Response?
    let source: ReminderSource

    private struct Query: Equatable {
        let setup: ReminderSetup
        let zone: TimeZone
        let active: Bool
        let attempt: Int
    }

    private struct Response {
        let query: Query
        let checkedAt: Date
        let forecast: ReminderPlan.Forecast?
        let error: String?
    }

    init(plan: ReminderPlan, source: ReminderSource) {
        self.source = source
        _setup = State(initialValue: ReminderSetup(plan: plan, issue: source.issue, due: source.due))
    }

    private var amount: String {
        if let balance = setup.trial?.balance, balance > 0 {
            return NSDecimalNumber(decimal: Money.decimal(minor: balance, currency: source.currency)).stringValue
        }
        if case .ready(let totals) = draft.totals, totals.currency == source.currency,
           ReminderTrial(.unpaid, amount:totals.total, currency:source.currency) != nil { return totals.total }
        return ""
    }

    var body: some View {
        let query = Query(setup: setup, zone: deviceZone, active: phase == .active, attempt: attempt)
        let current = response?.query == query ? response : nil
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                ReminderMap(setup: setup, forecast: current?.forecast) { sheet = $0 }
                if let message = current?.error {
                    Label(message, systemImage: "exclamationmark.triangle")
                    Button("Try again") { attempt += 1 }.buttonStyle(VayadActionStyle())
                } else if let current, let forecast = current.forecast {
                    timeline(forecast, checkedAt: current.checkedAt)
                } else {
                    ProgressView("Checking schedule").frame(maxWidth: .infinity)
                }
            }
            .padding(16)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        .task(id: query) { await preview(query) }
        .onDisappear { response = nil }
        .sheet(item: $sheet) { item in
            let localized = amount.replacingOccurrences(of: ".", with: locale.decimalSeparator ?? ".")
            ReminderSheetView(item: item, setup: setup, amount: localized, source: source) { setup = $0 }
                .modifier(AppLockPrivacyCover())
        }
    }

    @MainActor private func preview(_ query: Query) async {
        response = nil
        guard query.active, account.premium, let grant = account.grant else { return }
        let edit = query.setup
        let checkedAt = Date()
        do {
            let body = try edit.plan.request(issue: edit.issue, due: edit.due, approved: checkedAt,
                                             deviceZone: query.zone, trial: edit.trial)
            let data = try await AccountService.workspace("/api/v1/automation/preview", grant: grant, body: body)
            let result = try edit.plan.read(data, trial: edit.trial)
            guard !Task.isCancelled, account.premium, account.isOpen(for: grant) else { return }
            response = Response(query: query, checkedAt: checkedAt, forecast: result, error: nil)
        } catch {
            guard !Task.isCancelled, account.isOpen(for: grant) else { return }
            let message: String
            switch error {
            case APIError.server(422): message = "These times overlap. Check the dates, reminder times and business days."
            case APIError.server(401), APIError.server(403): message = "Check your sign-in and subscription."
            default: message = "Couldn’t check this schedule. No reminders were sent."
            }
            response = Response(query: query, checkedAt: checkedAt, forecast: nil, error: message)
        }
    }

    @ViewBuilder private func timeline(_ result: ReminderPlan.Forecast, checkedAt: Date) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 4) {
                Text("Schedule preview").font(.headline)
                Text("As of \(Dates.instant(checkedAt.ISO8601Format(), timeZone: setup.plan.zone))")
                    .font(.caption).foregroundStyle(.secondary)
                Text(setup.plan.zone).font(.caption).foregroundStyle(.secondary)
            }
            .fixedSize(horizontal: false, vertical: true)
            Spacer()
            Button { attempt += 1 } label: {
                Label("Refresh preview", systemImage: "arrow.clockwise")
                    .labelStyle(.iconOnly).frame(minWidth: 44, minHeight: 44)
            }
            .buttonStyle(.plain)
        }
        ForEach(result.rows) { row in
            Button { sheet = .time(row.id) } label: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(row.name).font(.subheadline.bold())
                    Text(Dates.instant(row.local, timeZone: setup.plan.zone))
                    if !row.note.isEmpty { Text(row.note) }
                    if let block = row.block {
                        Text("On hold · \(block)")
                    } else if let action = row.action {
                        Text(action.previewLabel)
                    }
                }
                .font(.footnote)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Edit the reminder time")
        }
    }
}

private extension ReminderPlan.Action {
    var previewLabel: String {
        switch self {
        case .invoice: "Would send the invoice"
        case .due: "Would send a due notice"
        case .reminder: "Would send a reminder"
        case .finalNotice: "Would send a final notice"
        case .notify: "Would notify the owner"
        case .review: "Would ask for review"
        case .note: "Would record activity"
        case .stop: "Would stop reminders"
        }
    }
}

/// Copy on open, apply once. Dismissing the sheet never mutates the draft.
private struct ReminderSheetView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.locale) private var locale
    @State private var edit: ReminderSetup
    @State private var selected: ReminderTrial.Situation
    @State private var amount: String
    let item: ReminderSheet
    let source: ReminderSource
    let apply: (ReminderSetup) -> Void

    init(item: ReminderSheet, setup: ReminderSetup, amount: String, source: ReminderSource,
         apply: @escaping (ReminderSetup) -> Void) {
        self.item = item
        self.source = source
        self.apply = apply
        _edit = State(initialValue: setup)
        _amount = State(initialValue: amount)
        if case .scenario(let choice) = item, let choice {
            _selected = State(initialValue: choice)
        } else {
            _selected = State(initialValue: setup.trial?.situation ?? .unpaid)
        }
    }

    private var trial: ReminderTrial? {
        ReminderTrial(selected, amount: amount.trimmingCharacters(in: .whitespacesAndNewlines),
                      currency: source.currency, locale: locale)
    }

    private var canApply: Bool {
        if case .scenario = item { return trial != nil }
        return Calendar.current.compare(edit.issue, to: edit.due, toGranularity: .day) != .orderedDescending
    }

    var body: some View {
        NavigationStack {
            Form {
                switch item {
                case .dates:
                    DatePicker("Issue date", selection: $edit.issue, displayedComponents: .date)
                    DatePicker("Due date", selection: $edit.due, displayedComponents: .date)
                    if !canApply { Text("The due date must be on or after the issue date.") }
                    Button("Use draft dates") { edit.issue = source.issue; edit.due = source.due }.tint(Color.primary)
                case .time(let index):
                    Text(edit.plan.names[index]).font(.headline)
                    DatePicker("Reminder time", selection: clock(index), displayedComponents: .hourAndMinute)
                        .environment(\.timeZone, .gmt)
                    Text(edit.plan.zone).foregroundStyle(.secondary)
                case .limits:
                    NavigationLink {
                        ReminderZones(selected: $edit.plan.zone)
                    } label: {
                        LabeledContent("Time zone", value: edit.plan.zone)
                    }
                    Toggle("Business days only", isOn: $edit.plan.businessDays)
                    Stepper("Maximum emails · \(edit.plan.maxSends)", value: $edit.plan.maxSends, in: 1...4)
                    Text("The first reminder counts toward the limit. A paid invoice stops follow-ups.")
                case .scenario:
                    Picker("Situation", selection: $selected) {
                        ForEach(ReminderTrial.Situation.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                    }
                    if selected != .paid {
                        TextField("Test balance (\(source.currency))", text: $amount)
                            #if os(iOS)
                            .keyboardType(.decimalPad)
                            #endif
                        if trial == nil {
                            Text("Enter a positive balance in \(source.currency) to test this path.")
                        }
                    }
                    if edit.trial != nil {
                        Button("Show dates only") { edit.trial = nil; apply(edit); dismiss() }.tint(Color.primary)
                    }
                }
                Text("Only this preview changes. No invoices or messages will be sent.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            .formStyle(.grouped)
            .scrollIndicators(.hidden)
            .navigationTitle(item.id)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Apply") {
                        if case .scenario = item { edit.trial = trial }
                        apply(edit)
                        dismiss()
                    }.disabled(!canApply)
                }
            }
        }
        #if os(macOS)
        .frame(minWidth: 400, minHeight: 410)
        #else
        .presentationDetents([.medium, .large])
        #endif
    }

    // HH:mm is a wall clock value in the rule's zone, independent of
    // today's date or the device's daylight saving transition.
    private func clock(_ index: Int) -> Binding<Date> {
        Binding {
            let parts = edit.plan.times[index].split(separator: ":").compactMap { Int($0) }
            return Date(timeIntervalSinceReferenceDate: TimeInterval(parts[0] * 3600 + parts[1] * 60))
        } set: { date in
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = .gmt
            edit.plan.times[index] = String(format: "%02d:%02d", calendar.component(.hour, from: date),
                                             calendar.component(.minute, from: date))
        }
    }
}

private struct ReminderZones: View {
    @Environment(\.dismiss) private var dismiss
    @Binding var selected: String
    @State private var search = ""

    var body: some View {
        let zones = Set(TimeZone.knownTimeZoneIdentifiers + [selected, "UTC"])
        List(zones.filter { search.isEmpty || $0.localizedCaseInsensitiveContains(search) }.sorted(), id: \.self) { zone in
            Button {
                selected = zone
                dismiss()
            } label: {
                HStack {
                    Text(zone)
                    Spacer()
                    if selected == zone { Image(systemName: "checkmark") }
                }.contentShape(Rectangle()).frame(minHeight: 44)
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(selected == zone ? .isSelected : [])
        }
        .searchable(text: $search, prompt: "Find a time zone")
        .navigationTitle("Time zone")
    }
}
