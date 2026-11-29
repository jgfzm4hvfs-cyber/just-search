import AppKit

// Draws the home screen icon: a magnifying glass with a play triangle.
// Usage: swift tools/icon.swift   (writes icon-180.png and icon-512.png)
func draw(_ size: Int, to path: String) {
    let s = CGFloat(size)
    let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    context.setFillColor(CGColor(red: 0.063, green: 0.067, blue: 0.078, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: s, height: s))

    let centre = CGPoint(x: s * 0.44, y: s * 0.57)
    let radius = s * 0.24
    context.setStrokeColor(CGColor(red: 0.95, green: 0.95, blue: 0.96, alpha: 1))
    context.setLineCap(.round)
    context.setLineWidth(s * 0.07)
    context.strokeEllipse(in: CGRect(x: centre.x - radius, y: centre.y - radius, width: radius * 2, height: radius * 2))
    context.setLineWidth(s * 0.095)
    context.move(to: CGPoint(x: centre.x + radius * 0.76, y: centre.y - radius * 0.76))
    context.addLine(to: CGPoint(x: s * 0.77, y: s * 0.24))
    context.strokePath()

    context.setFillColor(CGColor(red: 0.48, green: 0.65, blue: 1.0, alpha: 1))
    context.move(to: CGPoint(x: centre.x - radius * 0.28, y: centre.y + radius * 0.46))
    context.addLine(to: CGPoint(x: centre.x + radius * 0.50, y: centre.y))
    context.addLine(to: CGPoint(x: centre.x - radius * 0.28, y: centre.y - radius * 0.46))
    context.closePath()
    context.fillPath()

    let png = NSBitmapImageRep(cgImage: context.makeImage()!).representation(using: .png, properties: [:])!
    try! png.write(to: URL(fileURLWithPath: path))
}

draw(180, to: "icon-180.png")
draw(512, to: "icon-512.png")
