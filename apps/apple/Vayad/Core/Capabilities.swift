import Foundation

/// What the service can do for this account now. Anything that is missing from the answer, or that this app
/// can't read, is off. The service decides again on every request, so this only chooses what a screen offers.
struct Capabilities: Decodable, Equatable, Sendable {
    let issuance: Bool
    let emailLive: Bool
    let paymentsLive: Bool
    /// The service saw a verified sign-in.
    let verifiedIdentity: Bool
    /// Premium, from the verified plan.
    let premiumDesigns: Bool
    let completeDrafts: Bool
    let draftPrivacy: Bool
    let personalSummary: Bool
    /// Aries AI can answer. It still needs the person's own choice to send their messages.
    let aiAssistant: Bool
    let aiDesigns: Bool
    let aiBackgrounds: Bool
    let invoiceEmail: Bool
    let mailboxes: Bool
    let followUps: Bool

    init(from decoder: any Decoder) throws {
        // Plain JSON keeps the service's own names, whatever the decoder does to the names in this app.
        guard let answer = try JSONValue(from: decoder).object else { throw APIError.decoding }
        func isOn(_ name: String) -> Bool { answer[name] == .flag(true) }
        issuance = isOn("issuance")
        emailLive = isOn("email_live")
        paymentsLive = isOn("payments_live")
        verifiedIdentity = isOn("verified_identity")
        premiumDesigns = isOn("premium_designs")
        completeDrafts = isOn("complete_drafts_configured")
        draftPrivacy = isOn("draft_privacy_configured")
        personalSummary = isOn("personal_summary_configured")
        aiAssistant = isOn("ai_assistant")
        aiDesigns = isOn("ai_designs_configured")
        aiBackgrounds = isOn("ai_backgrounds_configured")
        invoiceEmail = isOn("invoice_email_configured")
        mailboxes = isOn("mailboxes_configured")
        followUps = isOn("follow_ups_configured")
    }
}
