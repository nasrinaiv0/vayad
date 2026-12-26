import Foundation

/// The business or person whose name is on the invoices. The web app writes the same record (profile.tsx), and a newer
/// one may keep things here that this app doesn't know. So the record stays whole, and only what is set here changes.
///
///     var profile = try await service.businessProfile(grant) ?? BusinessProfile(use: .business)
///     profile[.name] = "River Lane Studio"
///     profile.policies = "Payment is due within 14 days."
struct BusinessProfile: Hashable, Sendable {
    enum Use: String, Sendable { case business, personal }

    /// A plain text in the profile, with the longest text the web app keeps.
    enum Field: String, CaseIterable, Sendable {
        case name, tagline, businessType, email, phone, address, website, taxId, bankName, accountName, accountNumber, policies

        var longest: Int {
            switch self {
            case .name, .accountName: 80
            case .tagline, .bankName: 60
            case .businessType, .accountNumber: 40
            case .email: 254
            case .phone, .taxId: 32
            case .address: 240
            case .website: 120
            case .policies: 1000
            }
        }
    }

    private(set) var record: [String: JSONValue]

    init(use: Use) {
        record = ["use": .text(use.rawValue), "category": .text(use == .personal ? "personal" : "consulting")]
        for field in Field.allCases { record[field.rawValue] = .text("") }
        for key in ["paymentMethods", "brandColours"] { record[key] = .list([]) }
        for key in ["logo", "background"] { record[key] = .text("") }
        record["design"] = .null
    }

    subscript(field: Field) -> String {
        get { (record[field.rawValue]?.text ?? "").cut(to: field.longest) }
        set { record[field.rawValue] = .text(newValue.cut(to: field.longest)) }
    }

    var use: Use {
        get { record["use"]?.text == Use.personal.rawValue ? .personal : .business }
        set { record["use"] = .text(newValue.rawValue) }
    }
    var name: String {
        get { self[.name] }
        set { self[.name] = newValue }
    }
    /// The owner's own terms and policies, printed on every new invoice.
    var policies: String {
        get { self[.policies] }
        set { self[.policies] = newValue }
    }
    var category: BusinessCategory {
        get { record["category"]?.text.flatMap(BusinessCategory.init) ?? (use == .personal ? .personal : .consulting) }
        set { record["category"] = .text(newValue.rawValue) }
    }
    /// Up to three ways to pay with their QR codes. Printing them needs Premium. The bank fields belong to every plan.
    var paymentMethods: [PaymentMethod] {
        get { Array((record["paymentMethods"]?.list ?? []).compactMap { $0.read(PaymentMethod.self) }.filter(\.isValid).prefix(PaymentMethod.most)) }
        set { record["paymentMethods"] = .list(newValue.prefix(PaymentMethod.most).compactMap { try? JSONValue($0) }) }
    }
    /// A prepared PNG as a data address, or empty.
    var logo: String {
        get { record["logo"]?.text.flatMap { DraftImage.logo($0) == nil ? nil : $0 } ?? "" }
        set { record["logo"] = .text(newValue) }
    }
    /// Up to three colours read from the logo.
    var brandColours: [String] {
        get { Array((record["brandColours"]?.list ?? []).compactMap(\.text).filter(HexColour.isValid).prefix(3)) }
        set { record["brandColours"] = .list(newValue.prefix(3).map(JSONValue.text)) }
    }
    /// The design for new invoices. Nil is Vayad's standard paper.
    var design: TemplateSpec? {
        get { record["design"]?.read(TemplateSpec.self) }
        set {
            record["design"] = newValue.flatMap { try? JSONValue($0) } ?? .null
            // A picture is made for one design.
            record["background"] = .text("")
        }
    }
    /// The picture behind `design`, or empty. Set it after the design.
    var background: String {
        get { design == nil ? "" : record["background"]?.text.flatMap { DraftImage.background($0) == nil ? nil : $0 } ?? "" }
        set { record["background"] = .text(newValue) }
    }

    /// How clients pay this business, in the words printed on its invoices.
    func paymentText(premium: Bool) -> String {
        if premium, !paymentMethods.isEmpty { return PaymentMethod.text(paymentMethods) }
        return [("Bank: ", self[.bankName]), ("Account name: ", self[.accountName]), ("Account no.: ", self[.accountNumber])]
            .filter { !$0.1.isEmpty }.map { $0.0 + $0.1 }.joined(separator: "\n")
    }
}

