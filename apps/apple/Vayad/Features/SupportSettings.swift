import SwiftUI
#if os(iOS)
import UIKit
#else
import AppKit
#endif

/// Write to a person, report a problem, see how the service is doing, and what this copy of Vayad is.
struct SupportSettings: View {
    var service = APIClient.live
    var back = String(localized: "Settings")

    var body: some View {
        SettingsForm {
            SettingsGroup("Contact support") {
                SettingsText("A person reads every message. Leave out passwords, codes, client details and bank information.")
                EmailSupportButton()
                Text(verbatim: SupportMail.support).vayadFont(.subheadline).foregroundStyle(Look.muted).textSelection(.enabled)
            }
            ProblemReport()
            ServiceStatusGroup(service: service)
            SettingsGroup("About Vayad", note: "Vayad prepares drafts and estimates. It doesn’t issue tax invoices or collect payments.") {
                FactRow("Made by", verbatim: "NasrinAI")
                FactRow("Version", verbatim: AppVersion.current.words)
            }
            SettingsGroup("Licenses & acknowledgments") {
                ForEach(OpenLicence.all) { licence in
                    NavigationLink { LicenceText(licence: licence) } label: { VayadRow(verbatim: licence.name, detail: licence.terms) }
                }
            }
        }
        .innerPage("Support & about", backTo: back)
    }
}

struct EmailSupportButton: View {
    @Environment(\.openURL) private var openURL

    var body: some View {
        Button { SupportMail.question().map { openURL($0) } } label: { Label("Email support", icon: .mail) }.buttonStyle(.vayadQuiet)
    }
}

/// What a person sends with a report. Nothing leaves this device before they send the email themselves.
private struct ProblemReport: View {
    @AppStorage("vayad.theme") private var theme = "system"
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var textSize
    @Environment(\.openURL) private var openURL
    @State private var answer: SettingsAnswer?

    private var facts: String {
        #if os(iOS)
        let app = "Vayad for iPhone and iPad", system = "iOS "
        #else
        let app = "Vayad for Mac", system = "macOS "
        #endif
        let number = ProcessInfo.processInfo.operatingSystemVersion
        return DeviceFacts(app: app + " · " + AppVersion.current.words, system: system + "\(number.majorVersion).\(number.minorVersion).\(number.patchVersion)",
                           device: DeviceFacts.model, theme: theme, textSize: String(describing: textSize), reducesMotion: reduceMotion).lines
    }

    var body: some View {
        SettingsGroup("Report a problem") {
            SettingsText("Tell us what happened. These device details go with your email, and you can edit them first.")
            Text(verbatim: facts).vayadFont(.footnote).foregroundStyle(Look.inkSoft).textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading).padding(12)
                .background(Look.raised, in: RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous))
                .accessibilityLabel("Diagnostics").accessibilityValue(facts)
            Button { SupportMail.report(facts).map { openURL($0) } } label: { Label("Email this report", icon: .mail) }.buttonStyle(.vayadPrimary)
            Button("Copy diagnostics") {
                Clipboard.copy(facts)
                answer = SettingsAnswer(words: String(localized: "Copied."))
            }
            .buttonStyle(.vayadQuiet)
            if let answer { SettingsAnswerLine(answer: answer) }
        }
    }
}

/// What the service can do right now, in its own words.
private struct ServiceStatusGroup: View {
    let service: APIClient
    @State private var status: LoadState<ServiceReport> = .loading

    var body: some View {
        SettingsGroup("Service status") {
            switch status {
            case .loading, .empty: ProgressView("Checking service status").frame(maxWidth: .infinity, minHeight: Look.control)
            case .failed(let message):
                SettingsAnswerLine(answer: SettingsAnswer(words: message, isProblem: true))
                Button("Try again") { Task { await check() } }.buttonStyle(.vayadQuiet)
            case .ready(let report):
                FactRow("Vayad service", "Working")
                FactRow("Aries AI", report.capabilities.aiAssistant ? "On" : "Off")
                FactRow("Email to clients", report.sendsEmail ? "On" : "Off")
                FactRow("Payments", report.capabilities.paymentsLive ? "On" : "Off")
                FactRow("Official invoices", report.capabilities.issuance ? "On" : "Off")
                Button("Check again") { Task { await check() } }.buttonStyle(.vayadQuiet)
            }
        }
        .task { if case .loading = status { await check() } }
    }

    private func check() async {
        status = .loading
        do {
            status = .ready(try await service.get("/api/v1/settings/status"))
        } catch is CancellationError {
        } catch {
            status = .failed(String(localized: "Couldn’t check availability. Try again when you’re online."))
        }
    }
}

private struct LicenceText: View {
    let licence: OpenLicence

    var body: some View {
        ScrollView {
            Text(verbatim: licence.text ?? licence.terms).vayadFont(.footnote).textSelection(.enabled)
                .frame(maxWidth: 640, alignment: .leading).padding(20).frame(maxWidth: .infinity)
        }
        .background(Look.canvas)
        .innerPage(verbatim: licence.name)
    }
}

enum Clipboard {
    @MainActor static func copy(_ text: String) {
        #if os(iOS)
        UIPasteboard.general.string = text
        #else
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        #endif
    }
}
