import AVFoundation
import XCTest
@testable import Vayad

final class IntroFilmTests: XCTestCase {
    func testTheFilmPlaysThroughEveryScene() {
        var shot = IntroShot()
        shot.go(to: .write)
        XCTAssertEqual(shot.mode, .waiting, "Nothing moves before someone starts it")
        XCTAssertEqual(shot.scene, .open)
        shot.start()
        XCTAssertEqual(shot.mode, .playing)
        for scene in IntroScene.allCases {
            shot.reach(scene.start + 0.01)
            XCTAssertEqual(shot.scene, scene)
            XCTAssertEqual(shot.mode, .playing)
        }
        shot.reach(3)
        XCTAssertEqual(shot.scene, .share, "The film never plays backwards")
    }

    func testNextAndBackWindThePlayingFilm() {
        var shot = IntroShot()
        shot.start()
        shot.go(to: .write)
        XCTAssertEqual(shot.mode, .winding)
        shot.reach(20)
        XCTAssertEqual(shot.scene, .write, "What flies past on the way is not the scene that is on")
        shot.arrive()
        XCTAssertEqual(shot.mode, .playing)
        shot.go(to: .open)
        shot.pause()
        XCTAssertEqual(shot.mode, .held)
        shot.arrive()
        XCTAssertEqual(shot.mode, .held, "A pause on the way stays a pause")
    }

    func testAPausedFilmStepsFromPictureToPicture() {
        var shot = IntroShot()
        shot.start()
        shot.pause()
        shot.play()
        XCTAssertEqual(shot.mode, .playing, "It carries on from the same moment")
        shot.pause()
        shot.go(to: .write)
        XCTAssertEqual(shot.mode, .still)
        shot.play()
        XCTAssertEqual(shot.mode, .winding, "A finished scene starts again")
        XCTAssertEqual(shot.scene, .write)
    }

    func testWithoutMotionTheFilmNeverMovesByItself() {
        var shot = IntroShot()
        shot.allow(motion: false)
        XCTAssertEqual(shot.mode, .still)
        shot.play()
        shot.start()
        shot.go(to: .write)
        XCTAssertEqual(shot.mode, .still)
        XCTAssertEqual(shot.scene, .write)
        var other = IntroShot()
        other.start()
        other.allow(motion: false)
        XCTAssertEqual(other.mode, .still, "A screen reader that is turned on stops the film")
        other.allow(motion: true)
        XCTAssertEqual(other.mode, .still, "It doesn't start again by itself")
    }

    func testScenesFollowEachOther() {
        XCTAssertEqual(IntroScene.allCases, [.open, .write, .style, .plan, .share])
        XCTAssertNil(IntroScene.open.previous)
        XCTAssertNil(IntroScene.share.next)
        XCTAssertEqual(IntroScene.share.end, IntroScene.length)
        for scene in IntroScene.allCases {
            XCTAssertEqual(IntroScene.at(scene.start), scene)
            XCTAssertEqual(IntroScene.at(scene.end - 0.001), scene)
            XCTAssert((scene.start..<scene.end).contains(scene.still))
            XCTAssertFalse(scene.text.contains(scene.title), "The paragraph doesn't repeat its title")
        }
        XCTAssertEqual(IntroScene.at(-1), .open)
        XCTAssertEqual(IntroScene.at(99), .share)
    }

    func testEveryWordAppearsAsItIsSpoken() throws {
        for scene in IntroScene.allCases {
            for line in scene.said {
                let begins = try XCTUnwrap(IntroCaption.shown(line.kind, at: line.at))
                XCTAssertEqual(begins.words.map(\.text).joined(separator: " "), line.text)
                XCTAssertGreaterThan(begins.words[0].opacity, 0)
                if begins.words.count > 2 { XCTAssertEqual(begins.words[begins.words.count - 1].opacity, 0) }
                XCTAssertNil(IntroCaption.shown(line.kind, at: line.at - 0.11).flatMap { $0.words.map(\.text).joined(separator: " ") == line.text ? $0 : nil })
            }
        }
        XCTAssertNil(IntroCaption.shown(.title, at: 0.5), "Nothing is written before the narrator speaks")
        XCTAssertNil(IntroCaption.shown(.line, at: 24.2), "A new title clears the line")
        XCTAssertNotNil(IntroCaption.shown(.title, at: 45.5), "The last words stay until the film closes")
    }

    func testOnlyThePlanCarriesThePremiumTag() {
        XCTAssertEqual(IntroCaption.shown(.line, at: 27)?.premium, true)
        XCTAssertEqual(IntroCaption.shown(.line, at: 23.5)?.premium, false)
        XCTAssertEqual(IntroCaption.shown(.line, at: 17)?.premium, false)
        XCTAssertEqual(IntroScene.allCases.filter(\.premium), [.plan])
    }

    func testAJumpLeavesAndArrivesSoftly() {
        XCTAssertEqual(IntroReel.ease(0), 0)
        XCTAssertEqual(IntroReel.ease(0.5), 0.5, accuracy: 0.0001)
        XCTAssertEqual(IntroReel.ease(1), 1)
        XCTAssertLessThan(IntroReel.ease(0.1), 0.01)
    }

    func testTheFileHasTheWholeFilmAndItsSound() async throws {
        let file = await IntroReel.file
        let film = AVURLAsset(url: try XCTUnwrap(file))
        let length = try await film.load(.duration).seconds
        XCTAssertEqual(length, IntroScene.length, accuracy: 0.1)
        let tracks = try await film.load(.tracks)
        XCTAssertEqual(Set(tracks.map(\.mediaType)), [.video, .audio])
        let size = try await XCTUnwrap(tracks.first { $0.mediaType == .video }).load(.naturalSize)
        XCTAssertEqual(size.width / size.height, 72.0 / 84, accuracy: 0.001)
    }
}
