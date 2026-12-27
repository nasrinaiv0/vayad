import Foundation
import Observation

enum LoadState<Value> {
    case loading
    case empty
    case failed(String)
    case ready(Value)
}

enum DraftDefaults {
    static let currencyKey = "vayad.homeCurrency"
    static let termsKey = "vayad.paymentTermsDays"
    static let currencies = LocalCurrency.available.map(\.code)
    static let terms = [7, 14, 30, 60]

    static func read() -> (currency: String, termsDays: Int) {
        let currency = UserDefaults.standard.string(forKey: currencyKey) ?? "PHP"
        let days = UserDefaults.standard.integer(forKey: termsKey)
        return (currencies.contains(currency) ? currency : "PHP", terms.contains(days) ? days : 30)
    }
}

/// A file exporter can outlive its SwiftUI window. The system may ask for
/// bytes on a background queue, so the last check must be safe off MainActor.
final class DraftExportPermit: @unchecked Sendable {
    private let lock = NSLock()
    private var active = true
    private var expiresAt: Date

    init(expiresAt: Date) { self.expiresAt = expiresAt }
    private var current: Bool { active && Date() < expiresAt }
    var isValid: Bool { lock.withLock { current } }
    /// Follows a renewed sign-in. False for a permit that has already ended: that one never works again.
    fileprivate func extend(to date: Date) -> Bool {
        lock.withLock {
            guard current else { return false }
            expiresAt = date
            return true
        }
    }
    fileprivate func revoke() { lock.withLock { active = false } }

    func whileValid<T>(_ copy: () -> T) throws -> T {
        try lock.withLock {
            guard current else { throw CocoaError(.userCancelled) }
            return copy()
        }
    }
}

/// The open invoice of the signed-in person. It is saved on this device as they type, and the Vayad service calculates
/// every total. `DraftSaving.swift` keeps it in the account with Premium, `InvoiceNumber.swift` numbers it.
@MainActor @Observable
final class DraftStore {
    enum DeviceState { case idle, saving, saved, unavailable }

    /// Chats live and end with this account's draft.
    let chats: ChatStore
    /// What is typed. Every change is kept on this device and calculated again.
    var form: DraftForm { didSet { if form != oldValue { edited(from: oldValue) } } }
    /// Free prints this name and logo. Premium uses them until the business profile has its own.
    var senderName = "" { didSet { if senderName != oldValue { looksChanged() } } }
    var logo: InvoiceLogo? { didSet { if logo != oldValue { looksChanged() } } }
    /// The title a new invoice starts with. Nil is "Invoice".
    var usualTitle: String? { didSet { if usualTitle != oldValue { looksChanged() } } }
    /// The number of the last invoice that left this device.
    private(set) var lastNumber = ""
    /// The next number of the account, as the service last said it. Nil while it isn't known.
    var counted: String? { didSet { if counted != oldValue, isNew { looksChanged() } } }
    /// The number that another invoice turned out to have.
    var usedNumber = ""
    /// Days of payment that someone asked for and an invoice can't have, such as 10.
    private(set) var askedDays: Int?
    private(set) var exportPermit: DraftExportPermit
    private(set) var totals: LoadState<InvoiceTotals> = .loading
    private(set) var deviceState = DeviceState.idle

    // MARK: What the account allows and what is saved there. Only DraftSaving.swift changes these.
    var premium = false { didSet { if premium != oldValue { looksChanged() } } }
    var profile: LoadState<BusinessProfile?> = .loading { didSet { if business != oldValue.profile { looksChanged() } } }
    var capabilities: Capabilities? { didSet { if capabilities?.completeDrafts != oldValue?.completeDrafts { looksChanged() } } }
    var cloud = CloudState.idle
    var saved: SavedLink?
    var pending: PendingDraft?
    /// The revision this draft was opened from, with what this app doesn't know.
    @ObservationIgnored var opened: DraftContent?
    @ObservationIgnored var service: AccountService

    private(set) var grant: AccountService.Grant
    private(set) var ended = false
    /// Changes whenever another draft takes the place of this one.
    private(set) var identity = UUID()
    @ObservationIgnored private let disk: DraftDisk
    @ObservationIgnored private var calculating: Task<Void, Never>?
    @ObservationIgnored private var writing: Task<Void, Never>?
    /// The invoice gets the number that its page shows already.
    @ObservationIgnored private var keepsPage = false
    var owner: UUID { grant.user.id }

