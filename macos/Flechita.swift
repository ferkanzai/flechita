// Flechita.app: a native window around the flechita viewer, using the system WebKit. The standalone app includes
// a separate headless browser for screenshots. Its local server can optionally run at login.
import Cocoa
import UniformTypeIdentifiers
import WebKit
#if FLECHITA_SPARKLE
import Sparkle
#endif

let info = Bundle.main.infoDictionary ?? [:]
let environment = ProcessInfo.processInfo.environment
let port = Int(environment["FLECHITA_PORT"] ?? environment["EASEL_PORT"] ?? info["FlechitaPort"] as? String ?? "") ?? 4777
let serverURL = URL(string: "http://127.0.0.1:\(port)")!
let runtime = Bundle.main.resourceURL!.appendingPathComponent("runtime")
let bunPath = info["FlechitaBun"] as? String ?? runtime.appendingPathComponent("bun").path
let cliPath = info["FlechitaCLI"] as? String ?? runtime.appendingPathComponent("src/cli.ts").path
let smoke = CommandLine.arguments.contains("--smoke")

/// A key the page did not use (an arrow with nothing to scroll, a letter outside a text field)
/// travels up to the window, and AppKit beeps for it. The viewer is all keyboard shortcuts, so
/// unused keys pass silently; menu shortcuts are matched before this and still work.
final class QuietWindow: NSWindow {
  override func noResponder(for eventSelector: Selector) {
    if eventSelector == #selector(NSResponder.keyDown(with:)) { return }
    super.noResponder(for: eventSelector)
  }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
  var window: NSWindow!
  var webView: WKWebView!
  var titleObservation: NSKeyValueObservation?
  var connected = false
  #if FLECHITA_SPARKLE
  var updater: SPUStandardUpdaterController?
  #endif
  /** Documents asked for before the viewer was ready (a double-click that launched the app). */
  var pendingOpens: [URL] = []

  func applicationDidFinishLaunching(_ notification: Notification) {
    #if FLECHITA_SPARKLE
    if !smoke {
      updater = SPUStandardUpdaterController(startingUpdater: true, updaterDelegate: nil, userDriverDelegate: nil)
    }
    #endif
    buildMenu()
    buildWindow()
    showMessage("Starting Flechita…")
    Task { await connect() }
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
    if !flag { window.makeKeyAndOrderFront(nil) }
    return true
  }

  // MARK: Window

  func buildWindow() {
    let config = WKWebViewConfiguration()
    config.preferences.setValue(true, forKey: "developerExtrasEnabled")
    config.userContentController.add(self, name: "flechita")
    // A checkout-backed app can connect to a different version of the server.
    if let version = info["CFBundleShortVersionString"] as? String,
       let data = try? JSONEncoder().encode(version) {
      let script = "window.flechitaAppVersion = \(String(decoding: data, as: UTF8.self))"
      config.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }
    #if FLECHITA_SPARKLE
    if updater != nil {
      config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "flechitaUpdates")
    }
    #endif
    config.websiteDataStore = .default()
    webView = WKWebView(frame: .zero, configuration: config)
    webView.navigationDelegate = self
    webView.uiDelegate = self
    webView.customUserAgent = nil
    webView.setValue(false, forKey: "drawsBackground")
    webView.allowsMagnification = false

