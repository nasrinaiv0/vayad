import CoreGraphics
import SwiftUI

/// Whose name, logo and details are on the invoices.
struct BusinessSettings: View {
    @Environment(NativeAccount.self) private var account

    var body: some View {
        if let grant = account.grant, account.premium {
            AccountBusiness(grant: grant)
        } else {
            DeviceBusiness()
        }
    }
}

/// With Free, the name and logo stay on this device.
private struct DeviceBusiness: View {
    @Environment(NativeAccount.self) private var account

    var body: some View {
        SettingsForm {
            if let draft = account.draft { SenderGroup(draft: draft) }
            SettingsGroup("With Premium", note: "Your design and details stay in your account.") {
                SettingsText("Contact details, payment methods, terms and your own design on every invoice.")
                NavigationLink { PlanView() } label: { VayadRow("Compare plans", icon: .card) }
            }
        }
        .innerPage("Business details", backTo: String(localized: "Settings"))
    }
}

/// The name and the logo at the top of an invoice, on this device.
struct SenderGroup: View {
    @Bindable var draft: DraftStore

    var body: some View {
        SettingsGroup("Sender and logo", note: "Your name is printed at the top of an invoice that has no logo.") {
            LogoPicker(logo: $draft.logo)
            SettingsField("Your name or your business", text: $draft.senderName, prompt: "NasrinAI Software Development")
                .onChange(of: draft.senderName) { if draft.senderName.count > 80 { draft.senderName = String(draft.senderName.prefix(80)) } }
        }
    }
}

/// With Premium, the details are in the account and on every device.
private struct AccountBusiness: View {
    let grant: AccountService.Grant
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var form = BusinessForm()
    @State private var answer: SettingsAnswer?
    @State private var leaving = false

    var body: some View {
        SettingsForm {
            switch form.phase {
            case .loading:
                Section { LoadingRows(label: "Loading your details") }.listRowBackground(Color.clear)
            case .failed:
                Section {
                    ErrorState(message: String(localized: "We couldn’t load your details. Check your connection and try again."), retry: load)
                }
                .listRowBackground(Color.clear)
            case .ready:
                MarkGroup(form: form) { answer = $0 }
                ReachGroup(form: form)
                PayGroup(form: form)
                LookGroup(form: form)
            }
        }
        .selectsNumbers()
        .formFoot(on: Look.canvas, isShown: form.hasChanges || answer != nil) {
            SaveBar(title: "Save details", isSaving: form.isSaving, isReady: form.hasChanges, answer: answer) { save() }
        }
        .innerPage("Business details", backTo: String(localized: "Settings"), action: form.hasChanges ? { leaving = true } : nil)
        .modifier(UnsavedQuestion(isPresented: $leaving, save: { save(thenLeave: true) }, leave: { dismiss() }))
        .task { await load() }
        .onChange(of: form.profile) { if form.hasChanges, !form.isSaving { answer = nil } }
    }

    private func load() async {
        await form.load(account.service, grant, name: account.draft?.senderName ?? "", logo: account.draft?.logo?.dataURL ?? "")
    }

    private func save(thenLeave: Bool = false) {
        guard !form.isSaving else { return }
        if let problem = form.profile.problem { return answer = SettingsAnswer(words: problem, isProblem: true) }
        answer = nil
        Task {
            do {
                try await form.save(account.service, grant)
                account.draft?.carry(form.profile)
                answer = SettingsAnswer(words: String(localized: "Business details saved."))
                if thenLeave { dismiss() }
            } catch {
                answer = SettingsAnswer(words: String(localized: "Your details weren’t saved. Check your connection and try again."), isProblem: true)
            }
        }
    }
}

/// The logo or the name, and what kind of business it is.
struct MarkGroup: View {
    @Bindable var form: BusinessForm
    /// Setup asks for this on its own page and has its own heading.
    var isInSetup = false
    let say: (SettingsAnswer?) -> Void
    @State private var logo: InvoiceLogo?

    private var isBusiness: Bool { form.profile.use == .business }

    var body: some View {
        SettingsGroup(isInSetup ? nil : "Your logo or name", note: isInSetup ? nil : "Your logo or name tops every invoice.") {
            if !isInSetup {
                Picker("Vayad is for", selection: Binding { form.profile.use } set: { form.profile.change(to: $0) }) {
                    Text("A business").tag(BusinessProfile.Use.business)
                    Text("Personal use").tag(BusinessProfile.Use.personal)
                }
                .vayadFont(.body)
            }
            LogoPicker(logo: Binding { logo } set: { take($0) })
            SettingsField(isBusiness ? "Business name" : "Your name", text: $form.profile[.name], prompt: isBusiness ? "NasrinAI Software Development" : "Dirk")
            if isBusiness { kind }
        }
        .task { logo = DraftImage.logo(form.profile.logo).flatMap { InvoiceLogo($0) } }
    }

