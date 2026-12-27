import SwiftUI
#if os(iOS)
import MessageUI

/// Apple's own window for an email, with the address, the text and the PDF in it. The person presses send.
struct MailWindow: UIViewControllerRepresentable {
    /// False when Apple's mail app has no account. Then the text goes to the mail app that the person uses.
    static var isAvailable: Bool { MFMailComposeViewController.canSendMail() }
    let address, subject, text: String
    let pdf: Data
    let name: String
    let done: (_ sent: Bool) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(done: done) }

    func makeUIViewController(context: Context) -> MFMailComposeViewController {
        let window = MFMailComposeViewController()
        window.setToRecipients([address])
        window.setSubject(subject)
        window.setMessageBody(text, isHTML: false)
        window.addAttachmentData(pdf, mimeType: "application/pdf", fileName: name)
        window.mailComposeDelegate = context.coordinator
        return window
    }

    func updateUIViewController(_ window: MFMailComposeViewController, context: Context) {}

    final class Coordinator: NSObject, MFMailComposeViewControllerDelegate {
        private let done: (Bool) -> Void

        init(done: @escaping (Bool) -> Void) { self.done = done }

        nonisolated func mailComposeController(_ controller: MFMailComposeViewController, didFinishWith result: MFMailComposeResult, error: (any Error)?) {
            let sent = result == .sent
            Task { @MainActor in done(sent) }
        }
    }
}
#else
/// A Mac opens the mail app that the person uses.
enum MailWindow { static let isAvailable = false }
#endif
