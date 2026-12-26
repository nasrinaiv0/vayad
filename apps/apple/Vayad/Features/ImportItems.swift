import SwiftUI

/// Items from a spreadsheet: a file, or cells that were copied. The person checks every row before it is on the invoice.
struct ImportItems: View {
    private enum Page: Hashable { case paste, review(ItemSheet) }
    /// How many were added.
    let done: (Int) -> Void
    @Environment(DraftStore.self) private var draft
    @State private var page: Page?
    @State private var choosesFile = false
    @State private var isReading = false
    @State private var showsGuide = false
    @State private var problem = ""

    var body: some View {
        Form {
            Section {
                Button { choosesFile = true } label: { VayadRow("Choose file", detail: "CSV, TSV or Excel", icon: .spreadsheet, opens: true) }
                Button { page = .paste } label: { VayadRow("Paste cells", detail: "Sheets or Excel", icon: .paste, opens: true) }
                if isReading { ProgressView("Reading…").frame(maxWidth: .infinity, minHeight: Look.control) }
                if !problem.isEmpty { Text(verbatim: problem).vayadFont(.subheadline).foregroundStyle(Look.late) }
            } header: {
                Text(draft.room == 1 ? "Up to 1 item" : "Up to \(draft.room) items").vayadFont(.headline).foregroundStyle(Look.ink).textCase(nil)
            } footer: {
                Text("Review each row before adding it to your invoice. Files up to 2 MB. Only the first sheet is read, on this device.")
            }
            .buttonStyle(.plain).disabled(isReading).listRowBackground(Look.surface)
            Section {
                DisclosureGroup(isExpanded: $showsGuide) {
                    Text("Unit price is required. Quantity defaults to 1. Optional columns include Description, Quantity, Unit, Discount % and Tax %.")
                        .vayadFont(.subheadline).foregroundStyle(Look.inkSoft)
                } label: { Text("Column guide").vayadFont(.body).foregroundStyle(Look.ink).frame(minHeight: Look.control) }
            }
            .listRowBackground(Look.surface)
        }
        .editorPage("Import line items")
        .fileImporter(isPresented: $choosesFile, allowedContentTypes: SheetFile.types) { file in
            if case .success(let place) = file { Task { await read(place) } }
        }
        .onChange(of: problem) { if !problem.isEmpty { AccessibilityNotification.Announcement(problem).post() } }
        .navigationDestination(item: $page) { page in
            switch page {
            case .paste: PasteCells(room: draft.room) { self.page = .review($0) }
            case .review(let sheet): ReviewImport(sheet: sheet, add: add)
            }
        }
    }

    private func read(_ place: URL) async {
        (isReading, problem) = (true, "")
        defer { isReading = false }
        let room = draft.room
        do {
            page = .review(try await Task.detached { try SheetFile.read(place, room: room) }.value)
        } catch {
            problem = (error as? SheetFile.Problem)?.words ?? String(localized: "That file could not be read. Save it as CSV and try again.")
        }
    }

    private func add(_ items: [DraftLine]) {
        let count = min(items.count, draft.room)
        draft.add(items)
        done(count)
    }
}

/// Rows from Google Sheets or Excel, as they were copied.
private struct PasteCells: View {
    let room: Int
    let review: (ItemSheet) -> Void
    @State private var text = ""
    @State private var problem = ""

    private var isTooLong: Bool { text.utf16.count > 200_000 }

    var body: some View {
        Form {
            Section {
                FieldRow("Cells", text: $text, hint: "Web design\t1\t12,000", lines: 6...14).autocorrectionDisabled()
            } footer: { Text("Copy rows from Sheets or Excel. Include the column names if you have them.") }
                .listRowBackground(Look.surface)
        }
        .editorPage("Paste cells")
        .formFoot(on: Look.canvas) {
            if isTooLong { Text("Paste fewer rows or choose a file instead.").vayadFont(.subheadline).foregroundStyle(Look.late) } else if !problem.isEmpty {
                Text(verbatim: problem).vayadFont(.subheadline).foregroundStyle(Look.late)
            }
            Button { preview() } label: { Text("Preview").frame(maxWidth: .infinity) }
                .buttonStyle(.vayadPrimary).disabled(text.trimmed.isEmpty || isTooLong)
        }
        .onChange(of: text) { problem = "" }
    }

