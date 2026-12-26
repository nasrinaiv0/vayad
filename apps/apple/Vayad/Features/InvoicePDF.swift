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
