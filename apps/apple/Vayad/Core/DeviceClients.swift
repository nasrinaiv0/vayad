import Foundation
import Observation

/// The contacts of a Free account. They stay in memory on this device until the person logs out. `NativeAccount` keeps
/// the names and drops them at the right moments. The rest of a contact is kept here and goes with its name.
@MainActor @Observable
final class DeviceClients {
    static let shared = DeviceClients()
    private var details = [UUID: ClientCard]()
    @ObservationIgnored private weak var account: NativeAccount?
    @ObservationIgnored private var watching = false

    var isEmpty: Bool { details.isEmpty }

    func all(_ account: NativeAccount) -> [ClientCard] {
        account.contacts.map { details[$0.id] ?? ClientCard(id: $0.id, name: $0.name, email: $0.email) }
            .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    /// Adds a contact, or changes the one with this number. A new name gives it a new number.
    @discardableResult func save(_ card: ClientCard, _ account: NativeAccount) -> ClientCard {
        let place = account.contacts.firstIndex { $0.id == card.id }
        var kept = card
        if let place, account.contacts[place].name == card.name {
            details[card.id] = card
            account.contacts[place].email = card.email
        } else {
            let contact = LocalContact(name: card.name, email: card.email)
            kept.id = contact.id
            details[contact.id] = kept
            if let place { account.contacts[place] = contact } else { account.contacts.append(contact) }
        }
        follow(account)
        return kept
    }

    func remove(_ id: UUID, _ account: NativeAccount) { account.contacts.removeAll { $0.id == id } }

    /// Logging out empties the account's names. What belonged to them goes at the same time.
    private func follow(_ account: NativeAccount) {
        if self.account !== account { watching = false }
        self.account = account
        guard !watching else { return }
        watching = true
        withObservationTracking { _ = account.contacts.count } onChange: { [weak self] in
            // This runs just before the change. The names are read right after it.
            Task { @MainActor in self?.dropUnnamed() }
        }
    }

    private func dropUnnamed() {
        watching = false
        let names = Set(account?.contacts.map(\.id) ?? [])
        details = details.filter { names.contains($0.key) }
        if let account, !details.isEmpty { follow(account) }
    }
}
