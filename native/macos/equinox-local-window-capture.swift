import AppKit
import CoreGraphics
import CoreImage
import CoreMedia
import CoreVideo
import CryptoKit
import ScreenCaptureKit
import ImageIO
import UniformTypeIdentifiers

// Internal bundled helper. It has no UI, audio, arbitrary screen selection,
// or permission-request path. Only the admitted exact window is captured.
private struct CaptureError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}
private func fail(_ message: String) -> CaptureError { CaptureError(message: message) }
private struct Frame: Encodable {
    let file: String
    let timestampMs: Int
    let changePercent: Double
    let width: Int
    let height: Int
}
private struct Metadata: Encodable {
    let engine = "screen-capture-kit-window-stream"
    let pid: Int32
    let windowId: UInt32
    let durationMs: Int
    let requestedFps: Int
    let deliveredFrames: Int
    let completeFrames: Int
    let completeFps: Double
    let framesDiffFiltered: Int
    let framesOmittedAtCap: Int
    let frames: [Frame]
    let contactSheet: String
    let warnings: [String]
}
private struct StillMetadata: Encodable {
    let engine = "screen-capture-kit-window-still"
    let pid: Int32
    let windowId: UInt32
    let requestedTitle: String?
    let file = "window.png"
    let width: Int
    let height: Int
    let bytes: Int
    let sha256: String
    let durationMs: Int
}
private struct EncodedPNG {
    let bytes: Int
    let sha256: String?
}
@discardableResult
private func png(_ image: CGImage, to file: URL, fingerprint: Bool = false) throws -> EncodedPNG {
    let buffer = NSMutableData()
    guard let writer = CGImageDestinationCreateWithData(buffer, UTType.png.identifier as CFString, 1, nil) else {
        throw fail("PNG encoder unavailable.")
    }
    CGImageDestinationAddImage(writer, image, nil)
    guard CGImageDestinationFinalize(writer), buffer.length <= 8 * 1024 * 1024 else {
        throw fail("PNG encoding exceeded the frame budget.")
    }
    let data = buffer as Data
    let digest = fingerprint ? SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() : nil
    try data.write(to: file, options: .withoutOverwriting)
    return EncodedPNG(bytes: buffer.length, sha256: digest)
}
private func canvas(_ width: Int, _ height: Int) -> CGContext? {
    CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
              space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
}
private final class Sampler: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    let queue = DispatchQueue(label: "dev.equinox.local.capture")
    private let ci = CIContext(options: [.cacheIntermediates: false])
    private let directory: URL
    private let cap: Int
    private let threshold: Double
    private let start = DispatchTime.now().uptimeNanoseconds
    private var previous: [UInt8]?
    private var frames: [Frame] = []
    private var delivered = 0
    private var complete = 0
    private var filtered = 0
    private var omitted = 0
    private var failure: String?
    private var streamStopped = false
    init(directory: URL, cap: Int, threshold: Double) {
        self.directory = directory; self.cap = cap; self.threshold = threshold
    }
    private func thumb(_ image: CGImage) -> [UInt8]? {
        guard let context = canvas(64, 64) else { return nil }
        context.interpolationQuality = .low
        context.draw(image, in: CGRect(x: 0, y: 0, width: 64, height: 64))
        guard let data = context.data else { return nil }
        return Array(UnsafeBufferPointer(start: data.assumingMemoryBound(to: UInt8.self), count: 64 * 64 * 4))
    }
    func stream(_ stream: SCStream, didOutputSampleBuffer buffer: CMSampleBuffer, of type: SCStreamOutputType) {
        autoreleasepool {
            guard type == .screen, CMSampleBufferIsValid(buffer), failure == nil else { return }
            delivered += 1
            guard let attachments = CMSampleBufferGetSampleAttachmentsArray(buffer, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
                  let status = attachments.first?[.status] as? Int, status == SCFrameStatus.complete.rawValue,
                  let pixels = CMSampleBufferGetImageBuffer(buffer) else { return }
            complete += 1
            let time = Int((DispatchTime.now().uptimeNanoseconds - start) / 1_000_000)
            let source = CIImage(cvPixelBuffer: pixels)
            guard let image = ci.createCGImage(source, from: source.extent),
                  image.width > 0, image.height > 0, image.width <= 1440, image.height <= 1440,
                  let current = thumb(image) else { failure = "Invalid captured frame geometry."; return }
            var difference = 100.0
            if let old = previous {
                var changed = 0
                for index in stride(from: 0, to: current.count, by: 4) {
                    if abs(Int(old[index]) - Int(current[index])) + abs(Int(old[index+1]) - Int(current[index+1])) +
                        abs(Int(old[index+2]) - Int(current[index+2])) > 30 { changed += 1 }
                }
                difference = 100 * Double(changed) / 4096
            }
            if previous != nil && threshold > 0 && difference < threshold { filtered += 1; return }
            if frames.count >= cap { omitted += 1; return }
            let file = String(format: "keep-%04d.png", frames.count + 1)
            do {
                try png(image, to: directory.appendingPathComponent(file))
                frames.append(Frame(file: file, timestampMs: time, changePercent: difference,
                                    width: image.width, height: image.height))
                previous = current
            } catch { failure = "Could not retain the captured PNG frame." }
        }
    }
    func stream(_ stream: SCStream, didStopWithError error: Error) {
        queue.async {
            self.streamStopped = true
            self.failure = "The exact-window stream stopped before completion."
        }
    }
    func hasStopped() -> Bool { queue.sync { streamStopped } }
    func finish(pid: Int32, windowId: UInt32, fps: Int, durationMs: Int) throws -> Metadata {
        try queue.sync {
            if let failure { throw fail(failure) }
            guard !frames.isEmpty else { throw fail("No complete window frame was delivered.") }
            let columns = min(4, frames.count), rows = (frames.count + columns - 1) / columns
            guard let sheet = canvas(columns * 240, rows * 170) else { throw fail("Contact sheet unavailable.") }
            sheet.setFillColor(CGColor(gray: 1, alpha: 1))
            sheet.fill(CGRect(x: 0, y: 0, width: columns * 240, height: rows * 170))
            for (index, frame) in frames.enumerated() {
                let url = directory.appendingPathComponent(frame.file)
                guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
                      let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { throw fail("Retained frame unavailable.") }
                let scale = min(230.0 / Double(image.width), 145.0 / Double(image.height))
                let w = Double(image.width) * scale, h = Double(image.height) * scale
                let x = Double(index % columns * 240) + (240 - w) / 2
                let y = Double((rows - 1 - index / columns) * 170) + (170 - h) / 2
                sheet.draw(image, in: CGRect(x: x, y: y, width: w, height: h))
            }
            guard let contact = sheet.makeImage() else { throw fail("Contact sheet unavailable.") }
            try png(contact, to: directory.appendingPathComponent("contact.png"))
            var warnings = ["ScreenCaptureKit delivers complete frames on visual updates; unchanged intervals may produce idle or no complete frames. Actual delivery is reported, not guaranteed FPS."]
            if omitted > 0 { warnings.append("Retained-frame cap reached; later changed frames omitted.") }
            if frames.count == 1 { warnings.append("Only one frame retained; short changes can still be missed.") }
            return Metadata(pid: pid, windowId: windowId, durationMs: durationMs, requestedFps: fps,
                            deliveredFrames: delivered, completeFrames: complete, completeFps: Double(complete) * 1000 / Double(max(1,durationMs)),
                            framesDiffFiltered: filtered, framesOmittedAtCap: omitted, frames: frames, contactSheet: "contact.png", warnings: warnings)
        }
    }
}
private func validatedDirectory(_ value: String) throws -> URL {
    guard value.hasPrefix("/") else { throw fail("Invalid output directory.") }
    let directory = URL(fileURLWithPath: value, isDirectory: true).standardizedFileURL
    let values = try directory.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey])
    guard values.isDirectory == true, values.isSymbolicLink != true,
          directory.resolvingSymlinksInPath().path == directory.path,
          try FileManager.default.contentsOfDirectory(atPath: directory.path).isEmpty
    else { throw fail("Output must be an empty canonical private directory.") }
    return directory
}

