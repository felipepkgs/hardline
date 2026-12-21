import AppKit
import WebKit

func capture(_ arguments: [String]) throws {
  let task = Process()
  task.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
  task.arguments = ["-x"] + arguments
  try task.run()
  task.waitUntilExit()
  guard task.terminationStatus == 0 else { exit(1) }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let screen = NSScreen.screens[0].frame
let windows = CGWindowListCopyWindowInfo(.optionOnScreenOnly, 0) as? [[String: Any]] ?? []
// Capture only the primary display's wallpaper, even when Finder icons are visible.
guard screen.width >= 900, screen.height >= 700,
  let wallpaper = windows.first(where: { window in
    guard let pid = window[kCGWindowOwnerPID as String] as? Int32,
      let bounds = window[kCGWindowBounds as String] as? NSDictionary
    else { return false }
    return NSRunningApplication(processIdentifier: pid)?.bundleIdentifier
      == "com.apple.wallpaper.agent"
      && CGRect(dictionaryRepresentation: bounds) == screen
  }), let id = wallpaper[kCGWindowNumber as String] as? Int
else {
  print("No primary wallpaper window or screen smaller than 900 × 700.")
  exit(1)
}
let output = "target/glass-preview.png"
let background = "target/glass-wallpaper.png"
try capture(["-o", "-l\(id)", background])
guard let image = NSImage(contentsOfFile: background) else { exit(1) }
let x = Int((screen.width - 900) / 2)
let y = Int((screen.height - 700) / 2)
let rect = NSRect(x: x, y: Int(screen.height) - y - 700, width: 900, height: 700)
let bg = NSWindow(contentRect: rect, styleMask: .borderless, backing: .buffered, defer: false)
let base = NSView(frame: NSRect(origin: .zero, size: rect.size))
base.wantsLayer = true
base.layer?.contents = image
base.layer?.contentsGravity = .resizeAspectFill
bg.contentView = base
bg.level = .floating
bg.orderFrontRegardless()
let win = NSWindow(contentRect: rect, styleMask: .borderless, backing: .buffered, defer: false)
win.isOpaque = false
win.backgroundColor = .clear
win.level = .floating
let config = WKWebViewConfiguration()
let js = """
  window.__TAURI__={core:{invoke:async()=>({mac:true,version:'0.1.4',settings:{theme:'liquidglass',opacity:60,folder:'/Users/example/Downloads/Media Archives/Open Collections',peer_limit:64,notify:true,seed:false},items:[
  {id:'a',name:'Sintel · 4K master',kind:'Video',total:100000000,bytes:68000000,down:1.42,up:0.04,status:'Downloading',done:false,paused:false,seed:false},
  {id:'b',name:'0 A.D. · release bundle',kind:'Game',total:20000000,bytes:20000000,down:0,up:2.4,status:'✓ Complete',done:true,paused:false,seed:false},
  {id:'c',name:'Atlas of the Pacific · Bathymetry and coastal elevation maps, 2026 edition',kind:'Archive',total:0,bytes:0,down:2,up:0,status:'Downloading',done:false,paused:false,seed:false},
  {id:'d',name:'Field recordings · North Atlantic',kind:'Folder',total:0,bytes:0,down:0,up:0,status:'Transfer failed',error:{summary:'Folder or file missing. Reconnect the drive or restore the file, then retry.',details:"Download folder is unavailable at '/Volumes/Archive'."},done:false,paused:false,seed:false}
  ]})}}
  """
config.userContentController.addUserScript(
  WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
let web = WKWebView(frame: base.bounds, configuration: config)
web.setValue(false, forKey: "drawsBackground")
let glass = NSGlassEffectView(frame: base.bounds)
glass.cornerRadius = 0
win.contentView = glass
glass.contentView = web
win.orderFrontRegardless()
app.activate(ignoringOtherApps: true)
win.makeKeyAndOrderFront(nil)
let url = URL(fileURLWithPath: FileManager.default.currentDirectoryPath + "/ui/index.html")
web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
  web.evaluateJavaScript("document.body.innerText") { result, _ in
    guard let text = (result as? String)?.replacingOccurrences(of: "\u{a0}", with: " "),
      ["Sintel · 4K master", "68%", "0 A.D. · release bundle", "Atlas of the Pacific", "Field recordings · North Atlantic"].allSatisfy(text.contains)
    else {
      print("Fictional queue did not render. Check ui/ and the snapshot fixture.")
      exit(1)
    }
    do {
      try capture(["-R\(x),\(y),900,700", output])
      print(output)
      exit(0)
    } catch {
      print(error)
      exit(1)
    }
  }
}
app.run()
