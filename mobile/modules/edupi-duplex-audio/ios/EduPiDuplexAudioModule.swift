import AVFoundation
import CoreImage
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
private let zhixueDesktopUA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"

// MARK: - Native Mainland-IP Zhixue QR Login & Multi-Domain Cookie-Jar Client (Zero WKWebView ITP!)

private final class ZhixueNativeQrClient: NSObject, URLSessionTaskDelegate {
  private struct StoredCookie {
    let name: String
    let value: String
    let path: String
  }

  private let lock = NSLock()
  // Keyed by domain bucket -> "path|name" so Path=/container JSESSIONID never overwrites Path=/ JSESSIONID!
  private var cookiesByDomain: [String: [String: StoredCookie]] = [
    "zhixue.com": [:],
    "changyan.com": [:],
  ]
  private lazy var session: URLSession = {
    let cfg = URLSessionConfiguration.ephemeral
    cfg.httpShouldSetCookies = false // we manage multi-domain, path-scoped cookies explicitly (immune to malformed SameSite & ITP!)
    cfg.httpCookieAcceptPolicy = .never
    cfg.timeoutIntervalForRequest = 14
    cfg.timeoutIntervalForResource = 22
    return URLSession(configuration: cfg, delegate: self, delegateQueue: nil)
  }()

  private func bucketKey(for host: String?) -> String? {
    let h = (host ?? "").lowercased()
    if h.hasSuffix("zhixue.com") { return "zhixue.com" }
    if h.hasSuffix("changyan.com") { return "changyan.com" }
    return nil
  }

  private func resetCookies() {
    lock.lock()
    cookiesByDomain["zhixue.com"] = [:]
    cookiesByDomain["changyan.com"] = [:]
    lock.unlock()
  }

  private func normalizeCookiePath(_ raw: String?) -> String {
    let trimmed = (raw ?? "/").trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty || !trimmed.hasPrefix("/") { return "/" }
    if trimmed.count > 1 && trimmed.hasSuffix("/") {
      return String(trimmed.dropLast())
    }
    return trimmed
  }

  private func pathMatches(cookiePath: String, requestPath: String) -> Bool {
    if cookiePath == "/" { return true }
    let reqP = requestPath.isEmpty ? "/" : requestPath
    return reqP == cookiePath || reqP.hasPrefix(cookiePath + "/")
  }

  private func harvestCookies(from response: HTTPURLResponse, url: URL) {
    guard let bucket = bucketKey(for: url.host) else { return }
    var parsed: [String: StoredCookie] = [:]

    var stringHeaders: [String: String] = [:]
    for (k, v) in response.allHeaderFields {
      if let ks = k as? String, let vs = v as? String {
        stringHeaders[ks] = vs
      }
    }
    for c in HTTPCookie.cookies(withResponseHeaderFields: stringHeaders, for: url) {
      if !c.name.isEmpty {
        let p = normalizeCookiePath(c.path)
        parsed["\(p)|\(c.name)"] = StoredCookie(name: c.name, value: c.value, path: p)
      }
    }

    // Raw Set-Cookie fallback handles Zhixue's malformed `SameSite=Nonetlsysapp` header without dropping JSESSIONID!
    for (k, v) in stringHeaders where k.lowercased() == "set-cookie" {
      // Split multiple Set-Cookie entries safely (ignore commas inside Expires=Thu, 01 Jan...)
      let parts = v.components(separatedBy: ",")
      for part in parts {
        let attrs = part.split(separator: ";", omittingEmptySubsequences: true)
        guard let firstSegment = attrs.first else { continue }
        let trimmed = firstSegment.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let eqIdx = trimmed.firstIndex(of: "=") else { continue }
        let name = String(trimmed[..<eqIdx]).trimmingCharacters(in: .whitespaces)
        let val = String(trimmed[trimmed.index(after: eqIdx)...]).trimmingCharacters(in: .whitespaces)
        let lowerName = name.lowercased()
        if !name.isEmpty,
           !name.contains(" "),
           lowerName != "expires",
           lowerName != "path",
           lowerName != "domain",
           lowerName != "max-age",
           lowerName != "samesite" {
          var cookiePath = "/"
          for attr in attrs.dropFirst() {
            let a = attr.trimmingCharacters(in: .whitespacesAndNewlines)
            if a.lowercased().hasPrefix("path=") {
              cookiePath = normalizeCookiePath(String(a.dropFirst(5)))
            }
          }
          parsed["\(cookiePath)|\(name)"] = StoredCookie(name: name, value: val, path: cookiePath)
        }
      }
    }

    if !parsed.isEmpty {
      lock.lock()
      var dict = cookiesByDomain[bucket] ?? [:]
      for (k, v) in parsed {
        dict[k] = v
      }
      cookiesByDomain[bucket] = dict
      lock.unlock()
    }
  }

