import Foundation
import XCTest
@testable import Vayad

@MainActor final class BusinessSettingsTests: XCTestCase {
    private let person = UUID()
    private var grant: AccountService.Grant {
        .init(access_token: "fixture", expiresAt: Date().addingTimeInterval(300), user: .init(id: person, email: "dirk@nasrinai.example", factors: nil))
    }

    func testSavingKeepsWhatAnotherDeviceChanged() async throws {
        let reads = Turns(["{\"use\":\"business\",\"category\":\"technology\",\"name\":\"NasrinAI Software Development\",\"tagline\":\"\",\"later\":7}",
                           "{\"use\":\"business\",\"category\":\"technology\",\"name\":\"NasrinAI Software Development\",\"tagline\":\"Better systems\",\"later\":7}"])
        let service = ServiceStub.service { seen in
            seen.request.httpMethod == "GET" ? .init(body: "[{\"profile\":\(reads.next())}]") : .init(status: 201)
        }
        let form = BusinessForm()
        await form.load(service, grant)
        XCTAssertEqual(form.phase, .ready)
        XCTAssertFalse(form.hasChanges)
        form.profile[.website] = " nasrinai.example "
        XCTAssertTrue(form.hasChanges)
        try await form.save(service, grant)
        let sent = try XCTUnwrap(ServiceStub.requests.last?.json?["profile"] as? [String: Any])
        XCTAssertEqual(sent["website"] as? String, "https://nasrinai.example")
        XCTAssertEqual(sent["tagline"] as? String, "Better systems", "Saved on another device meanwhile")
        XCTAssertEqual(sent["later"] as? Int, 7, "A newer app's entry stays")
        XCTAssertFalse(form.hasChanges)
        XCTAssertEqual(form.profile[.tagline], "Better systems")
    }

    func testANewBusinessStartsWithWhatThisDeviceHas() async throws {
        let service = ServiceStub.service { seen in seen.request.httpMethod == "GET" ? .init(body: "[]") : .init(status: 201) }
        let form = BusinessForm()
        await form.load(service, grant, name: "Dirk")
        XCTAssertTrue(form.isNew)
        XCTAssertTrue(form.hasChanges, "The account has none of it yet")
        XCTAssertEqual(form.profile.name, "Dirk")
        try await form.save(service, grant)
        XCTAssertFalse(form.isNew)
    }

    func testAWayToPayWaitsWithTheRestOfSetup() async throws {
        let service = ServiceStub.service { seen in
            seen.request.httpMethod == "GET" ? .init(body: "[]") : .init(body: "[{}]")
        }
        let form = BusinessForm(), way = PaymentMethod(name: "GCash", details: "0900 000 0000")
        await form.load(service, grant, name: "Dirk")
        form.profile.paymentMethods = [way]
        XCTAssertNil(form.profile.problem, "The name was typed two steps earlier")
        XCTAssertTrue(ServiceStub.requests.allSatisfy { $0.request.httpMethod == "GET" }, "Setup saves at its end")
        try await form.save(service, grant)
        let sent = try XCTUnwrap(ServiceStub.requests.last { $0.request.httpMethod != "GET" }?.json)
        XCTAssertTrue(String(describing: sent).contains("GCash"))
        XCTAssertTrue(String(describing: sent).contains("Dirk"))
    }

    func testAFailedReadNeverBecomesAnEmptyBusiness() async {
        let service = ServiceStub.service { _ in .init(status: 500) }
        let form = BusinessForm()
        await form.load(service, grant, name: "Dirk")
        XCTAssertEqual(form.phase, .failed)
        XCTAssertFalse(form.hasChanges)
    }

    func testDetailsAreCheckedBeforeTheyAreSaved() {
        var profile = BusinessProfile(use: .business)
        XCTAssertNotNil(profile.problem, "Every invoice carries a name or a logo")
        profile.name = "NasrinAI Software Development"
        XCTAssertNil(profile.problem)
        for wrong in ["dirk", "dirk@", "dirk@nasrinai", "dirk @nasrinai.example", "a@b@c.example"] {
            profile[.email] = wrong
            XCTAssertNotNil(profile.problem, wrong)
        }
        profile[.email] = "dirk@nasrinai.example"
        for wrong in ["nasrinai", "javascript:alert(1)", "not a site.example"] {
            profile[.website] = wrong
            XCTAssertNotNil(profile.problem, wrong)
        }
        profile[.website] = "nasrinai.example/work"
        XCTAssertNil(profile.problem)
    }

