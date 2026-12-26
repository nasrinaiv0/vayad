import SwiftUI

extension View {
    /// Opens the right app for `outgoing` with the text in it, and asks afterwards whether the person sent it. Nothing
    /// opens when a payment arrived on another device meanwhile.
    func sendsReminders(_ outgoing: Binding<OutgoingReminder?>, desk: MessageDesk, tell: @escaping (WorkNotice) -> Void) -> some View {
        modifier(SendsReminders(outgoing: outgoing, desk: desk, tell: tell))
    }
}

private struct SendsReminders: ViewModifier {
    @Binding var outgoing: OutgoingReminder?
    let desk: MessageDesk
    let tell: (WorkNotice) -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(\.openURL) private var openURL
    @State private var pasting: OutgoingReminder?
    @State private var asking: OutgoingReminder?
    @State private var texting: OutgoingReminder?

    func body(content: Content) -> some View {
        content
            .onChange(of: outgoing) {
                guard let next = outgoing else { return }
                outgoing = nil
                Task { await check(next) }
            }
            .alert("Paste it in the chat", isPresented: shows($pasting), presenting: pasting) { reminder in
                Button { copyAndOpen(reminder) } label: { Text(verbatim: reminder.open) }
                Button("Cancel", role: .cancel) {}
            } message: { Text(verbatim: $0.paste) }
            .alert("Did you send it?", isPresented: shows($asking), presenting: asking) { reminder in
                Button("Yes, sent") { settle(reminder) }
                Button("Not yet", role: .cancel) {}
            } message: { Text(verbatim: $0.opened) }
            #if os(iOS)
            .sheet(item: $texting) { reminder in
                if case .open(let opening) = way(reminder) {
                    TextMessageSheet(phone: reminder.plan.client?.phone ?? "", text: opening.text) { sent in
                        texting = nil
                        // The message app says itself whether the person pressed send.
                        if sent { settle(reminder) }
                    }
                    .ignoresSafeArea()
                }
            }
            #endif
    }

    private func shows(_ reminder: Binding<OutgoingReminder?>) -> Binding<Bool> {
        Binding(get: { reminder.wrappedValue != nil }, set: { if !$0 { reminder.wrappedValue = nil } })
    }

    private func way(_ reminder: OutgoingReminder) -> SendWay { reminder.plan.way(reminder.step, in: reminder.app, from: desk.sender) }

    private func check(_ reminder: OutgoingReminder) async {
        guard let grant = account.grant else { return }
        switch await desk.check(reminder.plan, account.service, grant) {
        case .due(let now): start(OutgoingReminder(plan: now, step: reminder.step, app: reminder.app))
        case .changed: tell(WorkNotice("This reminder just changed. Look at it again before you send it.", isProblem: true))
        case .notNeeded: tell(WorkNotice("This reminder isn’t needed anymore."))
        case nil: tell(WorkNotice("Vayad couldn’t check this reminder. Check your connection.", isProblem: true))
        }
    }

    private func start(_ reminder: OutgoingReminder) {
        switch way(reminder) {
        case .missing(let missing): tell(WorkNotice(verbatim: missing.words, isProblem: true))
        case .phoneOnly: tell(WorkNotice("This app opens only on a phone. Choose another app.", isProblem: true))
        case .open(let opening):
            #if os(iOS)
            if reminder.app == .sms, TextMessageSheet.isAvailable { return texting = reminder }
            #endif
            if opening.paste { pasting = reminder } else { open(opening, reminder) }
        }
    }

    private func copyAndOpen(_ reminder: OutgoingReminder) {
        guard case .open(let opening) = way(reminder) else { return }
        Clipboard.copy(opening.text)
        open(opening, reminder)
    }

    private func open(_ opening: SendWay.Opening, _ reminder: OutgoingReminder) {
        openURL(opening.link) { opened in
            guard opened else { return tell(WorkNotice(verbatim: reminder.failed, isProblem: true)) }
            Task {
                // The other app is in front now. The question waits here until the person is back.
                try? await Task.sleep(for: .seconds(1))
                asking = reminder
            }
        }
    }

    private func settle(_ reminder: OutgoingReminder) {
        guard let grant = account.grant else { return }
        Task {
            let problem = await desk.settle(reminder.step, of: reminder.plan, in: reminder.app, sent: true, account.service, grant)
            tell(problem.map { WorkNotice(verbatim: $0, isProblem: true) } ?? WorkNotice(verbatim: reminder.plan.said(after: reminder.step)))
        }
    }
}