  private func cookieHeader(for url: URL) -> String {
    guard let bucket = bucketKey(for: url.host) else { return "" }
    let reqPath = url.path.isEmpty ? "/" : url.path
    lock.lock()
    let entries = Array((cookiesByDomain[bucket] ?? [:]).values)
    lock.unlock()

    // RFC 6265 §5.4: match path prefixes, longest path first
    let matching = entries
      .filter { pathMatches(cookiePath: $0.path, requestPath: reqPath) }
      .sorted { $0.path.count > $1.path.count }
    var emittedNames = Set<String>()
    var pairs: [String] = []
    for c in matching {
      if emittedNames.contains(c.name) { continue }
      emittedNames.insert(c.name)
      pairs.append("\(c.name)=\(c.value)")
    }
    return pairs.joined(separator: "; ")
  }

  private func combinedCookieHeader() -> String {
    lock.lock()
    let changyanEntries = Array((cookiesByDomain["changyan.com"] ?? [:]).values)
    let zhixueEntries = Array((cookiesByDomain["zhixue.com"] ?? [:]).values)
    lock.unlock()
    // Keep root Path=/ cookies plus prefer authenticated /container JSESSIONID so downstream getToken refreshes also work
    var merged: [String: String] = [:]
    for c in changyanEntries.sorted(by: { $0.path.count > $1.path.count }) {
      merged[c.name] = c.value
    }
    for c in zhixueEntries.sorted(by: { $0.path.count > $1.path.count }) {
      merged[c.name] = c.value
    }
    if let containerSid = zhixueEntries.first(where: { $0.path == "/container" && $0.name == "JSESSIONID" }) {
      merged["JSESSIONID"] = containerSid.value
    }
    return merged.map { "\($0.key)=\($0.value)" }.joined(separator: "; ")
  }

  func urlSession(
    _ session: URLSession,
    task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) {
    if let respUrl = response.url {
      harvestCookies(from: response, url: respUrl)
    }
    var nextReq = request
    nextReq.setValue(zhixueDesktopUA, forHTTPHeaderField: "User-Agent")
    if let nextUrl = nextReq.url {
      let ck = cookieHeader(for: nextUrl)
      if !ck.isEmpty {
        nextReq.setValue(ck, forHTTPHeaderField: "Cookie")
      }
    }
    completionHandler(nextReq)
  }

  private func performRequest(
    urlString: String,
    method: String = "GET",
    body: Data? = nil,
    contentType: String? = nil,
    referer: String? = nil,
    extraHeaders: [String: String] = [:],
    completion: @escaping (Data?, HTTPURLResponse?, Error?) -> Void
  ) {
    guard let url = URL(string: urlString) else {
      completion(nil, nil, NSError(domain: "ZhixueQR", code: -1, userInfo: [NSLocalizedDescriptionKey: "URL 无效"]))
      return
    }
    var req = URLRequest(url: url)
    req.httpMethod = method
    req.setValue(zhixueDesktopUA, forHTTPHeaderField: "User-Agent")
    if let ct = contentType { req.setValue(ct, forHTTPHeaderField: "Content-Type") }
    if let ref = referer { req.setValue(ref, forHTTPHeaderField: "Referer") }
    for (k, v) in extraHeaders { req.setValue(v, forHTTPHeaderField: k) }
    let ck = cookieHeader(for: url)
    if !ck.isEmpty {
      req.setValue(ck, forHTTPHeaderField: "Cookie")
    }
    req.httpBody = body
    session.dataTask(with: req) { [weak self] data, resp, err in
      if let http = resp as? HTTPURLResponse, let finalUrl = http.url {
        self?.harvestCookies(from: http, url: finalUrl)
      }
      completion(data, resp as? HTTPURLResponse, err)
    }.resume()
  }

  private func performSync(
    urlString: String,
    method: String = "GET",
    body: Data? = nil,
    contentType: String? = nil,
    referer: String? = nil,
    extraHeaders: [String: String] = [:]
  ) -> (Data?, HTTPURLResponse?, Error?) {
    let sem = DispatchSemaphore(value: 0)
    var outData: Data?
    var outResp: HTTPURLResponse?
    var outErr: Error?
    performRequest(
      urlString: urlString,
      method: method,
      body: body,
      contentType: contentType,
      referer: referer,
      extraHeaders: extraHeaders
    ) { d, r, e in
      outData = d
      outResp = r
      outErr = e
      sem.signal()
    }
    _ = sem.wait(timeout: .now() + 20)
    return (outData, outResp, outErr)
  }