    window = QuietWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900),
      styleMask: [.titled, .closable, .miniaturizable, .resizable],
      backing: .buffered,
      defer: false
    )
    window.title = "Flechita"
    window.minSize = NSSize(width: 720, height: 480)
    window.backgroundColor = NSColor(calibratedRed: 0.925, green: 0.925, blue: 0.918, alpha: 1)
    window.contentView = webView
    window.center()
    window.setFrameAutosaveName("FlechitaMain")
    window.tabbingMode = .disallowed
    // Closing only hides it: the Dock icon brings the same window back.
    window.isReleasedWhenClosed = false
    if !smoke { window.makeKeyAndOrderFront(nil) }
    titleObservation = webView.observe(\.title, options: [.new]) { [weak self] view, _ in
      MainActor.assumeIsolated {
        let title = view.title ?? ""
        self?.window.title = title.isEmpty ? "Flechita" : title.replacingOccurrences(of: " · Flechita", with: "")
      }
    }
  }

  func showMessage(_ message: String) {
    let html = """
      <html><body style="margin:0;height:100vh;display:grid;place-items:center;background:#ececea;
      font:13px -apple-system,system-ui;color:#52525b">\(message)</body></html>
      """
    webView.loadHTMLString(html, baseURL: nil)
  }

  // MARK: Server

  func connect() async {
    do {
      // Share startup, stale-server recovery and first-run directory creation with the CLI.
      // Pass paths as arguments so a relocated app works even in folders with spaces or quotes.
      try await Task.detached {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: bunPath)
        process.currentDirectoryURL = URL(fileURLWithPath: cliPath).deletingLastPathComponent()
        process.arguments = [cliPath, "start-server"]
        var env = ProcessInfo.processInfo.environment
        env["FLECHITA_PORT"] = String(port)
        process.environment = env
        try process.run()
        process.waitUntilExit()
        if process.terminationStatus != 0 { throw CocoaError(.executableLoad) }
      }.value
      webView.load(URLRequest(url: serverURL))
      connected = true
      let opens = pendingOpens
      pendingOpens = []
      for url in opens { await open(path: url.path) }
    } catch {
      if smoke { exit(1) }
      showMessage("Flechita could not start. Check ~/.flechita/server.log and press ⌘R to retry.")
    }
  }

  func post(_ path: String, _ body: [String: Any]) async -> (Int, [String: Any]) {
    var request = URLRequest(url: serverURL.appendingPathComponent(path))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "content-type")
    request.httpBody = try? JSONSerialization.data(withJSONObject: body)
    guard let (data, response) = try? await URLSession.shared.data(for: request) else {
      return (0, ["error": "The Flechita server is not reachable."])
    }
    let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
    return ((response as? HTTPURLResponse)?.statusCode ?? 0, json)
  }

  func show(projectId: String) {
    // The viewer may still be loading; retry until its hook exists.
    let js = "window.flechitaShow ? (window.flechitaShow('\(projectId)'), true) : false"
    Task { @MainActor in
      for _ in 0..<40 {
        let done = (try? await webView.evaluateJavaScript(js)) as? Bool ?? false
        if done { return }
        try? await Task.sleep(nanoseconds: 150_000_000)
      }
    }
  }

  // MARK: Documents

  func application(_ application: NSApplication, open urls: [URL]) {
    if !connected {
      pendingOpens.append(contentsOf: urls)
      return
    }
    Task { @MainActor in
      for url in urls { await open(path: url.path) }
    }
  }

  func open(path: String) async {
    if path.hasSuffix(".pen") {
      await importPen(path: path)
      return
    }
    await add(folder: URL(fileURLWithPath: path))
  }

  // The viewer's Open… and Import… buttons.
  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.host == serverURL.host else { return }
    guard let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
    if action == "ready" && smoke { exit(0) }
    if action == "open" { openDocument(nil) }
    if action == "import" { importPenFile(nil) }
  }

  func alert(_ title: String, _ text: String) {
    let a = NSAlert()
    a.messageText = title
    a.informativeText = text
    a.beginSheetModal(for: window)
  }

  // MARK: Actions

  @objc func openDocument(_ sender: Any?) {
    let panel = NSOpenPanel()
    panel.canChooseDirectories = true
    panel.canChooseFiles = true
    panel.treatsFilePackagesAsDirectories = false
    var types: [UTType] = [.folder]
    if let legacy = UTType("dev.easel.document") { types.insert(legacy, at: 0) }
    if let flechita = UTType("dev.flechita.document") { types.insert(flechita, at: 0) }
    if let pen = UTType(filenameExtension: "pen") { types.append(pen) }
    panel.allowedContentTypes = types
    panel.prompt = "Open"
    panel.message = "Choose a .flechita document, or a repository that has one."
    panel.beginSheetModal(for: window) { response in
      guard response == .OK, let url = panel.url else { return }
      Task { @MainActor in await self.open(path: url.path) }
    }
  }

  func add(folder url: URL) async {
    let (status, json) = await post("api/open", ["path": url.path])
    if status == 200, let id = json["id"] as? String {
      show(projectId: id)
      return
    }
    if let choices = json["choices"] as? [String], let first = choices.first {
      // Several documents in that folder: open the first, the rest are one ⌘O away.
      await add(folder: URL(fileURLWithPath: first))
      return
    }
    guard json["canInit"] as? Bool == true else {
      alert("Could not open it", json["error"] as? String ?? "Unknown error")
      return
    }
    let pens = json["pens"] as? [String] ?? []
    let a = NSAlert()
    a.messageText = "No Flechita document in “\(url.lastPathComponent)”"
    if let pen = pens.first {
      a.informativeText = "It has a pen.dev file, \((pen as NSString).lastPathComponent). Import it, or start an empty design folder."
      a.addButton(withTitle: "Import \((pen as NSString).lastPathComponent)")
    } else {
      a.informativeText = "Create one there (design/\(url.lastPathComponent).flechita)? Agents can then design into it."
    }
    a.addButton(withTitle: "Create Document")
    a.addButton(withTitle: "Cancel")
    let choice = await a.beginSheetModal(for: window)
    if let pen = pens.first, choice == .alertFirstButtonReturn {
      await importPen(path: pen)
    } else if (pens.isEmpty && choice == .alertFirstButtonReturn) || (!pens.isEmpty && choice == .alertSecondButtonReturn) {
      let (status, json) = await post("api/open", ["path": url.path, "init": true])
      if status == 200, let id = json["id"] as? String { show(projectId: id) } else {
        alert("Could not create it", json["error"] as? String ?? "Unknown error")
      }
    }
  }

  @objc func importPenFile(_ sender: Any?) {
    let panel = NSOpenPanel()
    panel.canChooseFiles = true
    panel.canChooseDirectories = false
    if let pen = UTType(filenameExtension: "pen") { panel.allowedContentTypes = [pen] }
    panel.prompt = "Import"
    panel.message = "Choose a pen.dev file. It becomes a .flechita document next to it."
    panel.beginSheetModal(for: window) { response in
      guard response == .OK, let url = panel.url else { return }
      Task { @MainActor in await self.importPen(path: url.path) }
    }
  }

  func importPen(path: String) async {
    let (status, json) = await post("api/import", ["path": path])
    if status == 200, let id = json["id"] as? String {
      show(projectId: id)
    } else {
      alert("Could not import", json["error"] as? String ?? "Unknown error")
    }
  }

  @objc func openSettings(_ sender: Any?) {
    webView.evaluateJavaScript("window.flechitaSettings && window.flechitaSettings()", completionHandler: nil)
  }

  /** ⌘W: closes what is open in the viewer (a dialog, a comparison, a document tab); on the home screen, the window. */
  @objc func closeTab(_ sender: Any?) {
    guard window.isKeyWindow else {
      NSApp.keyWindow?.performClose(sender)
      return
    }
    webView.evaluateJavaScript("window.flechitaClose ? window.flechitaClose() : false") { [weak self] result, _ in
      MainActor.assumeIsolated {
        if (result as? Bool) != true { self?.window.performClose(sender) }
      }
    }
  }

  @objc func reload(_ sender: Any?) {
    Task { await connect() }
  }

  @objc func openInBrowser(_ sender: Any?) {
    NSWorkspace.shared.open(webView.url ?? serverURL)
  }

  // MARK: Web view

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
    if let url = action.request.url, action.navigationType == .linkActivated, url.host != serverURL.host {
      NSWorkspace.shared.open(url)
      decisionHandler(.cancel)
      return
    }
    decisionHandler(.allow)
  }

  // window.open (e.g. "Open" a screen) goes to the browser.
  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = action.request.url { NSWorkspace.shared.open(url) }
    return nil
  }

  func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable () -> Void) {
    alert("Flechita", message)
    completionHandler()
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    Task { await connect() }
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    showMessage("Lost the Flechita server. Reconnecting…")
    Task {
      try? await Task.sleep(nanoseconds: 1_000_000_000)
      await connect()
    }
  }

  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    self.webView(webView, didFail: navigation, withError: error)
  }

  // MARK: Menu

  func buildMenu() {
    let main = NSMenu()

    let app = NSMenu()
    app.addItem(withTitle: "About Flechita", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
    app.addItem(.separator())
    #if FLECHITA_SPARKLE
    if let updater {
      app.addItem(withTitle: "Check for Updates…", action: #selector(SPUStandardUpdaterController.checkForUpdates(_:)), keyEquivalent: "").target = updater
    }
    #endif
    app.addItem(withTitle: "Settings…", action: #selector(openSettings(_:)), keyEquivalent: ",")
    app.addItem(.separator())
    app.addItem(withTitle: "Hide Flechita", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    let others = app.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
    others.keyEquivalentModifierMask = [.command, .option]
    app.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
    app.addItem(.separator())
    app.addItem(withTitle: "Quit Flechita", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    main.addItem(submenu: app, title: "Flechita")

    let file = NSMenu(title: "File")
    file.addItem(withTitle: "Open…", action: #selector(openDocument(_:)), keyEquivalent: "o")
    file.addItem(withTitle: "Import .pen File…", action: #selector(importPenFile(_:)), keyEquivalent: "i")
    file.addItem(.separator())
    file.addItem(withTitle: "Open in Browser", action: #selector(openInBrowser(_:)), keyEquivalent: "")
    file.addItem(.separator())
    file.addItem(withTitle: "Close Tab", action: #selector(closeTab(_:)), keyEquivalent: "w")
    let closeWindow = file.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    closeWindow.keyEquivalentModifierMask = [.command, .shift]
    main.addItem(submenu: file, title: "File")

    let edit = NSMenu(title: "Edit")
    edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
    let redo = edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
    redo.keyEquivalentModifierMask = [.command, .shift]
    edit.addItem(.separator())
    edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
    edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
    main.addItem(submenu: edit, title: "Edit")

    let view = NSMenu(title: "View")
    view.addItem(withTitle: "Reload", action: #selector(reload(_:)), keyEquivalent: "r")
    view.addItem(.separator())
    let full = view.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
    full.keyEquivalentModifierMask = [.command, .control]
    main.addItem(submenu: view, title: "View")

    let windowMenu = NSMenu(title: "Window")
    windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    windowMenu.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
    main.addItem(submenu: windowMenu, title: "Window")
    NSApp.windowsMenu = windowMenu

    NSApp.mainMenu = main
  }
}

#if FLECHITA_SPARKLE
extension AppDelegate: WKScriptMessageHandlerWithReply {
  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                             replyHandler: @escaping (Any?, String?) -> Void) {
    // The viewer may change preferences or open Sparkle. URLs and paths stay native.
    guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url,
          url.scheme == serverURL.scheme, url.host == serverURL.host, url.port == serverURL.port,
          url.path == "/", let updater, let action = message.body as? String else {
      replyHandler(nil, "Unavailable")
      return
    }
    let engine = updater.updater
    switch action {
    case "get": break
    case "check": updater.checkForUpdates(nil)
    case "enableChecks": engine.automaticallyChecksForUpdates = true
    case "disableChecks":
      engine.automaticallyDownloadsUpdates = false
      engine.automaticallyChecksForUpdates = false
    case "enableInstall" where engine.automaticallyChecksForUpdates && engine.allowsAutomaticUpdates:
      engine.automaticallyDownloadsUpdates = true
    case "disableInstall": engine.automaticallyDownloadsUpdates = false
    default:
      replyHandler(nil, "Invalid update preference")
      return
    }
    replyHandler(["checks": engine.automaticallyChecksForUpdates,
                  "install": engine.automaticallyDownloadsUpdates,
                  "allowed": engine.allowsAutomaticUpdates], nil)
  }
}
#endif

extension NSMenu {
  func addItem(submenu: NSMenu, title: String) {
    let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
    item.submenu = submenu
    addItem(item)
  }
}

MainActor.assumeIsolated {
  let app = NSApplication.shared
  let delegate = AppDelegate()
  app.delegate = delegate
  app.setActivationPolicy(smoke ? .accessory : .regular)
  app.run()
}
