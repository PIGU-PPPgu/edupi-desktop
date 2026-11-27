import AVFoundation
import ExpoModulesCore
import Foundation
import Photos
import UIKit
import WebKit
#if canImport(WidgetKit)
import WidgetKit
#endif

private let appGroupIdentifier = "group.com.abcwyc.edupi"
private let targetSampleRate: Double = 16000.0
private let micChunkBytes = 3200 // 100ms of 16kHz 16-bit mono PCM

public class EduPiDuplexAudioModule: Module {
  private let audioQueue = DispatchQueue(label: "com.abcwyc.edupi.duplexAudio", qos: .userInteractive)

  private var engine: AVAudioEngine?
  private var playerNode: AVAudioPlayerNode?
  private var playbackFormat: AVAudioFormat?
  private var targetMicFormat: AVAudioFormat?
  private var micConverter: AVAudioConverter?
  private var lastInputFormatSignature: String = ""

  private var isRunning = false
  private var isMicMuted = false
  private var aecEnabled = false
  private var micAccumulator = Data()

  private var playbackGeneration: Int = 0
  private var pendingBuffers: Int = 0
  private var streamEndedForTurn: Bool = false

  private var routeObserver: NSObjectProtocol?
  private var interruptionObserver: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("EduPiDuplexAudio")

    Events("onMicChunk", "onPlaybackFinished", "onDuplexError")

    OnDestroy {
      self.audioQueue.sync {
        self.teardownLocked(deactivateSession: true)
      }
    }

    Function("isAvailable") { () -> Bool in
      return true
    }

    AsyncFunction("startDuplex") { (enableAec: Bool) -> [String: Any] in
      return try self.audioQueue.sync {
        try self.startDuplexLocked(enableAec: enableAec)
      }
    }

    AsyncFunction("stopDuplex") { () in
      self.audioQueue.sync {
        self.teardownLocked(deactivateSession: true)
      }
    }

    Function("setMicMuted") { (muted: Bool) in
      self.audioQueue.async {
        self.isMicMuted = muted
        if muted {
          self.micAccumulator.removeAll(keepingCapacity: true)
        }
      }
    }

    Function("beginTurn") { () in
      self.audioQueue.async {
        self.flushPlaybackLocked()
      }
    }

    Function("enqueueAudioBase64") { (base64: String, fallbackSampleRate: Int) -> Bool in
      guard self.isRunning else { return false }
      // Non-blocking async dispatch keeps the JS/UI thread 100% stutter-free during live voice calls!
      self.audioQueue.async {
        _ = self.enqueueAudioBase64Locked(base64: base64, fallbackSampleRate: fallbackSampleRate)
      }
      return true
    }

    Function("markStreamEnded") { () in
      self.audioQueue.async {
        self.streamEndedForTurn = true
        if self.pendingBuffers <= 0 {
          let gen = self.playbackGeneration
          self.emitPlaybackFinishedIfCurrent(gen: gen)
        }
      }
    }

    Function("flushPlayback") { () in
      self.audioQueue.async {
        self.flushPlaybackLocked()
      }
    }

    Function("playConnectChime") { () -> Bool in
      return self.audioQueue.sync {
        self.playToneChimeLocked(ascending: true)
      }
    }

    Function("playDisconnectChime") { () -> Bool in
      return self.audioQueue.sync {
        self.playToneChimeLocked(ascending: false)
      }
    }

    // MARK: - App Group Shared Container Bridge (WidgetKit + Share Extension)

