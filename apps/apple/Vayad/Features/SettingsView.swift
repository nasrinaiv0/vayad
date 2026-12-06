import SwiftUI

struct SettingsView: View {
    @AppStorage("vayad.theme") private var theme = "system"
    @State private var health = "Checking…"
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        Form {
            Section("Appearance") {
                Picker("Theme", selection: $theme) { Text("System").tag("system"); Text("Light").tag("light"); Text("Dark").tag("dark") }
                LabeledContent("Text size", value: "Follows system Dynamic Type")
            }
            Section("Automation & AI") {
                NavigationLink("Automated reminders") { ReminderPreviewView() }
                LabeledContent("AI preferences", value: "Offline assistant")
                LabeledContent("AI data sharing", value: "Off")
            }
            Section {
                ForEach(["Gmail", "Microsoft Outlook", "PayMongo", "Maya Checkout"], id: \.self) { LabeledContent($0, value: "Not connected") }
            } header: { Text("Connected accounts") } footer: {
                Text("Connections use OAuth with the least permission needed and stay off until provider review and your approval.")
            }
            Section("Support") {
                LabeledContent("Vayad service", value: health)
                LabeledContent("Email sending", value: "Off")
                LabeledContent("Payments", value: "Off")
            }
        }
        .formStyle(.grouped)
        .navigationTitle("Settings")
        .toolbar {
            #if os(iOS)
            ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            #endif
        }
        .task {
            struct Health: Decodable { let status: String; let mode: String }
            do { let h: Health = try await APIClient.live.get("/api/v1/health"); health = h.status == "ok" ? "Operational · \(h.mode)" : "Degraded" }
            catch { health = "Unreachable" }
        }
    }
}

/// Server-computed schedule preview for the example "3 days before due" workflow.
struct ReminderPreviewView: View {
    struct Occurrence: Decodable, Hashable { let stepName: String; let local: String; let utc: String; let note: String }
    struct Preview: Decodable { let digest: String; let occurrences: [Occurrence] }
    @State private var state: LoadState<Preview> = .loading

    var body: some View {
        List {
            switch state {
            case .loading: ProgressView()
            case .empty: EmptyView()
            case .failed(let message): Label(message, systemImage: "exclamationmark.triangle")
            case .ready(let preview):
                Section {
                    ForEach(preview.occurrences, id: \.self) { o in
                        VStack(alignment: .leading) {
                            Text(o.stepName).bold()
                            Text("\(Dates.instant(o.local, timeZone: "Asia/Manila")) local · \(o.utc.prefix(16).replacingOccurrences(of: "T", with: " ")) UTC").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                } header: { Text("Sample: due 20 Jan 2027") } footer: {
                    Text("Preview only. Live sending is off, so nothing is sent to clients.")
                }
            }
        }
        .navigationTitle("Automated reminders")
        .task {
            do {
                let raw = try await APIClient.live.getRaw("/api/v1/automation/example-rule")
                let rule = try JSONDecoder().decode(AnyCodable.self, from: raw)
                let preview: Preview = try await APIClient.live.post("/api/v1/automation/preview", body: PreviewRequest(rule: rule))
                state = .ready(preview)
            } catch { state = .failed(error.localizedDescription) }
        }
    }

    private struct PreviewRequest: Encodable {
        let rule: AnyCodable
        let issue_date = "2027-01-06"
        let due_date = "2027-01-20"
        let approved_at = "2027-01-10T10:00:00+08:00"
    }
}

/// Pass-through JSON value so the server-defined rule can be echoed back unchanged.
struct AnyCodable: Codable, Sendable {
    let value: JSONValue
    init(from decoder: Decoder) throws { value = try JSONValue(from: decoder) }
    func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
}

enum JSONValue: Codable, Sendable {
    case string(String), number(Double), integer(Int), bool(Bool), array([JSONValue]), object([String: JSONValue]), null

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Int.self) { self = .integer(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode([JSONValue].self) { self = .array(v) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .integer(let v): try c.encode(v)
        case .bool(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        case .null: try c.encodeNil()
        }
    }
}

struct AccountSheet: View {
    @Environment(\.dismiss) private var dismiss
    @State private var kind = "business"
    var body: some View {
        NavigationStack {
            Form {
                Picker("Account type", selection: $kind) { Text("Personal").tag("personal"); Text("Business").tag("business") }
                    .pickerStyle(.segmented)
                if kind == "business" {
                    LabeledContent("Horizon", value: "Business · fictional sample")
                    LabeledContent("Create business workspace", value: "Soon")
                } else {
                    LabeledContent("Personal workspace", value: "Sign-in arrives with server workspaces")
                }
            }
            .formStyle(.grouped)
            .navigationTitle("Switch account")
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }
}
