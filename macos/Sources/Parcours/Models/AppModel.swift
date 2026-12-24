import Combine
import Foundation

@MainActor
final class AppModel: ObservableObject {
  enum ServerState: Equatable {
    case idle
    case starting
    case ready
    case failed(String)
  }

  @Published private(set) var serverState: ServerState = .idle
  @Published private(set) var webContentReady = false
  @Published private(set) var webContentError: String?
  @Published private(set) var reloadToken = 0

  var macURL: URL {
    let port = featureServer?.port ?? ports?.feature ?? AppPorts.production.feature
    return URL(string: "http://127.0.0.1:\(port)/?platform=macos")!
  }
  /// The loopback ports this app serves its own pages on: the web view trusts nothing else.
  var localPorts: Set<Int> {
    featureServer.map { [Int($0.port)] } ?? []
  }

  /// 本副本的固定端口（见 AppPorts）；start() 时解析一次。
  private var ports: AppPorts?
  private var featureServer: FeatureServer?
  private var readinessTask: Task<Void, Never>?
  /// Servers sent SIGTERM whose Node process may still hold the fixed port; `retry()` waits for them.
  private var exitingFeatureServers: [FeatureServer] = []
  private var retryTask: Task<Void, Never>?
  private var hasStartedLearningPage = false
  var quitSaveHandler: ((@escaping (QuitSaveResult) -> Void) -> Void)?
  var cancelQuitHandler: (() -> Void)?
  var openSettingsHandler: (() -> Void)?

  func openSettings() {
    guard webContentReady else { return }
    openSettingsHandler?()
  }

  func prepareToQuit() async -> QuitSaveResult {
    guard hasStartedLearningPage else { return .notNeeded }
    guard let quitSaveHandler else { return .failed(.unavailable) }
    return await QuitSaveRequest.run(operation: quitSaveHandler)
  }

  func cancelQuit() { cancelQuitHandler?() }

  func start() {
    guard serverState == .idle || isFailed else { return }
    serverState = .starting
    webContentReady = false
    webContentError = nil

    guard let resourceRoot = Bundle.main.resourceURL else {
      serverState = .failed("应用资源目录不存在。")
      return
    }

    do {
      // 固定端口，不漂移：占用时报错并由「重试」再试（SO_REUSEADDR 仍允许绑定 TIME_WAIT 端口）。
      let ports = try AppPorts.current
      self.ports = ports
      try LoopbackPort.requireAvailable(ports.feature)
      let featureServer = try FeatureServer(resourceRoot: resourceRoot, port: ports.feature)
      try featureServer.start()
      self.featureServer = featureServer
      readinessTask = Task { [weak self] in
        do {
          try await Self.waitUntilHealthy(featureServer)
          guard let self, !Task.isCancelled, self.featureServer === featureServer else { return }
          self.serverState = .ready
          self.readinessTask = nil
        } catch {
          guard let self, !Task.isCancelled, self.featureServer === featureServer else { return }
          self.featureServer?.stop()
          if let server = self.featureServer { self.exitingFeatureServers.append(server) }
          self.featureServer = nil
          self.readinessTask = nil
          self.serverState = .failed(error.localizedDescription)
        }
      }
    } catch {
      serverState = .failed(error.localizedDescription)
    }
  }

  /// Stops the old servers, waits until the old Node process has exited (SIGKILL past a grace
  /// period), then starts again; checking the fixed port earlier reports it as still in use.
  func retry() {
    guard retryTask == nil else { return }
    shutdown()
    let exiting = exitingFeatureServers
    serverState = .starting
    retryTask = Task { [weak self] in
      for server in exiting { await server.stopAndWait() }
      guard let self, !Task.isCancelled else { return }
      self.exitingFeatureServers.removeAll { server in exiting.contains { $0 === server } }
      self.retryTask = nil
      self.serverState = .idle
      self.start()
    }
  }

  func shutdown() {
    readinessTask?.cancel()
    readinessTask = nil
    retryTask?.cancel()
    retryTask = nil
    featureServer?.stop()
    if let featureServer { exitingFeatureServers.append(featureServer) }
    featureServer = nil
    webContentReady = false
    webContentError = nil
  }

  func reload() {
    webContentReady = false
    webContentError = nil
    reloadToken += 1
  }

  func webContentWillLoad() {
    // Never reset on retry/reload: an earlier page may contain unsaved work.
    hasStartedLearningPage = true
  }

  func webContentDidLoad() {
    hasStartedLearningPage = true
    webContentReady = true
    webContentError = nil
  }

  func webContentDidFail(_ message: String) {
    webContentReady = false
    webContentError = message
  }

  private var isFailed: Bool {
    if case .failed = serverState { return true }
    return false
  }

  private static func waitUntilHealthy(_ server: FeatureServer) async throws {
    let url = URL(string: "http://127.0.0.1:\(server.port)/api/health")!
    typealias Check = FeatureServer.HealthCheck
    try await Task.sleep(nanoseconds: UInt64(Check.initialDelay * 1_000_000_000))
    for _ in 0..<Check.attempts {
      try Task.checkCancellation()
      guard server.isRunning else { throw FeatureServerError.exited(server.diagnostic) }
      var request = URLRequest(url: url)
      request.timeoutInterval = Check.requestTimeout
      if let (_, response) = try? await URLSession.shared.data(for: request),
         let httpResponse = response as? HTTPURLResponse,
         httpResponse.statusCode == 200 {
        return
      }
      try await Task.sleep(nanoseconds: UInt64(Check.interval * 1_000_000_000))
    }
    throw FeatureServerError.timedOut
  }
}
