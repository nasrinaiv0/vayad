import Foundation

extension AutomationRule {
    enum PaymentStatus: String, Codable, CaseIterable, Sendable { case unpaid, partially_paid, paid, overpaid }

    /// What a clause asks about an invoice before it acts.
    indirect enum Condition: Hashable, Sendable {
        enum Fact: String, CaseIterable, Sendable {
            case overdue, disputed, extension_requested, payment_pending, proof_pending, recipient_valid,
                 connection_healthy, reply_observed, invoice_issued
        }
        enum Measure: String, CaseIterable, Sendable { case outstanding_minor, sends_so_far, days_past_due }
        enum Comparison: String, CaseIterable, Sendable { case gt, gte, lt, lte, eq }

        case fact(Fact, is: Bool)
        case payment([PaymentStatus])
        case measure(Measure, Comparison, Int)
        case all([Condition])
        case any([Condition])
        case not(Condition)
        /// A check from a newer version. Show it as "A check this version can’t show". It is saved as it came.
        case other(JSONValue)

        /// Money is owed and nobody answered: what a plan checks before every message.
        static let open = Condition.all([.payment([.unpaid, .partially_paid]), .fact(.reply_observed, is: false),
                                         .fact(.disputed, is: false), .fact(.payment_pending, is: false), .fact(.proof_pending, is: false)])
        /// The answers that hold a reminder until a person has looked at them.
        static let answered = Condition.any([.fact(.reply_observed, is: true), .fact(.disputed, is: true),
                                             .fact(.payment_pending, is: true), .fact(.proof_pending, is: true)])

        var checks: Int {
            switch self {
            case .all(let parts), .any(let parts): parts.reduce(0) { $0 + $1.checks }
            case .not(let part): part.checks
            case .fact, .payment, .measure, .other: 1
            }
        }
    }
}

extension AutomationRule.Condition: Codable {
    init(from decoder: any Decoder) throws { self.init(try JSONValue(from: decoder)) }
    func encode(to encoder: any Encoder) throws { try json.encode(to: encoder) }

    init(_ json: JSONValue) {
        self = Self.known(json.object ?? [:]) ?? .other(json)
    }

    private static func known(_ parts: [String: JSONValue]) -> Self? {
        if parts.count == 1, let inner = parts["not"] { return .not(Self(inner)) }
        if parts.count == 1, let list = parts["all"]?.list { return .all(list.map(Self.init)) }
        if parts.count == 1, let list = parts["any"]?.list { return .any(list.map(Self.init)) }
        guard let name = parts["fact"]?.text else { return nil }
        if parts.count == 2, name == "payment_status", let list = parts["any_of"]?.list {
            let found = list.compactMap { $0.text.flatMap(AutomationRule.PaymentStatus.init) }
            return found.count == list.count ? .payment(found) : nil
        }
        if parts.count == 3, let measure = Measure(rawValue: name), let sign = parts["op"]?.text.flatMap(Comparison.init),
           let value: Int = parts["value"]?.read() {
            return .measure(measure, sign, value)
        }
        guard let fact = Fact(rawValue: name) else { return nil }
        if parts.count == 1 { return .fact(fact, is: true) }
        guard parts.count == 2, case .flag(let expected)? = parts["equals"] else { return nil }
        return .fact(fact, is: expected)
    }

    var json: JSONValue {
        switch self {
        case .fact(let fact, let expected): .object(["fact": .text(fact.rawValue), "equals": .flag(expected)])
        case .payment(let states): .object(["fact": .text("payment_status"), "any_of": .list(states.map { .text($0.rawValue) })])
        case .measure(let measure, let sign, let value):
            .object(["fact": .text(measure.rawValue), "op": .text(sign.rawValue), "value": .number(Decimal(value))])
        case .all(let parts): .object(["all": .list(parts.map(\.json))])
        case .any(let parts): .object(["any": .list(parts.map(\.json))])
        case .not(let part): .object(["not": part.json])
        case .other(let json): json
        }
    }
}