    func testAPersonHasNoBusinessKind() {
        var profile = BusinessProfile(use: .business)
        profile[.businessType] = "Corporation"
        profile[.phone] = "555 0100"
        profile.change(to: .personal)
        XCTAssertEqual(profile.category, .personal)
        XCTAssertEqual(profile[.businessType], "")
        XCTAssertEqual(profile[.phone], "555 0100")
        profile.change(to: .business)
        XCTAssertEqual(profile.category, .consulting)
    }

    func testTheLogoGivesItsOwnColoursOnly() {
        let red: [UInt8] = [200, 20, 30, 255], blue: [UInt8] = [20, 40, 180, 255], white: [UInt8] = [255, 255, 255, 255], clear: [UInt8] = [0, 0, 0, 0]
        let mixed: [UInt8] = [110, 30, 105, 255]
        var points: [UInt8] = []
        for (colour, times) in [(red, 500), (blue, 300), (mixed, 60), (white, 900), (clear, 500)] {
            for _ in 0..<times { points += colour }
        }
        XCTAssertEqual(LogoColours.find(in: points), ["#C8141E", "#1428B4"], "No background, and no mix from a smoothed edge")
        XCTAssertEqual(LogoColours.find(in: []), [])
        XCTAssertEqual(LogoColours.find(in: [1, 2]), [])
    }

    func testCountriesAreFoundByNameOrCode() {
        let all = [LocalCountry(code: "NE", name: "Niger"), .init(code: "PH", name: "Philippines"), .init(code: "RE", name: "Réunion"), .init(code: "IE", name: "Ireland")]
        XCTAssertEqual(LocalCountry.matching("  ", in: all).count, 4)
        XCTAssertEqual(LocalCountry.matching("reunion", in: all).map(\.code), ["RE"])
        XCTAssertEqual(LocalCountry.matching("re", in: all).map(\.code), ["RE", "IE"], "The code comes before a name with the same letters")
        XCTAssertEqual(LocalCountry.matching("zz", in: all), [])
    }

    func testCountriesAreListedByName() {
        let all = [LocalCountry(code: "AE", name: "United Arab Emirates"), .init(code: "AF", name: "Afghanistan"), .init(code: "AX", name: "Åland Islands"), .init(code: "AL", name: "Albania")]
        XCTAssertEqual(LocalCountry.inOrder(all).map(\.code), ["AF", "AX", "AL", "AE"])
    }

    func testACountryBringsItsMoney() {
        XCTAssertEqual(LocalCurrency.used(in: "DE")?.code, "EUR")
        XCTAssertEqual(LocalCurrency.used(in: "PH")?.code, "PHP")
        XCTAssertNil(LocalCurrency.used(in: "AQ"), "Antarctica has none")
        XCTAssertNil(LocalCurrency.used(in: ""))
    }

    func testTheChoiceForAiBelongsToOneAccount() throws {
        let suite = "vayad-tests." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let consent = AiConsent(defaults: defaults), other = UUID()
        XCTAssertFalse(consent.allows(person))
        consent.change(to: true, for: person)
        XCTAssertTrue(consent.allows(person))
        XCTAssertFalse(consent.allows(other))
        XCTAssertTrue(AiConsent(defaults: defaults).allows(person), "It stays after the app was closed")
        consent.change(to: false, for: other)
        XCTAssertTrue(consent.allows(person))
        consent.change(to: false, for: person)
        XCTAssertFalse(AiConsent(defaults: defaults).allows(person))
        // Designs have a choice of their own, and signing out takes both.
        consent.change(to: true, for: person, .designs)
        XCTAssertFalse(consent.allows(person))
        XCTAssertTrue(AiConsent(defaults: defaults).allows(person, .designs))
        consent.change(to: true, for: person)
        consent.forget()
        XCTAssertFalse(AiConsent(defaults: defaults).allows(person, .designs))
        XCTAssertFalse(AiConsent(defaults: defaults).allows(person))
    }

