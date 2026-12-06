// Native macOS shell for Broadside: a window with the game in it, real mouse capture, and a small
// server so friends on the same network can join from a browser.
import Cocoa
import WebKit
import UniformTypeIdentifiers
import Network

enum GameFiles {
    static func resolve(root: URL, path rawPath: String) -> (Data, String)? {
        let path = rawPath.isEmpty || rawPath == "/" ? "/index.html" : rawPath
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.standardizedFileURL.path + "/"), let data = try? Data(contentsOf: file) else { return nil }
        return (data, file.pathExtension == "js" ? "text/javascript" : (UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"))
    }
}

final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    let root: URL
    init(root: URL) { self.root = root }
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let (data, type) = GameFiles.resolve(root: root, path: url.path) else {
            return task.didFailWithError(NSError(domain: NSURLErrorDomain, code: NSURLErrorFileDoesNotExist))
        }
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type, "Content-Length": "\(data.count)"])!)
        task.didReceive(data); task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

final class GameWebView: WKWebView {
    override var acceptsFirstResponder: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.modifierFlags.contains(.command) { return super.performKeyEquivalent(with: event) }
        return false
    }
}

// ---------- online: serves the game to friends' browsers and relays match data ----------
final class GameServer {
    static let httpPort: UInt16 = 8792, wsPort: UInt16 = 8793
    var http: NWListener?, ws: NWListener?
    var clients: [Int: NWConnection] = [:]
    var nextId = 1
    let root: URL
    let q = DispatchQueue(label: "broadside.server", qos: .userInteractive) // match data only
    let files = DispatchQueue(label: "broadside.files", qos: .utility, attributes: .concurrent) // downloads never hold up match data
    var inFlight: [Int: Int] = [:]
    init(root: URL) { self.root = root }
    var running: Bool { ws != nil }

    func start() throws {
        if running { return }
        let wsp = NWParameters.tcp
        let o = NWProtocolWebSocket.Options(); o.autoReplyPing = true; o.maximumMessageSize = 4 << 20
        wsp.defaultProtocolStack.applicationProtocols.insert(o, at: 0)
        wsp.allowLocalEndpointReuse = true
        let ws = try NWListener(using: wsp, on: NWEndpoint.Port(rawValue: GameServer.wsPort)!)
        ws.newConnectionHandler = { [weak self] c in self?.accept(c) }
        ws.start(queue: q); self.ws = ws
        let hp = NWParameters.tcp; hp.allowLocalEndpointReuse = true
        let http = try NWListener(using: hp, on: NWEndpoint.Port(rawValue: GameServer.httpPort)!)
        http.newConnectionHandler = { [weak self] c in self?.serveHTTP(c) }
        http.start(queue: files); self.http = http
    }
    func stop() {
        q.async {
            self.ws?.cancel(); self.http?.cancel(); self.ws = nil; self.http = nil
            for c in self.clients.values { c.cancel() }
            self.clients = [:]; self.inFlight = [:]
        }
    }

    // ---- websocket relay: everything a client sends goes to everyone else ----
    func accept(_ c: NWConnection) {
        let id = nextId; nextId += 1
        clients[id] = c
        c.stateUpdateHandler = { [weak self] st in
            guard let self = self else { return }
            switch st {
            case .ready:
                self.send(c, Data("{\"t\":\"welcome\",\"id\":\(id)}".utf8), .text)
                self.broadcast(Data("{\"t\":\"hello\",\"id\":\(id)}".utf8), .text, except: id)
            case .failed, .cancelled: self.drop(id)
            default: break
            }
        }
        c.start(queue: q)
        receive(c, id)
    }
    func drop(_ id: Int) {
        guard let c = clients.removeValue(forKey: id) else { return }
        inFlight[id] = nil
        c.cancel()
        broadcast(Data("{\"t\":\"leave\",\"id\":\(id)}".utf8), .text, except: id)
    }
    func receive(_ c: NWConnection, _ id: Int) {
        c.receiveMessage { [weak self] data, ctx, _, err in
            guard let self = self else { return }
            if err != nil { self.drop(id); return }
            if let meta = ctx?.protocolMetadata(definition: NWProtocolWebSocket.definition) as? NWProtocolWebSocket.Metadata {
                switch meta.opcode {
                case .binary: if let d = data { self.broadcast(d, .binary, except: id) }
                case .text: if let d = data { self.broadcast(d, .text, except: id) }
                case .close: self.drop(id); return
                default: break
                }
            } else if data == nil { self.drop(id); return }
            if self.clients[id] != nil { self.receive(c, id) }
        }
    }
    func send(_ c: NWConnection, _ data: Data, _ op: NWProtocolWebSocket.Opcode) {
        let m = NWProtocolWebSocket.Metadata(opcode: op)
        let ctx = NWConnection.ContentContext(identifier: "m", metadata: [m])
        c.send(content: data, contentContext: ctx, isComplete: true, completion: .idempotent)
    }
    func broadcast(_ data: Data, _ op: NWProtocolWebSocket.Opcode, except: Int) {
        for (k, c) in clients where k != except {
            if op != .binary { send(c, data, op); continue }
            // a slow connection gets fewer updates instead of an ever-growing delay
            if inFlight[k, default: 0] >= 6 { continue }
            inFlight[k, default: 0] += 1
            let m = NWProtocolWebSocket.Metadata(opcode: op)
            c.send(content: data, contentContext: NWConnection.ContentContext(identifier: "m", metadata: [m]), isComplete: true, completion: .contentProcessed { [weak self] _ in
                if let n = self?.inFlight[k] { self?.inFlight[k] = max(0, n - 1) }
            })
        }
    }