// Capture and retain just the first complete frame from the exact-window
// stream. No duration wait, contact sheet, AX traversal or screen fallback.
// SCScreenshotManager's CLI initialization is not reliable on every host;
// use the same ScreenCaptureKit stream API as the existing capture engine.
private final class StillSampler: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    let queue = DispatchQueue(label: "dev.equinox.local.still")
    private let ci = CIContext(options: [.cacheIntermediates: false])
    private var image: CGImage?
    private var failed = false
    func stream(_ stream: SCStream, didOutputSampleBuffer buffer: CMSampleBuffer, of type: SCStreamOutputType) {
        autoreleasepool {
            guard type == .screen, image == nil, !failed, CMSampleBufferIsValid(buffer),
                  let attachments = CMSampleBufferGetSampleAttachmentsArray(buffer, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
                  let status = attachments.first?[.status] as? Int, status == SCFrameStatus.complete.rawValue,
                  let pixels = CMSampleBufferGetImageBuffer(buffer)
            else { return }
            guard (1...1440).contains(CVPixelBufferGetWidth(pixels)),
                  (1...1440).contains(CVPixelBufferGetHeight(pixels))
            else { failed = true; return }
            let source = CIImage(cvPixelBuffer: pixels)
            image = ci.createCGImage(source, from: source.extent)
            if image == nil { failed = true }
        }
    }
    func stream(_ stream: SCStream, didStopWithError error: Error) {
        queue.async { self.failed = true }
    }
    func finished() -> Bool { queue.sync { image != nil || failed } }
    func firstImage() throws -> CGImage {
        try queue.sync {
            guard !failed, let image else { throw fail("No complete exact-window frame was delivered.") }
            return image
        }
    }
}
private func captureStill(_ args: [String]) async throws {
    guard args.count == 6, let pid = Int32(args[2]), pid > 0,
          let resolution = Int(args[4]), (320...1440).contains(resolution)
    else { throw fail("Invalid exact-window still parameters.") }
    let requestedTitle = args[1] == "--still-title" ? args[3] : nil
    let requestedID = requestedTitle == nil ? UInt32(args[3]) : nil
    if let title = requestedTitle {
        guard !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              title.utf16.count <= 300, title.rangeOfCharacter(from: .controlCharacters) == nil
        else { throw fail("Invalid exact-window title.") }
    } else {
        guard let requestedID, requestedID > 0 else { throw fail("Invalid exact-window ID.") }
    }
    let directory = try validatedDirectory(args[5])
    guard CGPreflightScreenCaptureAccess() else {
        throw fail("Existing Equinox Local Screen Recording permission is unavailable; no new permission was requested.")
    }
    let start = DispatchTime.now().uptimeNanoseconds
    guard let launch = NSRunningApplication(processIdentifier: pid)?.launchDate else { throw fail("Target process unavailable.") }
    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
    let matches = content.windows.filter { candidate in
        candidate.owningApplication?.processID == pid && candidate.isOnScreen &&
        (requestedTitle.map { title in candidate.title == title } ?? (candidate.windowID == requestedID))
    }
    guard matches.count == 1, let window = matches.first, window.windowID > 0,
          window.frame.width.isFinite, window.frame.height.isFinite,
          window.frame.width > 0, window.frame.height > 0
    else { throw fail("Unique exact visible window unavailable.") }
    let id = window.windowID
    let scale = min(Double(resolution) / Double(max(window.frame.width,window.frame.height)), 2)
    let config = SCStreamConfiguration()
    config.width = max(2, Int(Double(window.frame.width)*scale) / 2 * 2)
    config.height = max(2, Int(Double(window.frame.height)*scale) / 2 * 2)
    config.showsCursor = false
    config.capturesAudio = false
    config.minimumFrameInterval = CMTime(value: 1, timescale: 15)
    config.queueDepth = 3
    config.pixelFormat = kCVPixelFormatType_32BGRA
    if #available(macOS 14.0, *) { config.ignoreShadowsSingleWindow = true }
    let sampler = StillSampler()
    let stream = SCStream(filter: SCContentFilter(desktopIndependentWindow: window), configuration: config, delegate: sampler)
    try stream.addStreamOutput(sampler, type: .screen, sampleHandlerQueue: sampler.queue)
    try await stream.startCapture()
    do {
        let deadline = DispatchTime.now().uptimeNanoseconds + 3_000_000_000
        while !sampler.finished() {
            let now = DispatchTime.now().uptimeNanoseconds
            if now >= deadline { throw fail("No complete exact-window frame within three seconds.") }
            try await Task.sleep(nanoseconds: min(deadline - now, 20_000_000))
        }
        try await stream.stopCapture()
    } catch {
        try? await stream.stopCapture()
        throw error
    }
    let image = try sampler.firstImage()
    guard image.width > 0, image.height > 0,
          image.width <= resolution, image.height <= resolution
    else { throw fail("Invalid captured still geometry.") }
    guard NSRunningApplication(processIdentifier: pid)?.launchDate == launch else { throw fail("Capture process identity changed.") }
    let final = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
    guard let confirmed = final.windows.first(where: { $0.windowID == id && $0.owningApplication?.processID == pid }),
          confirmed.isOnScreen, confirmed.frame.size == window.frame.size,
          requestedTitle.map({ confirmed.title == $0 }) ?? true,
          NSRunningApplication(processIdentifier: pid)?.launchDate == launch
    else { throw fail("Capture window identity or size changed.") }
    // No pixels are retained before the final identity observation.
    let encoded = try png(image, to: directory.appendingPathComponent("window.png"), fingerprint: true)
    guard let digest = encoded.sha256 else { throw fail("Capture fingerprint unavailable.") }
    let metadata = StillMetadata(pid: pid, windowId: id, requestedTitle: requestedTitle, width: image.width,
                                 height: image.height, bytes: encoded.bytes, sha256: digest,
                                 durationMs: Int((DispatchTime.now().uptimeNanoseconds - start) / 1_000_000))
    print(String(decoding: try JSONEncoder().encode(metadata), as: UTF8.self))
}

