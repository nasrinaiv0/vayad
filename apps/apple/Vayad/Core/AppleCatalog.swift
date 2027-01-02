import Foundation

enum AppleStoreMode: String, Decodable, Sendable { case test, live }
enum AppleTerm: String, Codable, Sendable { case monthly, annual }

/// A catalog is usable only in the matching, verified App Store installation.
struct AppleCatalog: Decodable, Sendable {
    private let mode: String
    private let account: UUID?
    private let store, monthly, annual, group: String?
    private let purchasable: Bool?

    var track: AppleStoreMode? { AppleStoreMode(rawValue: mode) }

    func plans(for installation: AppleStoreMode?) -> ApplePlans? {
        guard let track, track == installation, store == "apple", let account,
              let group, ApplePlans.validID(group), let monthly, let annual, monthly != annual,
              [monthly, annual].allSatisfy({ product in
                  (1...100).contains(product.count) && product.allSatisfy {
                      $0.isASCII && ($0.isLetter || $0.isNumber || "._-".contains($0))
                  }
              }),
              track == .test || purchasable != nil else { return nil }
        return ApplePlans(account: account, group: group, monthly: monthly, annual: annual,
                          mode: track, purchasable: purchasable ?? true)
    }
}

struct ApplePlans: Equatable, Sendable {
    let account: UUID
    let group, monthly, annual: String
    let mode: AppleStoreMode
    let purchasable: Bool

    func term(for product: String) -> AppleTerm? {
        if product == monthly { return .monthly }
        if product == annual { return .annual }
        return nil
    }

    fileprivate static func validID(_ value: String) -> Bool {
        (1...32).contains(value.count) && value.first != "0" && value.allSatisfy { $0.isASCII && $0.isNumber }
    }

    /// Test builds keep the original payload. Production never uses the default testing route.
    func lookup(_ order: AppleOrder) -> [String: String]? {
        guard order.account == account, order.mode == mode, order.group == group,
              term(for: order.product) != nil, Self.validID(order.original), Self.validID(order.transaction) else { return nil }
        var fields = ["store": "apple", "original_id": order.original, "transaction_id": order.transaction]
        if mode == .live { fields["mode"] = mode.rawValue }
        return fields
    }
}

struct AppleOrder: Sendable {
    let account: UUID?
    let product, original, transaction, group: String
    let mode: AppleStoreMode
    let finish: @MainActor @Sendable () async -> Void
}

struct AppleReceipt: Decodable, Sendable {
    let mode: AppleStoreMode
    let plan: AppleTerm
    let state: String
    let active: Bool

    /// The server decides dates and access. Unknown or contradictory evidence must be checked again.
    var consistent: Bool {
        switch state {
        case "ACTIVE", "CANCELED", "GRACE_PERIOD": true
        case "EXPIRED", "REVOKED", "BILLING_RETRY", "UPGRADED": !active
        default: false
        }
    }
}

extension AccountService {
    func appleCatalog(_ grant: Grant) async throws -> AppleCatalog {
        try await vayad(.post, "/api/v1/store/catalog", grant: grant, body: ["store": "apple"])
    }

    func verifyApple(_ order: AppleOrder, plans: ApplePlans, grant: Grant) async throws -> AppleReceipt {
        guard let fields = plans.lookup(order) else { throw APIError.decoding }
        return try await vayad(.post, "/api/v1/store/verify", grant: grant, body: fields, wait: 30)
    }
}