  private func extractTokenDeep(_ obj: Any?) -> String {
    if let s = obj as? String {
      let trimmed = s.trimmingCharacters(in: .whitespacesAndNewlines)
      // Real Zhixue tokens are ASCII JWT/hex/UUID-like strings (> 20 chars, no whitespace)
      if trimmed.count > 20,
         !trimmed.contains(" "),
         trimmed.range(of: #"^[A-Za-z0-9._+/=-]+$"#, options: .regularExpression) != nil {
        return trimmed
      }
      return ""
    }
    if let dict = obj as? [String: Any] {
      if let errCode = dict["errorCode"] as? Int, errCode != 0 {
        return ""
      }
      for key in ["token", "result", "data"] {
        if let v = dict[key] {
          let got = extractTokenDeep(v)
          if !got.isEmpty { return got }
        }
      }
      for (k, v) in dict {
        let lk = k.lowercased()
        if lk == "errorinfo" || lk == "message" || lk == "msg" || lk == "redirecturl" { continue }
        let got = extractTokenDeep(v)
        if !got.isEmpty { return got }
      }
    }
    if let arr = obj as? [Any] {
      for item in arr {
        let got = extractTokenDeep(item)
        if !got.isEmpty { return got }
      }
    }
    return ""
  }

  private func renderQrPngDataUrl(text: String) -> String? {
    guard let filter = CIFilter(name: "CIQRCodeGenerator"),
          let inputData = text.data(using: .utf8) else {
      return nil
    }
    filter.setValue(inputData, forKey: "inputMessage")
    filter.setValue("L", forKey: "inputCorrectionLevel")
    guard let ciImage = filter.outputImage else { return nil }

    let targetQrPx: CGFloat = 360
    let padPx: CGFloat = 40
    let canvasSize = CGSize(width: targetQrPx + padPx * 2, height: targetQrPx + padPx * 2)
    let scaleX = targetQrPx / ciImage.extent.size.width
    let scaleY = targetQrPx / ciImage.extent.size.height
    let scaled = ciImage.transformed(by: CGAffineTransform(scaleX: scaleX, y: scaleY))
    let context = CIContext(options: nil)
    guard let cgImg = context.createCGImage(scaled, from: scaled.extent) else { return nil }

    let renderer = UIGraphicsImageRenderer(size: canvasSize)
    let finalImg = renderer.image { ctx in
      UIColor.white.setFill()
      ctx.fill(CGRect(origin: .zero, size: canvasSize))
      ctx.cgContext.interpolationQuality = .none
      UIImage(cgImage: cgImg).draw(in: CGRect(x: padPx, y: padPx, width: targetQrPx, height: targetQrPx))
    }
    guard let png = finalImg.pngData() else { return nil }
    return "data:image/png;base64,\(png.base64EncodedString())"
  }

