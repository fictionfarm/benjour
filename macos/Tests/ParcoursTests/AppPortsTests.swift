import Darwin
import Foundation
import Testing
@testable import Parcours

@Suite("AppPorts")
struct AppPortsTests {
  @Test
  func productionKeepsItsOriginalPort() throws {
    // The real archive's page origin: changing it would orphan what WebKit stored for it.
    let ports = try AppPorts.resolve(bundleIdentifier: "com.xiu.parcours", environment: [:], info: [:])
    #expect(ports == AppPorts(feature: 43_782))
    #expect(FeatureServer.preferredPort == 43_782)
  }

  @Test
  func otherBundlesGetAStablePortThatIsNotProductions() throws {
    let first = try AppPorts.resolve(bundleIdentifier: "com.example.copy", environment: [:], info: [:])
    #expect(first == AppPorts.hashed("com.example.copy"))
    #expect(first.feature >= 44_000 && first.feature <= 45_998)
    #expect(first != AppPorts.production)
    // Resolving again gives the same port: the page origin never changes between launches.
    #expect(try AppPorts.resolve(bundleIdentifier: "com.example.copy", environment: [:], info: [:]) == first)
    #expect(try AppPorts.resolve(bundleIdentifier: nil, environment: [:], info: [:]) == AppPorts.hashed(""))
  }

  @Test
  func environmentOverridesInfoPlistWhichOverridesTheBundleRule() throws {
    let info: [String: Any] = ["ParcoursPort": 47_000]
    #expect(try AppPorts.resolve(bundleIdentifier: "com.xiu.parcours", environment: [:], info: info) == AppPorts(feature: 47_000))
    #expect(try AppPorts.resolve(bundleIdentifier: "com.xiu.parcours", environment: ["PARCOURS_PORT": "48000"], info: info)
      == AppPorts(feature: 48_000))
    #expect(try AppPorts.resolve(bundleIdentifier: nil, environment: [:], info: ["ParcoursPort": "47010"]) == AppPorts(feature: 47_010))
  }

  @Test
  func invalidOverridesAreRefusedInsteadOfIgnored() {
    for environment in [["PARCOURS_PORT": "abc"], ["PARCOURS_PORT": "80"], ["PARCOURS_PORT": "70000"]] {
      #expect(throws: AppPortsError.self) {
        try AppPorts.resolve(bundleIdentifier: "com.xiu.parcours", environment: environment, info: [:])
      }
    }
  }

  @Test
  func occupiedFixedPortIsReportedNotSkipped() throws {
    let descriptor = Darwin.socket(AF_INET, SOCK_STREAM, 0)
    #expect(descriptor >= 0)
    var reuse: Int32 = 1
    _ = setsockopt(descriptor, SOL_SOCKET, SO_REUSEADDR, &reuse, socklen_t(MemoryLayout<Int32>.size))
    var address = sockaddr_in()
    address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    address.sin_family = sa_family_t(AF_INET)
    address.sin_port = 0
    address.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))
    let bound = withUnsafePointer(to: &address) { pointer in
      pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        Darwin.bind(descriptor, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
      }
    }
    #expect(bound == 0)
    #expect(Darwin.listen(descriptor, 4) == 0)
    var length = socklen_t(MemoryLayout<sockaddr_in>.size)
    _ = withUnsafeMutablePointer(to: &address) { pointer in
      pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.getsockname(descriptor, $0, &length) }
    }
    let port = UInt16(bigEndian: address.sin_port)

    #expect(throws: LoopbackPortError.occupied(port)) { try LoopbackPort.requireAvailable(port) }
    let message = LoopbackPortError.occupied(port).errorDescription ?? ""
    #expect(message.contains("端口 \(port) 被占用"))
    #expect(message.contains("重试"))

    Darwin.close(descriptor)
    // Once the other copy quits, the same port is available again (retry works).
    try LoopbackPort.requireAvailable(port)
  }
}
