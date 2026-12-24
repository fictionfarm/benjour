import Darwin
import Foundation

enum LoopbackPortError: LocalizedError, Equatable {
  case occupied(UInt16)

  var errorDescription: String? {
    switch self {
    case .occupied(let port):
      "端口 \(port) 被占用，可能另一个 Parcours 正在运行。退出它后点重试。"
    }
  }
}

enum LoopbackPort {
  /// App 启动只用这个：固定端口被占用时报错，不改用别的端口（改端口会让页面 origin 和本机存储分叉）。
  static func requireAvailable(_ port: UInt16) throws {
    guard canBind(port) else { throw LoopbackPortError.occupied(port) }
  }

  static func canBind(_ port: UInt16) -> Bool {
    let descriptor = Darwin.socket(AF_INET, SOCK_STREAM, 0)
    guard descriptor >= 0 else { return false }
    defer { Darwin.close(descriptor) }

    // 与 Node 的 listen 一致：允许绑定仍处于 TIME_WAIT 的端口，
    // 否则退出后短时间内重开会被误报成端口被占用。
    // macOS 上 SO_REUSEADDR 不允许绑定正在 LISTEN 的同一地址，占用中的端口仍会报被占用。
    var reuse: Int32 = 1
    guard setsockopt(descriptor, SOL_SOCKET, SO_REUSEADDR, &reuse, socklen_t(MemoryLayout<Int32>.size)) == 0 else {
      return false
    }

    var address = sockaddr_in()
    address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    address.sin_family = sa_family_t(AF_INET)
    address.sin_port = in_port_t(port).bigEndian
    address.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))

    return withUnsafePointer(to: &address) { pointer in
      pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        Darwin.bind(descriptor, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
      }
    } == 0
  }
}
