import SwiftUI

/// What the bell shows. The switches belong to this device, like in the web app.
struct NotificationSettings: View {
    let notices: NoticeStore
    /// Goes to the Automation page. Without it, that page opens inside Settings.
    var openAutomation: (() -> Void)?

    var body: some View {
        SettingsForm {
            SettingsGroup("Inside Vayad", note: "Vayad alerts you inside the app. Email and push alerts aren’t available yet.") {
                toggle("In-app notifications", "Show them behind the bell.", icon: .bell, .all)
                Group {
                    toggle("Overdue", waiting ?? "Payments that are past their due date.", icon: .clock, .overdue)
                    toggle("Due soon", waiting ?? "Payments due today or within 3 days.", icon: .calendar, .soon)
                }
                .disabled(waiting != nil)
            }
            SettingsGroup("Reminders to clients") {
                if let openAutomation {
                    Button(action: openAutomation) {
                        VayadRow("Open Automation", detail: automation, icon: .workflow, opens: true)
                    }
                    .buttonStyle(.plain)
                } else {
                    NavigationLink { ReminderPreviewView() } label: { VayadRow("Open Automation", detail: automation, icon: .workflow) }
                }
            }
        }
        .innerPage(openAutomation == nil ? "Notifications" : "Notification settings",
                   backTo: openAutomation == nil ? String(localized: "Settings") : String(localized: "Notifications"))
    }

    private var automation: LocalizedStringKey { "When to remind, on what conditions, and the history" }

    private var waiting: LocalizedStringKey? { notices.isOn(.all) ? nil : "Turn on in-app notifications first." }

    private func toggle(_ name: LocalizedStringKey, _ detail: LocalizedStringKey, icon: VayadIcon.Name, _ choice: NoticeStore.Choice) -> some View {
        Toggle(isOn: Binding(get: { notices.isOn(choice) }, set: { notices.change(choice, to: $0) })) {
            VayadRow(name, detail: detail, icon: icon)
        }
        .tint(.green)
    }
}
