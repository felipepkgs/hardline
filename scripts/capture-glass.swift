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
  if let path = CommandLine.arguments.dropFirst().first {
    guard let image = NSImage(contentsOfFile: path) else { fail("Cannot read wallpaper image at \(path).") }
    return image
  }

  let display = CGDisplayBounds(CGMainDisplayID())
  let windows = CGWindowListCopyWindowInfo(.optionOnScreenOnly, 0) as? [[String: Any]] ?? []
  guard let window = windows.first(where: { window in
    guard let pid = window[kCGWindowOwnerPID as String] as? Int32,
      let bounds = window[kCGWindowBounds as String] as? NSDictionary
    else { return false }
    return NSRunningApplication(processIdentifier: pid)?.bundleIdentifier == "com.apple.wallpaper.agent"
      && CGRect(dictionaryRepresentation: bounds) == display
  }), let id = window[kCGWindowNumber as String] as? Int else {
    fail("The primary wallpaper window is unavailable. Exit fullscreen and retry, or pass the path to an approved wallpaper image.")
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
let output = "target/glass-preview.png"
if FileManager.default.fileExists(atPath: output) {
  try FileManager.default.removeItem(atPath: output)
}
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
backdrop.orderFrontRegardless()
let win = NSWindow(contentRect: rect, styleMask: .borderless, backing: .buffered, defer: false)
win.isOpaque = false
win.backgroundColor = .clear
win.level = .floating
win.hasShadow = false
let config = WKWebViewConfiguration()
let fixture = try String(contentsOfFile: "tests/fixtures/demo-queue.js", encoding: .utf8)
let js = fixture + """

  window.__TAURI__ = {core:{invoke:async()=>({
    mac:true, version:"0.1.7",
    settings:{theme:"liquidglass",opacity:60,folder:hardlineDemo.folder,peer_limit:64,notify:true,seed:false},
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
win.orderFrontRegardless()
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
func captureWhenReady(until deadline: Date) {
  web.evaluateJavaScript(check) { result, _ in
    if result as? Bool == true {
      do {
        try capture(["-R\(x),\(y),900,700", output])
        print(output)
        exit(0)
      } catch {
        fail(error.localizedDescription)
      }
    }
    guard Date() < deadline else { fail("Fictional queue or icons did not render. Check ui/ and tests/fixtures/demo-queue.js.") }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { captureWhenReady(until: deadline) }
  }
}
DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
  captureWhenReady(until: Date().addingTimeInterval(5))
}
app.run()
