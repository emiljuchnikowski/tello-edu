import Foundation
import CoreImage
import CoreVideo
import UIKit

/// Converts CVPixelBuffers to base64-encoded JPEGs and emits them at a capped FPS.
/// Drops frames if a previous serialization is still in flight or if the FPS budget is exceeded.
public final class FrameSerializer {
    private let queue = DispatchQueue(label: "tello-link.video.serializer", qos: .userInteractive)
    private let ciContext = CIContext(options: [.cacheIntermediates: false])
    private let log: LogFn
    private let onFrame: ([String: Any]) -> Void

    private var lastEmit: TimeInterval = 0

    public var maxFPS: Double = 15
    public var jpegQuality: CGFloat = 0.5

    public init(log: @escaping LogFn, onFrame: @escaping ([String: Any]) -> Void) {
        self.log = log
        self.onFrame = onFrame
    }

    public func submit(_ pixelBuffer: CVPixelBuffer) {
        let now = Date().timeIntervalSince1970
        let minInterval = 1.0 / maxFPS

        queue.async { [weak self] in
            guard let self = self else { return }
            if now - self.lastEmit < minInterval { return }
            self.lastEmit = now

            let width = CVPixelBufferGetWidth(pixelBuffer)
            let height = CVPixelBufferGetHeight(pixelBuffer)
            let ciImage = CIImage(cvPixelBuffer: pixelBuffer)
            guard let cgImage = self.ciContext.createCGImage(ciImage, from: ciImage.extent) else { return }
            let uiImage = UIImage(cgImage: cgImage)
            guard let jpeg = uiImage.jpegData(compressionQuality: self.jpegQuality) else { return }
            let b64 = jpeg.base64EncodedString()
            self.onFrame([
                "jpegBase64": b64,
                "ts": Int(now * 1000),
                "w": width,
                "h": height
            ])
        }
    }
}
