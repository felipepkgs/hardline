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
guard screen.width >= 900, screen.height >= 700 else {
  print("Primary display is smaller than 900 × 700 points.")
  exit(1)
}
let output = "target/glass-preview.png"
let x = Int((screen.width - 900) / 2)
let y = Int((screen.height - 700) / 2)
let rect = NSRect(x: x, y: Int(screen.height) - y - 700, width: 900, height: 700)
let win = NSWindow(contentRect: rect, styleMask: .borderless, backing: .buffered, defer: false)
win.isOpaque = false
win.backgroundColor = .clear
win.level = .floating
win.hasShadow = false
let config = WKWebViewConfiguration()
let js = """
  window.__TAURI__={core:{invoke:async()=>({mac:true,version:'0.1.4',settings:{theme:'liquidglass',opacity:60,folder:'/Users/example/Downloads/Torrents',peer_limit:64,notify:true,seed:false},items:[
  {id:'1',name:'Northern Skies · 4K restoration',kind:'Video',bytes:2920577762,total:4294967296,down:8.6,up:0.34,status:'Downloading'},
  {id:'2',name:'Coastal Survey · Pacific atlas',kind:'Archive',bytes:859832320,total:859832320,done:true,seed:true,up:2.4,status:'✓ Complete'},
  {id:'3',name:'Birdsong · Estuary field recordings',kind:'Folder',bytes:178257920,total:524288000,down:3.2,up:0.12,status:'Downloading'},
  {id:'4',name:'Alpine trails · Offline maps',kind:'Archive',bytes:398458880,total:524288000,paused:true,status:'Paused'},
  {id:'5',name:'City lights · Short film',kind:'Video',bytes:671088640,total:671088640,done:true,seed:false,status:'✓ Complete'}
  ]})}}
  """
config.userContentController.addUserScript(
  WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
let web = WKWebView(frame: NSRect(origin: .zero, size: rect.size), configuration: config)
web.setValue(false, forKey: "drawsBackground")
let glass = NSGlassEffectView(frame: NSRect(origin: .zero, size: rect.size))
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
      ["Northern Skies · 4K restoration", "68%", "Coastal Survey · Pacific atlas", "Birdsong · Estuary field recordings", "34%", "Alpine trails · Offline maps", "City lights · Short film"].allSatisfy(text.contains)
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
