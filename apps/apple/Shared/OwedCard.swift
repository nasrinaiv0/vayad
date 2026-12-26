import SwiftUI

/// The "Owed to you" widget. Settings shows the same card as a preview.
struct OwedCard: View {
    enum Size { case small, medium, lockScreen }
    let snapshot: OwedSnapshot?
    var size: Size = .small

    var body: some View {
        switch size {
        case .lockScreen: lockScreen
        case .small, .medium:
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 6) {
                    VayadMark().frame(width: 20, height: 20)
                    Text("Owed to you").font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8)
                }
                Spacer(minLength: 2)
                content
                Spacer(minLength: 2)
                if let snapshot, snapshot.premium {
                    // The small widget has no room for the time. The day stays, so old figures never look new.
                    ViewThatFits(in: .horizontal) {
                        Text("Updated \(snapshot.savedAt.formatted(.dateTime.month(.abbreviated).day().hour().minute()))")
                        Text("Updated \(snapshot.savedAt.formatted(.dateTime.month(.abbreviated).day()))")
                    }
                    .font(.caption).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.9)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .fontDesign(.rounded)
        }
    }

    private var note: LocalizedStringKey? {
        guard let snapshot else { return "Open Vayad to see who owes you." }
        if !snapshot.premium { return "Premium shows what clients owe you." }
        return snapshot.due + snapshot.overdue == 0 ? "All clear. Nobody owes you right now." : nil
    }

    @ViewBuilder private var content: some View {
        if let note {
            Text(note).font(.callout).foregroundStyle(.secondary).minimumScaleFactor(0.8)
        } else if let snapshot {
            let overdue = Figure(title: "Overdue", count: snapshot.overdue, amounts: snapshot.amounts?.compactMap(\.overdue),
                                 shown: size == .medium ? 2 : 1, late: snapshot.overdue > 0)
            let due = Figure(title: "Due", count: snapshot.due, amounts: snapshot.amounts?.compactMap(\.due), shown: size == .medium ? 2 : 1)
            if size == .medium { HStack(alignment: .top, spacing: 16) { overdue; due } } else { VStack(alignment: .leading, spacing: 6) { overdue; due } }
        }
    }

    /// Anyone can see the Lock Screen, so it shows counts and never amounts.
    private var lockScreen: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Owed to you").font(.headline).lineLimit(1)
            if let note { Text(note).font(.caption).lineLimit(2).minimumScaleFactor(0.8) }
            else if let snapshot { Text("\(snapshot.overdue) overdue\n\(snapshot.due) due").font(.body.monospacedDigit()) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct Figure: View {
    let title: LocalizedStringKey
    let count: Int
    let amounts: [String]?
    let shown: Int
    var late = false

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 4) {
                Text(title).foregroundStyle(late ? Color.red : Color.secondary)
                // Beside the title, so a second currency never squeezes the amount.
                if let amounts, amounts.count > shown {
                    Text("+\(amounts.count - shown) more").foregroundStyle(.secondary).privacySensitive()
                }
            }
            .font(.caption).lineLimit(1)
            if let amounts, !amounts.isEmpty {
                ForEach(Array(amounts.prefix(shown).enumerated()), id: \.offset) { _, amount in
                    Text(amount).font(.title3.weight(.semibold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.5).privacySensitive()
                }
            } else {
                Text(count == 1 ? "1 invoice" : "\(count) invoices").font(.title3.weight(.semibold)).monospacedDigit()
                    .lineLimit(1).minimumScaleFactor(0.6)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// The "New invoice" widget.
struct NewInvoiceCard: View {
    var body: some View {
        VStack(alignment: .leading) {
            VayadMark().frame(width: 28, height: 28)
            Spacer()
            Image(systemName: "plus").font(.title.weight(.semibold))
            Text("New invoice").font(.headline).lineLimit(1).minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .fontDesign(.rounded)
        .accessibilityElement(children: .ignore).accessibilityLabel("New invoice in Vayad")
    }
}
