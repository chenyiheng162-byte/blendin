// Join captured frames and narration into an MP4 with AVFoundation, so the video needs no ffmpeg (macOS only).
// Usage: swift scripts/encode.swift manifest.json out.mp4
import AVFoundation
import AppKit

struct Frame: Decodable { let file: String; let at: Double }
struct Clip: Decodable { let file: String; let at: Double }
struct Manifest: Decodable { let width: Int; let height: Int; let duration: Double; let frames: [Frame]; let audio: [Clip] }

let args = CommandLine.arguments
let m = try JSONDecoder().decode(Manifest.self, from: Data(contentsOf: URL(fileURLWithPath: args[1])))
let out = URL(fileURLWithPath: args[2])
let silent = URL(fileURLWithPath: args[1] + ".video.mp4")
for u in [out, silent] { try? FileManager.default.removeItem(at: u) }

let writer = try AVAssetWriter(outputURL: silent, fileType: .mp4)
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
  AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: m.width, AVVideoHeightKey: m.height,
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 900_000]])
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
  kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32ARGB,
  kCVPixelBufferWidthKey as String: m.width, kCVPixelBufferHeightKey as String: m.height])
writer.add(input)
writer.startWriting()
writer.startSession(atSourceTime: .zero)

let fps = 10
var index = 0
var current: CGImage?
var loaded = -1
for n in 0..<Int(m.duration * Double(fps)) {
  while index + 1 < m.frames.count && m.frames[index + 1].at <= Double(n) / Double(fps) { index += 1 }
  if loaded != index {
    current = NSImage(contentsOfFile: m.frames[index].file)!.cgImage(forProposedRect: nil, context: nil, hints: nil)
    loaded = index
  }
  var buffer: CVPixelBuffer?
  CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &buffer)
  CVPixelBufferLockBaseAddress(buffer!, [])
  let context = CGContext(data: CVPixelBufferGetBaseAddress(buffer!), width: m.width, height: m.height, bitsPerComponent: 8,
    bytesPerRow: CVPixelBufferGetBytesPerRow(buffer!), space: CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue)!
  context.draw(current!, in: CGRect(x: 0, y: 0, width: m.width, height: m.height))
  CVPixelBufferUnlockBaseAddress(buffer!, [])
  while !input.isReadyForMoreMediaData { Thread.sleep(forTimeInterval: 0.01) }
  adaptor.append(buffer!, withPresentationTime: CMTime(value: CMTimeValue(n), timescale: CMTimeScale(fps)))
}
input.markAsFinished()
let written = DispatchSemaphore(value: 0)
writer.finishWriting { written.signal() }
written.wait()

let mix = AVMutableComposition()
let video = AVURLAsset(url: silent)
let videoTrack = mix.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)!
try videoTrack.insertTimeRange(CMTimeRange(start: .zero, duration: video.duration), of: video.tracks(withMediaType: .video)[0], at: .zero)
let audioTrack = mix.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)!
for clip in m.audio {
  let asset = AVURLAsset(url: URL(fileURLWithPath: clip.file))
  try audioTrack.insertTimeRange(CMTimeRange(start: .zero, duration: asset.duration), of: asset.tracks(withMediaType: .audio)[0],
    at: CMTime(seconds: clip.at, preferredTimescale: 600))
}
let export = AVAssetExportSession(asset: mix, presetName: AVAssetExportPresetHighestQuality)!
export.outputURL = out
export.outputFileType = .mp4
export.shouldOptimizeForNetworkUse = true
let exported = DispatchSemaphore(value: 0)
export.exportAsynchronously { exported.signal() }
exported.wait()
try? FileManager.default.removeItem(at: silent)
guard export.status == .completed else { fatalError(String(describing: export.error)) }
print(String(format: "wrote %@ (%.1f s)", out.path, m.duration))