    private func preview() {
        guard let sheet = ItemSheet(name: String(localized: "Pasted cells"), cells: ItemSheet.cells(of: text), room: room) else {
            problem = String(localized: "Nothing to import. Copy the cells again and paste them here.")
            return
        }
        review(sheet)
    }
}

/// Every row in the order of the sheet: the items as they will be, and why another row is left out.
struct ReviewImport: View {
    @State var sheet: ItemSheet
    let add: ([DraftLine]) -> Void
    @Environment(DraftStore.self) private var draft
    @State private var showsColumns = false

    var body: some View {
        let count = sheet.lines.count
        Form {
            Section {
                VStack(alignment: .leading, spacing: 2) {
                    Text(count == 1 ? "1 item ready" : "\(count) items ready").vayadFont(.headline, .semibold).foregroundStyle(Look.ink)
                    if sheet.skipped > 0 { Text(sheet.skipped == 1 ? "1 row skipped" : "\(sheet.skipped) rows skipped") }
                    if sheet.over > 0 { Text("\(sheet.over) over the 50-item limit") }
                    Text(verbatim: sheet.name)
                }
                .vayadFont(.footnote).foregroundStyle(Look.muted).accessibilityElement(children: .combine)
                DisclosureGroup(isExpanded: $showsColumns) { columns } label: {
                    Text("Columns").vayadFont(.body).foregroundStyle(Look.ink).frame(minHeight: Look.control)
                }
            }
            .listRowBackground(Look.surface)
            Section { ForEach(sheet.rows) { row($0) } } footer: { Text("Totals are calculated by the Vayad service after you add the items.") }
                .listRowBackground(Look.surface)
        }
        .editorPage("Review import")
        .formFoot(on: Look.canvas) {
            Button { add(sheet.lines) } label: {
                Text(count == 0 ? "Nothing to add" : count == 1 ? "Add 1 item" : "Add \(count) items").frame(maxWidth: .infinity)
            }
            .buttonStyle(.vayadPrimary).disabled(count == 0)
        }
        // Without a price there is nothing to add, so the columns are what the person needs first.
        .onAppear { if sheet.columns[.price] == nil { showsColumns = true } }
    }

    @ViewBuilder private func row(_ row: ItemSheet.Row) -> some View {
        switch row.outcome {
        case .ready(let line): VayadRow(name(line), detail: Text(verbatim: line.detail(currency: draft.currency)), icon: .check, tone: .paid)
        case .over(let line): VayadRow(name(line), detail: Text("Row \(row.id) · over limit"), icon: .slashCircle)
        case .skipped(let cells, let reason):
            VayadRow(cells.isEmpty ? Text("Empty row") : Text(verbatim: cells), detail: Text("Row \(row.id) · \(reason)"), icon: .slashCircle)
        }
    }

    private func name(_ line: DraftLine) -> Text { line.description.isEmpty ? Text("No description") : Text(verbatim: line.description) }

    // MARK: Columns

    @ViewBuilder private var columns: some View {
        Toggle("First row has column titles", isOn: Binding { sheet.hasTitles } set: { sheet.readTitles($0) }).tint(.green).frame(minHeight: Look.control)
        ForEach(ItemSheet.Field.allCases, id: \.self) { field in
            Picker(title(field), selection: Binding { sheet.columns[field] } set: { sheet.use($0, for: field) }) {
                Text(field == .price ? "Choose a column" : "Not in this sheet").tag(Int?.none)
                ForEach(Array(sheet.names.enumerated()), id: \.offset) { index, name in Text(verbatim: name).tag(Int?.some(index)) }
            }
            .frame(minHeight: Look.control)
        }
    }

    private func title(_ field: ItemSheet.Field) -> LocalizedStringKey {
        switch field {
        case .description: "Description"
        case .quantity: "Quantity"
        case .unit: "Unit"
        case .price: "Unit price"
        case .discount: "Discount %"
        case .tax: "Tax %"
        }
    }
}