    init(grant: AccountService.Grant, chats: ChatStore? = nil, service: AccountService = AccountService(), disk: DraftDisk = .standard) {
        self.chats = chats ?? ChatStore()
        self.grant = grant
        self.service = service
        self.disk = disk
        disk.eraseAll(except: grant.user.id)
        let kept = disk.read(grant.user.id), defaults = DraftDefaults.read()
        form = kept?.form ?? DraftForm(currency: defaults.currency, days: defaults.termsDays)
        opened = kept?.opened
        saved = kept?.saved
        pending = kept?.pending
        senderName = kept?.name ?? ""
        logo = kept?.logo.flatMap { InvoiceLogo($0) }
        lastNumber = kept?.lastNumber ?? ""
        usualTitle = kept?.title
        exportPermit = DraftExportPermit(expiresAt: grant.expiresAt)
        calculate()
    }

    // MARK: What is typed

    var currency: String {
        get { form.currency }
        set {
            guard newValue != form.currency else { return }
            var next = form
            next.currency = newValue
            // A currency change never converts or rounds a non-zero price.
            // Leave an unrepresentable amount intact for the API to explain.
            for index in next.lines.indices { next.lines[index].unitPrice = Money.price(next.lines[index].unitPrice, currency: newValue) }
            form = next
        }
    }
    var clientName: String {
        get { form.client }
        set { form.client = newValue }
    }
    var issueDate: Date {
        get { Dates.local(form.issued) }
        set { if Dates.usable.contains(newValue) { form.issued = Dates.today(newValue) } }
    }
    var dueDate: Date { Dates.local(form.due) }
    var termsDays: Int {
        get { form.days }
        set {
            // An invoice knows five terms. Another number gives the client a little longer, and the editor says so.
            let days = DraftContent.terms.first { $0 >= newValue } ?? 60
            askedDays = days == newValue ? nil : newValue
            guard days != form.days || form.terms != nil else { return }
            var next = form
            next.days = days
            next.terms = nil
            form = next
        }
    }
    var notes: String {
        get { form.notes }
        set { form.notes = newValue }
    }
    var lines: [DraftLine] {
        get { form.lines }
        set { form.lines = newValue }
    }

    // MARK: Who it is from and how it looks

    private var business: BusinessProfile? { profile.profile }

    /// Everything this draft holds, also what the plan doesn't print now.
    var fields: DraftFields {
        get {
            if let own = form.fields { return own }
            let logo = business.flatMap { $0.logo.isEmpty ? nil : $0.logo } ?? logo?.dataURL
            var fields = DraftFields(profile: premium ? business : nil, name: senderName, logo: logo, premium: premium)
            fields.title = usualTitle
            if let client = form.chosen { fields.use(client) }
            return fields
        }
        // An edit that changes nothing must not turn an untouched invoice into a started one.
        set {
            guard newValue != fields else { return }
            // The person chose this design, so it may become the client's own.
            if newValue.look.design != fields.look.design || newValue.look.background != fields.look.background { form.designOf = nil }
            form.fields = newValue
        }
    }
    /// What this plan prints, with the number that a new invoice is going to get.
    var printed: DraftFields {
        var page = fields.printed(premium: premium)
        if page.number.trimmed.isEmpty, isNew { page.number = nextNumber ?? "" }
        return page
    }
    /// What the client gets, and what is saved.
    var content: DraftContent { form.content(printed, over: opened) }
    var hasMark: Bool { printed.hasMark }

    /// Someone from the directory. Their own design and email address come along.
    func choose(_ client: DraftClient) {
        var next = form
        // The last client's address must not print under this name.
        if next.client != client.name { next.fields?.customer = .init() }
        next.client = client.name
        next.designOf = nil
        if next.fields == nil { next.chosen = client } else { next.fields?.use(client) }
        form = next
    }

    // MARK: Starting

    func startBlank() {
        let defaults = DraftDefaults.read()
        replace(with: DraftForm(currency: defaults.currency, days: defaults.termsDays))
    }

    /// A new draft for one client, with their usual design.
    func fill(client: String, email: String = "", design: ClientDesign? = nil) {
        startBlank()
        choose(DraftClient(name: client, email: email, design: design))
    }

