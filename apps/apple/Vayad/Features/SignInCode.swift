import SwiftUI

/// The keyboard edits one real field. The six places above it are visual only.
struct SignInCode: View {
    let email: String?
    private static let pause = 60
    @Environment(NativeAccount.self) private var account
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage("vayad.reduceMotion") private var lessMotion = false
    @FocusState private var isTyping: Bool
    @State private var entry = VerificationDigits()
    @State private var resendAt = Date().addingTimeInterval(TimeInterval(Self.pause))
    @State private var seconds = Self.pause
    @State private var sending = false

    private var motion: Animation? { reduceMotion || lessMotion ? nil : .smooth(duration: 0.22) }
    private var waiting: Bool { account.busy || entry.verifying || sending }
    private var title: LocalizedStringKey { email == nil ? "Authenticator code" : "Sign-in code" }

    var body: some View {
        VStack(spacing: 14) {
            if let email {
                VStack(spacing: 3) {
                    Text("We sent a six-digit code to").foregroundStyle(Look.inkSoft)
                    Text(verbatim: email).vayadFont(.body, .semibold).foregroundStyle(Look.ink).privacySensitive()
                }
                .accessibilityElement(children: .combine)
            } else {
                Text("Use the six digits in your authenticator app.").foregroundStyle(Look.inkSoft)
            }

            field
            status
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 16) { actions }.fixedSize(horizontal: true, vertical: false)
                VStack(spacing: 6) { actions }
            }
            Button(email == nil ? "Use another method" : "Use a different email") {
                entry.reset()
                if account.deletionOnly { account.startDeletion() } else { account.endSignIn() }
            }
            .buttonStyle(.plain).vayadFont(.callout, .semibold).foregroundStyle(Look.link).frame(minHeight: Look.control)
        }
        .multilineTextAlignment(.center)
        .vayadFont(.callout)
        .disabled(waiting)
        .onAppear { isTyping = true }
        .onDisappear { entry.reset() }
        .task(id: resendAt) {
            guard email != nil else { return }
            while !Task.isCancelled {
                seconds = max(0, Int(ceil(resendAt.timeIntervalSinceNow)))
                if seconds == 0 { return }
                do { try await Task.sleep(for: .seconds(1)) } catch { return }
            }
        }
        .onChange(of: account.busy) { _, busy in if !busy { isTyping = true } }
    }

    private var field: some View {
        TextField(title, text: Binding(get: { entry.digits }, set: { verify(entry.edit($0)) }))
            .focused($isTyping)
            .textFieldStyle(.plain)
            .textContentType(.oneTimeCode)
            .autocorrectionDisabled()
            #if os(iOS)
            .keyboardType(.numberPad)
            .textInputAutocapitalization(.never)
            #endif
            .foregroundStyle(Color.clear).tint(.clear)
            .frame(maxWidth: 360, minHeight: 58)
            .contentShape(Rectangle())
            .overlay {
                places
                    .environment(\.layoutDirection, .leftToRight)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            .accessibilityLabel(title)
            .accessibilityValue("\(entry.digits.count) of 6 digits")
            .accessibilityHint("The code is checked when you enter all six digits.")
            .privacySensitive()
    }

    private var places: some View {
        let digits = Array(entry.digits)
        return HStack(spacing: 6) {
            ForEach(0..<VerificationDigits.length, id: \.self) { index in
                let current = isTyping && !waiting && index == digits.count
                ZStack {
                    RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous)
                        .fill(current ? Look.accent : Look.raised)
                    if index < digits.count {
                        Text(verbatim: String(digits[index]))
                            .vayadFont(.title, .bold).monospacedDigit().foregroundStyle(Look.ink)
                            .lineLimit(1).minimumScaleFactor(0.6)
                            .transition(.scale(scale: 0.84).combined(with: .opacity))
                    } else if current {
                        Capsule().fill(Look.onAccent).frame(width: 2, height: 21)
                    } else {
                        Circle().fill(Look.muted.opacity(0.42)).frame(width: 5, height: 5)
                    }
                }
                .frame(maxWidth: .infinity)
                .padding(.trailing, index == 2 ? 5 : 0)
            }
        }
        .frame(height: 58)
        .animation(motion, value: digits.count)
        .animation(motion, value: isTyping)
    }

    @ViewBuilder private var status: some View {
        Group {
            if entry.invalidPaste {
                Text("Enter one six-digit code.").foregroundStyle(Look.late)
            } else if sending {
                Text("Sending a new code…")
            } else if entry.verifying {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Checking your code…")
                }
            } else {
                Text("Enter all six digits to sign in automatically.")
            }
        }
        .vayadFont(.footnote).foregroundStyle(Look.muted)
        .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder private var actions: some View {
        PasteButton(payloadType: String.self) { values in
            guard !waiting else { return }
            isTyping = true
            verify(entry.paste(values))
        }
        .labelStyle(.titleAndIcon)
        .buttonBorderShape(.capsule)
        .controlSize(.large)
        .tint(Look.link)
        .frame(minHeight: Look.control)
        .accessibilityLabel("Paste code")
        if email != nil {
            Button(seconds > 0 ? "Resend in \(seconds)s" : "Resend code", action: resend)
                .buttonStyle(.plain).vayadFont(.callout, .semibold)
                .foregroundStyle(seconds > 0 ? Look.muted : Look.link).monospacedDigit()
                .frame(minHeight: Look.control).disabled(seconds > 0)
        }
    }

    private func verify(_ code: String?) {
        guard let code, !account.busy else { return }
        let body = email.map { ["email": $0, "token": code, "type": "email"] } ?? ["code": code]
        Task {
            await account.authenticate("/auth/v1/verify", body: body)
            entry.reset()
            isTyping = true
        }
    }

    private func resend() {
        guard let email, seconds == 0, !waiting else { return }
        entry.reset()
        sending = true
        Task {
            await account.authenticate("/auth/v1/otp", body: ["email": email])
            if account.message.isEmpty {
                seconds = Self.pause
                resendAt = Date().addingTimeInterval(TimeInterval(Self.pause))
            }
            sending = false
            isTyping = true
        }
    }
}
