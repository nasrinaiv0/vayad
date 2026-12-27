import SwiftUI

/// The message next to the invoice, and the button that opens the app with it.
struct WriteMessage: View {
    /// Apple's own windows, where the person presses send without leaving Vayad.
    private enum Window: String, Identifiable {
        case mail, text
        var id: String { rawValue }
    }
    let app: SendWay.App
    let invoice: OutgoingInvoice
    let sent: () -> Void
    @Environment(DraftStore.self) private var draft
    @Environment(NativeAccount.self) private var account
    @Environment(\.openURL) private var openURL
    @State private var working = false
    @State private var opened = false
    @State private var problem = ""
    @State private var window: Window?

    private var desk: SendDesk { invoice.desk }
    private var way: SendWay { desk.message.way(app, to: desk.client, saying: desk.words) }
    private var opening: SendWay.Opening? { if case .open(let opening) = way { opening } else { nil } }
    private var usesWindow: Bool { app == .email ? MailWindow.isAvailable : app == .sms && TextMessageSheet.isAvailable }

    var body: some View {
        @Bindable var desk = invoice.desk
        return SheetForm {
            if opened {
                SentQuestion(words: app.opened, copy: copy, notYet: { opened = false }, sent: sent)
                trouble
            }
            MessageLetter(words: $desk.words, message: desk.message, app: app, client: desk.client).disabled(working)
            said(pdfPlace)
        }
        .formFoot(isShown: !opened) {
            trouble
            Button { Task { await send() } } label: {
                Label { Text(verbatim: app.button(paste: opening?.paste == true && !usesWindow)) } icon: { VayadIcon(app.icon, size: 18) }
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.vayadPrimary).disabled(working || opening == nil)
        }
        #if os(iOS)
        .sheet(item: $window) { compose($0).ignoresSafeArea() }
        #endif
    }

    @ViewBuilder private var trouble: some View {
        if !problem.isEmpty { Text(verbatim: problem).vayadFont(.subheadline).foregroundStyle(Look.late) }
    }

    private func said(_ words: String) -> some View { Text(verbatim: words).vayadFont(.footnote).foregroundStyle(Look.muted) }

    /// Where the PDF is, because most of these apps take the text only.
    private var pdfPlace: String {
        if app == .email, MailWindow.isAvailable { return String(localized: "The PDF is attached.") }
        return MailWindow.isAvailable ? String(localized: "This sends the text. Email and Another app take the PDF.")
            : String(localized: "This sends the text. Another app takes the PDF.")
    }

    // MARK: Handing it over

    private func send() async {
        guard !working, let opening else { return }
        working = true
        problem = ""
        defer { working = false }
        guard let message = await account.release(opening, of: draft, invoice.file.permit) else {
            problem = account.shareNotice
            return
        }
        if usesWindow {
            window = app == .email ? .mail : .text
            return
        }
        if message.paste { Clipboard.copy(message.text) }
        openURL(message.link) { passed in
            if passed { opened = true } else { problem = app.failed }
        }
    }

    /// For when the text didn't come along in the other app.
    private func copy() async -> Bool {
        problem = ""
        guard let opening, let text = await account.release(opening.text, of: draft, invoice.file.permit) else {
            problem = account.shareNotice
            return false
        }
        Clipboard.copy(text)
        return true
    }

    #if os(iOS)
    @ViewBuilder private func compose(_ window: Window) -> some View {
        switch window {
        case .mail:
            MailWindow(address: desk.client.email, subject: desk.message.subject, text: opening?.text ?? "", pdf: invoice.file.bytes,
                       name: draft.documentFile + ".pdf", done: closed)
        case .text: TextMessageSheet(phone: desk.client.phone, text: opening?.text ?? "", done: closed)
        }
    }

    /// Apple's window says itself whether the person pressed send.
    private func closed(_ wasSent: Bool) {
        window = nil
        if wasSent { sent() }
    }
    #endif
}

/// The PDF through Apple's share sheet, for every other app.
struct SendPDF: View {
    let invoice: OutgoingInvoice
    let sent: () -> Void
    @Environment(DraftStore.self) private var draft
    @Environment(NativeAccount.self) private var account
    @State private var copied = false

    var body: some View {
        SheetForm {
            VayadRow(verbatim: draft.documentFile + ".pdf", detail: String(localized: "Ready to share"), icon: .invoice)
            share
            Text("This shares the PDF only. Copy the message as well if you want to paste it next to it.")
                .vayadFont(.footnote).foregroundStyle(Look.muted)
            Button { Task { await copy() } } label: {
                Label(copied ? "The message is copied" : "Copy the message", icon: copied ? .check : .copy, size: 18).frame(maxWidth: .infinity)
            }
            .buttonStyle(.vayadQuiet)
            if !account.shareNotice.isEmpty { Text(verbatim: account.shareNotice).vayadFont(.subheadline).foregroundStyle(Look.late) }
            if invoice.desk.handedOver {
                SentQuestion(words: String(localized: "Your device handed it over. Vayad can’t see what happens there."), sent: sent)
            }
        }
    }

    private var share: some View {
        let file = invoice.file
        return ShareLink(item: InvoiceShare(pdf: file.bytes, name: draft.documentFile, permit: file.permit,
                                            confirm: { [account, draft, desk = invoice.desk, permit = file.permit] in
                                                try await account.letGo(of: draft, permit)
                                                await desk.handOver()
                                            }),
                         subject: Text(verbatim: invoice.desk.message.subject), preview: SharePreview(draft.documentName)) {
            Label("Choose an app", icon: .share, size: 18).frame(maxWidth: .infinity)
        }
        .buttonStyle(.vayadPrimary)
    }

    private func copy() async {
        let desk = invoice.desk
        guard let text = await account.release(desk.message.whole(desk.words), of: draft, invoice.file.permit) else { return }
        Clipboard.copy(text)
        copied = true
    }
}

/// Only the person knows whether they pressed send in the other app.
private struct SentQuestion: View {
    let words: String
    /// True when the message is on the clipboard.
    var copy: (() async -> Bool)?
    var notYet: (() -> Void)?
    let sent: () -> Void
    @State private var copied = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Did you send it?").vayadFont(.title3).accessibilityAddTraits(.isHeader)
            Text(verbatim: words).vayadFont(.subheadline).foregroundStyle(Look.muted)
            if let copy {
                Button(copied ? "The message is copied" : "Copy the message") { Task { copied = await copy() } }.buttonStyle(CardLink())
            }
            Button(action: sent) { Text("Yes, sent").frame(maxWidth: .infinity) }.buttonStyle(.vayadPrimary)
            if let notYet { Button(action: notYet) { Text("Not yet").frame(maxWidth: .infinity) }.buttonStyle(.vayadQuiet) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
