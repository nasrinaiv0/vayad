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
        try permit.whileValid {}
        try await confirm()
        try Task.checkCancellation()
        return try permit.whileValid { text }
    }

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType:.utf8PlainText) { share in
            try await Data(share.released().utf8)
        }
    }
}
