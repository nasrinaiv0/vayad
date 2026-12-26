import PhotosUI
import SwiftUI

/// One payment method. Nothing changes until it is saved, and only a complete one can be.
struct PaymentMethodForm: View {
    /// The method to change, or nil for a new one.
    let method: PaymentMethod?
    /// Returns what went wrong, or nil.
    let save: (PaymentMethod) async -> String?
    @State private var draft: PaymentMethod
    /// What is typed in the link field. Nil while the field is closed.
    @State private var link: String?
    @State private var codeProblem = ""
    @State private var problem = ""
    @State private var isReading = false
    @State private var isSaving = false
    @FocusState private var isNaming: Bool
    @Environment(\.dismiss) private var dismiss

    init(method: PaymentMethod?, save: @escaping (PaymentMethod) async -> String?) {
        self.method = method
        self.save = save
        _draft = State(initialValue: method ?? PaymentMethod(name: ""))
    }

    var body: some View {
        NavigationStack {
            Form {
                Section { names }.listRowBackground(Color.clear).listRowInsets(EdgeInsets())
                Section {
                    FieldRow("Name", text: text(\.name, PaymentMethod.longestName), focus: $isNaming)
                    FieldRow("Details", text: text(\.details, PaymentMethod.longestDetails), hint: PaymentPreset.hint(for: draft.name), lines: 2...5)
                } footer: { Text("The details print beside the code.") }
                .listRowBackground(Look.surface)
                PayCodeSection(code: $draft.code, link: $link, problem: $codeProblem, isReading: $isReading, name: draft.name)
            }
            .formStyle(.grouped)
            .scrollContentBackground(.hidden)
            .background(Look.canvas)
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle(method.map { Text("Edit \($0.name)") } ?? Text("Add a payment method"))
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .sheetClose { dismiss() }
            .safeAreaInset(edge: .bottom, spacing: 0) { foot }
        }
        .onChange(of: draft) { problem = "" }
        .onChange(of: link) { problem = "" }
        // A swipe must not throw away what was typed. Close still does.
        .interactiveDismissDisabled(isSaving || link != nil || draft != method ?? PaymentMethod(name: ""))
        .modifier(AppLockPrivacyCover())
        #if os(macOS)
        .frame(minWidth: 480, minHeight: 560)
        #endif
    }

    private var names: some View {
        let known = PaymentPreset.offered(in: Locale.current.region?.identifier).map(\.name)
        return LazyVGrid(columns: [GridItem(.adaptive(minimum: 104), spacing: 8)], spacing: 8) {
            ForEach(known, id: \.self) { name in
                Button { draft.name = name } label: { Text(verbatim: name) }.buttonStyle(ChipStyle(isChosen: draft.name == name))
            }
            Button("Other") {
                if known.contains(draft.name) { draft.name = "" }
                isNaming = true
            }
            .buttonStyle(ChipStyle(isChosen: !draft.name.isEmpty && !known.contains(draft.name)))
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Common names")
    }

    private func text(_ part: WritableKeyPath<PaymentMethod, String>, _ most: Int) -> Binding<String> {
        Binding { draft[keyPath: part] } set: { draft[keyPath: part] = $0.fitted(to: most) }
    }

    private var foot: some View {
        VStack(spacing: 8) {
            if !problem.isEmpty { Text(verbatim: problem).vayadFont(.footnote).foregroundStyle(Look.late).multilineTextAlignment(.center) }
            Button { Task { await keep() } } label: {
                Text(isSaving ? "Saving…" : method == nil ? "Add method" : "Save changes").frame(maxWidth: .infinity)
            }
            .buttonStyle(.vayadPrimary)
            .disabled(isSaving || isReading)
        }
        .frame(maxWidth: 560)
        .padding(.horizontal, 16).padding(.top, 10).padding(.bottom, 12)
        .frame(maxWidth: .infinity)
        .background(Look.surface)
    }

    private func keep() async {
        let next = PaymentMethod(name: draft.name.trimmed, details: draft.details.trimmed, code: draft.code)
        let isUnfinished = link?.trimmed.isEmpty == false && next.code == nil
        // The box of the link says it itself.
        if isUnfinished {
            codeProblem = String(localized: "This link can't be used. It has to start with https://")
            return say(codeProblem)
        }
        problem = next.missing ?? ""
        guard problem.isEmpty else { return say(problem) }
        isSaving = true
        if let words = await save(next) {
            problem = words
            say(words)
        } else { dismiss() }
        isSaving = false
    }

    private func say(_ words: String) { AccessibilityNotification.Announcement(words).post() }
}

extension PaymentMethod {
    /// What a person still has to do before this can be saved.
    fileprivate var missing: String? {
        if name.isEmpty { return String(localized: "Give it a name, such as Bank transfer.") }
        if details.isEmpty, code == nil { return String(localized: "Add details or a QR code, so clients know where to pay.") }
        return isValid ? nil : String(localized: "Some of these characters can't be printed. Type the name and details again.")
    }
}

/// The QR code of a method: read from a picture on this device, or made from a link.
private struct PayCodeSection: View {
    @Binding var code: String?
    @Binding var link: String?
    @Binding var problem: String
    @Binding var isReading: Bool
    let name: String
    #if os(iOS)
    @State private var choice: PhotosPickerItem?
    @State private var takesPhoto = false
    #else
    @State private var choosesFile = false
    #endif

