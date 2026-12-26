import Foundation
import Observation

/// Terms and policies for an invoice. The ready-made ones have the web app's words (apps/web/src/features/terms/terms.ts).
enum TermsWording {
    static let longest = 1000

    static var readyMade: [AnswerCard.Terms] {
        [.init(title: String(localized: "Short and simple"),
               text: String(localized: "Please pay by the due date. Contact us before then if something needs to change.")),
         .init(title: String(localized: "Deposit first"),
               text: String(localized: "Work starts after a 50% deposit. The balance is due when the work is delivered.")),
         .init(title: String(localized: "Changes and extras"),
               text: String(localized: "The price covers the work listed here. Changes are quoted and agreed in writing before we start them.")),
         .init(title: String(localized: "Late payment"),
               text: String(localized: "If a payment is late, we will send a reminder and agree on a new date with you. Work may pause until the balance is paid.")),
         .init(title: String(localized: "Refunds and cancelling"),
               text: String(localized: "If you cancel before work starts, we return your deposit. After work starts, you pay for what is done up to that day.")),
         .init(title: String(localized: "Delivery"),
               text: String(localized: "We deliver on the date we agreed. If something we need from you arrives late, the delivery date moves by the same time.")),
         .init(title: String(localized: "Who owns the work"),
               text: String(localized: "The finished work is yours once the invoice is paid in full. Until then, please do not publish it or pass it on."))]
    }

    /// The text with an option below it, or nil when it is there already or doesn't fit.
    static func adding(_ option: String, below own: String) -> String? {
        let current = own.trimmingCharacters(in: .whitespacesAndNewlines)
        let both = current + "\n\n" + option
        return current.isEmpty || current.contains(option) || both.utf16.count > longest ? nil : both
    }
}

extension TermsBrief.Deposit {
    var title: String {
        switch self {
        case .none: String(localized: "Nothing")
        case .quarter: String(localized: "25%")
        case .half: String(localized: "50%")
        case .full: String(localized: "All of it")
        }
    }
}

extension TermsBrief.Subject {
    var title: String {
        switch self {
        case .late_payment: String(localized: "Late payment")
        case .changes: String(localized: "Changes")
        case .refunds: String(localized: "Refunds")
        case .delivery: String(localized: "Delivery")
        case .ownership: String(localized: "Who owns the work")
        }
    }
}

extension TermsBrief.Tone {
    var title: String {
        switch self {
        case .friendly: String(localized: "Friendly")
        case .plain: String(localized: "Plain")
        case .formal: String(localized: "Formal")
        }
    }
}

/// Aries writes terms from three choices. Nothing is sent before the person allows it, and stopping goes back to the choices.
@MainActor @Observable
final class TermsWriter {
    enum Step: Equatable { case choose, ask, write, pick([AnswerCard.Terms]) }
    typealias Write = @Sendable (TermsBrief) async throws -> [AnswerCard.Terms]

    private(set) var step = Step.choose
    private(set) var problem: String?
    var brief: TermsBrief
    @ObservationIgnored private var work: Task<Void, Never>?

    init(business: BusinessCategory, country: String) {
        brief = TermsBrief(business: business, country: country, deposit: .half, subjects: [.late_payment, .changes])
    }

    /// Asks first when the person hasn't allowed AI answers.
    func start(allowed: Bool, _ write: @escaping Write) {
        guard brief.isReady else { return }
        problem = nil
        guard allowed else { return step = .ask }
        step = .write
        let brief = brief
        work = Task {
            do {
                let options = try await write(brief)
                if !Task.isCancelled { step = .pick(options) }
            } catch is CancellationError {
            } catch {
                guard !Task.isCancelled else { return }
                problem = APIError.assistantWords(error)
                step = .choose
            }
        }
    }

    /// Back to the choices. An answer that is still on its way is dropped.
    func stop() {
        work?.cancel()
        work = nil
        step = .choose
    }

    /// The request that is under way, for tests.
    func finish() async { await work?.value }
}
