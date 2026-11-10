// Easel.app: a native window around the easel viewer, using the system WebKit (no bundled
// browser). The viewer is served by the easel server: a login service when the user allows it to
// run in the background, otherwise one the app starts that stops once nothing uses it.
import Cocoa
import UniformTypeIdentifiers
import WebKit

let info = Bundle.main.infoDictionary ?? [:]
let serverURL = URL(string: info["EaselURL"] as? String ?? "http://127.0.0.1:4777")!
let bunPath = info["EaselBun"] as? String ?? "\(NSHomeDirectory())/.bun/bin/bun"
let cliPath = info["EaselCLI"] as? String ?? "\(NSHomeDirectory())/GitHub/easel/src/cli.ts"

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
  /** Documents asked for before the viewer was ready (a double-click that launched the app). */
  var pendingOpens: [URL] = []

  func applicationDidFinishLaunching(_ notification: Notification) {
    buildMenu()
    buildWindow()
    showMessage("Starting easel…")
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
    config.userContentController.add(self, name: "easel")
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
    window.title = "Easel"
    window.minSize = NSSize(width: 720, height: 480)
    window.backgroundColor = NSColor(calibratedRed: 0.925, green: 0.925, blue: 0.918, alpha: 1)
    window.contentView = webView
    window.center()
    window.setFrameAutosaveName("EaselMain")
    window.tabbingMode = .disallowed
    // Closing only hides it: the Dock icon brings the same window back.
    window.isReleasedWhenClosed = false
    window.makeKeyAndOrderFront(nil)
    titleObservation = webView.observe(\.title, options: [.new]) { [weak self] view, _ in
      MainActor.assumeIsolated {
        let title = view.title ?? ""
        self?.window.title = title.isEmpty ? "Easel" : title.replacingOccurrences(of: " · easel", with: "")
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

  func healthy() async -> Bool {
    var request = URLRequest(url: serverURL.appendingPathComponent("api/health"))
    request.timeoutInterval = 1
    guard let (data, response) = try? await URLSession.shared.data(for: request),
      (response as? HTTPURLResponse)?.statusCode == 200,
      let body = String(data: data, encoding: .utf8)
    else { return false }
    return body.contains("\"app\":\"easel\"")
  }

  func connect() async {
    if !(await healthy()) {
      startServer()
      for _ in 0..<80 {
        try? await Task.sleep(nanoseconds: 150_000_000)
        if await healthy() { break }
      }
    }
    if await healthy() {
      webView.load(URLRequest(url: serverURL))
      connected = true
      let opens = pendingOpens
      pendingOpens = []
      for url in opens { await open(path: url.path) }
    } else {
      showMessage("The easel server did not start. See ~/.easel/server.log, or run <code>easel serve</code>.")
    }
  }

  func startServer() {
    let plist = "\(NSHomeDirectory())/Library/LaunchAgents/dev.easel.server.plist"
    if FileManager.default.fileExists(atPath: plist) {
      run("/bin/launchctl", ["kickstart", "gui/\(getuid())/dev.easel.server"])
    } else {
      // No login service: start the server detached from the app.
      run("/bin/sh", ["-c", "nohup '\(bunPath)' '\(cliPath)' serve >> ~/.easel/server.log 2>&1 &"])
    }
  }

  @discardableResult
  func run(_ path: String, _ args: [String]) -> Int32 {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: path)
    process.arguments = args
    try? process.run()
    process.waitUntilExit()
    return process.terminationStatus
  }

  func post(_ path: String, _ body: [String: Any]) async -> (Int, [String: Any]) {
    var request = URLRequest(url: serverURL.appendingPathComponent(path))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "content-type")
    request.httpBody = try? JSONSerialization.data(withJSONObject: body)
    guard let (data, response) = try? await URLSession.shared.data(for: request) else {
      return (0, ["error": "The easel server is not reachable."])
    }
    let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
    return ((response as? HTTPURLResponse)?.statusCode ?? 0, json)
  }

  func show(projectId: String) {
    // The viewer may still be loading; retry until its hook exists.
    let js = "window.easelShow ? (window.easelShow('\(projectId)'), true) : false"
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
    guard let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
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
    if let easel = UTType("dev.easel.document") { types.insert(easel, at: 0) }
    if let pen = UTType(filenameExtension: "pen") { types.append(pen) }
    panel.allowedContentTypes = types
    panel.prompt = "Open"
    panel.message = "Choose a .easel document, or a repository that has one."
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
    a.messageText = "No easel document in “\(url.lastPathComponent)”"
    if let pen = pens.first {
      a.informativeText = "It has a pen.dev file, \((pen as NSString).lastPathComponent). Import it, or start an empty design folder."
      a.addButton(withTitle: "Import \((pen as NSString).lastPathComponent)")
    } else {
      a.informativeText = "Create one there (design/\(url.lastPathComponent).easel)? Agents can then design into it."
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
    panel.message = "Choose a pen.dev file. It becomes a .easel document next to it."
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
    webView.evaluateJavaScript("window.easelSettings && window.easelSettings()", completionHandler: nil)
  }

  /** ⌘W: closes what is open in the viewer (a dialog, a comparison, a document tab); on the home screen, the window. */
  @objc func closeTab(_ sender: Any?) {
    guard window.isKeyWindow else {
      NSApp.keyWindow?.performClose(sender)
      return
    }
    webView.evaluateJavaScript("window.easelClose ? window.easelClose() : false") { [weak self] result, _ in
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
    alert("Easel", message)
    completionHandler()
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    Task { await connect() }
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    showMessage("Lost the easel server. Reconnecting…")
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
    app.addItem(withTitle: "About Easel", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
    app.addItem(.separator())
    app.addItem(withTitle: "Settings…", action: #selector(openSettings(_:)), keyEquivalent: ",")
    app.addItem(.separator())
    app.addItem(withTitle: "Hide Easel", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    let others = app.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
    others.keyEquivalentModifierMask = [.command, .option]
    app.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
    app.addItem(.separator())
    app.addItem(withTitle: "Quit Easel", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    main.addItem(submenu: app, title: "Easel")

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
  app.setActivationPolicy(.regular)
  app.run()
}