    Function("writeWidgetSnapshot") { (jsonString: String) -> Bool in
      guard let container = FileManager.default.containerURL(
        forSecurityApplicationGroupIdentifier: appGroupIdentifier
      ) else {
        return false
      }
      let targetUrl = container.appendingPathComponent("widget-snapshot.json")
      do {
        try jsonString.write(to: targetUrl, atomically: true, encoding: .utf8)
        #if canImport(WidgetKit)
        if #available(iOS 14.0, *) {
          WidgetCenter.shared.reloadAllTimelines()
        }
        #endif
        return true
      } catch {
        return false
      }
    }

    Function("consumeSharedInbox") { () -> [[String: Any]] in
      guard let container = FileManager.default.containerURL(
        forSecurityApplicationGroupIdentifier: appGroupIdentifier
      ) else {
        return []
      }
      let inboxDir = container.appendingPathComponent("shared-inbox", isDirectory: true)
      let fm = FileManager.default
      guard fm.fileExists(atPath: inboxDir.path) else {
        return []
      }
      guard let files = try? fm.contentsOfDirectory(
        at: inboxDir,
        includingPropertiesForKeys: [.creationDateKey],
        options: [.skipsHiddenFiles]
      ) else {
        return []
      }

      let cacheDir = fm.urls(for: .cachesDirectory, in: .userDomainMask).first?
        .appendingPathComponent("edupi-shared-inbox", isDirectory: true)
      if let cacheDir = cacheDir {
        try? fm.createDirectory(at: cacheDir, withIntermediateDirectories: true)
      }

      var results: [[String: Any]] = []
      let manifests = files.filter { $0.pathExtension.lowercased() == "json" }
        .sorted { $0.lastPathComponent < $1.lastPathComponent }

      for manifestUrl in manifests {
        defer { try? fm.removeItem(at: manifestUrl) }
        guard let data = try? Data(contentsOf: manifestUrl),
              var item = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
          continue
        }
        if let relFile = item["relativeFile"] as? String, !relFile.isEmpty {
          let srcFile = inboxDir.appendingPathComponent(relFile)
          if fm.fileExists(atPath: srcFile.path), let cacheDir = cacheDir {
            let destFile = cacheDir.appendingPathComponent(relFile)
            try? fm.removeItem(at: destFile)
            if (try? fm.moveItem(at: srcFile, to: destFile)) != nil {
              item["localUri"] = destFile.absoluteString
            } else if (try? fm.copyItem(at: srcFile, to: destFile)) != nil {
              item["localUri"] = destFile.absoluteString
              try? fm.removeItem(at: srcFile)
            }
          }
        }
        results.append(item)
      }
      return results
    }

    // MARK: - Native Dynamic Island / Lock Screen Live Activity Bridge

    Function("callLiveActivity") { (payload: [String: Any]) -> [String: Any] in
      return self.invokeLiveActivityBridge(payload)
    }

    // MARK: - Native WKWebView HttpOnly Cookie Store Reader (for Zhixue WebView Login)

    AsyncFunction("readWebCookies") { (domainFilter: String, promise: Promise) in
      DispatchQueue.main.async {
        let store = WKWebsiteDataStore.default().httpCookieStore
        let needle = domainFilter.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        store.getAllCookies { cookies in
          let filtered = cookies.filter { cookie in
            if needle.isEmpty { return true }
            return cookie.domain.lowercased().contains(needle)
          }
          let rows: [[String: Any]] = filtered.map { c in
            [
              "name": c.name,
              "value": c.value,
              "domain": c.domain,
              "path": c.path,
              "isHTTPOnly": c.isHTTPOnly,
              "isSecure": c.isSecure,
            ]
          }
          promise.resolve(rows)
        }
      }
    }

    // MARK: - Native 1-Tap Save Base64 PNG/JPG to iOS Photos Library (for Zhixue QR & AI Diagrams)

    AsyncFunction("saveBase64ImageToPhotos") { (rawInput: String, promise: Promise) in
      var b64 = rawInput.trimmingCharacters(in: .whitespacesAndNewlines)
      if let commaIdx = b64.firstIndex(of: ","), b64.prefix(40).contains("base64") {
        b64 = String(b64[b64.index(after: commaIdx)...])
      }
      guard let data = Data(base64Encoded: b64, options: .ignoreUnknownCharacters),
            let image = UIImage(data: data) else {
        promise.resolve(["ok": false, "error": "图片数据无效"])
        return
      }
      let saveNow = {
        PHPhotoLibrary.shared().performChanges({
          PHAssetChangeRequest.creationRequestForAsset(from: image)
        }) { success, err in
          if success {
            promise.resolve(["ok": true])
          } else {
            promise.resolve(["ok": false, "error": err?.localizedDescription ?? "保存相册失败"])
          }
        }
      }
      if #available(iOS 14, *) {
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
          if status == .authorized || status == .limited {
            saveNow()
          } else {
            promise.resolve(["ok": false, "error": "未开启相册写入权限，请在系统设置中允许 EduPi 保存照片"])
          }
        }
      } else {
        PHPhotoLibrary.requestAuthorization { status in
          if status == .authorized {
            saveNow()
          } else {
            promise.resolve(["ok": false, "error": "未开启相册写入权限"])
          }
        }
      }
    }
  }

  private func invokeLiveActivityBridge(_ payload: [String: Any]) -> [String: Any] {
    guard let bridgeClass = NSClassFromString("EduPiLiveActivityBridge") as? NSObject.Type else {
      return ["ok": false, "error": "bridge_unavailable"]
    }
    let selector = NSSelectorFromString("handleCommand:")
    guard bridgeClass.responds(to: selector),
          let unmanaged = bridgeClass.perform(selector, with: payload as NSDictionary),
          let dict = unmanaged.takeUnretainedValue() as? [String: Any] else {
      return ["ok": false, "error": "selector_unavailable"]
    }
    return dict
  }

  // MARK: - Core Hardware Full-Duplex AEC Engine

  private func configureAudioSessionLocked() throws {
    let session = AVAudioSession.sharedInstance()
    let options: AVAudioSession.CategoryOptions = [
      .defaultToSpeaker,
      .allowBluetooth,
      .allowBluetoothA2DP,
    ]
    try session.setCategory(.playAndRecord, mode: .voiceChat, options: options)
    try? session.setPreferredSampleRate(targetSampleRate)
    try? session.setPreferredIOBufferDuration(0.02)
    try session.setActive(true, options: [])

    let outputs = session.currentRoute.outputs
    let hasExternalOutput = outputs.contains { out in
      out.portType == .bluetoothA2DP ||
      out.portType == .bluetoothHFP ||
      out.portType == .bluetoothLE ||
      out.portType == .headphones ||
      out.portType == .usbAudio
    }
    if !hasExternalOutput {
      try? session.overrideOutputAudioPort(.speaker)
    }
  }

  private func startDuplexLocked(enableAec: Bool) throws -> [String: Any] {
    teardownLocked(deactivateSession: false)
    try configureAudioSessionLocked()

    let eng = AVAudioEngine()
    let player = AVAudioPlayerNode()

    var aecOk = false
    if enableAec {
      do {
        try eng.inputNode.setVoiceProcessingEnabled(true)
        aecOk = true
      } catch {
        // Simulator or constrained audio route: gracefully run without hardware VP
        aecOk = false
      }
    }

    guard let playFmt = AVAudioFormat(
      commonFormat: .pcmFormatFloat32,
      sampleRate: targetSampleRate,
      channels: 1,
      interleaved: false
    ), let micOutFmt = AVAudioFormat(
      commonFormat: .pcmFormatInt16,
      sampleRate: targetSampleRate,
      channels: 1,
      interleaved: true
    ) else {
      throw NSError(domain: "EduPiDuplexAudio", code: 1001, userInfo: [
        NSLocalizedDescriptionKey: "Unable to initialize 16kHz audio formats"
      ])
    }

    eng.attach(player)
    eng.connect(player, to: eng.mainMixerNode, format: playFmt)

    self.engine = eng
    self.playerNode = player
    self.playbackFormat = playFmt
    self.targetMicFormat = micOutFmt
    self.micConverter = nil
    self.lastInputFormatSignature = ""
    self.micAccumulator.removeAll(keepingCapacity: true)
    self.aecEnabled = aecOk
    self.isMicMuted = false
    self.playbackGeneration += 1
    self.pendingBuffers = 0
    self.streamEndedForTurn = false

    let inputNode = eng.inputNode
    // Pass `format: nil` so AVAudioEngine always uses the hardware's live input format without crashing
    inputNode.installTap(onBus: 0, bufferSize: 1600, format: nil) { [weak self] buffer, _ in
      guard let self = self else { return }
      self.handleInputBuffer(buffer)
    }

    eng.prepare()
    try eng.start()
    player.play()
    self.isRunning = true

    self.installNotificationsLocked()

    return [
      "started": true,
      "aecEnabled": aecOk,
      "sampleRate": Int(targetSampleRate),
    ]
  }

  private func installNotificationsLocked() {
    let nc = NotificationCenter.default
    if let obs = routeObserver { nc.removeObserver(obs) }
    if let obs = interruptionObserver { nc.removeObserver(obs) }

    routeObserver = nc.addObserver(
      forName: AVAudioSession.routeChangeNotification,
      object: nil,
      queue: nil
    ) { [weak self] _ in
      guard let self = self else { return }
      self.audioQueue.async {
        guard self.isRunning else { return }
        let session = AVAudioSession.sharedInstance()
        let hasExternal = session.currentRoute.outputs.contains { out in
          out.portType == .bluetoothA2DP ||
          out.portType == .bluetoothHFP ||
          out.portType == .bluetoothLE ||
          out.portType == .headphones
        }
        if !hasExternal {
          try? session.overrideOutputAudioPort(.speaker)
        }
      }
    }

    interruptionObserver = nc.addObserver(
      forName: AVAudioSession.interruptionNotification,
      object: nil,
      queue: nil
    ) { [weak self] note in
      guard let self = self,
            let info = note.userInfo,
            let typeVal = info[AVAudioSessionInterruptionTypeKey] as? UInt,
            let type = AVAudioSession.InterruptionType(rawValue: typeVal) else { return }
      self.audioQueue.async {
        guard self.isRunning else { return }
        if type == .ended {
          try? self.configureAudioSessionLocked()
          if let eng = self.engine, !eng.isRunning {
            try? eng.start()
          }
          if let player = self.playerNode, !player.isPlaying {
            player.play()
          }
        }
      }
    }
  }

  private func teardownLocked(deactivateSession: Bool) {
    isRunning = false
    playbackGeneration += 1
    pendingBuffers = 0
    streamEndedForTurn = false
    micAccumulator.removeAll(keepingCapacity: false)

    let nc = NotificationCenter.default
    if let obs = routeObserver {
      nc.removeObserver(obs)
      routeObserver = nil
    }
    if let obs = interruptionObserver {
      nc.removeObserver(obs)
      interruptionObserver = nil
    }

    if let eng = engine {
      eng.inputNode.removeTap(onBus: 0)
      playerNode?.stop()
      eng.stop()
      eng.reset()
    }
    playerNode = nil
    engine = nil
    micConverter = nil
    lastInputFormatSignature = ""

    if deactivateSession {
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
  }

  private func flushPlaybackLocked() {
    playbackGeneration += 1
    pendingBuffers = 0
    streamEndedForTurn = false
    guard let player = playerNode, isRunning else { return }
    player.stop()
    player.reset()
    if let eng = engine, eng.isRunning {
      player.play()
    }
  }

  private func emitPlaybackFinishedIfCurrent(gen: Int) {
    if gen == self.playbackGeneration && self.pendingBuffers <= 0 && self.streamEndedForTurn {
      self.streamEndedForTurn = false
      self.sendEvent("onPlaybackFinished", ["generation": gen])
    }
  }

  private func handleInputBuffer(_ buffer: AVAudioPCMBuffer) {
    audioQueue.async { [weak self] in
      guard let self = self, self.isRunning, !self.isMicMuted,
            let outFmt = self.targetMicFormat else {
        return
      }
      let inFmt = buffer.format
      if inFmt.sampleRate <= 0 || buffer.frameLength == 0 { return }

      let sig = "\(inFmt.sampleRate)_\(inFmt.channelCount)_\(inFmt.commonFormat.rawValue)_\(inFmt.isInterleaved)"
      if self.micConverter == nil || self.lastInputFormatSignature != sig {
        self.micConverter = AVAudioConverter(from: inFmt, to: outFmt)
        self.lastInputFormatSignature = sig
      }
      guard let converter = self.micConverter else { return }

      let ratio = outFmt.sampleRate / inFmt.sampleRate
      let outCapacity = max(1, AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 64)
      guard let converted = AVAudioPCMBuffer(pcmFormat: outFmt, frameCapacity: outCapacity) else {
        return
      }

      var consumed = false
      var convErr: NSError?
      let status = converter.convert(to: converted, error: &convErr) { _, outStatus in
        if consumed {
          outStatus.pointee = .noDataNow
          return nil
        }
        consumed = true
        outStatus.pointee = .haveData
        return buffer
      }
      if status == .error || convErr != nil || converted.frameLength == 0 {
        return
      }
      guard let int16Ptr = converted.int16ChannelData?[0] else { return }
      self.micAccumulator.append(UnsafeBufferPointer(start: int16Ptr, count: Int(converted.frameLength)))

      while self.micAccumulator.count >= micChunkBytes {
        let chunk = self.micAccumulator.prefix(micChunkBytes)
        self.micAccumulator.removeFirst(micChunkBytes)

        let energy = self.computeInt16RmsEnergy(chunk)
        let b64 = Data(chunk).base64EncodedString()
        self.sendEvent("onMicChunk", [
          "pcm16_b64": b64,
          "energy": energy,
        ])
      }
    }
  }

  private func computeInt16RmsEnergy(_ data: Data) -> Double {
    let sampleCount = data.count / 2
    if sampleCount == 0 { return 0.0 }
    var sumSq: Double = 0.0
    data.withUnsafeBytes { raw in
      let ptr = raw.bindMemory(to: Int16.self)
      for i in 0..<sampleCount {
        let v = Double(ptr[i]) / 32768.0
        sumSq += v * v
      }
    }
    let rms = sqrt(sumSq / Double(sampleCount))
    return min(1.0, max(0.0, rms * 4.8))
  }

  private func parseAudioPayload(_ data: Data, fallbackRate: Int) -> (pcm: Data, sampleRate: Int) {
    if data.count > 44,
       data[0] == 0x52, data[1] == 0x49, data[2] == 0x46, data[3] == 0x46 { // "RIFF"
      let sr = Int(UInt32(data[24]) | (UInt32(data[25]) << 8) | (UInt32(data[26]) << 16) | (UInt32(data[27]) << 24))
      var offset = 12
      while offset + 8 <= data.count {
        let cid0 = data[offset]
        let cid1 = data[offset + 1]
        let cid2 = data[offset + 2]
        let cid3 = data[offset + 3]
        let chunkSize = Int(UInt32(data[offset + 4]) | (UInt32(data[offset + 5]) << 8) | (UInt32(data[offset + 6]) << 16) | (UInt32(data[offset + 7]) << 24))
        if cid0 == 0x64, cid1 == 0x61, cid2 == 0x74, cid3 == 0x61 { // "data"
          let start = offset + 8
          let end = min(data.count, start + max(0, chunkSize))
          return (data.subdata(in: start..<end), sr > 0 ? sr : fallbackRate)
        }
        offset += 8 + max(0, chunkSize)
      }
      return (data.subdata(in: 44..<data.count), sr > 0 ? sr : fallbackRate)
    }
    return (data, fallbackRate > 0 ? fallbackRate : Int(targetSampleRate))
  }

  private func enqueueAudioBase64Locked(base64: String, fallbackSampleRate: Int) -> Bool {
    guard isRunning,
          let eng = engine,
          let player = playerNode,
          let playFmt = playbackFormat,
          let rawData = Data(base64Encoded: base64),
          rawData.count >= 4 else {
      return false
    }

    let (pcmData, srcRate) = parseAudioPayload(rawData, fallbackRate: fallbackSampleRate)
    let srcSamples = pcmData.count / 2
    if srcSamples <= 0 { return false }

    let dstRate = Int(targetSampleRate)
    let dstSamples = srcRate == dstRate
      ? srcSamples
      : max(1, Int(Double(srcSamples) * Double(dstRate) / Double(srcRate)))

    guard let pcmBuf = AVAudioPCMBuffer(
      pcmFormat: playFmt,
      frameCapacity: AVAudioFrameCount(dstSamples)
    ), let floatChannel = pcmBuf.floatChannelData?[0] else {
      return false
    }
    pcmBuf.frameLength = AVAudioFrameCount(dstSamples)

    pcmData.withUnsafeBytes { raw in
      let srcPtr = raw.bindMemory(to: Int16.self)
      if srcRate == dstRate {
        for i in 0..<dstSamples {
          floatChannel[i] = Float(srcPtr[i]) / 32768.0
        }
      } else {
        let step = Double(srcSamples - 1) / Double(max(1, dstSamples - 1))
        for i in 0..<dstSamples {
          let pos = Double(i) * step
          let idx = Int(pos)
          let frac = Float(pos - Double(idx))
          let s0 = Float(srcPtr[min(idx, srcSamples - 1)])
          let s1 = Float(srcPtr[min(idx + 1, srcSamples - 1)])
          floatChannel[i] = (s0 + (s1 - s0) * frac) / 32768.0
        }
      }
    }

    if !eng.isRunning {
      try? eng.start()
    }
    if !player.isPlaying {
      player.play()
    }

    let gen = self.playbackGeneration
    self.pendingBuffers += 1
    player.scheduleBuffer(pcmBuf, completionCallbackType: .dataPlayedBack) { [weak self] _ in
      guard let self = self else { return }
      self.audioQueue.async {
        guard gen == self.playbackGeneration else { return }
        self.pendingBuffers = max(0, self.pendingBuffers - 1)
        if self.pendingBuffers == 0 && self.streamEndedForTurn {
          self.emitPlaybackFinishedIfCurrent(gen: gen)
        }
      }
    }
    return true
  }

  private func playToneChimeLocked(ascending: Bool) -> Bool {
    guard isRunning,
          let eng = engine,
          let player = playerNode,
          let playFmt = playbackFormat else {
      return false
    }
    // Warm, velvety two-note harmonic bell chime (Connect: C5 -> E5 300ms; Hangup: E5 -> C5 240ms)
    let sr = targetSampleRate
    let duration = ascending ? 0.30 : 0.24
    let totalSamples = Int(sr * duration)
    guard let buf = AVAudioPCMBuffer(
      pcmFormat: playFmt,
      frameCapacity: AVAudioFrameCount(totalSamples)
    ), let ch = buf.floatChannelData?[0] else {
      return false
    }
    buf.frameLength = AVAudioFrameCount(totalSamples)
    let f1: Double = ascending ? 523.25 : 659.25 // C5 / E5
    let f2: Double = ascending ? 659.25 : 523.25 // E5 / C5
    let note2Start = Int(sr * (ascending ? 0.105 : 0.085))

    for i in 0..<totalSamples {
      let t = Double(i) / sr
      var sample: Double = 0.0

      // Note 1 soft bell with smooth 12ms attack and gentle exponential decay
      let a1 = min(1.0, t / 0.012)
      let d1 = exp(-t * (ascending ? 11.0 : 13.0))
      let env1 = a1 * d1
      sample += (sin(2.0 * .pi * f1 * t) * 0.82 + sin(2.0 * .pi * f1 * 2.0 * t) * 0.18) * env1

      // Overlapping Note 2 warm interval
      if i >= note2Start {
        let t2 = Double(i - note2Start) / sr
        let a2 = min(1.0, t2 / 0.014)
        let d2 = exp(-t2 * (ascending ? 10.5 : 13.5))
        let env2 = a2 * d2
        sample += (sin(2.0 * .pi * f2 * t2) * 0.84 + sin(2.0 * .pi * f2 * 2.0 * t2) * 0.16) * env2
      }

      // Gentle tail taper in final 18ms for zero click
      let remain = totalSamples - 1 - i
      let tailLen = Int(sr * 0.018)
      let tail = remain < tailLen ? Double(remain) / Double(max(1, tailLen)) : 1.0
      ch[i] = Float(sample * tail * (ascending ? 0.23 : 0.19))
    }
    if !eng.isRunning { try? eng.start() }
    if !player.isPlaying { player.play() }
    player.scheduleBuffer(buf, completionHandler: nil)
    return true
  }
}
