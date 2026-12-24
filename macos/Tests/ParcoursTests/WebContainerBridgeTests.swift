import Foundation
import XCTest
@testable import Parcours

final class WebContainerBridgeTests: XCTestCase {
  @MainActor
  func testSettingsCommandWaitsForTheWebPageAndDoesNotReloadIt() {
    let model = AppModel()
    var navigations = 0
    model.openSettingsHandler = { navigations += 1 }
    model.openSettings()
    XCTAssertEqual(navigations, 0)

    model.webContentDidLoad()
    model.openSettings()
    XCTAssertEqual(navigations, 1)
    XCTAssertTrue(model.webContentReady)
    XCTAssertEqual(model.reloadToken, 0)

    model.webContentDidFail("模拟页面不可用")
    model.openSettings()
    XCTAssertEqual(navigations, 1)
  }

  @MainActor
  func testWebContentLifecycleKeepsLoadingVisibleUntilNavigationFinishes() {
    let model = AppModel()

    XCTAssertFalse(model.webContentReady)
    XCTAssertNil(model.webContentError)

    model.webContentDidFail("连接已中断")
    XCTAssertEqual(model.webContentError, "连接已中断")

    model.reload()
    XCTAssertFalse(model.webContentReady)
    XCTAssertNil(model.webContentError)

    model.webContentDidLoad()
    XCTAssertTrue(model.webContentReady)
    XCTAssertNil(model.webContentError)
  }
}
