import Foundation

/// 每个 Parcours 副本固定使用的本机端口：页面和功能服务（Node，FeatureServer）都在这一个端口上。
///
/// 页面 origin 是 `http://127.0.0.1:<端口>`，WebKit 的本机存储按 origin 存放，
/// 所以同一个副本每次都必须用同一个端口；端口被占用时报错让用户重试，而不是改用下一个端口。
///
/// 规则（全部在这里，按优先级）：
/// 1. 环境变量 `PARCOURS_PORT`；
/// 2. Info.plist 的 `ParcoursPort`；
/// 3. 正式版（`com.xiu.parcours`）固定 43782（真实档案所在 origin，不得改动）；
/// 4. 其他 bundle id（以及没有 bundle id 的测试进程）：由 bundle id 稳定散列到 44000–45998 的偶数端口，每次启动不变。
struct AppPorts: Equatable, Sendable {
  let feature: UInt16

  static let production = AppPorts(feature: 43_782)
  static let productionBundleIdentifier = "com.xiu.parcours"

  static let environmentKey = "PARCOURS_PORT"
  static let infoKey = "ParcoursPort"

  static var current: AppPorts {
    get throws {
      try resolve(
        bundleIdentifier: Bundle.main.bundleIdentifier,
        environment: ProcessInfo.processInfo.environment,
        info: Bundle.main.infoDictionary ?? [:]
      )
    }
  }

  static func resolve(
    bundleIdentifier: String?,
    environment: [String: String],
    info: [String: Any]
  ) throws -> AppPorts {
    if let raw = environment[environmentKey], !raw.isEmpty { return try explicit(raw, source: environmentKey) }
    if let raw = info[infoKey] { return try explicit("\(raw)", source: infoKey) }
    let identifier = bundleIdentifier ?? ""
    return identifier == productionBundleIdentifier ? production : hashed(identifier)
  }

  static func hashed(_ identifier: String) -> AppPorts {
    // FNV-1a：跨启动、跨进程稳定（Swift 的 hashValue 每次启动随机，不能用）。
    var hash: UInt32 = 2_166_136_261
    for byte in identifier.utf8 {
      hash ^= UInt32(byte)
      hash = hash &* 16_777_619
    }
    return AppPorts(feature: UInt16(44_000 + Int(hash % 1_000) * 2))
  }

  private static func explicit(_ raw: String, source: String) throws -> AppPorts {
    guard let value = UInt16(raw.trimmingCharacters(in: .whitespaces)), value >= 1_025 else {
      throw AppPortsError.invalid(source, raw)
    }
    return AppPorts(feature: value)
  }
}

enum AppPortsError: LocalizedError, Equatable {
  case invalid(String, String)

  var errorDescription: String? {
    switch self {
    case .invalid(let key, let value):
      "端口设置 \(key)=\(value) 无效：需要 1025–65535 之间的整数。"
    }
  }
}