extension BusinessProfile: Codable {
    init(from decoder: any Decoder) throws {
        let value = try decoder.singleValueContainer()
        record = try value.decode([String: JSONValue].self)
        guard record["use"]?.text.flatMap(Use.init) != nil else {
            throw DecodingError.dataCorruptedError(in: value, debugDescription: "Not a profile")
        }
    }

    func encode(to encoder: any Encoder) throws {
        var value = encoder.singleValueContainer()
        try value.encode(record)
    }
}

/// What kind of business it is. It decides which designs come first.
enum BusinessCategory: String, CaseIterable, Codable, Sendable {
    case consulting, creative, hospitality, wellness, legal, retail, interiors, food, construction, health, technology,
         education, events, logistics, other, personal

    /// The choices for a business. `personal` belongs to a person.
    static let business = allCases.filter { $0 != .personal }

    var label: String {
        switch self {
        case .consulting: "Consulting & advisory"
        case .creative: "Creative & design studio"
        case .hospitality: "Hotel & hospitality"
        case .wellness: "Spa, salon & wellness"
        case .legal: "Legal & accounting"
        case .retail: "Retail & boutique"
        case .interiors: "Interiors & architecture"
        case .food: "Food & beverage"
        case .construction: "Construction & trades"
        case .health: "Health & clinics"
        case .technology: "Technology & software"
        case .education: "Education & training"
        case .events: "Events & weddings"
        case .logistics: "Logistics & transport"
        case .other: "Something else"
        case .personal: "Personal"
        }
    }
}

/// Pictures inside a draft or a profile, in the only two forms the service accepts. They share one allowance.
enum DraftImage {
    static let most = 400_000

    static func logo(_ address: String) -> Data? {
        guard let bytes = bytes(address, "data:image/png;base64,", most: most), bytes.count >= 24,
              bytes.starts(with: [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]) else { return nil }
        let sides = [16, 20].map { at in bytes.dropFirst(at).prefix(4).reduce(0) { $0 << 8 | Int($1) } }
        return sides.allSatisfy { (1...256).contains($0) } ? bytes : nil
    }

    static func background(_ address: String) -> Data? {
        guard let bytes = bytes(address, "data:image/webp;base64,", most: 96_000), bytes.count > 12,
              bytes.starts(with: Data("RIFF".utf8)), bytes.dropFirst(8).starts(with: Data("WEBP".utf8)) else { return nil }
        return bytes
    }

    static func address(png: Data) -> String { "data:image/png;base64," + png.base64EncodedString() }

    private static func bytes(_ address: String, _ prefix: String, most: Int) -> Data? {
        address.hasPrefix(prefix) && address.utf8.count <= most ? Data(base64Encoded: String(address.dropFirst(prefix.count))) : nil
    }
}

extension AccountService {
    private struct ProfileRow<Profile: Codable>: Codable {
        var owner_id: String?
        let profile: Profile
        var updated_at: String?
    }

    /// Nil when the person has no profile yet.
    func businessProfile(_ grant: Grant) async throws -> BusinessProfile? {
        let own = grant.user.id.uuidString.lowercased()
        let rows: [ProfileRow<BusinessProfile>] = try await database(.get, "/rest/v1/business_profiles?select=profile&owner_id=eq.\(own)&limit=1", grant: grant)
        return rows.first?.profile
    }

    /// Reads the profile again, changes it and saves it whole, so what another device saved meanwhile stays.
    /// `use` is for someone who has no profile yet.
    @discardableResult
    func changeProfile(_ grant: Grant, use: BusinessProfile.Use = .business, _ change: (inout BusinessProfile) -> Void) async throws -> BusinessProfile {
        var profile = try await businessProfile(grant) ?? BusinessProfile(use: use)
        change(&profile)
        let row = ProfileRow(owner_id: grant.user.id.uuidString.lowercased(), profile: profile, updated_at: Date().ISO8601Format())
        try await database(.post, "/rest/v1/business_profiles?on_conflict=owner_id", grant: grant, body: row,
                           prefer: "resolution=merge-duplicates,return=minimal")
        return profile
    }
}

extension String {
    /// The first part of a text. The web app counts in UTF-16, so this does too. An emoji at the end goes as a whole.
    func cut(to most: Int) -> String {
        guard utf16.count > most else { return self }
        var end = index(startIndex, offsetBy: most, limitedBy: endIndex) ?? endIndex
        while self[..<end].utf16.count > most { end = index(before: end) }
        return String(self[..<end])
    }
}