    func testTheTermsAPersonSawAreRecordedOnce() async throws {
        let suite = "vayad-tests." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let states = Turns(["503", "204"])
        let service = ServiceStub.service { seen in
            XCTAssertEqual(seen.request.url?.path, "/rest/v1/rpc/accept_terms")
            XCTAssertEqual(seen.json as? [String: String], ["p_version": "2026-12-26.2", "p_platform": "ios"])
            return .init(status: Int(states.next()) ?? 500)
        }
        await TermsAcceptance.record(service, grant, from: defaults)
        XCTAssertEqual(ServiceStub.requests.count, 0, "Nobody saw the sentence")
        TermsAcceptance.wereShown(version: "2026-12-26.2", in: defaults)
        await TermsAcceptance.record(service, grant, from: defaults)
        XCTAssertNotNil(defaults.string(forKey: TermsAcceptance.key), "It wasn't stored, so the next opening tries again")
        await TermsAcceptance.record(service, grant, from: defaults)
        await TermsAcceptance.record(service, grant, from: defaults)
        XCTAssertEqual(ServiceStub.requests.count, 2)
        XCTAssertNil(defaults.string(forKey: TermsAcceptance.key))
    }

    func testTheTermsHaveAVersionThatCanBeRecorded() throws {
        let version = try XCTUnwrap(ReaderPage.bundled?["terms-of-service"]?.version)
        XCTAssertNotNil(version.range(of: #"^\d{4}-\d{2}-\d{2}(\.\d{1,3})?$"#, options: .regularExpression))
    }

    func testTermsGoBelowTheOwnTextWhenTheyFit() {
        let option = TermsWording.readyMade[0].text
        XCTAssertNil(TermsWording.adding(option, below: "  "))
        XCTAssertEqual(TermsWording.adding(option, below: "Pay by bank.\n"), "Pay by bank.\n\n" + option)
        XCTAssertNil(TermsWording.adding(option, below: "First. " + option))
        XCTAssertNil(TermsWording.adding(option, below: String(repeating: "a", count: 990)))
        XCTAssertEqual(TermsWording.readyMade.count, 7)
        XCTAssertTrue(TermsWording.readyMade.allSatisfy { $0.text.utf16.count <= TermsWording.longest })
    }

    func testAriesWritesOnlyAfterThePersonAllowsIt() async {
        let sent = Turns([])
        let options = [AnswerCard.Terms(title: "Deposit", text: "Half first.")]
        let writer = TermsWriter(business: .technology, country: "PH")
        writer.start(allowed: false) { _ in sent.add(); return options }
        XCTAssertEqual(writer.step, .ask)
        await writer.finish()
        XCTAssertEqual(sent.count, 0)
        writer.start(allowed: true) { brief in
            XCTAssertEqual(brief.deposit, .half)
            sent.add()
            return options
        }
        XCTAssertEqual(writer.step, .write)
        await writer.finish()
        XCTAssertEqual(writer.step, .pick(options))
        XCTAssertEqual(sent.count, 1)
    }

    func testStoppingDropsTheAnswerAndAProblemGoesBackToTheChoices() async {
        let writer = TermsWriter(business: .technology, country: "PH")
        writer.start(allowed: true) { _ in throw APIError.server(429, nil) }
        await writer.finish()
        XCTAssertEqual(writer.step, .choose)
        XCTAssertEqual(writer.problem, "The AI service has reached its limit. Try again later.")
        writer.start(allowed: true) { _ in
            try await Task.sleep(for: .seconds(5))
            return []
        }
        writer.stop()
        XCTAssertEqual(writer.step, .choose)
        XCTAssertNil(writer.problem)
        writer.brief.deposit = .none
        writer.brief.subjects = []
        writer.start(allowed: true) { _ in [] }
        XCTAssertEqual(writer.step, .choose, "There is nothing to write about")
    }
}

/// Answers for requests that come one after the other, and a count.
private final class Turns: @unchecked Sendable {
    private let lock = NSLock()
    private var answers: [String]
    private var calls = 0
    init(_ answers: [String]) { self.answers = answers }
    var count: Int { lock.withLock { calls } }
    func add() { lock.withLock { calls += 1 } }
    func next() -> String { lock.withLock { answers.count > 1 ? answers.removeFirst() : answers.first ?? "null" } }
}
