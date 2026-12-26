import SwiftUI

/// The way to the first invoice. With Premium it is the business, and with Free a name and two choices.
struct SetupView: View {
    @Environment(NativeAccount.self) private var account
    let start: () -> Void

    var body: some View {
        NavigationStack {
            if let grant = account.grant, account.premium {
                BusinessSetup(grant: grant, start: start)
            } else {
                DeviceSetup(start: start)
            }
        }
    }
}

/// Two short steps. The choices are kept on this device when the second one is finished.
private struct DeviceSetup: View {
    let start: () -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @Environment(\.dismiss) private var dismiss
    @AppStorage(DraftDefaults.currencyKey) private var homeCurrency = "PHP"
    @AppStorage(DraftDefaults.termsKey) private var paymentTermsDays = 30
    @State private var flow = SetupFlow.free
    @State private var name = ""
    @State private var currency = "PHP"
    @State private var days = 30
    @State private var problem: SettingsAnswer?

    var body: some View {
        SetupPage(flow: flow, guide: flow.guide(), button: button, answer: problem, back: back, skip: skip, next: next) {
            switch flow.step {
            case .sender:
                SetupHeading("Who’s invoicing?", lead: "Your name or business name tops every invoice.")
                SettingsGroup {
                    SettingsField("Your name", text: $name, prompt: "NasrinAI Software Development")
                        .onChange(of: name) { name = name.cut(to: BusinessProfile.Field.name.longest) }
                }
            case .invoice:
                SetupHeading("Your usual invoice", lead: "You can change both on each one.")
                SettingsGroup { DraftCurrencyPicker(selection: $currency) }
                SettingsGroup("Payment due after") { PaymentDaysPicker(days: $days) }
            default:
                SetupHeading("You’re all set", lead: draft.isBlank ? "\(currency) · \(days) days. Download the PDF before you log out."
                    : "\(currency) · \(days) days. The invoice you started stays as it is. Download the PDF before you log out.")
            }
        }
        .onAppear {
            guard flow.isFirst, name.isEmpty else { return }
            let usual = DraftDefaults.read()
            (name, currency, days) = (draft.senderName, usual.currency, usual.termsDays)
        }
    }

    private var button: LocalizedStringKey {
        switch flow.step {
        case .invoice: "Finish setup"
        case .ready: "Start invoicing"
        default: "Continue"
        }
    }

    private func next() {
        problem = nil
        switch flow.step {
        case .sender where name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && draft.logo == nil:
            return problem = SettingsAnswer(words: String(localized: "Add your name or your business name first."), isProblem: true)
        case .invoice: finish()
        case .ready: return start()
        default: break
        }
        flow.forward()
    }

    private func finish() {
        homeCurrency = currency
        paymentTermsDays = days
        draft.senderName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if draft.isBlank { draft.reset() }
        remember()
    }

    private func back() {
        problem = nil
        if !flow.back() { dismiss() }
    }

    private func skip() {
        remember()
        dismiss()
    }

    private func remember() { if let person = account.grant?.user.id { SetupRecord().finish(person) } }
}
