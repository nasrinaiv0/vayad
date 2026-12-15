import SwiftUI
import UniformTypeIdentifiers

/// An in-memory PDF is passed directly to the system file exporter. No temporary shared URL.
struct InvoicePDF: FileDocument {
    static let readableContentTypes: [UTType] = [.pdf]
    let bytes: Data

    init(_ bytes: Data) { self.bytes = bytes }
    init(configuration: ReadConfiguration) throws {
        guard let data = configuration.file.regularFileContents else { throw APIError.decoding }
        self.bytes = data
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents:bytes)
    }
}

struct DownloadContent: Encodable {
    struct Invoice: Encodable {
        let currency: String
        let issue_date: String
        let due_date: String
        let terms: String
        let items: [DraftLineInput]
    }
    struct Sender: Encodable { let name: String }
    let sender: Sender?
    let client_name: String
    let payment_terms_days: Int
    let invoice: Invoice

    @MainActor init(draft:DraftStore) {
        let date = DateFormatter()
        date.locale = Locale(identifier:"en_US_POSIX")
        date.calendar = Calendar(identifier:.gregorian)
        date.dateFormat = "yyyy-MM-dd"
        let input = draft.input
        sender = draft.senderName.isEmpty ? nil : Sender(name:draft.senderName)
        client_name = draft.clientName
        payment_terms_days = draft.termsDays
        invoice = Invoice(currency:input.currency, issue_date:date.string(from:draft.issueDate),
                          due_date:date.string(from:draft.dueDate),
                          terms:draft.termsDays == 0 ? "Due on receipt" : "Net \(draft.termsDays) days",
                          items:input.items)
    }
}
