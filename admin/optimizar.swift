/*
	Versiones ligeras de las fotos y vídeos de los proyectos (se lanza con optimizar.command, doble clic)
	Lee content.json y crea, solo si faltan, en img/projects-web/<folder>/web/:
		foto    nombre-s.jpg (lado corto 1080px: slider y móvil) y nombre-l.jpg (lado largo 2000px: proyecto)
		vídeo   nombre-v.mp4 (lado corto 900px, sin sonido) y nombre-s.jpg (su primer fotograma)
	La lista queda en img/projects-web/web.json, que lee la web. No toca los archivos originales.
*/
import AVFoundation
import Foundation
import ImageIO
import UniformTypeIdentifiers

setvbuf(stdout, nil, _IONBF, 0)
let root = URL(fileURLWithPath: CommandLine.arguments[1])
let base = root.appendingPathComponent("img/projects-web")
let listURL = base.appendingPathComponent("web.json")
var fm: FileManager { .default }

func json(_ url: URL) -> [String: Any]? {
	guard let data = try? Data(contentsOf: url) else { return nil }
	return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
}
func bytes(_ url: URL) -> Int { ((try? fm.attributesOfItem(atPath: url.path))?[.size] as? Int) ?? 0 }

func writeJPG(_ image: CGImage, _ url: URL, _ quality: Double) -> Bool {
	guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { return false }
	CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
	return CGImageDestinationFinalize(dest)
}

func thumb(_ src: CGImageSource, _ side: Int) -> CGImage? {
	CGImageSourceCreateThumbnailAtIndex(src, 0, [
		kCGImageSourceCreateThumbnailFromImageAlways: true,
		kCGImageSourceCreateThumbnailWithTransform: true,
		kCGImageSourceThumbnailMaxPixelSize: side,
	] as CFDictionary)
}

func photo(_ file: URL, _ out: URL, _ name: String) -> [String: Any]? {
	guard let src = CGImageSourceCreateWithURL(file as CFURL, nil), let large = thumb(src, 2000) else { return nil }
	let long = Double(max(large.width, large.height)), short = Double(min(large.width, large.height))
	guard let small = short > 1080 ? thumb(src, Int((1080 * long / short).rounded())) : large else { return nil }
	guard writeJPG(large, out.appendingPathComponent("\(name)-l.jpg"), 0.76),
	      writeJPG(small, out.appendingPathComponent("\(name)-s.jpg"), 0.68) else { return nil }
	return ["w": large.width, "h": large.height, "sw": small.width, "s": "web/\(name)-s.jpg", "l": "web/\(name)-l.jpg"]
}

func video(_ file: URL, _ out: URL, _ name: String) async -> [String: Any]? {
	let asset = AVURLAsset(url: file)
	guard let track = try? await asset.loadTracks(withMediaType: .video).first,
	      let natural = try? await track.load(.naturalSize),
	      let transform = try? await track.load(.preferredTransform),
	      let rate = try? await track.load(.nominalFrameRate) else { return nil }
	let shown = natural.applying(transform)
	let W = abs(shown.width), H = abs(shown.height)

	let gen = AVAssetImageGenerator(asset: asset)
	gen.appliesPreferredTrackTransform = true
	let k = min(1, 900 / min(W, H))
	gen.maximumSize = CGSize(width: W * k, height: H * k)
	gen.requestedTimeToleranceBefore = .zero
	gen.requestedTimeToleranceAfter = CMTime(value: 1, timescale: 10)
	guard let first = try? await gen.image(at: .zero).image, writeJPG(first, out.appendingPathComponent("\(name)-s.jpg"), 0.7) else { return nil }

	var info: [String: Any] = ["w": Int(W), "h": Int(H), "s": "web/\(name)-s.jpg"]
	let target = out.appendingPathComponent("\(name)-v.mp4")
	try? fm.removeItem(at: target)
	let w = Int(natural.width * k / 2) * 2, h = Int(natural.height * k / 2) * 2
	guard let reader = try? AVAssetReader(asset: asset), let writer = try? AVAssetWriter(outputURL: target, fileType: .mp4) else { return info }
	let output = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
	let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
		AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h,
		AVVideoCompressionPropertiesKey: [
			AVVideoAverageBitRateKey: Int(Double(w * h) * Double(min(rate, 60)) * 0.07),
			AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
			AVVideoMaxKeyFrameIntervalDurationKey: 2,
		],
	])
	input.transform = transform
	input.expectsMediaDataInRealTime = false
	writer.shouldOptimizeForNetworkUse = true   // empieza a verse sin descargarse entero
	reader.add(output); writer.add(input)
	guard reader.startReading(), writer.startWriting() else { return info }
	writer.startSession(atSourceTime: .zero)
	while let sample = output.copyNextSampleBuffer() {
		while !input.isReadyForMoreMediaData { usleep(2000) }
		if !input.append(sample) { break }
	}
	input.markAsFinished()
	await writer.finishWriting()
	if writer.status == .completed, bytes(target) > 0, bytes(target) < bytes(file) { info["v"] = "web/\(name)-v.mp4" }
	else { try? fm.removeItem(at: target) }   // el original ya pesaba menos: se usa ese
	return info
}

guard let content = json(root.appendingPathComponent("content.json")) else { print("No encuentro content.json"); exit(1) }
var list = json(listURL) ?? [:]
var done = 0, failed = 0
for project in content["projects"] as? [[String: Any]] ?? [] {
	guard let folder = project["folder"] as? String, !folder.isEmpty else { continue }
	for media in project["media"] as? [Any] ?? [] {
		guard let src = media as? String ?? (media as? [String: Any])?["src"] as? String else { continue }
		let file = base.appendingPathComponent("\(folder)/\(src)"), out = base.appendingPathComponent("\(folder)/web")
		let isVideo = ["mp4", "mov", "webm"].contains(file.pathExtension.lowercased())
		let key = "\(folder)/\(src)", size = bytes(file)
		if let old = list[key] as? [String: Any], old["size"] as? Int == size, !isVideo || old["done"] != nil { continue }
		try? fm.createDirectory(at: out, withIntermediateDirectories: true)
		let name = src.replacingOccurrences(of: ".", with: "-")
		guard var info = isVideo ? await video(file, out, name) : photo(file, out, name) else { print("✗ \(key)"); failed += 1; continue }
		info["size"] = size
		if isVideo { info["done"] = true }
		list[key] = info
		done += 1
		let light = out.appendingPathComponent(isVideo ? "\(name)-v.mp4" : "\(name)-s.jpg")
		print("✓ \(key)  \(size / 1024) KB → \(bytes(light) / 1024) KB")
	}
}
try JSONSerialization.data(withJSONObject: list, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]).write(to: listURL)
print("\nListo: \(done) nuevos, \(failed) con error.")