    @ViewBuilder private var kind: some View {
        Picker("Business type", selection: $form.profile[.businessType]) {
            Text("Choose…").tag("")
            ForEach(BusinessProfile.businessTypes, id: \.self) { Text(LocalizedStringKey($0)).tag($0) }
        }
        .vayadFont(.body)
        Picker("Category", selection: $form.profile.category) {
            ForEach(BusinessCategory.business, id: \.self) { Text(LocalizedStringKey($0.label)).tag($0) }
        }
        .vayadFont(.body)
    }

    /// The logo and the picture behind the design share one allowance.
    private func take(_ next: InvoiceLogo?) {
        let address = next?.dataURL ?? ""
        guard address.utf8.count + form.profile.background.utf8.count <= DraftImage.most else {
            return say(SettingsAnswer(words: String(localized: "This logo is too detailed to use with your page background. Try a simpler PNG."), isProblem: true))
        }
        say(nil)
        logo = next
        form.profile.logo = address
        form.profile.brandColours = next?.brandColours ?? []
    }
}

struct ReachGroup: View {
    @Bindable var form: BusinessForm
    var isInSetup = false
    @State private var showsMore = false

    var body: some View {
        SettingsGroup(isInSetup ? nil : "How clients reach you", note: isInSetup ? nil : "Optional. Shown on every invoice.") {
            SettingsField("Email", text: $form.profile[.email], kind: .email)
            SettingsField("Contact number", text: $form.profile[.phone], kind: .phone)
            SettingsField(form.profile.use == .business ? "Business address" : "Address", text: $form.profile[.address], lines: 2...4)
            if isInSetup {
                DisclosureGroup(isExpanded: $showsMore) { more } label: { Text("Website, tax number and tagline").vayadFont(.body) }
            } else { more }
        }
        .onAppear { if ![.website, .taxId, .tagline].allSatisfy({ form.profile[$0].isEmpty }) { showsMore = true } }
    }

    @ViewBuilder private var more: some View {
        SettingsField("Website", text: $form.profile[.website], prompt: "https://example.com", kind: .website)
        SettingsField("Tax number (TIN)", text: $form.profile[.taxId], kind: .digits)
        SettingsField("Tagline", text: $form.profile[.tagline], prompt: "Design and websites")
    }
}

struct PayGroup: View {
    @Bindable var form: BusinessForm
    var isInSetup = false

    var body: some View {
        SettingsGroup("Bank details", note: "Printed while you have no payment methods.") {
            SettingsField("Bank", text: $form.profile[.bankName])
            SettingsField("Account name", text: $form.profile[.accountName])
            SettingsField("Account number", text: $form.profile[.accountNumber], kind: .digits)
            NavigationLink { if isInSetup { SetupPaymentMethods(form: form) } else { PaymentMethodsScreen() } } label: {
                VayadRow("Payment methods", detail: "Up to three, with QR codes", icon: .qrCode)
            }
        }
    }
}

private struct LookGroup: View {
    let form: BusinessForm

    var body: some View {
        SettingsGroup("Invoice design", note: "Choose or change it in Templates.") {
            FactRow("Design", verbatim: form.profile.design?.name ?? String(localized: "Vayad’s own paper"))
        }
    }
}

extension DraftStore {
    /// The open invoice shows the business as it was just saved.
    func carry(_ business: BusinessProfile) {
        senderName = business.name
        logo = DraftImage.logo(business.logo).flatMap { InvoiceLogo($0) }
        Task { await loadProfile() }
    }
}

extension InvoiceLogo {
    /// Up to three colours of the logo, read on this device.
    var brandColours: [String] {
        let side = LogoColours.side
        var points = [UInt8](repeating: 0, count: side * side * 4)
        let isDrawn = points.withUnsafeMutableBytes { bytes -> Bool in
            guard let space = CGColorSpace(name: CGColorSpace.sRGB),
                  let context = CGContext(data: bytes.baseAddress, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
                                          space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            context.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
            return true
        }
        guard isDrawn else { return [] }
        for start in stride(from: 0, to: points.count, by: 4) {
            let alpha = Int(points[start + 3])
            guard alpha > 0, alpha < 255 else { continue }
            for at in start..<(start + 3) { points[at] = UInt8(min(255, Int(points[at]) * 255 / alpha)) }
        }
        return LogoColours.find(in: points)
    }
}
