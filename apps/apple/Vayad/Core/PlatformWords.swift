import Foundation

/// The policies and the help, from the one file that the web app and its public pages use too.
/// Apple lets an app name only Apple's platforms (guideline 2.3.10), so the parts about another one are left out here.
/// The website keeps the full text. `tests/test_apple_base.py` checks that every rule still fits and nothing is missed.
enum PlatformWords {
    private static let rules = [
        ("On the web and Android, ", "On the web, "),
        ("on the web and Android could ", "on the web could "),
        ("on the web or Android, open this page in the same browser or app.", "on the web, open this page in the same browser."),
        ("on the web or Android, ", "on the web, "),
        ("on the web, on Android or in the Apple app", "on the web or in this app"),
        ("Android stores your sign-in encrypted in the app. ", ""),
        ("Web and Android versions remove ", "The web version removes "),
        ("in that browser or Android app ", "in that browser "),
        ("On Android, you can also choose", "You can also choose"),
        ("For Google Play purchases, use Google Play", "For purchases elsewhere, use the store on your receipt"),
        ("Apple and Google Play review refund requests for their own", "Each store reviews refund requests for its own"),
        ("billing period shown by Apple or Google Play", "billing period shown by Apple"),
        ("Apple or Google Play handles your subscription payment.", "The store on your receipt handles your subscription payment."),
        ("When Google Play replaces a purchase", "When a store replaces a purchase"),
        ("Apple and Google Play control their own records.", "Each store controls its own records."),
        ("the store on your receipt, either Apple or Google Play.", "the store on your receipt."),
        ("The web and Android apps keep ", "The web app keeps ")
    ]

    static let documents: Data? = {
        guard let url = Bundle.main.url(forResource: "documents", withExtension: "json"),
              let text = try? String(contentsOf: url, encoding: .utf8) else { return nil }
        return Data(rules.reduce(text) { $0.replacingOccurrences(of: $1.0, with: $1.1) }.utf8)
    }()
}
