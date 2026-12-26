import PDFKit
import SwiftUI

/// The PDF from the service, page under page. People can zoom, select words and open its links.
struct InvoicePages {
    let pdf: Data

    @MainActor final class Shown { var pdf: Data? }

    @MainActor func makeCoordinator() -> Shown { Shown() }

    @MainActor private func fill(_ view: PDFView, _ shown: Shown) {
        guard shown.pdf != pdf else { return }
        shown.pdf = pdf
        view.document = PDFDocument(data: pdf)
        view.autoScales = true
    }

    @MainActor private func newView() -> PDFView {
        let view = PDFView()
        view.displayMode = .singlePageContinuous
        view.backgroundColor = .clear
        return view
    }
}

#if os(iOS)
extension InvoicePages: UIViewRepresentable {
    func makeUIView(context: Context) -> PDFView { newView() }
    func updateUIView(_ view: PDFView, context: Context) { fill(view, context.coordinator) }
}

/// Prints the PDF through Apple's print panel. On an iPad the panel points at the button.
@MainActor final class InvoicePrinter {
    fileprivate weak var button: UIView?

    /// False when this device can't print it.
    func print(_ pdf: Data, name: String) -> Bool {
        guard UIPrintInteractionController.isPrintingAvailable, UIPrintInteractionController.canPrint(pdf) else { return false }
        let info = UIPrintInfo(dictionary: nil)
        info.outputType = .general
        info.jobName = name
        let panel = UIPrintInteractionController.shared
        panel.printInfo = info
        panel.printingItem = pdf
        if UIDevice.current.userInterfaceIdiom == .pad, let button {
            return panel.present(from: button.bounds, in: button, animated: true, completionHandler: nil)
        }
        return panel.present(animated: true, completionHandler: nil)
    }
}

/// Goes behind the button that prints.
struct PrintAnchor: UIViewRepresentable {
    let printer: InvoicePrinter

    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        view.isUserInteractionEnabled = false
        printer.button = view
        return view
    }
    func updateUIView(_ view: UIView, context: Context) {}
}
#else
extension InvoicePages: NSViewRepresentable {
    func makeNSView(context: Context) -> PDFView { newView() }
    func updateNSView(_ view: PDFView, context: Context) { fill(view, context.coordinator) }
}

@MainActor final class InvoicePrinter {
    /// False when this Mac can't print it.
    func print(_ pdf: Data, name: String) -> Bool {
        guard let job = PDFDocument(data: pdf)?.printOperation(for: .shared, scalingMode: .pageScaleDownToFit, autoRotate: true) else { return false }
        job.jobTitle = name
        return job.run()
    }
}

struct PrintAnchor: View {
    let printer: InvoicePrinter
    var body: some View { EmptyView() }
}
#endif
