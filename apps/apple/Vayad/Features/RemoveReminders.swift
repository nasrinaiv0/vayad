import SwiftUI

extension View {
    /// Takes the reminders in `asked` away. Those that sent nothing yet go at once and can come back for a moment. For
    /// all others there is one question first. `done` runs after they are gone, before `tell` says so.
    func removesReminders(_ asked: Binding<MessagePlan?>, desk: MessageDesk, tell: @escaping (WorkNotice) -> Void, done: @escaping () -> Void = {}) -> some View {
        modifier(RemovesReminders(asked: asked, desk: desk, tell: tell, done: done))
    }
}

private struct RemovesReminders: ViewModifier {
    @Binding var asked: MessagePlan?
    let desk: MessageDesk
    let tell: (WorkNotice) -> Void
    let done: () -> Void
    @Environment(NativeAccount.self) private var account
    @State private var asking: MessagePlan?

    func body(content: Content) -> some View {
        content
            .onChange(of: asked) {
                guard let plan = asked else { return }
                asked = nil
                if plan.canReturn() { remove(plan) } else { asking = plan }
            }
            .confirmationDialog("Remove these reminders?", isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }),
                                titleVisibility: .visible, presenting: asking) { plan in
                Button("Remove", role: .destructive) { remove(plan) }
                Button("Keep them", role: .cancel) {}
            } message: { _ in
                Text("The days that are left and what you marked as sent are deleted. You can’t undo this.")
            }
    }

    private func remove(_ plan: MessagePlan) {
        guard let grant = account.grant else { return }
        Task {
            if let problem = await desk.change(plan, .remove, account.service, grant) { return tell(WorkNotice(verbatim: problem, isProblem: true)) }
            done()
            tell(WorkNotice("Reminders removed", undo: plan.canReturn() ? { bringBack(plan) } : nil))
        }
    }

    private func bringBack(_ plan: MessagePlan) {
        guard let grant = account.grant else { return }
        Task { if let problem = await desk.bringBack(plan, account.service, grant) { tell(WorkNotice(verbatim: problem, isProblem: true)) } }
    }
}
