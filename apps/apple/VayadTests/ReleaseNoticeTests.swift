import Foundation
import XCTest
@testable import Vayad

final class ReleaseNoticeTests: XCTestCase {
    private func grant(expiresIn: TimeInterval = 600) -> AccountService.Grant {
        .init(access_token: "synthetic", expiresAt: Date().addingTimeInterval(expiresIn),
              user: .init(id: UUID(), email: nil, factors: nil))
    }

    func testAuthenticatedNoticeUsesPlatformAndMarketingVersion() async {
        XCTAssertEqual(ReleaseNotice.Platform.allCases.map(\.rawValue), ["ios", "ipados", "macos"])
        for platform in ReleaseNotice.Platform.allCases {
            let service = ServiceStub.service { seen in
                XCTAssertEqual(seen.request.url?.path, "/rest/v1/rpc/release_notice")
                XCTAssertEqual(seen.request.httpMethod, "POST")
                XCTAssertEqual(seen.token, "Bearer synthetic")
                XCTAssertEqual(seen.json as? [String:String], ["p_platform": platform.rawValue, "p_version": "0.1.0"])
                return .init(body: #"{"kind":"maintenance","revision":3,"message":"  **Maintenance**  "}"#)
            }
            let notice = await service.releaseNotice(grant(), platform: platform, version: "0.1.0")
            XCTAssertEqual(notice?.message, "**Maintenance**")
            XCTAssertEqual(ServiceStub.requests.count, 1)
        }
    }

    func testMissingOrRejectedNoticeNeverTouchesTheSession() async {
        var login = grant()
        login.onUnauthorized = { XCTFail("Optional notices cannot close the workspace") }
        login.renewal = { _ in XCTFail("No renewal for optional notices"); return nil }
        let tooLong = String(repeating: "a", count: 241)
        for reply in [ServiceStub.Answer(status: 401), .init(status: 404), .init(body: "null"), .init(body: "{}"),
                      .init(body: #"{"kind":"info","revision":3,"message":" "}"#),
                      .init(body: #"{"kind":"update","revision":3,"message":"\#(tooLong)"}"#),
                      .init(body: #"{"kind":"action","revision":3,"message":"Open"}"#)] {
            let service = ServiceStub.service { _ in reply }
            let notice = await service.releaseNotice(login, platform: .ios, version: "0.1.0")
            XCTAssertNil(notice)
            XCTAssertEqual(ServiceStub.requests.count, 1)
        }
        let service = ServiceStub.service { _ in .init(status: 404) }
        let notice = await service.releaseNotice(grant(expiresIn: -1), platform: .ios, version: "0.1.0")
        XCTAssertNil(notice)
        XCTAssertTrue(ServiceStub.requests.isEmpty)
    }
}