    var body: some View {
        Section {
            if link != nil {
                FieldRow("Payment link", text: Binding { link ?? "" } set: { type($0) }, prompt: "https://example.com", kind: .web,
                         problem: problem.isEmpty ? nil : Text(verbatim: problem))
            }
            if let code {
                HStack(alignment: .top, spacing: 14) {
                    PayCodeImage(code: code, name: name)
                    VStack(alignment: .leading, spacing: 4) {
                        PayCodeFacts(code: code)
                        Button("Remove code", role: .destructive, action: clear).buttonStyle(.borderless)
                            .vayadFont(.callout, .semibold).foregroundStyle(Look.late).frame(minHeight: Look.control)
                    }
                }
            } else { ways }
            if link == nil, !problem.isEmpty { Text(verbatim: problem).vayadFont(.subheadline).foregroundStyle(Look.late) }
        } header: { Text("QR code (optional)") } footer: {
            if code == nil, link == nil { Text("A photo or screenshot of your code works. It's read on this device and never uploaded.") }
        }
        .listRowBackground(Look.surface)
        #if os(iOS)
        .onChange(of: choice) { _, item in
            guard let item else { return }
            choice = nil
            Task { await use { try await item.loadTransferable(type: Data.self) } }
        }
        .fullScreenCover(isPresented: $takesPhoto) {
            CameraPhoto { photo in
                takesPhoto = false
                if let photo { Task { await use { photo } } }
            }
            .ignoresSafeArea()
        }
        #else
        .fileImporter(isPresented: $choosesFile, allowedContentTypes: [.image]) { file in
            guard case .success(let place) = file else { return }
            Task {
                await use {
                    guard place.startAccessingSecurityScopedResource() else { return nil }
                    defer { place.stopAccessingSecurityScopedResource() }
                    return try Data(contentsOf: place)
                }
            }
        }
        #endif
    }

    @ViewBuilder private var ways: some View {
        Group {
            #if os(iOS)
            PhotosPicker(selection: $choice, matching: .images) { Label(isReading ? "Reading…" : "Choose picture", icon: .imageAdd) }
            if CameraPhoto.isThere {
                Button { takePhoto() } label: { Label("Take photo", icon: .camera) }
            }
            #else
            Button { choosesFile = true } label: { Label(isReading ? "Reading…" : "Choose picture", icon: .imageAdd) }
            #endif
            if link == nil {
                Button {
                    problem = ""
                    link = ""
                } label: { Label("Paste link", icon: .link) }
            }
        }
        // Without this one tap on the row would press every button in it.
        .buttonStyle(.borderless).vayadFont(.body, .medium).foregroundStyle(Look.ink)
        .frame(maxWidth: .infinity, minHeight: Look.control, alignment: .leading)
        .disabled(isReading)
    }

    #if os(iOS)
    private func takePhoto() {
        problem = CameraPhoto.isBlocked ? String(localized: "Vayad can't use the camera. Allow it in the Settings app, or choose a picture.") : ""
        takesPhoto = problem.isEmpty
    }
    #endif

    private func use(_ picture: () async throws -> Data?) async {
        isReading = true
        problem = ""
        // An empty link box would show what is wrong with the picture as if it were its own.
        if link?.trimmed.isEmpty == true { link = nil }
        defer { isReading = false }
        do {
            guard let data = try? await picture() else {
                throw APIError.validation(String(localized: "This picture can't be opened. Try a photo or a screenshot."))
            }
            code = try await PayCodePicture.read(data)
            link = nil
            AccessibilityNotification.Announcement(PayCode.about(code ?? "").opens).post()
        } catch {
            problem = error.localizedDescription
            AccessibilityNotification.Announcement(problem).post()
        }
    }

    private func type(_ text: String) {
        problem = ""
        link = text.fitted(to: 500)
        code = PayCode.link(text)
    }

    private func clear() {
        problem = ""
        code = nil
        link = nil
    }
}

/// The code as Vayad prints it: drawn again from its contents, so it stays sharp at any size.
struct PayCodeImage: View {
    let code, name: String
    @ScaledMetric private var side: CGFloat = 76

    var body: some View {
        if let picture = QRPicture.of(code) {
            Image(decorative: picture, scale: 1).interpolation(.none).resizable().scaledToFit()
                .padding(4)
                .frame(width: min(side, 120), height: min(side, 120))
                .background(.white, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .overlay { RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Look.hairline, lineWidth: 1) }
                .accessibilityElement()
                .accessibilityAddTraits(.isImage)
                .accessibilityLabel(name.isEmpty ? Text("QR code for this payment method") : Text("QR code for \(name)"))
        }
    }
}

/// Who a code pays and whether it asks for a set amount, when the code says so itself.
struct PayCodeFacts: View {
    let code: String

    var body: some View {
        let about = PayCode.about(code)
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: about.opens).vayadFont(.subheadline, .semibold)
            if !about.amount.isEmpty {
                Text("Always asks for \(about.amount). A code without an amount suits every invoice.").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
        }
    }
}
