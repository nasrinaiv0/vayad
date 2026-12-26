import CoreTransferable
import UniformTypeIdentifiers

/// The system asks for this text only when a person picks a destination, which can be long after
/// the share sheet opened. Check the draft, account and plan then, and again after the reply.
/// A refused check throws, so the destination receives nothing.
struct EstimateShare: Transferable, Sendable {
    let text: String
    let permit: DraftExportPermit
    let confirm: @Sendable () async throws -> Void

    func released() async throws -> String {
        try await permit.release(text, after: confirm)
    }

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType:.utf8PlainText) { share in
            try await Data(share.released().utf8)
        }
    }
}

/// The finished PDF for the share sheet, under the same checks.
struct InvoiceShare: Transferable, Sendable {
    let pdf: Data
    let name: String
    let permit: DraftExportPermit
    let confirm: @Sendable () async throws -> Void

    func released() async throws -> Data { try await permit.release(pdf, after: confirm) }

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: .pdf) { (share: InvoiceShare) in try await share.released() }
            .suggestedFileName { (share: InvoiceShare) in share.name + ".pdf" }
    }
}