    // ---- tiny static file server for the game itself ----
    func serveHTTP(_ c: NWConnection) {
        c.start(queue: DispatchQueue(label: "broadside.http", target: files))
        // give up on connections that never send anything
        files.asyncAfter(deadline: .now() + 1200) { c.cancel() }
        readRequest(c, Data())
    }
    private static let blank = Data("\r\n\r\n".utf8)
    private func readRequest(_ c: NWConnection, _ have: Data) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 1 << 20) { [weak self] data, _, done, err in
            guard let self = self, err == nil, let data = data else { c.cancel(); return }
            let buf = have + data
            guard let cut = buf.range(of: GameServer.blank) else {
                if buf.count > 65536 || done { c.cancel() } else { self.readRequest(c, buf) }
                return
            }
            guard let head = String(data: buf[..<cut.lowerBound], encoding: .utf8) else { c.cancel(); return }
            let lines = head.components(separatedBy: "\r\n"), parts = lines[0].split(separator: " ")
            guard parts.count >= 2 else { c.cancel(); return }
            let target = String(parts[1]).components(separatedBy: "?")
            let path = target[0].removingPercentEncoding ?? "/"
            guard parts[0] == "GET" else { c.cancel(); return }
            let found = GameFiles.resolve(root: self.root, path: path)
            self.reply(c, found == nil ? "404 Not Found" : "200 OK", found?.1 ?? "text/plain", found?.0 ?? Data("not found".utf8))
        }
    }
    private func reply(_ c: NWConnection, _ status: String, _ type: String, _ body: Data, cache: String = "no-cache") {
        let head = "HTTP/1.1 \(status)\r\nContent-Type: \(type)\r\nContent-Length: \(body.count)\r\nCache-Control: \(cache)\r\nConnection: close\r\n\r\n"
        c.send(content: Data(head.utf8), completion: .idempotent)
        c.send(content: body, isComplete: true, completion: .contentProcessed { _ in c.cancel() })
    }

    // this Mac's address on the local network (what friends type / open)
    static func lanAddress() -> String? {
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifaddr) == 0, let first = ifaddr else { return nil }
        defer { freeifaddrs(ifaddr) }
        var best: String?
        for p in sequence(first: first, next: { $0.pointee.ifa_next }) {
            let a = p.pointee
            guard let sa = a.ifa_addr, sa.pointee.sa_family == UInt8(AF_INET), (a.ifa_flags & UInt32(IFF_LOOPBACK)) == 0, (a.ifa_flags & UInt32(IFF_UP)) != 0 else { continue }
            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            getnameinfo(sa, socklen_t(sa.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST)
            let ip = String(cString: host), name = String(cString: a.ifa_name)
            if name == "en0" { return ip }
            if best == nil && name.hasPrefix("en") { best = ip }
        }
        return best
    }
}


