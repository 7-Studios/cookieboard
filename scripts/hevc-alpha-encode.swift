// Re-encodes a transparent badge animation as HEVC with alpha for macOS.
//
// WebKit drops VP9 WebM alpha, so macOS plays a .mov copy of each clip
// (see src/utils/packs/classificationAnimations.ts). ffmpeg's
// hevc_videotoolbox gives the wrong colors there: it stores straight alpha
// where Apple expects premultiplied, and leaves the color tags empty. This
// writes premultiplied BGRA through AVAssetWriter, tagged BT.709 primaries and
// matrix with the sRGB transfer, so the decoded frames match the WebM.
//
// Usage (macOS):
//   ffmpeg -c:v libvpx-vp9 -i great.webm -f rawvideo -pix_fmt bgra /tmp/great.bgra
//   swift scripts/hevc-alpha-encode.swift /tmp/great.bgra great.mov 1 0.9
// Arguments: raw BGRA frames (512x384, 60 fps), output, premultiply (1), quality.
import AVFoundation; import CoreVideo
// usage: enc raw.bgra out.mov premult(0/1) quality
let a = CommandLine.arguments
let raw = try! Data(contentsOf: URL(fileURLWithPath: a[1])); let out = URL(fileURLWithPath: a[2])
let premult = a[3] == "1"; let q = Double(a[4])!
let W=512,H=384,fps:Int32=60, fs=W*H*4, n=raw.count/fs
try? FileManager.default.removeItem(at: out)
let w = try! AVAssetWriter(outputURL: out, fileType: .mov)
let settings: [String:Any] = [AVVideoCodecKey: AVVideoCodecType.hevcWithAlpha, AVVideoWidthKey: W, AVVideoHeightKey: H,
  AVVideoColorPropertiesKey: [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2, AVVideoTransferFunctionKey: "IEC_sRGB", AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2],
  AVVideoCompressionPropertiesKey: [AVVideoQualityKey: q, "TargetQualityForAlpha": q]]
let inp = AVAssetWriterInput(mediaType: .video, outputSettings: settings); inp.expectsMediaDataInRealTime = false
let ad = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: inp, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: W, kCVPixelBufferHeightKey as String: H])
w.add(inp); w.startWriting(); w.startSession(atSourceTime: .zero)
for i in 0..<n {
  while !inp.isReadyForMoreMediaData { usleep(1000) }
  var pb: CVPixelBuffer?; CVPixelBufferPoolCreatePixelBuffer(nil, ad.pixelBufferPool!, &pb); let p = pb!
  CVPixelBufferLockBaseAddress(p, []); let base = CVPixelBufferGetBaseAddress(p)!.assumingMemoryBound(to: UInt8.self); let bpr = CVPixelBufferGetBytesPerRow(p)
  raw.withUnsafeBytes { (src: UnsafeRawBufferPointer) in
    for y in 0..<H { for x in 0..<W { let s = i*fs + (y*W+x)*4; let d = y*bpr + x*4
      let A = src[s+3]
      for c in 0..<3 { let v = src[s+c]; base[d+c] = premult ? UInt8((Int(v)*Int(A)+127)/255) : v }
      base[d+3] = A } }
  }
  CVPixelBufferUnlockBaseAddress(p, [])
  ad.append(p, withPresentationTime: CMTime(value: CMTimeValue(i), timescale: fps))
}
inp.markAsFinished(); let sem = DispatchSemaphore(value: 0); w.finishWriting { sem.signal() }; sem.wait()
print("frames", n, w.status.rawValue, w.error as Any)
