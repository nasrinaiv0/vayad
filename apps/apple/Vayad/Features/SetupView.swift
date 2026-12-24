import AVFoundation
import SwiftUI

/// Navigation only advances through the user's controls. Speech is limited to static instructions.
struct SetupView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(DraftStore.self) private var draft
    @State private var speech = AVSpeechSynthesizer()
    @State private var narrate = false
    @State private var step = 0
    @State private var name = ""
    @State private var logo: InvoiceLogo?
    @AppStorage(DraftDefaults.currencyKey) private var currency = "PHP"
    @AppStorage(DraftDefaults.termsKey) private var terms = 30
    let start: () -> Void

    private let directions = [
        "Add your logo, or enter your business or personal name. Then tap Continue.",
        "Choose your usual invoice currency, then tap Continue.",
        "Select when payment is due, then tap Finish setup.",
        "Tap Start invoicing. Add a client and line items. Choose Download draft PDF to keep a copy."
    ]
    private let titles = ["Who’s invoicing?", "Your currency", "Payment terms", "You’re all set"]

    var body: some View {
        VStack(spacing:14) {
            HStack {
                if step > 0 && step < 3 {
                    Button { step -= 1 } label: {
                        Image(systemName:"chevron.left").frame(width:44, height:44)
                    }.buttonStyle(.plain).accessibilityLabel("Back")
                }
                ProgressView(value:Double(min(3, step + 1)), total:3)
                    .accessibilityLabel("Setup progress")
                Button("Skip for now") { dismiss() }.buttonStyle(.plain)
            }
            ScrollView {
                VStack(spacing:20) {
                    FoxChase().frame(maxWidth:340).frame(height:158).id(step == 3)
                    Text(titles[step]).font(.title.bold()).accessibilityAddTraits(.isHeader)
                    switch step {
                    case 0:
                        LogoPicker(logo:$logo)
                        TextField("Business name or your name", text:$name).textFieldStyle(.roundedBorder)
                    case 1:
                        DraftCurrencyPicker(selection:$currency)
                    case 2:
                        Picker("Payment terms", selection:$terms) {
                            ForEach(DraftDefaults.terms, id:\.self) { Text("\($0) days").tag($0) }
                        }.pickerStyle(.segmented)
                    default:
                        Label("\(currency) · \(terms) days", systemImage:"checkmark.circle.fill")
                    }
                }
            }
            HStack {
                Toggle("Read steps aloud", isOn:$narrate).toggleStyle(.switch)
            }
            HStack {
                Text(directions[step]).font(.callout).foregroundStyle(.secondary)
                Spacer()
                Image(systemName:"arrow.down").accessibilityHidden(true)
            }
            Button(step == 3 ? "Start invoicing" : step == 2 ? "Finish setup" : "Continue") {
                if step == 3 {
                    start()
                    dismiss()
                } else {
                    if step == 2 {
                        draft.logo = logo
                        draft.senderName = name.trimmingCharacters(in:.whitespacesAndNewlines)
                        if draft.isBlank { draft.reset() }
                    }
                    step += 1
                }
            }
            .buttonStyle(VayadActionStyle(primary:true))
            .disabled(step == 0 && ((logo == nil && name.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty) || name.count > 80))
        }
        .padding(22)
        .onAppear { name = draft.senderName; logo = draft.logo }
        .onChange(of:narrate) { _,_ in readInstruction() }
        .onChange(of:step) { _,_ in readInstruction() }
        .onDisappear { speech.stopSpeaking(at:.immediate) }
    }

    private func readInstruction() {
        speech.stopSpeaking(at:.immediate)
        guard narrate else { return }
        let text = (step < 3 ? "Step \(step + 1) of three. " : "") + directions[step]
        let line = AVSpeechUtterance(string:text)
        line.voice = AVSpeechSynthesisVoice(language:"en-US")
        speech.speak(line)
    }
}
