#if os(iOS)
import MessageUI
import SwiftUI

/// Apple's own window for a text message, with the number and the text filled in. The person presses send.
struct TextMessageSheet: UIViewControllerRepresentable {
    static var isAvailable: Bool { MFMessageComposeViewController.canSendText() }
    let phone: String
    let text: String
    let done: (_ sent: Bool) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(done: done) }

    func makeUIViewController(context: Context) -> MFMessageComposeViewController {
        let window = MFMessageComposeViewController()
        window.recipients = [phone]
        window.body = text
        window.messageComposeDelegate = context.coordinator
        return window
    }

    func updateUIViewController(_ window: MFMessageComposeViewController, context: Context) {}

    final class Coordinator: NSObject, MFMessageComposeViewControllerDelegate {
        private let done: (Bool) -> Void

        init(done: @escaping (Bool) -> Void) { self.done = done }

        nonisolated func messageComposeViewController(_ controller: MFMessageComposeViewController, didFinishWith result: MessageComposeResult) {
            let sent = result == .sent
            Task { @MainActor in done(sent) }
        }
    }
}
#else
import Foundation

/// A Mac has no window for text messages.
enum TextMessageSheet { static let isAvailable = false }
#endif