  func createQrBlocking() -> [String: Any] {
    resetCookies()
    let deviceId = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()

    // 1. Prime session cookies on login.html
    _ = performSync(urlString: "https://www.zhixue.com/login.html")

    // 2. Request official QR codeId from zhixue.com
    let formBody = "deviceId=\(deviceId)".data(using: .utf8)
    let (data, resp, err) = performSync(
      urlString: "https://www.zhixue.com/edition/code/create",
      method: "POST",
      body: formBody,
      contentType: "application/x-www-form-urlencoded; charset=UTF-8",
      referer: "https://www.zhixue.com/login.html",
      extraHeaders: [
        "Origin": "https://www.zhixue.com",
        "X-Requested-With": "XMLHttpRequest",
      ]
    )
    if let err = err {
      return ["ok": false, "error": "连接智学网失败：\(err.localizedDescription)"]
    }
    guard let data = data,
          let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let inner = json["data"] as? [String: Any],
          let codeId = inner["codeId"] as? String, !codeId.isEmpty else {
      let code = resp?.statusCode ?? 0
      return ["ok": false, "error": "智学网未返回有效二维码（HTTP \(code)）"]
    }

    let homeIndex = (inner["homeIndex"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "/htm-vessel"
    let rawQrUrl = "https://www.zhixue.com/edition/code/login?deviceId=\(deviceId)&codeId=\(codeId)&from=zhixue_web_login&redirectUrl=https://www.zhixue.com\(homeIndex)"
    let qrPayload = Data(rawQrUrl.utf8).base64EncodedString()
    guard let dataUrl = renderQrPngDataUrl(text: qrPayload) else {
      return ["ok": false, "error": "本地二维码图像生成失败"]
    }

    return [
      "ok": true,
      "deviceId": deviceId,
      "codeId": codeId,
      "qrDataUrl": dataUrl,
    ]
  }

  private func tryFetchZhixueToken() -> String {
    // Endpoint 1a: Official container getToken (GET)
    let (d0, _, _) = performSync(
      urlString: "https://www.zhixue.com/container/app/token/getToken",
      method: "GET",
      referer: "https://www.zhixue.com/htm-vessel",
      extraHeaders: ["X-Requested-With": "XMLHttpRequest"]
    )
    if let d0 = d0, let j0 = try? JSONSerialization.jsonObject(with: d0) {
      let t = extractTokenDeep(j0)
      if !t.isEmpty { return t }
    }

    // Endpoint 1b: Official container getToken (POST)
    let (d1, _, _) = performSync(
      urlString: "https://www.zhixue.com/container/app/token/getToken",
      method: "POST",
      body: "{}".data(using: .utf8),
      contentType: "application/json",
      referer: "https://www.zhixue.com/htm-vessel",
      extraHeaders: ["X-Requested-With": "XMLHttpRequest"]
    )
    if let d1 = d1, let j1 = try? JSONSerialization.jsonObject(with: d1) {
      let t = extractTokenDeep(j1)
      if !t.isEmpty { return t }
    }

    // Endpoint 2: Official zxbReport getToken (GET)
    let (d2, _, _) = performSync(
      urlString: "https://www.zhixue.com/zxbReport/base/common/getToken",
      method: "GET",
      referer: "https://www.zhixue.com/"
    )
    if let d2 = d2, let j2 = try? JSONSerialization.jsonObject(with: d2) {
      let t = extractTokenDeep(j2)
      if !t.isEmpty { return t }
    }

    // Endpoint 3: Error book page fallback token extraction
    let (d3, _, _) = performSync(
      urlString: "https://www.zhixue.com/addon/error/book/index",
      method: "GET",
      referer: "https://www.zhixue.com/"
    )
    if let d3 = d3, let html = String(data: d3, encoding: .utf8) {
      if let rx = try? NSRegularExpression(pattern: #"["']token["']\s*[:=]\s*["']([A-Za-z0-9._-]{24,})["']"#),
         let match = rx.firstMatch(in: html, range: NSRange(html.startIndex..., in: html)),
         let r = Range(match.range(at: 1), in: html) {
        return String(html[r])
      }
    }
    return ""
  }

  func pollQrBlocking(deviceId: String, codeId: String) -> [String: Any] {
    let formBody = "deviceId=\(deviceId)&codeId=\(codeId)".data(using: .utf8)
    let (data, _, err) = performSync(
      urlString: "https://www.zhixue.com/edition/code/status",
      method: "POST",
      body: formBody,
      contentType: "application/x-www-form-urlencoded; charset=UTF-8",
      referer: "https://www.zhixue.com/login.html",
      extraHeaders: [
        "Origin": "https://www.zhixue.com",
        "X-Requested-With": "XMLHttpRequest",
      ]
    )
    if let err = err {
      return ["ok": false, "status": "error", "error": err.localizedDescription]
    }
    guard let data = data,
          let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let inner = json["data"] as? [String: Any] else {
      return ["ok": true, "status": "waiting"]
    }

    let codeStatus = (inner["status"] as? Int) ?? (Int(String(describing: inner["status"] ?? "")) ?? 1)
    if codeStatus == 0 {
      return ["ok": true, "status": "expired"]
    }
    if codeStatus == 3 {
      return ["ok": true, "status": "scanned"]
    }
    if codeStatus != 2 {
      return ["ok": true, "status": "waiting"]
    }

    // Status == 2 -> SCANNED & CONFIRMED! Execute full server-like Cookie-Jar SSO exchange right on iPhone!
    let userId = (inner["userId"] as? String) ?? ""
    let directTicket = (inner["ticket"] as? String) ?? ""
    if let redirectUrl = inner["redirectUrl"] as? String, !redirectUrl.isEmpty {
      let (_, rResp, rErr) = performSync(urlString: redirectUrl, referer: "https://www.zhixue.com/login.html")
      if rErr != nil || rResp == nil, redirectUrl.hasPrefix("http://") {
        let httpsUrl = "https://" + redirectUrl.dropFirst("http://".count)
        _ = performSync(urlString: httpsUrl, referer: "https://www.zhixue.com/login.html")
      }
    }

    var token = tryFetchZhixueToken()

    // Official `/container/login.jsp` + `checkValidCas.js` handshake:
    // `atLogin` only grants `changyan.com:CASTGC@/sso`; the `/container` Java webapp requires its own
    // CAS service-ticket exchange via `open.changyan.com/sso/login?sso_from=zhixuesso&service=%2Fcontainer%2Fssoservice.jsp`
    // followed by `POST https://www.zhixue.com/container/ssoservice.jsp` (action=login&ticket=<st>)!
    if token.isEmpty {
      _ = performSync(
        urlString: "https://www.zhixue.com/container/login.jsp",
        referer: "https://www.zhixue.com/htm-vessel"
      )

      let serviceVariants: [(encodedService: String, postUrl: String)] = [
        ("%2Fcontainer%2Fssoservice.jsp", "https://www.zhixue.com/container/ssoservice.jsp"),
        ("https%3A%2F%2Fwww.zhixue.com%2Fcontainer%2Fssoservice.jsp", "https://www.zhixue.com/container/ssoservice.jsp"),
        ("%2Fssoservice.jsp", "https://www.zhixue.com/ssoservice.jsp"),
      ]

      for variant in serviceVariants {
        if !token.isEmpty { break }
        let casLoginUrl = "https://open.changyan.com/sso/login?sso_from=zhixuesso&service=\(variant.encodedService)&callback=cb"
        let (casData, _, _) = performSync(
          urlString: casLoginUrl,
          referer: "https://www.zhixue.com/container/login.jsp"
        )
        if let casData = casData, let casText = String(data: casData, encoding: .utf8),
           let rx = try? NSRegularExpression(pattern: #"["']st["']\s*:\s*["']([^"']+)["']"#),
           let m = rx.firstMatch(in: casText, range: NSRange(casText.startIndex..., in: casText)),
           let r = Range(m.range(at: 1), in: casText) {
          let st = String(casText[r])
          let stBody = "action=login&ticket=\(st)".data(using: .utf8)
          _ = performSync(
            urlString: variant.postUrl,
            method: "POST",
            body: stBody,
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            referer: "https://www.zhixue.com/container/login.jsp",
            extraHeaders: [
              "Origin": "https://www.zhixue.com",
              "X-Requested-With": "XMLHttpRequest",
            ]
          )
          token = tryFetchZhixueToken()
        }
      }
    }

    // Direct ticket fallback if Zhixue returned `data.ticket` alongside `redirectUrl`
    if token.isEmpty && !directTicket.isEmpty {
      let stBody = "action=login&ticket=\(directTicket)".data(using: .utf8)
      _ = performSync(
        urlString: "https://www.zhixue.com/container/ssoservice.jsp",
        method: "POST",
        body: stBody,
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        referer: "https://www.zhixue.com/container/login.jsp",
        extraHeaders: [
          "Origin": "https://www.zhixue.com",
          "X-Requested-With": "XMLHttpRequest",
        ]
      )
      token = tryFetchZhixueToken()
    }

    // Also try hitting /htm-vessel once to trigger any lazy session binding if token still empty
    if token.isEmpty {
      _ = performSync(urlString: "https://www.zhixue.com/htm-vessel", referer: "https://www.zhixue.com/login.html")
      token = tryFetchZhixueToken()
    }

    let cookieHeader = combinedCookieHeader()
    if token.isEmpty {
      return ["ok": false, "status": "error", "error": "扫码已确认，但未能换取智学网容器令牌，请刷新二维码重试"]
    }
    return [
      "ok": true,
      "status": "authenticated",
      "token": token,
      "cookieHeader": cookieHeader,
      "userId": userId,
    ]
  }
}

public class EduPiDuplexAudioModule: Module {
  private let audioQueue = DispatchQueue(label: "com.abcwyc.edupi.duplexAudio", qos: .userInteractive)
  private let zhixueQrQueue = DispatchQueue(label: "com.abcwyc.edupi.zhixueQr", qos: .userInitiated)
  private let zhixueQrClient = ZhixueNativeQrClient()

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

    // MARK: - Native Mainland-IP Zhixue QR Login (Zero WKWebView ITP!)

    AsyncFunction("zhixueCreateNativeQr") { (promise: Promise) in
      self.zhixueQrQueue.async {
        promise.resolve(self.zhixueQrClient.createQrBlocking())
      }
    }

    AsyncFunction("zhixuePollNativeQr") { (deviceId: String, codeId: String, promise: Promise) in
      self.zhixueQrQueue.async {
        promise.resolve(self.zhixueQrClient.pollQrBlocking(deviceId: deviceId, codeId: codeId))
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
