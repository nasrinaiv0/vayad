import SwiftUI

/// A guest never mounts the authenticated workspace, even on a shared device.
struct WelcomeView: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.dynamicTypeSize) private var size
    @Environment(\.colorScheme) private var scheme
    @State private var route: GuestStart?
    @State private var reader: PolicyDraftView.Document?
    @State private var signingIn = false

    var body: some View {
        if let grant = account.deletionGrant {
            NavigationStack {
                PrivacyCenter(grant: grant, deletionOnly: true)
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Sign out") { account.logout() }
                        }
                    }
            }
        } else if signingIn || account.deletionOnly || account.needsPlan || account.needsFactor || account.codeEmail != nil {
            NavigationStack {
                SignInView()
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Back") {
                                account.logout()
                                signingIn = false
                            }
                            .disabled(account.busy)
                        }
                    }
            }
        } else {
            GeometryReader { bounds in
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        HStack(spacing: 8) {
                            VayadMark().frame(width: 40, height: 40)
                            Text("Vayad").font(.title2.bold())
                            Spacer()
                            Button { reader = .help } label: {
                                Image(systemName: "questionmark.circle").frame(width: 44, height: 44)
                            }.buttonStyle(.plain).accessibilityLabel("Help Center")
                        }
                        Spacer(minLength: 2)
                        let wide = bounds.size.width >= 760 && !size.isAccessibilitySize
                        let layout = wide ? AnyLayout(HStackLayout(spacing: 36)) : AnyLayout(VStackLayout(spacing: 22))
                        layout {
                            VStack(spacing: 12) {
                                Text("Invoicing,\nminus the fuss.")
                                    .font(.largeTitle.bold()).multilineTextAlignment(.center)
                                    .accessibilityAddTraits(.isHeader)
                                FoxChase().frame(maxWidth: 440).frame(height: min(230, max(104, bounds.size.height * 0.25)))
                            }
                            .frame(maxWidth: .infinity)
                            VStack(spacing: 12) {
                                Text("Try a draft without an account.")
                                    .foregroundStyle(.secondary).font(.callout).multilineTextAlignment(.center)
                                Button { route = .draft } label: {
                                    Text("Create an invoice").frame(maxWidth: .infinity)
                                }.buttonStyle(VayadActionStyle(primary: true))
                                Button { route = .templates } label: {
                                    Text("Browse templates").frame(maxWidth: .infinity)
                                }.buttonStyle(VayadActionStyle())
                                Button("Sign in") { signingIn = true }
                                    .buttonStyle(.plain)
                                    .font(.headline).frame(minHeight: 44)
                            }
                            .frame(maxWidth: 400)
                        }
                        .frame(maxWidth: .infinity)
                        Spacer(minLength: 0)
                        ViewThatFits(in: .horizontal) {
                            HStack(spacing: 18) { legal }.fixedSize(horizontal: true, vertical: false)
                            VStack(spacing: 0) { legal }
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .padding(22)
                    .frame(maxWidth: 980, minHeight: bounds.size.height)
                    .frame(maxWidth: .infinity)
                }
            }
            .background {
                RadialGradient(colors: [Color.yellow.opacity(scheme == .dark ? 0.12 : 0.19), .clear],
                               center: .center, startRadius: 8, endRadius: 330).ignoresSafeArea()
            }
            .sheet(item: $route) { GuestWorkspace(start: $0) }
            .sheet(item: $reader) { document in
                NavigationStack {
                    PolicyDraftView(document: document)
                        .toolbar {
                            ToolbarItem(placement: .confirmationAction) { Button("Done") { reader = nil } }
                        }
                }
                #if os(macOS)
                .frame(minWidth: 500, minHeight: 580)
                #endif
            }
        }
    }

    @ViewBuilder private var legal: some View {
        ForEach([PolicyDraftView.Document.terms, .privacy, .retention]) { document in
            Button(document.title) { reader = document }
                .buttonStyle(.plain).font(.footnote).foregroundStyle(.secondary).frame(minHeight: 44)
        }
    }
}

enum GuestStart: String, Identifiable {
    case draft, templates
    var id: String { rawValue }
}

