import Foundation

/// What leaves for good with the account, because only this device has it. The web app names the same things
/// (apps/web/src/features/account/LogoutDialog.tsx).
struct DeviceOnlyRecords: Equatable, Sendable {
    var openDraft = false
    var clients = 0
    var nameOrLogo = false
    /// The number of the last invoice that left this device.
    var lastNumber = ""
    var chats = false
    /// Premium keeps clients, the business name, the logo and the numbering in the account.
    var premium = false
    /// The account is still locked, so only its files say that something is here.
    var isLocked = false

    /// Leaving loses nothing, so nobody has to be asked.
    var isEmpty: Bool { lines.isEmpty && !isLocked }

    var lines: [String] {
        var lines: [String] = []
        if openDraft { lines.append(String(localized: "Your open invoice")) }
        if !premium {
            if clients == 1 { lines.append(String(localized: "1 client")) }
            if clients > 1 { lines.append(String(localized: "\(clients) clients")) }
            if nameOrLogo { lines.append(String(localized: "Your business name and logo")) }
            if !lastNumber.isEmpty { lines.append(String(localized: "Your invoice numbering, now at \(lastNumber)")) }
        }
        if chats { lines.append(String(localized: "Your chats with Aries")) }
        return lines
    }

    /// The words under "Log out and clear device data?".
    var warning: String {
        if isLocked {
            return String(localized: "This device may hold work that isn’t in your account, such as your open invoice. Logging out removes it, and you can’t get it back. Open your account first to keep it.")
        }
        let lines = lines
        guard !lines.isEmpty else {
            return premium ? String(localized: "Everything saved to your account stays.")
                : String(localized: "Nothing gets lost. Your account itself stays.")
        }
        var parts = [String(localized: "Logging out removes these from this device. You can’t get them back."), lines.map { "• " + $0 }.joined(separator: "\n")]
        if premium { parts.append(String(localized: "Everything saved to your account stays.")) }
        return parts.joined(separator: "\n\n")
    }
}

extension NativeAccount {
    /// What would leave this device with the account.
    var deviceOnly: DeviceOnlyRecords {
        guard let draft else { return DeviceOnlyRecords(isLocked: DraftDisk.standard.holdsSomething || ChatDisk.standard.holdsSomething) }
        return DeviceOnlyRecords(
            openDraft: !draft.isSafeToReplace, clients: contacts.count, nameOrLogo: draft.logo != nil || !draft.senderName.trimmed.isEmpty,
            lastNumber: draft.lastNumber, chats: !draft.chats.history.isEmpty, premium: premium)
    }
}
