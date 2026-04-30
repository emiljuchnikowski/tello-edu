import Foundation
import VideoToolbox
import CoreMedia

/// Annex-B H.264 byte-stream parser + VideoToolbox decoder.
/// Feed it Data from UDP packets via `feed(_:)`; emits CVPixelBuffer through `onFrame` (called on internal queue).
public final class H264Decoder {
    private let queue = DispatchQueue(label: "tello-link.video.decoder", qos: .userInteractive)
    private let log: LogFn
    private let onFrame: (CVPixelBuffer) -> Void

    private var buffer = Data()
    private var sps: Data?
    private var pps: Data?
    private var formatDesc: CMVideoFormatDescription?
    private var session: VTDecompressionSession?

    public init(log: @escaping LogFn, onFrame: @escaping (CVPixelBuffer) -> Void) {
        self.log = log
        self.onFrame = onFrame
    }

    public func feed(_ data: Data) {
        queue.async { [weak self] in
            guard let self = self else { return }
            self.buffer.append(data)
            self.drain()
        }
    }

    public func reset() {
        queue.sync {
            self.buffer.removeAll(keepingCapacity: true)
            self.sps = nil
            self.pps = nil
            self.formatDesc = nil
            if let session = self.session {
                VTDecompressionSessionWaitForAsynchronousFrames(session)
                VTDecompressionSessionInvalidate(session)
                self.session = nil
            }
        }
    }

    deinit {
        if let session = session {
            VTDecompressionSessionWaitForAsynchronousFrames(session)
            VTDecompressionSessionInvalidate(session)
        }
    }

    /// Scan buffer for Annex-B start codes and extract NALUs.
    /// Start code is `00 00 00 01` (4 bytes) or `00 00 01` (3 bytes).
    private func drain() {
        var nalus: [Data] = []
        var ranges: [Range<Int>] = []  // ranges within buffer that contain NALU payloads

        let bytes = [UInt8](buffer)
        var i = 0
        var lastNALUStart = -1

        while i < bytes.count - 3 {
            let isStart4 = bytes[i] == 0 && bytes[i + 1] == 0 && bytes[i + 2] == 0 && bytes[i + 3] == 1
            let isStart3 = bytes[i] == 0 && bytes[i + 1] == 0 && bytes[i + 2] == 1
            if isStart4 || isStart3 {
                let prefixLen = isStart4 ? 4 : 3
                if lastNALUStart >= 0 {
                    ranges.append(lastNALUStart..<i)
                }
                lastNALUStart = i + prefixLen
                i += prefixLen
            } else {
                i += 1
            }
        }

        // Process all completed NALUs (don't touch the trailing in-progress one yet).
        for range in ranges {
            let nalu = buffer.subdata(in: range)
            nalus.append(nalu)
        }

        // Trim buffer: keep from lastNALUStart - up-to-3-byte-prefix-margin, since the next start
        // code might span the boundary. Simplest: keep from the byte just before lastNALUStart's prefix.
        if lastNALUStart >= 0 {
            // Find start of the last NALU's prefix:
            let prefixGuess = max(0, lastNALUStart - 4)
            if prefixGuess > 0 {
                buffer.removeSubrange(0..<prefixGuess)
            }
        }

        for nalu in nalus where !nalu.isEmpty {
            handle(nalu: nalu)
        }
    }

    private func handle(nalu: Data) {
        let type = nalu[0] & 0x1F
        switch type {
        case 7:
            if sps == nil { log("info", "H.264 SPS captured (\(nalu.count)B)") }
            sps = nalu
            tryBuildFormatDescription()
        case 8:
            if pps == nil { log("info", "H.264 PPS captured (\(nalu.count)B)") }
            pps = nalu
            tryBuildFormatDescription()
        case 5, 1:
            decode(nalu: nalu, isKeyframe: type == 5)
        default:
            // SEI (6), AUD (9), etc. — ignore.
            break
        }
    }

