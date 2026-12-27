import Foundation
import Observation

extension BusinessProfile {
    /// The kinds of business of the web app (profile.tsx). The words are saved, so they stay as they are.
    static let businessTypes = ["Sole proprietorship", "Partnership", "Corporation", "Cooperative", "Freelancer", "Non-profit", "Other"]

    /// Changes between a business and a person. A person has one category, and a business can't keep it.
    mutating func change(to next: Use) {
        guard next != use else { return }
        use = next
        category = next == .personal ? .personal : .consulting
        if next == .personal { self[.businessType] = "" }
    }

    /// Text without spaces around it, and a website that opens in a browser.
    func tidied() -> BusinessProfile {
        var next = self
        for field in Field.allCases {
            let clean = self[field].tidy
            if clean != self[field] { next[field] = clean }
        }
        let site = next[.website]
        if !site.isEmpty, !site.contains("://") { next[.website] = "https://" + site }
        return next
    }

    /// What stops these details from being saved, or nil.
    var problem: String? {
        if self[.name].tidy.isEmpty, logo.isEmpty { return String(localized: "Add your logo or your name. One of them tops every invoice.") }
        let email = self[.email].tidy
        if !email.isEmpty, !EmailAddress.isLikely(email) { return String(localized: "Check the email address.") }
        let site = tidied()[.website]
        if !site.isEmpty {
            guard let url = URL(string: site), ["https", "http"].contains(url.scheme?.lowercased() ?? ""), url.host?.contains(".") == true
            else { return String(localized: "Check the website address.") }
        }
        return nil
    }
}

enum EmailAddress {
    /// One name, one @ and a place with a dot. Only a message that arrives proves that an address works.
    static func isLikely(_ text: String) -> Bool {
        let parts = text.split(separator: "@", omittingEmptySubsequences: false)
        guard parts.count == 2, !parts[0].isEmpty, !text.contains(where: \.isWhitespace) else { return false }
        let places = parts[1].split(separator: ".", omittingEmptySubsequences: false)
        return places.count > 1 && places.allSatisfy { !$0.isEmpty }
    }
}

private extension String {
    /// Without spaces and new lines around it.
    var tidy: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}

/// The business details while a person changes them. Saving sends only what changed here, on top of what the account
/// has by then.
@MainActor @Observable
final class BusinessForm {
    enum Phase: Equatable { case loading, failed, ready }

    private(set) var phase = Phase.loading
    private(set) var isSaving = false
    var profile = BusinessProfile(use: .business)
    /// What the account has.
    private(set) var saved = BusinessProfile(use: .business)
    /// The account has no business yet, so the name and logo of this device were filled in.
    private(set) var isNew = false

    var hasChanges: Bool { phase == .ready && (isNew || profile != saved) }

    /// Reads the account once. `name` and `logo` are what this device printed until now.
    func load(_ service: AccountService, _ grant: AccountService.Grant, name: String = "", logo: String = "") async {
        guard phase != .ready else { return }
        phase = .loading
        do {
            let known = try await service.businessProfile(grant)
            saved = known ?? BusinessProfile(use: .business)
            isNew = known == nil
            profile = saved
            if profile.name.tidy.isEmpty, profile.logo.isEmpty {
                if !name.tidy.isEmpty { profile.name = name }
                if !logo.isEmpty { profile.logo = logo }
            }
            phase = .ready
        } catch is CancellationError {
        } catch {
            phase = .failed
        }
    }

    /// True once the account has the details.
    func save(_ service: AccountService, _ grant: AccountService.Grant) async throws {
        let before = saved, wanted = profile.tidied()
        isSaving = true
        defer { isSaving = false }
        let now = try await service.changeProfile(grant, use: wanted.use) { $0.take(wanted, changedFrom: before) }
        saved = now
        profile = now
        isNew = false
    }
}

extension BusinessProfile {
    /// Takes over what `wanted` changed. What another device saved in the meantime stays.
    mutating func take(_ wanted: BusinessProfile, changedFrom before: BusinessProfile) {
        if wanted.use != before.use { use = wanted.use }
        if wanted.category != before.category { category = wanted.category }
        for field in Field.allCases where wanted[field] != before[field] { self[field] = wanted[field] }
        if wanted.logo != before.logo { logo = wanted.logo }
        if wanted.paymentMethods != before.paymentMethods { paymentMethods = wanted.paymentMethods }
        if wanted.brandColours != before.brandColours { brandColours = wanted.brandColours }
        if wanted.design != before.design || wanted.background != before.background {
            design = wanted.design
            background = wanted.background
        }
    }
}

extension AccountService.Person {
    /// The address they signed in with, unless Apple made it up to hide theirs.
    var shownEmail: String { email.flatMap { $0.hasSuffix("@privaterelay.appleid.com") ? nil : $0 } ?? "" }
}
