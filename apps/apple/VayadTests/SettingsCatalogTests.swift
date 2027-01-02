import Foundation
import XCTest
@testable import Vayad

final class SettingsCatalogTests: XCTestCase {
    private func pages(_ question: String, _ asker: SettingsSearch.Asker = .init()) -> [SettingsPage] {
        SettingsSearch.find(question, for: asker).flatMap { $0.matches.map(\.page) }
    }

    func testEveryPageStandsOnceInTheSixSections() {
        XCTAssertEqual(SettingsSection.allCases.map(\.title), ["Account", "Invoicing", "Preferences", "Sign-in & privacy", "Data & cloud", "Help & legal"])
        XCTAssertEqual(SettingsSection.allCases.flatMap(\.pages).count, SettingsPage.allCases.count)
        XCTAssertEqual(Set(SettingsSection.allCases.flatMap(\.pages)), Set(SettingsPage.allCases))
        XCTAssertEqual(Set(SettingsPage.allCases.map(\.title)).count, SettingsPage.allCases.count, "Two pages can't have one name")
    }

    func testTheIndexListsOnlyWhatThisPersonAndDeviceCanUse() {
        XCTAssertEqual(pages(""), SettingsSection.allCases.flatMap(\.pages))
        XCTAssertEqual(pages("   "), pages(""))
        let signedOut = pages("", .init(signedIn: false))
        for page in [SettingsPage.logOut, .business, .paymentMethods, .wording, .automation, .twoFactor, .devices, .deleteAccount] { XCTAssertFalse(signedOut.contains(page)) }
        XCTAssertFalse(pages("", .init(premium: false)).contains(.wording), "Terms need the account's business details")
        XCTAssertFalse(pages("", .init(premium: false)).contains(.notifications), "The bell shows what is saved in an account")
        XCTAssertFalse(pages("", .init(hasWidgets: false)).contains(.widgets))
        XCTAssertFalse(pages("siri", .init(hasWidgets: false)).contains(.widgets))
    }

    func testEverydayWordsFindTheirPage() {
        XCTAssertEqual(pages("logo"), [.logOut, .business], "The start of a word is enough, as in the web app")
        XCTAssertEqual(pages("dark"), [.appearance])
        XCTAssertEqual(pages("weather", .init(premium: false)), [.appearance])
        XCTAssertEqual(pages("location background"), [.appearance])
        XCTAssertEqual(pages("how do I change my currency?"), [.region])
        XCTAssertEqual(pages("qr code"), [.paymentMethods])
        XCTAssertEqual(pages("refunds"), [.wording])
        XCTAssertEqual(pages("ai"), [.automation])
        XCTAssertEqual(pages("face id"), [.appLock])
        XCTAssertEqual(pages("bell"), [.notifications])
        XCTAssertEqual(pages("erase").contains(.deleteAccount), true)
        XCTAssertEqual(pages("lost phone"), [.devices])
        XCTAssertEqual(pages("2fa"), [.twoFactor])
        XCTAssertEqual(pages("authenticator app"), [.twoFactor])
        XCTAssertEqual(pages("sign out").first, .logOut)
        XCTAssertEqual(pages("LOG OUT").first, .logOut)
        XCTAssertEqual(pages("zebra"), [])
    }

    func testASearchNamesThePartOfThePage() {
        func part(_ question: String, _ page: SettingsPage) -> String? {
            SettingsSearch.find(question).flatMap(\.matches).first { $0.page == page }?.part
        }
        XCTAssertEqual(part("theme", .appearance), "Theme")
        XCTAssertEqual(part("weather", .appearance), "Local weather")
        XCTAssertEqual(part("due soon", .notifications), "Due soon")
        XCTAssertEqual(part("report", .support), "Report a problem")
        XCTAssertEqual(part("payment terms", .invoiceDefaults), "Payment terms")
        XCTAssertNil(part("appearance", .appearance), "The page itself was asked for")
    }

    func testWordsMatchFromTheirStartWithoutCaseAccentsOrPlural() {
        XCTAssertTrue(SettingsSearch.covers(["themes"], "Theme"))
        XCTAssertTrue(SettingsSearch.covers(SettingsSearch.words("Économie"), "economie d’énergie"))
        XCTAssertFalse(SettingsSearch.covers(["ark"], "Dark"))
        XCTAssertEqual(SettingsSearch.askedWords("how do I turn off motion"), ["motion"])
        XCTAssertEqual(SettingsSearch.askedWords("turn off"), ["turn", "off"], "Small words count when there are no others")
    }