    private func tryBuildFormatDescription() {
        guard let sps = sps, let pps = pps else { return }
        let spsBytes = [UInt8](sps)
        let ppsBytes = [UInt8](pps)

        var fmt: CMVideoFormatDescription?
        let status = spsBytes.withUnsafeBufferPointer { spsPtr -> OSStatus in
            ppsBytes.withUnsafeBufferPointer { ppsPtr -> OSStatus in
                let pointers: [UnsafePointer<UInt8>] = [spsPtr.baseAddress!, ppsPtr.baseAddress!]
                let sizes: [Int] = [spsBytes.count, ppsBytes.count]
                return pointers.withUnsafeBufferPointer { pp in
                    sizes.withUnsafeBufferPointer { ss in
                        CMVideoFormatDescriptionCreateFromH264ParameterSets(
                            allocator: kCFAllocatorDefault,
                            parameterSetCount: 2,
                            parameterSetPointers: pp.baseAddress!,
                            parameterSetSizes: ss.baseAddress!,
                            nalUnitHeaderLength: 4,
                            formatDescriptionOut: &fmt
                        )
                    }
                }
            }
        }

        if status != noErr {
            log("error", "CMVideoFormatDescription creation failed: \(status)")
            return
        }

        if let oldSession = self.session {
            VTDecompressionSessionInvalidate(oldSession)
        }
        formatDesc = fmt

        guard let fmt = fmt else { return }
        let attrs: [CFString: Any] = [
            kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_32BGRA,
            kCVPixelBufferIOSurfacePropertiesKey: [:]
        ]
        var session: VTDecompressionSession?
        var callback = VTDecompressionOutputCallbackRecord(
            decompressionOutputCallback: H264Decoder.decoderCallback,
            decompressionOutputRefCon: Unmanaged.passUnretained(self).toOpaque()
        )
        let createStatus = VTDecompressionSessionCreate(
            allocator: kCFAllocatorDefault,
            formatDescription: fmt,
            decoderSpecification: nil,
            imageBufferAttributes: attrs as CFDictionary,
            outputCallback: &callback,
            decompressionSessionOut: &session
        )
        if createStatus != noErr {
            log("error", "VTDecompressionSessionCreate failed: \(createStatus)")
            return
        }
        self.session = session
        log("info", "H.264 decoder initialized (SPS \(spsBytes.count)B + PPS \(ppsBytes.count)B)")
    }

    private func decode(nalu: Data, isKeyframe: Bool) {
        guard let session = session, let fmt = formatDesc else { return }

        let totalLen = 4 + nalu.count

        // Allocate a CMBlockBuffer that owns its bytes, then fill it.
        var blockBuffer: CMBlockBuffer?
        let bbStatus = CMBlockBufferCreateWithMemoryBlock(
            allocator: kCFAllocatorDefault,
            memoryBlock: nil,
            blockLength: totalLen,
            blockAllocator: kCFAllocatorDefault,
            customBlockSource: nil,
            offsetToData: 0,
            dataLength: totalLen,
            flags: 0,
            blockBufferOut: &blockBuffer
        )
        guard bbStatus == noErr, let bb = blockBuffer else {
            log("error", "CMBlockBufferCreateWithMemoryBlock failed: \(bbStatus)")
            return
        }

        // Write 4-byte big-endian length prefix.
        var lenBE = UInt32(nalu.count).bigEndian
        let writeLen = withUnsafeBytes(of: &lenBE) { ptr -> OSStatus in
            CMBlockBufferReplaceDataBytes(
                with: ptr.baseAddress!,
                blockBuffer: bb,
                offsetIntoDestination: 0,
                dataLength: 4
            )
        }
        if writeLen != noErr {
            log("error", "CMBlockBufferReplaceDataBytes(prefix) failed: \(writeLen)")
            return
        }

        // Write NALU payload after the prefix.
        let writePayload = nalu.withUnsafeBytes { ptr -> OSStatus in
            CMBlockBufferReplaceDataBytes(
                with: ptr.baseAddress!,
                blockBuffer: bb,
                offsetIntoDestination: 4,
                dataLength: nalu.count
            )
        }
        if writePayload != noErr {
            log("error", "CMBlockBufferReplaceDataBytes(payload) failed: \(writePayload)")
            return
        }

        var sampleBuffer: CMSampleBuffer?
        var sampleSize = totalLen
        let sbStatus = CMSampleBufferCreateReady(
            allocator: kCFAllocatorDefault,
            dataBuffer: bb,
            formatDescription: fmt,
            sampleCount: 1,
            sampleTimingEntryCount: 0,
            sampleTimingArray: nil,
            sampleSizeEntryCount: 1,
            sampleSizeArray: &sampleSize,
            sampleBufferOut: &sampleBuffer
        )
        if sbStatus != noErr || sampleBuffer == nil {
            log("error", "CMSampleBufferCreateReady failed: \(sbStatus)")
            return
        }

        // Synchronous decode: keeps the call simple and eliminates buffer-lifetime concerns.
        var infoFlagsOut = VTDecodeInfoFlags()
        let decodeStatus = VTDecompressionSessionDecodeFrame(
            session,
            sampleBuffer: sampleBuffer!,
            flags: VTDecodeFrameFlags(),
            frameRefcon: nil,
            infoFlagsOut: &infoFlagsOut
        )
        if decodeStatus != noErr {
            log("warn", "VTDecompressionSessionDecodeFrame status \(decodeStatus)\(isKeyframe ? " (keyframe)" : "")")
        }
    }

    /// C-style callback invoked by VideoToolbox when a frame is decoded.
    private static let decoderCallback: VTDecompressionOutputCallback = {
        decompressionOutputRefCon, _, status, _, imageBuffer, _, _ in
        guard status == noErr, let imageBuffer = imageBuffer, let refCon = decompressionOutputRefCon else { return }
        let decoder = Unmanaged<H264Decoder>.fromOpaque(refCon).takeUnretainedValue()
        decoder.onFrame(imageBuffer)
    }
}
