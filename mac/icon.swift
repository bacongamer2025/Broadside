// Renders the app icon PNGs into an .iconset folder.
import AppKit
let out = CommandLine.arguments[1]
try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
for (name, px) in [("icon_16x16",16),("icon_16x16@2x",32),("icon_32x32",32),("icon_32x32@2x",64),("icon_128x128",128),("icon_128x128@2x",256),("icon_256x256",256),("icon_256x256@2x",512),("icon_512x512",512),("icon_512x512@2x",1024)] {
    let s = CGFloat(px)
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let inset = s * 0.1, r = NSRect(x: inset, y: inset, width: s - inset * 2, height: s - inset * 2)
    let path = NSBezierPath(roundedRect: r, xRadius: s * 0.18, yRadius: s * 0.18)
    path.addClip()
    NSGradient(starting: NSColor(calibratedRed: 1, green: 0.72, blue: 0.42, alpha: 1), ending: NSColor(calibratedRed: 0.95, green: 0.36, blue: 0.22, alpha: 1))!.draw(in: r, angle: -90)
    func P(_ x: CGFloat, _ y: CGFloat) -> NSPoint { NSPoint(x: x * s, y: y * s) }
    NSColor(calibratedRed: 1, green: 0.93, blue: 0.74, alpha: 1).setFill()
    NSBezierPath(ovalIn: NSRect(x: 0.56 * s, y: 0.5 * s, width: 0.22 * s, height: 0.22 * s)).fill()
    // a gunboat: hull, cabin, deck gun
    NSColor(calibratedRed: 0.06, green: 0.15, blue: 0.22, alpha: 1).setFill()
    let hull = NSBezierPath(); hull.move(to: P(0.17, 0.5)); hull.line(to: P(0.85, 0.53)); hull.line(to: P(0.74, 0.28)); hull.line(to: P(0.22, 0.28)); hull.close(); hull.fill()
    let cab = NSBezierPath(); cab.move(to: P(0.27, 0.49)); cab.line(to: P(0.29, 0.66)); cab.line(to: P(0.45, 0.66)); cab.line(to: P(0.5, 0.49)); cab.close(); cab.fill()
    NSBezierPath(rect: NSRect(x: 0.35 * s, y: 0.64 * s, width: 0.018 * s, height: 0.13 * s)).fill()
    let gun = NSBezierPath(); gun.lineWidth = 0.036 * s; gun.lineCapStyle = .round; gun.move(to: P(0.6, 0.57)); gun.line(to: P(0.8, 0.64)); NSColor(calibratedRed: 0.06, green: 0.15, blue: 0.22, alpha: 1).setStroke(); gun.stroke()
    NSBezierPath(ovalIn: NSRect(x: 0.555 * s, y: 0.5 * s, width: 0.1 * s, height: 0.1 * s)).fill()
    // sea
    for (k, c) in [(0.36, NSColor(calibratedRed: 0.1, green: 0.5, blue: 0.62, alpha: 1)), (0.27, NSColor(calibratedRed: 0.05, green: 0.34, blue: 0.48, alpha: 1))] as [(CGFloat, NSColor)] {
        let w = NSBezierPath(); w.move(to: P(0, 0)); w.line(to: P(0, k)); var x: CGFloat = 0; var up = k == 0.36
        while x < 1 { w.curve(to: P(x + 0.2, k), controlPoint1: P(x + 0.07, k + (up ? 0.045 : -0.045)), controlPoint2: P(x + 0.13, k + (up ? 0.045 : -0.045))); x += 0.2; up.toggle() }
        w.line(to: P(1, 0)); w.close(); c.setFill(); w.fill()
    }
    NSGraphicsContext.restoreGraphicsState()
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(out)/\(name).png"))
}