@main
private struct WindowCapture {
    static func main() async {
        do {
            let args = CommandLine.arguments
            if args.count > 1 && (args[1] == "--still" || args[1] == "--still-title") {
                try await captureStill(args)
                return
            }
            guard args.count == 9, let pid = Int32(args[1]), pid > 0,
                  let id = UInt32(args[2]), id > 0,
                  let seconds = Int(args[3]), (1...10).contains(seconds),
                  let fps = Int(args[4]), (1...15).contains(fps),
                  let resolution = Int(args[5]), (320...1440).contains(resolution),
                  let count = Int(args[6]), (2...12).contains(count),
                  let threshold = Double(args[7]), threshold.isFinite, (0...100).contains(threshold)
            else { throw fail("Invalid exact-window capture parameters.") }
            let directory = try validatedDirectory(args[8])
            guard CGPreflightScreenCaptureAccess() else { throw fail("Existing Equinox Local Screen Recording permission is unavailable; no new permission was requested.") }
            guard let launch = NSRunningApplication(processIdentifier: pid)?.launchDate else { throw fail("Target process unavailable.") }
            let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: false)
            guard let window = content.windows.first(where: { $0.windowID == id && $0.owningApplication?.processID == pid }),
                  window.isOnScreen, window.frame.width > 0, window.frame.height > 0 else { throw fail("Exact visible window unavailable.") }
            let scale = min(Double(resolution) / Double(max(window.frame.width,window.frame.height)), 2)
            let config = SCStreamConfiguration()
            config.width = max(2, Int(Double(window.frame.width)*scale) / 2 * 2)
            config.height = max(2, Int(Double(window.frame.height)*scale) / 2 * 2)
            config.minimumFrameInterval = CMTime(value: 1, timescale: Int32(fps))
            config.queueDepth = 3
            config.pixelFormat = kCVPixelFormatType_32BGRA
            config.showsCursor = false
            config.capturesAudio = false
            let sampler = Sampler(directory: directory, cap: count, threshold: threshold)
            let stream = SCStream(filter: SCContentFilter(desktopIndependentWindow: window), configuration: config, delegate: sampler)
            try stream.addStreamOutput(sampler, type: .screen, sampleHandlerQueue: sampler.queue)
            let start = DispatchTime.now().uptimeNanoseconds
            try await stream.startCapture()
            let deadline = DispatchTime.now().uptimeNanoseconds + UInt64(seconds) * 1_000_000_000
            while !sampler.hasStopped() {
                let now = DispatchTime.now().uptimeNanoseconds
                if now >= deadline { break }
                try await Task.sleep(nanoseconds: min(deadline - now, 100_000_000))
            }
            guard !sampler.hasStopped() else { throw fail("The exact-window stream stopped before completion.") }
            try await stream.stopCapture()
            let elapsed = Int((DispatchTime.now().uptimeNanoseconds - start) / 1_000_000)
            guard NSRunningApplication(processIdentifier: pid)?.launchDate == launch else { throw fail("Capture process identity changed.") }
            let final = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: false)
            guard final.windows.contains(where: { $0.windowID == id && $0.owningApplication?.processID == pid }) else { throw fail("Capture window identity changed.") }
            let metadata = try sampler.finish(pid: pid, windowId: id, fps: fps, durationMs: elapsed)
            let data = try JSONEncoder().encode(metadata)
            try data.write(to: directory.appendingPathComponent("metadata.json"), options: .withoutOverwriting)
            print(String(decoding: data, as: UTF8.self))
        } catch {
            FileHandle.standardError.write(Data(("Window capture unavailable: " + error.localizedDescription + "\n").utf8))
            exit(1)
        }
    }
}
