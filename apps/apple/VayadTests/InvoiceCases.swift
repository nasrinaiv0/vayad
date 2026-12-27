import XCTest
@testable import Vayad

/// contracts/templates/invoice-cases.json: the same cases the web app and the service must pass.
struct InvoiceCases: Decodable {
    struct Code: Decodable { let code: String, ok: Bool, stored: String?, why: String }
    struct Target: Decodable { let payment: String, website: String, code: String?, label: String? }
    struct Methods: Decodable {
        struct Method: Decodable { let name: String, details: String, code: String? }
        let methods: [Method], text: String
    }
    struct Brand: Decodable { let design: String, colours: [String], palette: [String: String] }
    struct Title: Decodable { let title: String, lines: [String], size: Double }
    let pay_codes: [Code]
    let scan_targets: [Target]
    let method_texts: [Methods]
    let brands: [Brand]
    let titles: [Title]

    static func shared() throws -> InvoiceCases {
        let url = try XCTUnwrap(Bundle(for: BundleMarker.self).url(forResource: "invoice-cases", withExtension: "json"))
        return try JSONDecoder().decode(InvoiceCases.self, from: Data(contentsOf: url))
    }
    private final class BundleMarker {}
}
