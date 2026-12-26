import SwiftUI

/// One item of the invoice. Every change is in the draft at once, so leaving the page never loses anything.
struct LineEditor: View {
    /// The line this page shows. "Add another" goes on with a new one.
    @State private var id: UUID
    @State private var fresh: Bool
    let remove: (UUID) -> Void
    @Environment(DraftStore.self) private var draft
    @Environment(\.dismiss) private var dismiss

    init(_ id: UUID, fresh: Bool, remove: @escaping (UUID) -> Void) {
        _id = State(initialValue: id)
        _fresh = State(initialValue: fresh)
        self.remove = remove
    }

    private var index: Int? { draft.lines.firstIndex { $0.id == id } }

    var body: some View {
        Form {
            if let index {
                LineFields(line: line, currency: draft.currency)
                total(index)
                actions
            }
        }
        // A new line starts with empty fields, also in what was typed there.
        .id(id)
        .selectsNumbers()
        .editorPage("Line item")
        .onDisappear { if fresh { draft.dropIfBlank(id) } }
    }

    /// Finds the line again for every change, so a line that is gone is never written.
    private var line: Binding<DraftLine> {
        Binding {
            draft.lines.first { $0.id == id } ?? DraftLine(id: id)
        } set: { next in
            if let index { draft.lines[index] = next }
        }
    }

    @ViewBuilder private func total(_ index: Int) -> some View {
        Section {
            LabeledContent("Line total") {
                switch draft.totals {
                case .ready(let totals) where totals.lines.indices.contains(index):
                    Text(verbatim: Money.format(string: totals.lines[index].total, currency: totals.currency))
                        .vayadFont(.body, .semibold).foregroundStyle(Look.ink).monospacedDigit()
                case .loading: Text("Calculating…")
                default: Text(verbatim: "—")
                }
            }
            .frame(minHeight: Look.control)
            if case .failed(let message) = draft.totals { Text(verbatim: message).vayadFont(.footnote).foregroundStyle(Look.late) }
        }
        .listRowBackground(Look.surface)
    }

    private var actions: some View {
        Section {
            Button { another() } label: { Label("Add another", icon: .add).frame(maxWidth: .infinity) }
                .buttonStyle(.vayadQuiet).disabled(draft.lines.count >= DraftForm.mostLines)
            if draft.lines.count > 1 {
                Button { dismiss(); remove(id) } label: { Label("Remove", icon: .trash).frame(maxWidth: .infinity) }
                    .buttonStyle(.vayadDanger)
            }
        }
        .listRowBackground(Color.clear).listRowSeparator(.hidden)
        .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
    }

    private func another() {
        if fresh { draft.dropIfBlank(id) }
        guard let next = draft.addLine() else { return }
        fresh = true
        id = next
    }
}

private struct LineFields: View {
    @Binding var line: DraftLine
    let currency: String
    @State private var showsMore = false

    var body: some View {
        Section {
            FieldRow("Description", text: $line.description, prompt: "What did you provide?", lines: 1...4)
            NumberRow("Quantity", value: $line.quantity)
            FieldRow("Unit", text: $line.unit, prompt: "hr, pc, day")
            NumberRow("Unit price (\(currency))", value: $line.unitPrice)
        } footer: {
            if line.hasLongNumber { Text("Number too long. Replace the … with a shorter number.").foregroundStyle(Look.late) }
        }
        .listRowBackground(Look.surface)
        Section {
            NumberRow("Discount %", value: $line.discountPercent)
            NumberRow("Tax %", value: $line.taxPercent)
            DisclosureGroup("Fixed discount and inclusive tax", isExpanded: $showsMore) {
                NumberRow("Fixed discount (\(currency))", value: $line.discountAmount)
                Toggle("Price includes tax", isOn: $line.taxIncluded).frame(minHeight: Look.control)
            }
            .frame(minHeight: Look.control)
        }
        .listRowBackground(Look.surface)
        .onAppear { showsMore = line.taxIncluded || !line.discountAmount.isEmpty }
    }
}