private struct GuestWorkspace: View {
    @Environment(\.dismiss) private var dismiss
    @State private var editing: Bool
    @State private var confirm = false
    @State private var client = ""
    @State private var sender = ""
    @State private var currency = "PHP"
    @State private var days = 30
    @State private var lines = [GuestLine()]

    init(start: GuestStart) { _editing = State(initialValue: start == .draft) }

    var body: some View {
        NavigationStack {
            Group {
                if editing {
                    Form {
                        Section {
                            TextField("Your business", text: $sender)
                            TextField("Client", text: $client)
                            Picker("Currency", selection: $currency) {
                                ForEach(LocalCurrency.available) { entry in
                                    Text("\(entry.code) · \(entry.name)").tag(entry.code)
                                }
                            }
                            Picker("Payment terms", selection: $days) {
                                ForEach([0, 7, 14, 30, 60], id: \.self) { days in
                                    Text(days == 0 ? "Due on receipt" : "\(days) days").tag(days)
                                }
                            }
                        } header: {
                            Text("Standard · Local draft")
                        } footer: {
                            Text("This draft stays in memory until you leave local mode or close the app. Changing currency does not convert prices.")
                        }
                        ForEach($lines) { $line in
                            GuestItem(line: $line, canRemove: lines.count > 1) {
                                let id = line.id
                                lines.removeAll { $0.id == id }
                            }
                        }
                        if lines.count < 100 {
                            Button("Add item", systemImage: "plus") { lines.append(GuestLine()) }
                        }
                        Section {
                            if let unit = LocalCurrency.available.first(where: { $0.code == currency }),
                               let result = GuestEstimate(lines: lines, digits: unit.digits) {
                                LabeledContent("Subtotal", value: unit.format(result.subtotal))
                                LabeledContent("Discount", value: unit.format(result.discount))
                                LabeledContent("Tax", value: unit.format(result.tax))
                                LabeledContent("Total · \(currency)", value: unit.format(result.total)).font(.headline)
                            } else {
                                Text("Add an item, quantity and price. Check currency precision, tax and discounts.")
                                    .foregroundStyle(.secondary)
                            }
                        } header: {
                            Text("Estimate")
                        } footer: {
                            Text("For review only. Nothing is issued, sent or scheduled.")
                        }
                    }
                    .formStyle(.grouped)
                    .navigationTitle("Create an invoice")
                } else {
                    TemplatesView(onOpenDraft: { editing = true })
                }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(editing ? "Leave" : "Done") {
                        if editing { confirm = true } else { dismiss() }
                    }
                }
            }
        }
        .id(editing)
        .interactiveDismissDisabled(editing)
        .confirmationDialog("Discard this local draft?", isPresented: $confirm, titleVisibility: .visible) {
            Button("Discard draft", role: .destructive) { dismiss() }
            Button("Keep editing", role: .cancel) {}
        } message: {
            Text("This session has no saved copy.")
        }
        #if os(macOS)
        .frame(minWidth: 520, minHeight: 560)
        #endif
    }
}

private struct GuestItem: View {
    @Binding var line: GuestLine
    let canRemove: Bool
    let remove: () -> Void

    var body: some View {
        Section {
            TextField("Item or service", text: $line.item)
            number("Quantity", value: $line.quantity)
            number("Unit price", value: $line.rate)
            DisclosureGroup("Discount and tax") {
                Toggle("Fixed discount", isOn: $line.fixedDiscount)
                number(line.fixedDiscount ? "Discount amount" : "Discount (%)", value: $line.discount)
                number("Tax (%)", value: $line.tax)
                Toggle("Tax included in price", isOn: $line.inclusive)
            }
            if canRemove { Button("Remove item", role: .destructive, action: remove) }
        } header: { Text("Line item") }
    }

    private func number(_ title: String, value: Binding<String>) -> some View {
        LabeledContent(title) {
            TextField(title, text: Binding(get: { value.wrappedValue }, set: {
                value.wrappedValue = String($0.prefix(32)).replacingOccurrences(of: Locale.current.decimalSeparator ?? ".", with: ".")
            }))
            .multilineTextAlignment(.trailing)
            .monospacedDigit()
            #if os(iOS)
            .keyboardType(.decimalPad)
            #endif
        }
    }
}