    func testLoggingOutNamesWhatOnlyThisDeviceHas() {
        XCTAssertEqual(DeviceOnlyRecords().lines, [])
        XCTAssertEqual(DeviceOnlyRecords(openDraft: true, clients: 1, nameOrLogo: true, lastNumber: "INV-0104", chats: true).lines,
                       ["Your open invoice", "1 client", "Your business name and logo", "Your invoice numbering, now at INV-0104", "Your chats with Aries"])
        let paid = DeviceOnlyRecords(openDraft: true, clients: 4, nameOrLogo: true, lastNumber: "INV-0104", premium: true)
        XCTAssertEqual(paid.lines, ["Your open invoice"], "Premium keeps clients and the business in the account")
        XCTAssertTrue(paid.warning.hasSuffix("Everything saved to your account stays."))
        XCTAssertTrue(DeviceOnlyRecords(clients: 3).warning.contains("• 3 clients"))
        XCTAssertFalse(DeviceOnlyRecords().warning.contains("can’t get them back"))
        XCTAssertTrue(DeviceOnlyRecords().isEmpty)
        XCTAssertFalse(DeviceOnlyRecords(isLocked: true).isEmpty)
        XCTAssertTrue(DeviceOnlyRecords(isLocked: true).warning.hasSuffix("Open your account first to keep it."))
    }

    func testAReportCarriesFactsAboutTheDeviceOnly() throws {
        let facts = DeviceFacts(app: "Vayad for iPhone and iPad · 1.2 (34)", system: "iOS 27.1.0", device: "iPhone17,1", theme: "dark", textSize: "large", reducesMotion: true)
        XCTAssertEqual(facts.lines.split(separator: "\n").count, 6)
        let url = try XCTUnwrap(SupportMail.report(facts.lines))
        XCTAssertEqual(url.scheme, "mailto")
        let parts = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false))
        XCTAssertEqual(parts.path, "support@nasrinai.com")
        XCTAssertEqual(parts.queryItems?.first { $0.name == "body" }?.value, "What happened:\n\n\n" + facts.lines)
        XCTAssertFalse(url.absoluteString.contains(" "))
        XCTAssertFalse(DeviceFacts.model.isEmpty)
        XCTAssertEqual(AppVersion(["CFBundleShortVersionString": "1.2", "CFBundleVersion": "34"]).words, "1.2 (34)")
    }
}

final class AccountProfileTests: XCTestCase {
    private let person = UUID()
    private var grant: AccountService.Grant {
        .init(access_token: "fixture", expiresAt: Date().addingTimeInterval(300), user: .init(id: person, email: "dirk@nasrinai.example", factors: nil))
    }

    func testTheNameIsReadAndSavedInTheAccount() async throws {
        let id = person
        let service = ServiceStub.service { seen in
            XCTAssertEqual(seen.request.url?.path, "/auth/v1/user")
            XCTAssertEqual(seen.token, "Bearer fixture")
            let name = (seen.json?["data"] as? [String: Any])?["display_name"] as? String ?? "Dirk"
            return .init(body: "{\"id\":\"\(id)\",\"user_metadata\":{\"display_name\":\"\(name)\"}}")
        }
        let known = try await service.displayName(grant: grant)
        XCTAssertEqual(known, "Dirk")
        let saved = try await service.changeDisplayName("  Dirk of NasrinAI \n", grant: grant)
        XCTAssertEqual(saved, "Dirk of NasrinAI")
        XCTAssertEqual(ServiceStub.requests.map(\.request.httpMethod), ["GET", "PUT"])
    }

    func testAnAnswerAboutSomeoneElseIsRefused() async {
        let service = ServiceStub.service { _ in .init(body: "{\"id\":\"\(UUID())\",\"user_metadata\":{}}") }
        do {
            _ = try await service.displayName(grant: grant)
            XCTFail("Another person's name was taken")
        } catch { XCTAssertEqual(error as? APIError, .decoding) }
    }

    func testOnlyTheOtherDevicesAreSignedOut() async throws {
        let service = ServiceStub.service { _ in .init(status: 204) }
        try await service.signOutOtherDevices(grant: grant)
        let sent = try XCTUnwrap(ServiceStub.requests.first?.request)
        XCTAssertEqual(sent.url?.path, "/auth/v1/logout")
        XCTAssertEqual(sent.url?.query, "scope=others")
        XCTAssertEqual(sent.httpMethod, "POST")
    }
}
