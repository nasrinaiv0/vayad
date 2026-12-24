import SwiftUI
import UniformTypeIdentifiers

/// An in-memory PDF is passed directly to the system file exporter. No temporary shared URL.
struct InvoicePDF: FileDocument {
    static let readableContentTypes: [UTType] = [.pdf]
    private let bytes: Data
    let permit: DraftExportPermit

    init(_ bytes: Data, permit: DraftExportPermit) {
        self.bytes = bytes
        self.permit = permit
    }

    init(configuration: ReadConfiguration) throws {
        // Export only. An imported document has no active draft or account.
        throw CocoaError(.fileReadUnsupportedScheme)
    }

    func checkedFile() throws -> FileWrapper {
        try permit.whileValid { FileWrapper(regularFileWithContents:bytes) }
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        try checkedFile()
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
    struct Presentation: Encodable { let logo_png: String }
    let sender: Sender?
    let presentation: Presentation?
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
        presentation = draft.logo.map { Presentation(logo_png:$0.dataURL) }
        client_name = draft.clientName
        payment_terms_days = draft.termsDays
        invoice = Invoice(currency:input.currency, issue_date:date.string(from:draft.issueDate),
                          due_date:date.string(from:draft.dueDate),
                          terms:draft.termsDays == 0 ? "Due on receipt" : "Net \(draft.termsDays) days",
                          items:input.items)
    }
}
