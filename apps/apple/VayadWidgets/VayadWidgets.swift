import SwiftUI
import WidgetKit

@main
struct VayadWidgets: WidgetBundle {
    var body: some Widget {
        OwedWidget()
        NewInvoiceWidget()
    }
}

private struct OwedEntry: TimelineEntry {
    let date: Date
    let snapshot: OwedSnapshot?
}

/// Shows the app's last figures. It has no sign-in and makes no request: Vayad reloads it when the figures change.
private struct OwedProvider: TimelineProvider {
    func placeholder(in context: Context) -> OwedEntry { OwedEntry(date: Date(), snapshot: .example) }

    func getSnapshot(in context: Context, completion: @escaping (OwedEntry) -> Void) {
        completion(OwedEntry(date: Date(), snapshot: context.isPreview ? .example : OwedFile.shared.read()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<OwedEntry>) -> Void) {
        completion(Timeline(entries: [OwedEntry(date: Date(), snapshot: OwedFile.shared.read())], policy: .never))
    }
}

private struct OwedWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "com.nasrinai.vayad.owed", provider: OwedProvider()) { OwedWidgetView(entry: $0) }
            .configurationDisplayName("Owed to you")
            .description("What is due and overdue. Amounts stay hidden until you allow them in Vayad.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}

private struct OwedWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: OwedEntry

    var body: some View {
        OwedCard(snapshot: entry.snapshot, size: family == .accessoryRectangular ? .lockScreen : family == .systemMedium ? .medium : .small)
            .widgetURL(WidgetLink.owed)
            .containerBackground(.background, for: .widget)
    }
}

private struct PlainEntry: TimelineEntry { let date: Date }

private struct PlainProvider: TimelineProvider {
    func placeholder(in context: Context) -> PlainEntry { PlainEntry(date: Date()) }
    func getSnapshot(in context: Context, completion: @escaping (PlainEntry) -> Void) { completion(PlainEntry(date: Date())) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<PlainEntry>) -> Void) {
        completion(Timeline(entries: [PlainEntry(date: Date())], policy: .never))
    }
}

private struct NewInvoiceWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "com.nasrinai.vayad.new-invoice", provider: PlainProvider()) { _ in NewInvoiceWidgetView() }
            .configurationDisplayName("New invoice")
            .description("Opens a new invoice in Vayad.")
            .supportedFamilies([.systemSmall, .accessoryCircular])
    }
}

private struct NewInvoiceWidgetView: View {
    @Environment(\.widgetFamily) private var family

    var body: some View {
        Group {
            if family == .accessoryCircular {
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: "doc.badge.plus").font(.title2)
                }
                .accessibilityElement(children: .ignore).accessibilityLabel("New invoice in Vayad")
            } else { NewInvoiceCard() }
        }
        .widgetURL(WidgetLink.newInvoice)
        .containerBackground(.background, for: .widget)
    }
}