final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var web: GameWebView!
    var server: GameServer!
    var locked = false, dx: CGFloat = 0, dy: CGFloat = 0, sending = false
    var awake: NSObjectProtocol?
    static let logFile: URL = {
        let d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Broadside")
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d.appendingPathComponent("broadside.log")
    }()

    func applicationDidFinishLaunching(_ note: Notification) {
        try? FileManager.default.removeItem(at: Self.logFile)
        let root = Bundle.main.resourceURL!.appendingPathComponent("game")
        server = GameServer(root: root)
        let config = WKWebViewConfiguration()
        if #available(macOS 14.0, *) { config.preferences.inactiveSchedulingPolicy = .none } // the match goes on while you look at another window
        config.setURLSchemeHandler(BundleSchemeHandler(root: root), forURLScheme: "app")
        config.userContentController.add(self, name: "broadside")
        config.mediaTypesRequiringUserActionForPlayback = []
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        let frame = NSRect(x: 0, y: 0, width: 1440, height: 880)
        web = GameWebView(frame: frame, configuration: config)
        web.autoresizingMask = [.width, .height]
        web.setValue(false, forKey: "drawsBackground")
        window = NSWindow(contentRect: frame, styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = "Broadside"
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.backgroundColor = NSColor(calibratedRed: 0.04, green: 0.13, blue: 0.2, alpha: 1)
        window.collectionBehavior = [.fullScreenPrimary]
        window.contentMinSize = NSSize(width: 800, height: 520)
        window.contentView = web
        window.center()
        window.setFrameAutosaveName("BroadsideMain")
        window.delegate = self
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
        web.load(URLRequest(url: URL(string: "app://game/index.html")!))
        buildMenu()
        NSEvent.addLocalMonitorForEvents(matching: [.mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged]) { [weak self] e in
            guard let self = self, self.locked else { return e }
            self.dx += e.deltaX; self.dy += e.deltaY; self.flush()
            return e.type == .mouseMoved ? nil : e
        }
        #if TESTING
        if CommandLine.arguments.contains("testMouse") { for i in 0..<40 { DispatchQueue.main.asyncAfter(deadline: .now() + 9 + Double(i) * 0.02) {
            self.locked = true
            let c = CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: CGPoint(x: 300, y: 300), mouseButton: .left)!
            c.setIntegerValueField(.mouseEventDeltaX, value: 10); c.setIntegerValueField(.mouseEventDeltaY, value: 2)
            NSApp.postEvent(NSEvent(cgEvent: c)!, atStart: false)
        } } }
        #endif
        #if TESTING
        if let i = CommandLine.arguments.firstIndex(of: "--eval") { DispatchQueue.main.asyncAfter(deadline: .now() + 5) { self.web.evaluateJavaScript(CommandLine.arguments[i + 1]) } }
        #endif
        if !CommandLine.arguments.contains("--quiet") { NSApp.activate(ignoringOtherApps: true) }
    }

    // ---- mouse capture: the pointer disappears and only its movement reaches the game ----
    func flush() {
        if sending || (dx == 0 && dy == 0) { return }
        sending = true; let x = dx, y = dy; dx = 0; dy = 0
        web.evaluateJavaScript("__mm(\(x),\(y))") { [weak self] _, _ in self?.sending = false; self?.flush() }
    }
    func lock(_ on: Bool) {
        if on == locked { return }
        if on && !(NSApp.isActive && window.isKeyWindow) { web.evaluateJavaScript("__unlocked()"); return }
        locked = on; dx = 0; dy = 0
        window.acceptsMouseMovedEvents = true
        #if !TESTING
        CGAssociateMouseAndMouseCursorPosition(on ? 0 : 1)
        #endif
        if on {
            // keep the hidden pointer inside the window, or a click would land on another app
            let f = window.frame, h = NSScreen.screens.first?.frame.height ?? 0
            CGWarpMouseCursorPosition(CGPoint(x: f.midX, y: h - f.midY))
            NSCursor.hide()
        } else { NSCursor.unhide() }
    }
    func release() { if locked { lock(false); web.evaluateJavaScript("__unlocked()") } }
    func windowDidResignKey(_ n: Notification) { release() }
    func applicationDidResignActive(_ n: Notification) { release() }
    func applicationWillTerminate(_ n: Notification) { if locked { lock(false) } }

    func buildMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem(); main.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About Broadside", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide Broadside", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "Quit Broadside", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        let editItem = NSMenuItem(); main.addItem(editItem)
        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit
        let viewItem = NSMenuItem(); main.addItem(viewItem)
        let viewMenu = NSMenu(title: "View")
        let fs = viewMenu.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fs.keyEquivalentModifierMask = [.command, .control]
        viewMenu.addItem(withTitle: "Restart the Game", action: #selector(reload), keyEquivalent: "r")
        viewItem.submenu = viewMenu
        NSApp.mainMenu = main
    }

    func userContentController(_ uc: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let d = message.body as? [String: Any] else { return }
        if let line = d["log"] as? String {
            let text = Data("\(Date()) \(line)\n".utf8)
            if let h = try? FileHandle(forWritingTo: Self.logFile) { h.seekToEndOfFile(); h.write(text); try? h.close() } else { try? text.write(to: Self.logFile) }
        }
        switch d["cmd"] as? String {
        case "host": host()
        case "stopHost": server.stop(); if let a = awake { ProcessInfo.processInfo.endActivity(a); awake = nil }
        case "lock": lock(true)
        case "unlock": lock(false)
        default: break
        }
    }

    func host() {
        do {
            try server.start()
            if awake == nil { awake = ProcessInfo.processInfo.beginActivity(options: .userInitiated, reason: "Hosting a match") }
            let url = "http://\(GameServer.lanAddress() ?? "localhost"):\(GameServer.httpPort)"
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.web.evaluateJavaScript("__host({ok:true,url:'\(url)'})") }
        } catch {
            server.stop()
            web.evaluateJavaScript("__host({ok:false,error:'Could not start the server. Is another copy of Broadside hosting?'})")
        }
    }

    @objc func reload() { lock(false); server.stop(); web.reload() }
    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