    /// Puts another draft in the place of this one.
    func replace(with next: DraftForm, opened: DraftContent? = nil) {
        guard !ended else { return }
        identity = UUID()
        self.opened = opened
        saved = nil
        pending = nil
        cloud = .idle
        askedDays = nil
        usedNumber = ""
        form = next
        flush()
        if counted == nil { Task { await countInvoices() } }
    }

    func reset() { startBlank() }

    /// Nothing to lose here. A day that has passed since then doesn't count as typed.
    var isBlank: Bool { form.isBlank && saved == nil && form.issued <= Dates.today() }

    /// A draft that nobody has touched starts on the day it is opened.
    func wake() { if isBlank, form.issued != Dates.today() { startBlank() } }

    // MARK: The session

    /// The session locked. Nothing leaves this draft until the same person opens it again.
    func suspend() {
        flush()
        exportPermit.revoke()
        calculating?.cancel()
    }

    func renew(_ renewed: AccountService.Grant) {
        guard !ended, renewed.user.id == owner else { return }
        grant = renewed
        if !exportPermit.extend(to: renewed.expiresAt) {
            newPermit()
            calculate()
        }
    }

    /// The person signed out. Their draft leaves this device.
    func cancel() {
        ended = true
        exportPermit.revoke()
        calculating?.cancel()
        writing?.cancel()
        try? disk.erase(owner)
    }

    // MARK: Totals

    /// The account and the service keep nine digits before the decimals, which holds an everyday price in rupiah or dong.
    var exceedsSavedPriceLimit: Bool {
        form.items.contains { $0.unit_price.prefix(while: { $0 != "." }).count > 9 }
    }
    /// The calculated amounts, or nil while they are not there.
    var amounts: InvoiceTotals? { if case .ready(let totals) = totals { totals } else { nil } }

    func calculate() {
        guard !ended else { return }
        calculating?.cancel()
        totals = .loading
        let currency = form.currency, items = form.items
        calculating = Task { [grant, service] in
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            do {
                let result = try await service.totals(currency: currency, items: items, grant: grant)
                guard !Task.isCancelled else { return }
                totals = .ready(result)
            } catch {
                guard !Task.isCancelled else { return }
                totals = .failed(error.localizedDescription)
            }
        }
    }

    // MARK: Changes

    /// Writes a number into the invoice. A page that shows it already stays as it is, with its finished PDF.
    func give(_ number: String) {
        keepsPage = printed.number == number
        fields.number = number
        keepsPage = false
    }

    /// Without a digit there is nothing to count on from.
    func count(from number: String) {
        guard number.contains(where: { ("0"..."9").contains($0) }), number != lastNumber else { return }
        lastNumber = number
        flush()
    }

    private func edited(from old: DraftForm) {
        if keepsPage { keepSoon() } else { looksChanged() }
        if old.currency != form.currency || old.items != form.items { calculate() }
    }

    private func looksChanged() {
        guard !ended else { return }
        newPermit()
        if case .saved = cloud { cloud = .idle }
        keepSoon()
    }

    private func keepSoon() {
        guard !ended else { return }
        deviceState = .saving
        writing?.cancel()
        writing = Task {
            try? await Task.sleep(for: .milliseconds(400))
            guard !Task.isCancelled else { return }
            flush()
        }
    }

    private func newPermit() {
        exportPermit.revoke()
        exportPermit = DraftExportPermit(expiresAt: grant.expiresAt)
    }

    /// Writes what is typed to this device now. False when the device refuses.
    @discardableResult func flush() -> Bool {
        guard !ended else { return false }
        writing?.cancel()
        writing = nil
        let keeps = !form.isBlank || saved != nil
        let draft = DeviceDraft(form: keeps ? form : nil, opened: keeps ? opened : nil, saved: saved, pending: pending,
                                name: senderName, logo: logo?.png, lastNumber: lastNumber.isEmpty ? nil : lastNumber, title: usualTitle)
        do {
            try disk.write(draft, owner: owner)
            deviceState = keeps ? .saved : .idle
            return true
        } catch {
            deviceState = .unavailable
            return false
        }
    }
}

extension LoadState where Value == BusinessProfile? {
    var profile: BusinessProfile? { if case .ready(let profile) = self { profile } else { nil } }
}
