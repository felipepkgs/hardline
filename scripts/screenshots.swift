import AppKit
import WebKit

func fail(_ message: String) -> Never {
  fputs(message + "\n", stderr)
  exit(1)
}

func capture(_ arguments: [String]) throws {
  let task = Process()
  task.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
  task.arguments = ["-x"] + arguments
  try task.run()
  task.waitUntilExit()
  guard task.terminationStatus == 0 else { fail("Screen capture failed. Check Screen Recording access.") }
}

func wallpaperImage() throws -> NSImage {
  let display = CGDisplayBounds(CGMainDisplayID())
  let windows = CGWindowListCopyWindowInfo(.optionAll, 0) as? [[String: Any]] ?? []
  let matches = windows.filter { window in
    guard let pid = window[kCGWindowOwnerPID as String] as? Int32,
      let bounds = window[kCGWindowBounds as String] as? NSDictionary
    else { return false }
    return NSRunningApplication(processIdentifier: pid)?.bundleIdentifier == "com.apple.wallpaper.agent"
      && CGRect(dictionaryRepresentation: bounds) == display
  }
  let visible = matches.filter { $0[kCGWindowIsOnscreen as String] as? Bool == true }
  let candidates = visible.isEmpty ? matches : visible
  guard candidates.count == 1, let window = candidates.first, let id = window[kCGWindowNumber as String] as? Int else {
    fail("The primary wallpaper window is unavailable. Exit fullscreen on the primary display and retry.")
  }

  let path = "target/glass-wallpaper-\(UUID()).png"
  defer { try? FileManager.default.removeItem(atPath: path) }
  try capture(["-o", "-l\(id)", path])
  guard let image = NSImage(contentsOfFile: path),
    let data = image.tiffRepresentation, let loaded = NSImage(data: data)
  else { fail("Could not read the captured wallpaper window.") }
  return loaded
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
guard CommandLine.arguments.count == 1 else { fail("No arguments allowed. Only the live wallpaper window can be used.") }
let views = ["liquidglass", "directive", "finch", "construct", "settings"]
let output = "target/gallery-" + UUID().uuidString
try FileManager.default.createDirectory(atPath: output, withIntermediateDirectories: true)
guard let screen = NSScreen.screens.first?.frame, screen.width >= 900, screen.height >= 700 else {
  fail("Primary display is unavailable or smaller than 900 × 700 points.")
}
let image = try wallpaperImage()
let x = Int((screen.width - 900) / 2)
let y = Int((screen.height - 700) / 2)
let rect = NSRect(x: x, y: Int(screen.height) - y - 700, width: 900, height: 700)
let bounds = NSRect(origin: .zero, size: rect.size)
let backdrop = NSWindow(contentRect: rect, styleMask: .borderless, backing: .buffered, defer: false)
let base = NSView(frame: bounds)
base.wantsLayer = true
base.layer?.contents = image
base.layer?.contentsGravity = .resizeAspectFill
backdrop.contentView = base
backdrop.level = .floating
backdrop.hasShadow = false

let win = NSWindow(contentRect: rect, styleMask: .borderless, backing: .buffered, defer: false)
win.isOpaque = false
win.backgroundColor = .clear
win.level = .floating
win.hasShadow = false
let config = WKWebViewConfiguration()
let fixture = try String(contentsOfFile: "tests/fixtures/demo-queue.js", encoding: .utf8)
let js = fixture + """

  window.__TAURI__ = {core:{invoke:async name => name === "imports" ? [] : ({
    mac:true, version:"demo",
    settings:{theme:window.demoTheme || "liquidglass",opacity:60,auto_select_all:true,folder:hardlineDemo.folder,peer_limit:64,notify:true,seed:false},
    items:hardlineDemo.items
  })}};
  """
config.userContentController.addUserScript(
  WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
let web = WKWebView(frame: bounds, configuration: config)
web.setValue(false, forKey: "drawsBackground")
let glass = NSGlassEffectView(frame: bounds)
glass.cornerRadius = 0
win.contentView = glass
glass.contentView = web
backdrop.orderFrontRegardless()
app.activate(ignoringOtherApps: true)
win.makeKeyAndOrderFront(nil)
let url = URL(fileURLWithPath: FileManager.default.currentDirectoryPath + "/ui/index.html")
web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
let check = """
  (() => {
    const text = document.body?.innerText.replaceAll("\u{a0}", " ") ?? "";
    return hardlineDemo.items.every(item => text.includes(item.name))
      && [hardlineDemo.folder, "68%", "34%", "8.6 MiB/s", "3.2 MiB/s"].every(value => text.includes(value))
      && document.querySelectorAll("article.done").length === hardlineDemo.items.filter(item => item.done).length
      && [...document.querySelectorAll("article img")].every(icon => icon.complete && icon.naturalWidth > 0);
  })()
  """
func captureView(_ index: Int, until deadline: Date) {
  let view = views[index]
  let theme = view == "settings" ? "liquidglass" : view
  let ready = """
    (() => {
      if (!document.body || !window.__TAURI__) return false;
      window.demoTheme = "\(theme)";
      if (document.body.dataset.theme !== window.demoTheme) return false;
      if ("\(view)" === "settings" && !document.querySelector("#panel").open) {
        document.querySelector("#settings").click();
        return false;
      }
      return document.fonts.status === "loaded"
        && ("\(view)" !== "settings" || document.querySelector("#auto-select-all")?.checked)
        && \(check);
    })()
    """
  web.evaluateJavaScript(ready) { result, error in
    if result as? Bool == true {
      guard win.isVisible, NSWindow.windowNumber(at: NSPoint(x: rect.midX, y: rect.midY), belowWindowWithWindowNumber: 0) == win.windowNumber else { fail("Preview lost focus. Discard this run.") }
      do {
        try capture(["-R\(x),\(y),900,700", "\(output)/hardline-current-\(view).png"])
      } catch { fail(error.localizedDescription) }
      if index + 1 == views.count {
        print(output)
        exit(0)
      }
      captureView(index + 1, until: Date().addingTimeInterval(8))
      return
    }
    guard Date() < deadline else { fail("Could not render \(view). \(error?.localizedDescription ?? "Check the fictional fixture and icons.")") }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { captureView(index, until: deadline) }
  }
}
captureView(0, until: Date().addingTimeInterval(8))
app.run()
