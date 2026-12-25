import Foundation

/// Any JSON, kept as it is. A record that is written back whole must not lose what a newer app put in it.
enum JSONValue: Hashable, Sendable {
    case null
    case flag(Bool)
    case number(Decimal)
    case text(String)
    case list([JSONValue])
    case object([String: JSONValue])

    var text: String? { if case .text(let value) = self { value } else { nil } }
    var list: [JSONValue]? { if case .list(let value) = self { value } else { nil } }
    var object: [String: JSONValue]? { if case .object(let value) = self { value } else { nil } }

    /// This value as one of the app's own types, or nil when it doesn't fit.
    func read<Value: Decodable>(_ type: Value.Type = Value.self) -> Value? {
        try? JSONDecoder().decode(Value.self, from: JSONEncoder().encode(self))
    }

    /// One of the app's own types as plain JSON.
    init(_ value: some Encodable) throws {
        self = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(value))
    }
}

extension JSONValue: Codable {
    init(from decoder: any Decoder) throws {
        let value = try decoder.singleValueContainer()
        if value.decodeNil() { self = .null }
        else if let flag = try? value.decode(Bool.self) { self = .flag(flag) }
        else if let number = try? value.decode(Decimal.self) { self = .number(number) }
        else if let text = try? value.decode(String.self) { self = .text(text) }
        else if let list = try? value.decode([JSONValue].self) { self = .list(list) }
        else { self = .object(try value.decode([String: JSONValue].self)) }
    }

    func encode(to encoder: any Encoder) throws {
        var value = encoder.singleValueContainer()
        switch self {
        case .null: try value.encodeNil()
        case .flag(let flag): try value.encode(flag)
        case .number(let number): try value.encode(number)
        case .text(let text): try value.encode(text)
        case .list(let list): try value.encode(list)
        case .object(let object): try value.encode(object)
        }
    }
}

extension JSONValue {
    private struct Name: CodingKey {
        let stringValue: String
        var intValue: Int? { nil }
        init(stringValue: String) { self.stringValue = stringValue }
        init?(intValue: Int) { nil }
    }

    /// The fields of an object that one of the app's own types doesn't know.
    static func fields(of decoder: any Decoder, except known: [some CodingKey]) throws -> [String: JSONValue] {
        let record = try decoder.container(keyedBy: Name.self)
        let names = Set(known.map(\.stringValue))
        let others = record.allKeys.filter { !names.contains($0.stringValue) }
        return Dictionary(uniqueKeysWithValues: try others.map { ($0.stringValue, try record.decode(JSONValue.self, forKey: $0)) })
    }

    /// Writes them back beside the fields that the type writes itself.
    static func write(_ fields: [String: JSONValue], to encoder: any Encoder) throws {
        var record = encoder.container(keyedBy: Name.self)
        for (name, value) in fields { try record.encode(value, forKey: Name(stringValue: name)) }
    }
}
