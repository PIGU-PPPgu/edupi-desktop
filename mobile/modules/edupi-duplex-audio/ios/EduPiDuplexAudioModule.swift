import Accelerate
import AVFoundation
import CoreImage
import ExpoModulesCore
import Foundation
import Photos
import QuickLook
import Speech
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
  private let classroomQueue = DispatchQueue(label: "com.abcwyc.edupi.classroomAcoustic", qos: .userInitiated)

  // Classroom Live 0-Token Acoustic Engine + On-Device Speech + 2-Minute Safe-Slice Recorder (M45 / M55 Long-Recording Hardened)
  private var classroomEngine: AVAudioEngine?
  private var classroomRunning = false
  private var classroomSessionId = ""
  private var classroomLessonTitle = ""
  private var classroomSubject = ""
  private var classroomClassName = ""
  private var classroomSliceDir: URL?
  private var classroomSliceUris: [String] = []
  private var classroomSliceIndex = 0
  private var classroomSliceFile: AVAudioFile?
  private var classroomSliceTargetFormat: AVAudioFormat?
  private var classroomSliceConverter: AVAudioConverter?
  private var classroomSliceConverterSig = ""
  private var classroomSliceStartAt: TimeInterval = 0
  private var classroomSliceWriteErrorCount = 0
  private var classroomStartAt: TimeInterval = 0
  private var classroomLastEmitAt: TimeInterval = 0
  private var classroomLastLiveActivityAt: TimeInterval = 0
  private var classroomSilenceStreakSec: Int = 0
  private var classroomHadSpeech = false
  private var classroomSpeechEnabled = false
  private var classroomOnDeviceSpeechSupported = false
  private var classroomSpeechRecognizer: SFSpeechRecognizer?
  private var classroomSpeechRequest: SFSpeechAudioBufferRecognitionRequest?
  private var classroomSpeechTask: SFSpeechRecognitionTask?
  private var classroomSpeechSegStartAt: TimeInterval = 0
  private var classroomSpeechGeneration: Int = 0
  private var classroomSpeechErrorStreak: Int = 0
  private var classroomSpeechRestartPending = false
  private var classroomCommittedTranscript = ""
  private var classroomCurrentPartial = ""
  private var classroomEnergySum: Double = 0
  private var classroomLowSum: Double = 0
  private var classroomMidSum: Double = 0
  private var classroomHighSum: Double = 0
  private var classroomCentroidSum: Double = 0
  private var classroomFramesInSec: Int = 0
  private var classroomModeCounts: [String: Int] = ["teacher": 0, "student": 0, "discuss": 0, "silence": 0]
  private var classroomLongestMonologueSec = 0
  private var classroomMonologueStreakSec = 0
  private var classroomWaitTimeCount = 0
  private var classroomPrevWaitTime = false
  private var classroomTimelineBins: [[String: Any]] = []
  private var classroomInterrupted = false
  private var classroomRecoveryCount = 0
  private var classroomLastError = ""
  private var classroomFftSetup: FFTSetup?
  private var classroomHannWindow: [Float] = []
  private var classroomInterruptionObserver: NSObjectProtocol?
  private var classroomRouteObserver: NSObjectProtocol?
  private var classroomConfigChangeObserver: NSObjectProtocol?
  private var classroomMediaResetObserver: NSObjectProtocol?
  private var classroomWatchdogTimer: DispatchSourceTimer?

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

    Events("onMicChunk", "onPlaybackFinished", "onDuplexError", "onClassroomMetrics", "onClassroomTranscript", "onClassroomStateChange")

    OnDestroy {
      self.audioQueue.sync {
        self.teardownLocked(deactivateSession: true)
      }
      self.classroomQueue.sync {
        _ = self.stopClassroomLocked()
      }
      DispatchQueue.main.async {
        EduPiQuickLookPresenter.dismissActiveIfNeeded()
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

    // MARK: - M45/M55 0-Token Classroom Acoustic DSP + On-Device Speech + 2-Minute Safe-Slice Long Recorder

    AsyncFunction("startClassroomMonitor") { (sessionId: String, enableOnDeviceSpeech: Bool, promise: Promise) in
      self.classroomQueue.async {
        let res = self.startClassroomLocked(sessionId: sessionId, enableSpeech: enableOnDeviceSpeech)
        promise.resolve(res)
      }
    }

    Function("setClassroomMetadata") { (lessonTitle: String, subject: String, className: String) in
      self.classroomQueue.async {
        self.classroomLessonTitle = lessonTitle
        self.classroomSubject = subject
        self.classroomClassName = className
        if self.classroomRunning {
          self.persistClassroomManifestLocked(status: "recording")
        }
      }
    }

    Function("getClassroomMonitorState") { () -> [String: Any] in
      return self.classroomQueue.sync {
        return self.buildClassroomStateSnapshotLocked()
      }
    }

    Function("listRecoverableClassroomSessions") { () -> [[String: Any]] in
      return self.classroomQueue.sync {
        return self.listRecoverableClassroomSessionsLocked()
      }
    }

    Function("listAllLocalClassroomSessions") { () -> [[String: Any]] in
      return self.classroomQueue.sync {
        return self.listAllLocalClassroomSessionsLocked()
      }
    }

    Function("discardClassroomSession") { (sessionId: String) -> Bool in
      return self.classroomQueue.sync {
        return self.discardClassroomSessionLocked(sessionId: sessionId)
      }
    }

    AsyncFunction("rotateClassroomSlice") { (promise: Promise) in
      self.classroomQueue.async {
        let count = self.rotateClassroomSliceLocked()
        promise.resolve(["ok": self.classroomRunning, "sliceCount": count])
      }
    }

    AsyncFunction("stopClassroomMonitor") { (promise: Promise) in
      self.classroomQueue.async {
        let res = self.stopClassroomLocked()
        promise.resolve(res)
      }
    }

    // MARK: - M62 Native Cookie-Aware WebView File Downloader (for User-Initiated Downloads in In-App Browser)

    AsyncFunction("downloadFileWithWebViewCookies") { (rawUrl: String, referer: String, suggestedName: String, promise: Promise) in
      let trimmedUrl = rawUrl.trimmingCharacters(in: .whitespacesAndNewlines)
      guard let url = URL(string: trimmedUrl),
            let scheme = url.scheme?.lowercased(),
            (scheme == "https" || scheme == "http") else {
        promise.resolve(["ok": false, "error": "仅支持下载 http/https 文件链接"])
        return
      }

      DispatchQueue.main.async {
        let store = WKWebsiteDataStore.default().httpCookieStore
        store.getAllCookies { cookies in
          let mobileSafariUA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
          let delegate = WebViewCookieRedirectDelegate(cookies: cookies, userAgent: mobileSafariUA)
          let cfg = URLSessionConfiguration.ephemeral
          cfg.httpShouldSetCookies = false
          cfg.timeoutIntervalForRequest = 30
          cfg.timeoutIntervalForResource = 75

          var req = URLRequest(url: url)
          req.httpMethod = "GET"
          req.setValue(mobileSafariUA, forHTTPHeaderField: "User-Agent")
          let cleanRef = referer.trimmingCharacters(in: .whitespacesAndNewlines)
          if let refUrl = URL(string: cleanRef),
             let refScheme = refUrl.scheme?.lowercased(),
             (refScheme == "https" || refScheme == "http") {
            req.setValue(cleanRef, forHTTPHeaderField: "Referer")
          }
          delegate.applyCookies(to: &req)

          let session = URLSession(configuration: cfg, delegate: delegate, delegateQueue: nil)
          let task = session.downloadTask(with: req) { tempUrl, response, error in
            defer { session.finishTasksAndInvalidate() }
            if let error = error {
              promise.resolve(["ok": false, "error": "下载失败：\(error.localizedDescription)"])
              return
            }
            guard let tempUrl = tempUrl, let httpResp = response as? HTTPURLResponse else {
              promise.resolve(["ok": false, "error": "未收到有效下载响应"])
              return
            }
            if httpResp.statusCode < 200 || httpResp.statusCode >= 300 {
              promise.resolve(["ok": false, "error": "下载被拒绝（HTTP \(httpResp.statusCode)），请确认已在当前页面登录"])
              return
            }

            let rawContentType = (httpResp.value(forHTTPHeaderField: "Content-Type") ?? httpResp.mimeType ?? "application/octet-stream")
            let mimeType = rawContentType.split(separator: ";").first.map { String($0).trimmingCharacters(in: .whitespacesAndNewlines).lowercased() } ?? "application/octet-stream"
            if mimeType == "text/html" || mimeType == "application/xhtml+xml" {
              promise.resolve(["ok": false, "error": "当前链接返回的是网页而非文件，请先在页面中完成登录或确认后重试"])
              return
            }

            // Parse RFC 5987 filename*=UTF-8''... or standard filename="..."
            let disposition = httpResp.value(forHTTPHeaderField: "Content-Disposition") ?? ""
            var parsedName = Self.extractFilenameFromContentDisposition(disposition)
            if parsedName.isEmpty, let sug = httpResp.suggestedFilename, !sug.isEmpty, sug.lowercased() != "unknown" {
              parsedName = sug
            }
            if parsedName.isEmpty {
              parsedName = suggestedName.trimmingCharacters(in: .whitespacesAndNewlines)
            }
            if parsedName.isEmpty {
              parsedName = url.lastPathComponent
            }
            parsedName = Self.sanitizeDownloadFilename(parsedName, mimeType: mimeType)

            do {
              let attrs = try FileManager.default.attributesOfItem(atPath: tempUrl.path)
              let sizeBytes = (attrs[.size] as? NSNumber)?.intValue ?? 0
              if sizeBytes <= 0 {
                promise.resolve(["ok": false, "error": "下载的文件为空"])
                return
              }
              if sizeBytes > 60 * 1024 * 1024 {
                promise.resolve(["ok": false, "error": "文件超过 60MB 上限，请改用 Safari 下载"])
                return
              }
              guard let cacheRoot = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
                promise.resolve(["ok": false, "error": "无法访问本地缓存目录"])
                return
              }
              let folder = cacheRoot
                .appendingPathComponent("edupi-browser-downloads", isDirectory: true)
                .appendingPathComponent(String(UUID().uuidString.prefix(10)), isDirectory: true)
              try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
              let destUrl = folder.appendingPathComponent(parsedName)
              try? FileManager.default.removeItem(at: destUrl)
              try FileManager.default.moveItem(at: tempUrl, to: destUrl)
              promise.resolve([
                "ok": true,
                "uri": destUrl.absoluteString,
                "fileName": parsedName,
                "mimeType": mimeType,
                "sizeBytes": sizeBytes,
              ])
            } catch {
              promise.resolve(["ok": false, "error": "保存下载文件失败：\(error.localizedDescription)"])
            }
          }
          task.resume()
        }
      }
    }

    AsyncFunction("saveBase64FileToCache") { (rawBase64: String, rawFileName: String, rawMimeType: String, promise: Promise) in
      var b64 = rawBase64.trimmingCharacters(in: .whitespacesAndNewlines)
      if let commaIdx = b64.firstIndex(of: ","), b64.prefix(80).contains("base64") {
        b64 = String(b64[b64.index(after: commaIdx)...])
      }
      guard let data = Data(base64Encoded: b64, options: .ignoreUnknownCharacters), !data.isEmpty else {
        promise.resolve(["ok": false, "error": "文件内容无效"])
        return
      }
      if data.count > 40 * 1024 * 1024 {
        promise.resolve(["ok": false, "error": "文件过大（超过 40MB）"])
        return
      }
      let mime = rawMimeType.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
      let cleanName = Self.sanitizeDownloadFilename(rawFileName, mimeType: mime.isEmpty ? "application/octet-stream" : mime)
      do {
        guard let cacheRoot = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
          promise.resolve(["ok": false, "error": "无法访问本地缓存目录"])
          return
        }
        let folder = cacheRoot
          .appendingPathComponent("edupi-browser-downloads", isDirectory: true)
          .appendingPathComponent(String(UUID().uuidString.prefix(10)), isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let destUrl = folder.appendingPathComponent(cleanName)
        try data.write(to: destUrl, options: .atomic)
        promise.resolve([
          "ok": true,
          "uri": destUrl.absoluteString,
          "fileName": cleanName,
          "mimeType": mime.isEmpty ? "application/octet-stream" : mime,
          "sizeBytes": data.count,
        ])
      } catch {
        promise.resolve(["ok": false, "error": "写入缓存文件失败：\(error.localizedDescription)"])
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

    // MARK: - Native QuickLook File Preview with Locked Navigation Bar

    AsyncFunction("previewLocalFile") { (uri: String, title: String?, promise: Promise) in
      DispatchQueue.main.async {
        EduPiQuickLookPresenter.present(rawUri: uri, title: title, promise: promise)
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

  // MARK: - M45/M55 Classroom Acoustic DSP + On-Device Speech + Self-Healing Long-Recording Engine

  private func combinedClassroomTranscriptLocked() -> String {
    if classroomCurrentPartial.isEmpty {
      return classroomCommittedTranscript
    }
    if classroomCommittedTranscript.isEmpty {
      return classroomCurrentPartial
    }
    return "\(classroomCommittedTranscript)\n\(classroomCurrentPartial)"
  }

  private func commitCurrentSpeechPartialLocked() {
    let partial = classroomCurrentPartial.trimmingCharacters(in: .whitespacesAndNewlines)
    if !partial.isEmpty {
      classroomCommittedTranscript = classroomCommittedTranscript.isEmpty
        ? partial
        : "\(classroomCommittedTranscript)\n\(partial)"
    }
    classroomCurrentPartial = ""
  }

  private func buildClassroomAcousticsLocked(elapsedSec: Int) -> [String: Any] {
    let teacher = classroomModeCounts["teacher"] ?? 0
    let student = classroomModeCounts["student"] ?? 0
    let discuss = classroomModeCounts["discuss"] ?? 0
    let silence = classroomModeCounts["silence"] ?? 0
    let totalTicks = max(1, teacher + student + discuss + silence)
    return [
      "durationSec": max(1, elapsedSec),
      "teacherSpeakPct": Int((Double(teacher) / Double(totalTicks) * 100.0).rounded()),
      "studentTurnPct": Int((Double(student) / Double(totalTicks) * 100.0).rounded()),
      "choralOrDiscussPct": Int((Double(discuss) / Double(totalTicks) * 100.0).rounded()),
      "silenceThinkPct": Int((Double(silence) / Double(totalTicks) * 100.0).rounded()),
      "waitTimeCount": classroomWaitTimeCount,
      "longestTeacherMonologueSec": classroomLongestMonologueSec,
      "timelineBins": classroomTimelineBins,
    ]
  }

  private func buildClassroomStateSnapshotLocked() -> [String: Any] {
    let now = Date().timeIntervalSince1970
    let elapsed = classroomRunning ? max(0, Int(now - classroomStartAt)) : 0
    return [
      "running": classroomRunning,
      "sessionId": classroomSessionId,
      "lessonTitle": classroomLessonTitle,
      "subject": classroomSubject,
      "className": classroomClassName,
      "elapsedSec": elapsed,
      "sliceCount": classroomSliceUris.count,
      "sliceUris": classroomSliceUris,
      "transcript": combinedClassroomTranscriptLocked(),
      "acoustics": buildClassroomAcousticsLocked(elapsedSec: elapsed),
      "interrupted": classroomInterrupted,
      "recoveryCount": classroomRecoveryCount,
      "onDeviceSpeechSupported": classroomOnDeviceSpeechSupported,
      "lastError": classroomLastError,
    ]
  }

  private func persistClassroomManifestLocked(status: String) {
    guard let dir = classroomSliceDir, !classroomSessionId.isEmpty else { return }
    let now = Date().timeIntervalSince1970
    let elapsed = max(1, Int(now - classroomStartAt))
    let payload: [String: Any] = [
      "version": 1,
      "sessionId": classroomSessionId,
      "status": status,
      "lessonTitle": classroomLessonTitle.isEmpty ? "本节课堂实录" : classroomLessonTitle,
      "subject": classroomSubject,
      "className": classroomClassName,
      "startedAt": classroomStartAt,
      "updatedAt": now,
      "elapsedSec": elapsed,
      "sliceUris": classroomSliceUris,
      "transcript": combinedClassroomTranscriptLocked(),
      "acoustics": buildClassroomAcousticsLocked(elapsedSec: elapsed),
      "recoveryCount": classroomRecoveryCount,
    ]
    let manifestUrl = dir.appendingPathComponent("manifest.json")
    if let data = try? JSONSerialization.data(withJSONObject: payload, options: []) {
      try? data.write(to: manifestUrl, options: .atomic)
    }
  }

  private func listAllLocalClassroomSessionsLocked() -> [[String: Any]] {
    let fm = FileManager.default
    guard let docs = fm.urls(for: .documentDirectory, in: .userDomainMask).first else { return [] }
    let rootDir = docs.appendingPathComponent("edupi-classroom-slices", isDirectory: true)
    guard let dirs = try? fm.contentsOfDirectory(
      at: rootDir,
      includingPropertiesForKeys: [.isDirectoryKey],
      options: [.skipsHiddenFiles]
    ) else {
      return []
    }
    let allowedAudioExts: Set<String> = ["m4a", "caf", "aac", "wav", "mp3"]
    var out: [[String: Any]] = []
    for dir in dirs {
      let isDir = (try? dir.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
      if !isDir { continue }

      let manifestUrl = dir.appendingPathComponent("manifest.json")
      var manifestObj: [String: Any] = [:]
      if let data = try? Data(contentsOf: manifestUrl),
         let parsed = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
        manifestObj = parsed
      }

      let sid = (manifestObj["sessionId"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? dir.lastPathComponent
      if classroomRunning && sid == classroomSessionId { continue }

      // Always scan live directory files instead of trusting manifest sliceUris!
      // On iOS TestFlight / App Store updates, the sandbox container UUID changes while Documents/ is preserved,
      // which invalidates old absolute file:// paths saved inside manifest.json.
      guard let children = try? fm.contentsOfDirectory(
        at: dir,
        includingPropertiesForKeys: [.fileSizeKey, .creationDateKey, .contentModificationDateKey],
        options: [.skipsHiddenFiles]
      ) else {
        continue
      }

      var validFiles: [(url: URL, size: Int64, createdAt: Double, modifiedAt: Double)] = []
      for fileUrl in children {
        let ext = fileUrl.pathExtension.lowercased()
        if !allowedAudioExts.contains(ext) { continue }
        let vals = try? fileUrl.resourceValues(forKeys: [.fileSizeKey, .creationDateKey, .contentModificationDateKey])
        let attrs = try? fm.attributesOfItem(atPath: fileUrl.path)
        let size = Int64(vals?.fileSize ?? ((attrs?[.size] as? NSNumber)?.intValue ?? 0))
        if size <= 512 { continue }
        let cDate = vals?.creationDate ?? (attrs?[.creationDate] as? Date) ?? Date()
        let mDate = vals?.contentModificationDate ?? (attrs?[.modificationDate] as? Date) ?? cDate
        validFiles.append((fileUrl, size, cDate.timeIntervalSince1970, mDate.timeIntervalSince1970))
      }
      if validFiles.isEmpty { continue }

      validFiles.sort { $0.url.lastPathComponent.localizedStandardCompare($1.url.lastPathComponent) == .orderedAscending }

      let freshUris = validFiles.map { $0.url.absoluteString }
      let totalBytes = validFiles.reduce(Int64(0)) { $0 + $1.size }
      let earliestTs = validFiles.map { $0.createdAt }.min() ?? Date().timeIntervalSince1970
      let latestTs = validFiles.map { $0.modifiedAt }.max() ?? earliestTs

      let manifestStarted = (manifestObj["startedAt"] as? Double) ?? 0
      let manifestUpdated = (manifestObj["updatedAt"] as? Double) ?? 0
      let startedAt = manifestStarted > 0 ? manifestStarted : earliestTs
      let updatedAt = manifestUpdated > 0 ? manifestUpdated : latestTs
      let manifestElapsed = (manifestObj["elapsedSec"] as? Int)
        ?? Int((manifestObj["elapsedSec"] as? Double) ?? 0)
      let inferredElapsed = max(validFiles.count * 120, Int(max(1, updatedAt - startedAt)))
      let elapsedSec = manifestElapsed > 0 ? manifestElapsed : inferredElapsed
      let status = (manifestObj["status"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "completed"

      var obj = manifestObj
      obj["sessionId"] = sid
      obj["status"] = status
      obj["lessonTitle"] = (manifestObj["lessonTitle"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "本节课堂实录"
      obj["subject"] = (manifestObj["subject"] as? String) ?? ""
      obj["className"] = (manifestObj["className"] as? String) ?? ""
      obj["startedAt"] = startedAt
      obj["updatedAt"] = updatedAt
      obj["elapsedSec"] = elapsedSec
      obj["sliceUris"] = freshUris
      obj["sliceCount"] = freshUris.count
      obj["totalBytes"] = totalBytes
      obj["transcript"] = (manifestObj["transcript"] as? String) ?? ""
      obj["recoveryCount"] = (manifestObj["recoveryCount"] as? Int) ?? 0
      if obj["acoustics"] == nil {
        obj["acoustics"] = [
          "durationSec": elapsedSec,
          "teacherSpeakPct": 0,
          "studentTurnPct": 0,
          "choralOrDiscussPct": 0,
          "silenceThinkPct": 0,
          "waitTimeCount": 0,
          "longestTeacherMonologueSec": 0,
          "timelineBins": [],
        ]
      }
      out.append(obj)
    }
    out.sort {
      let a = ($0["updatedAt"] as? Double) ?? 0
      let b = ($1["updatedAt"] as? Double) ?? 0
      return a > b
    }
    return out
  }

  private func listRecoverableClassroomSessionsLocked() -> [[String: Any]] {
    return listAllLocalClassroomSessionsLocked().filter {
      (($0["status"] as? String) ?? "") == "recording"
    }
  }

  private func discardClassroomSessionLocked(sessionId: String) -> Bool {
    let safeId = sessionId.replacingOccurrences(of: "[^A-Za-z0-9_-]", with: "_", options: .regularExpression)
    if safeId.isEmpty || (classroomRunning && safeId == classroomSessionId) {
      return false
    }
    let fm = FileManager.default
    guard let docs = fm.urls(for: .documentDirectory, in: .userDomainMask).first else { return false }
    let targetDir = docs.appendingPathComponent("edupi-classroom-slices/\(safeId)", isDirectory: true)
    guard fm.fileExists(atPath: targetDir.path) else { return false }
    do {
      try fm.removeItem(at: targetDir)
      return true
    } catch {
      return false
    }
  }

  private func configureClassroomAudioSessionLocked() throws {
    let session = AVAudioSession.sharedInstance()
    // CRITICAL FOR LONG BACKGROUND RECORDING ON iOS:
    // Do NOT set `.mixWithOthers`! Apple's background audio session rules only guarantee
    // sustained locked-screen recording and proper interruption recovery for non-mixing
    // recording/playAndRecord sessions.
    let options: AVAudioSession.CategoryOptions = [
      .defaultToSpeaker,
      .allowBluetooth,
      .allowBluetoothA2DP,
    ]
    try session.setCategory(.playAndRecord, mode: .measurement, options: options)
    try? session.setPreferredIOBufferDuration(0.05)
    try session.setActive(true, options: [])
  }

  private func openNextClassroomSliceLocked(inputSampleRate: Double) {
    // Close prior file cleanly so its MOOV/AAC container flushes completely to disk
    classroomSliceFile = nil
    classroomSliceConverter = nil
    classroomSliceConverterSig = ""
    guard let dir = classroomSliceDir else { return }

    classroomSliceIndex += 1
    let safeSr = inputSampleRate > 0 ? inputSampleRate : 44100.0
    let aacFileName = String(format: "slice_%03d.m4a", classroomSliceIndex)
    let aacUrl = dir.appendingPathComponent(aacFileName)

    // Attempt 1 (Primary — 16kHz 24kbps mono AAC, ~180 KB/min, ~8 MB for 45 min, universal on all iPhones)
    // Attempt 2 (Fallback — 16kHz 32kbps mono AAC)
    // Attempt 3 (Fallback — native sample rate 64kbps mono AAC)
    let attempts: [(url: URL, targetRate: Double, settings: [String: Any])] = [
      (
        aacUrl,
        16000.0,
        [
          AVFormatIDKey: kAudioFormatMPEG4AAC,
          AVSampleRateKey: 16000.0,
          AVNumberOfChannelsKey: 1,
          AVEncoderBitRateKey: 24000,
        ]
      ),
      (
        aacUrl,
        16000.0,
        [
          AVFormatIDKey: kAudioFormatMPEG4AAC,
          AVSampleRateKey: 16000.0,
          AVNumberOfChannelsKey: 1,
          AVEncoderBitRateKey: 32000,
        ]
      ),
      (
        aacUrl,
        safeSr,
        [
          AVFormatIDKey: kAudioFormatMPEG4AAC,
          AVSampleRateKey: safeSr,
          AVNumberOfChannelsKey: 1,
          AVEncoderBitRateKey: 64000,
        ]
      ),
      (
        dir.appendingPathComponent(String(format: "slice_%03d.caf", classroomSliceIndex)),
        16000.0,
        [
          AVFormatIDKey: kAudioFormatLinearPCM,
          AVSampleRateKey: 16000.0,
          AVNumberOfChannelsKey: 1,
          AVLinearPCMBitDepthKey: 16,
          AVLinearPCMIsFloatKey: false,
          AVLinearPCMIsBigEndianKey: false,
        ]
      ),
    ]

    var lastErr: Error?
    for attempt in attempts {
      guard let targetFmt = AVAudioFormat(
        commonFormat: .pcmFormatFloat32,
        sampleRate: attempt.targetRate,
        channels: 1,
        interleaved: false
      ) else { continue }
      try? FileManager.default.removeItem(at: attempt.url)
      do {
        classroomSliceFile = try AVAudioFile(
          forWriting: attempt.url,
          settings: attempt.settings,
          commonFormat: .pcmFormatFloat32,
          interleaved: false
        )
        classroomSliceTargetFormat = targetFmt
        classroomSliceUris.append(attempt.url.absoluteString)
        classroomSliceStartAt = Date().timeIntervalSince1970
        classroomSliceWriteErrorCount = 0
        classroomLastError = ""
        persistClassroomManifestLocked(status: "recording")
        return
      } catch {
        lastErr = error
      }
    }

    classroomSliceFile = nil
    classroomSliceTargetFormat = nil
    classroomLastError = lastErr?.localizedDescription ?? "音频切片文件创建失败"
    sendEvent("onClassroomStateChange", [
      "event": "slice_error",
      "interrupted": classroomInterrupted,
      "recoveryCount": classroomRecoveryCount,
      "message": classroomLastError,
    ])
  }

  private func writeClassroomSliceBufferLocked(_ buffer: AVAudioPCMBuffer) {
    guard let file = classroomSliceFile, let targetFmt = classroomSliceTargetFormat else { return }
    let inFmt = buffer.format
    guard inFmt.sampleRate > 0, buffer.frameLength > 0 else { return }

    let needsConvert =
      abs(inFmt.sampleRate - targetFmt.sampleRate) > 1.0 ||
      inFmt.channelCount != targetFmt.channelCount ||
      inFmt.commonFormat != targetFmt.commonFormat ||
      inFmt.isInterleaved != targetFmt.isInterleaved

    do {
      if !needsConvert {
        try file.write(from: buffer)
      } else {
        let sig = "\(inFmt.sampleRate)_\(inFmt.channelCount)_\(inFmt.commonFormat.rawValue)_\(inFmt.isInterleaved)->\(targetFmt.sampleRate)"
        if classroomSliceConverter == nil || classroomSliceConverterSig != sig {
          classroomSliceConverter = AVAudioConverter(from: inFmt, to: targetFmt)
          classroomSliceConverterSig = sig
        }
        guard let converter = classroomSliceConverter else { return }
        let ratio = targetFmt.sampleRate / inFmt.sampleRate
        let outCapacity = max(1, AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 64)
        guard let converted = AVAudioPCMBuffer(pcmFormat: targetFmt, frameCapacity: outCapacity) else {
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
        try file.write(from: converted)
      }
    } catch {
      classroomSliceWriteErrorCount += 1
      classroomLastError = error.localizedDescription
      if classroomSliceWriteErrorCount >= 3 {
        // Rotate cleanly to a fresh slice file so one corrupted write never ruins the remaining class
        openNextClassroomSliceLocked(inputSampleRate: inFmt.sampleRate)
      }
    }
  }

  private func rotateClassroomSliceLocked() -> Int {
    guard classroomRunning, let eng = classroomEngine else { return classroomSliceUris.count }
    let sr = eng.inputNode.outputFormat(forBus: 0).sampleRate
    openNextClassroomSliceLocked(inputSampleRate: sr > 0 ? sr : 44100.0)
    return classroomSliceUris.count
  }

  private func scheduleSpeechRestartLocked(delay: TimeInterval) {
    guard classroomRunning, classroomSpeechEnabled, !classroomInterrupted else { return }
    if classroomSpeechRestartPending { return }
    classroomSpeechRestartPending = true
    let gen = classroomSpeechGeneration
    classroomQueue.asyncAfter(deadline: .now() + delay) { [weak self] in
      guard let self = self else { return }
      self.classroomSpeechRestartPending = false
      guard self.classroomRunning,
            self.classroomSpeechEnabled,
            !self.classroomInterrupted,
            gen == self.classroomSpeechGeneration,
            self.classroomSpeechTask == nil else {
        return
      }
      self.startSpeechSegmentLocked()
    }
  }

  private func startSpeechSegmentLocked() {
    classroomSpeechGeneration += 1
    let gen = classroomSpeechGeneration
    classroomSpeechRestartPending = false

    classroomSpeechRequest?.endAudio()
    classroomSpeechTask?.cancel()
    classroomSpeechRequest = nil
    classroomSpeechTask = nil

    guard classroomRunning, classroomSpeechEnabled, !classroomInterrupted else { return }
    if classroomSpeechRecognizer == nil {
      classroomSpeechRecognizer = SFSpeechRecognizer(locale: Locale(identifier: "zh-CN"))
    }
    guard let recognizer = classroomSpeechRecognizer, recognizer.isAvailable else {
      scheduleSpeechRestartLocked(delay: 3.0)
      return
    }
    let req = SFSpeechAudioBufferRecognitionRequest()
    req.shouldReportPartialResults = true
    if #available(iOS 13.0, *) {
      if recognizer.supportsOnDeviceRecognition {
        req.requiresOnDeviceRecognition = true
      }
    }
    classroomSpeechRequest = req
    classroomSpeechSegStartAt = Date().timeIntervalSince1970
    let onDeviceFlag: Bool = {
      if #available(iOS 13.0, *) { return recognizer.supportsOnDeviceRecognition }
      return false
    }()

    classroomSpeechTask = recognizer.recognitionTask(with: req) { [weak self] result, error in
      guard let self = self else { return }
      self.classroomQueue.async {
        guard self.classroomRunning, gen == self.classroomSpeechGeneration else { return }
        if let res = result {
          let segText = res.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
          self.classroomSpeechErrorStreak = 0
          if res.isFinal {
            if !segText.isEmpty {
              self.classroomCommittedTranscript = self.classroomCommittedTranscript.isEmpty
                ? segText
                : "\(self.classroomCommittedTranscript)\n\(segText)"
            }
            self.classroomCurrentPartial = ""
            self.classroomSpeechTask = nil
            self.classroomSpeechRequest = nil
            self.sendEvent("onClassroomTranscript", [
              "text": self.classroomCommittedTranscript,
              "delta": segText,
              "isFinal": true,
              "onDevice": onDeviceFlag,
            ])
            // Seamlessly spin up next recognition segment so long lessons never go silent!
            self.scheduleSpeechRestartLocked(delay: 0.35)
            return
          } else {
            self.classroomCurrentPartial = segText
            let combined = self.combinedClassroomTranscriptLocked()
            self.sendEvent("onClassroomTranscript", [
              "text": combined,
              "delta": segText,
              "isFinal": false,
              "onDevice": onDeviceFlag,
            ])
          }
        }
        if error != nil {
          self.commitCurrentSpeechPartialLocked()
          self.classroomSpeechTask = nil
          self.classroomSpeechRequest = nil
          self.classroomSpeechErrorStreak += 1
          // Gentle capped backoff handles silence timeout (1110) or transient background throttling without busy-looping
          let delay = min(4.0, 0.6 * Double(min(7, self.classroomSpeechErrorStreak)))
          self.scheduleSpeechRestartLocked(delay: delay)
        }
      }
    }
  }

  private func removeClassroomObserversLocked() {
    if let timer = classroomWatchdogTimer {
      timer.setEventHandler {}
      timer.cancel()
      classroomWatchdogTimer = nil
    }
    let nc = NotificationCenter.default
    if let obs = classroomInterruptionObserver {
      nc.removeObserver(obs)
      classroomInterruptionObserver = nil
    }
    if let obs = classroomRouteObserver {
      nc.removeObserver(obs)
      classroomRouteObserver = nil
    }
    if let obs = classroomConfigChangeObserver {
      nc.removeObserver(obs)
      classroomConfigChangeObserver = nil
    }
    if let obs = classroomMediaResetObserver {
      nc.removeObserver(obs)
      classroomMediaResetObserver = nil
    }
  }

  private func bindEngineConfigObserverLocked(for engine: AVAudioEngine) {
    let nc = NotificationCenter.default
    if let obs = classroomConfigChangeObserver {
      nc.removeObserver(obs)
      classroomConfigChangeObserver = nil
    }
    classroomConfigChangeObserver = nc.addObserver(
      forName: NSNotification.Name.AVAudioEngineConfigurationChange,
      object: engine,
      queue: nil
    ) { [weak self] _ in
      guard let self = self else { return }
      self.classroomQueue.async {
        guard self.classroomRunning, !self.classroomInterrupted else { return }
        self.recoverClassroomEngineLocked(reason: "engine_config_change")
      }
    }
  }

  private func installClassroomObserversLocked(for engine: AVAudioEngine) {
    removeClassroomObserversLocked()
    let nc = NotificationCenter.default

    // 1. Phone calls, alarms, Siri, WeChat voice playback, Camera launch ("拍板书")
    classroomInterruptionObserver = nc.addObserver(
      forName: AVAudioSession.interruptionNotification,
      object: nil,
      queue: nil
    ) { [weak self] note in
      guard let self = self,
            let info = note.userInfo,
            let typeVal = info[AVAudioSessionInterruptionTypeKey] as? UInt,
            let type = AVAudioSession.InterruptionType(rawValue: typeVal) else { return }
      self.classroomQueue.async {
        guard self.classroomRunning else { return }
        if type == .began {
          self.classroomInterrupted = true
          self.commitCurrentSpeechPartialLocked()
          self.classroomSpeechGeneration += 1
          self.classroomSpeechRequest?.endAudio()
          self.classroomSpeechTask?.cancel()
          self.classroomSpeechRequest = nil
          self.classroomSpeechTask = nil
          // Flush active slice file cleanly before iOS suspends audio hardware
          self.classroomSliceFile = nil
          self.persistClassroomManifestLocked(status: "recording")
          self.sendEvent("onClassroomStateChange", [
            "event": "interrupted",
            "interrupted": true,
            "recoveryCount": self.classroomRecoveryCount,
            "message": "系统音频被临时打断（来电/相机/通知），结束后将自动继续录制",
          ])
        } else if type == .ended {
          self.classroomInterrupted = false
          self.recoverClassroomEngineLocked(reason: "interruption_ended")
        }
      }
    }

    // 2. Bluetooth AirPods / wired headset plug/unplug / speaker route change
    classroomRouteObserver = nc.addObserver(
      forName: AVAudioSession.routeChangeNotification,
      object: nil,
      queue: nil
    ) { [weak self] note in
      guard let self = self,
            let info = note.userInfo,
            let reasonVal = info[AVAudioSessionRouteChangeReasonKey] as? UInt,
            let reason = AVAudioSession.RouteChangeReason(rawValue: reasonVal) else { return }
      // Ignore our own category setup events to prevent loops
      if reason == .categoryChange || reason == .noSuitableRouteForCategory { return }
      self.classroomQueue.async {
        guard self.classroomRunning, !self.classroomInterrupted else { return }
        self.recoverClassroomEngineLocked(reason: "route_change")
      }
    }

    // 3. Hardware sample rate / channel count / AVAudioEngine configuration change
    bindEngineConfigObserverLocked(for: engine)

    // 4. CoreAudio daemon reset during very long sessions
    classroomMediaResetObserver = nc.addObserver(
      forName: AVAudioSession.mediaServicesWereResetNotification,
      object: nil,
      queue: nil
    ) { [weak self] _ in
      guard let self = self else { return }
      self.classroomQueue.async {
        guard self.classroomRunning else { return }
        self.classroomInterrupted = false
        self.recoverClassroomEngineLocked(reason: "media_services_reset")
      }
    }

    // 5. 2-second watchdog timer: catches silent pauses (e.g., returning from camera "拍板书" without .ended)
    // and keeps the Lock Screen Live Activity ticking natively even while JS is suspended!
    let timer = DispatchSource.makeTimerSource(queue: classroomQueue)
    timer.schedule(deadline: .now() + 2.0, repeating: 2.0)
    timer.setEventHandler { [weak self] in
      guard let self = self, self.classroomRunning else { return }
      let now = Date().timeIntervalSince1970

      if !self.classroomInterrupted {
        if let eng = self.classroomEngine {
          if !eng.isRunning {
            self.recoverClassroomEngineLocked(reason: "watchdog_restart")
          }
        } else {
          self.recoverClassroomEngineLocked(reason: "watchdog_missing_engine")
        }

        if self.classroomSpeechEnabled && self.classroomSpeechTask == nil && !self.classroomSpeechRestartPending {
          self.startSpeechSegmentLocked()
        }
      }

      // Native Lock Screen / Dynamic Island Live Activity heartbeat every 15s (works when screen is locked!)
      if now - self.classroomLastLiveActivityAt >= 15.0 {
        self.classroomLastLiveActivityAt = now
        let elapsed = max(0, Int(now - self.classroomStartAt))
        let mins = elapsed / 60
        let secs = elapsed % 60
        let clockStr = String(format: "%02d:%02d", mins, secs)
        let titleBase = self.classroomLessonTitle.isEmpty ? "课堂实录" : self.classroomLessonTitle
        let taskTitle = self.classroomClassName.isEmpty ? titleBase : "\(self.classroomClassName) · \(titleBase)"
        let stepText = self.classroomInterrupted
          ? "音频临时中断 · 等待自动恢复 (\(clockStr))"
          : "息屏稳态录制 · 已录 \(clockStr) · \(self.classroomSliceUris.count) 段"
        _ = self.invokeLiveActivityBridge([
          "command": "startOrUpdate",
          "sessionId": self.classroomSessionId,
          "activityKind": "ai_task",
          "status": "running",
          "taskTitle": taskTitle,
          "stepText": stepText,
          "runnerLabel": "息屏实录",
          "progress": min(0.98, Double(elapsed) / 2700.0),
          "startedAtEpoch": self.classroomStartAt,
        ])
      }
    }
    timer.resume()
    classroomWatchdogTimer = timer
  }

  private func buildAndStartClassroomEngineLocked() throws -> (engine: AVAudioEngine, sampleRate: Double) {
    let eng = AVAudioEngine()
    let inputNode = eng.inputNode
    let hwFmt = inputNode.outputFormat(forBus: 0)
    guard hwFmt.sampleRate > 0 && hwFmt.channelCount > 0 else {
      throw NSError(domain: "EduPiClassroom", code: 2001, userInfo: [
        NSLocalizedDescriptionKey: "麦克风输入格式暂不可用"
      ])
    }

    inputNode.installTap(onBus: 0, bufferSize: 2048, format: nil) { [weak self] buffer, _ in
      guard let self = self else { return }
      self.classroomQueue.async {
        self.processClassroomAudioBufferLocked(buffer)
      }
    }

    eng.prepare()
    try eng.start()
    return (eng, hwFmt.sampleRate)
  }

  private func recoverClassroomEngineLocked(reason: String) {
    guard classroomRunning else { return }

    // Tear down old engine & speech cleanly without deactivating recording session
    commitCurrentSpeechPartialLocked()
    classroomSpeechGeneration += 1
    classroomSpeechRequest?.endAudio()
    classroomSpeechTask?.cancel()
    classroomSpeechRequest = nil
    classroomSpeechTask = nil

    if let oldEng = classroomEngine {
      oldEng.inputNode.removeTap(onBus: 0)
      oldEng.stop()
      oldEng.reset()
      classroomEngine = nil
    }
    classroomSliceFile = nil
    classroomSliceConverter = nil
    classroomSliceConverterSig = ""

    do {
      try configureClassroomAudioSessionLocked()
      let (newEng, sr) = try buildAndStartClassroomEngineLocked()
      classroomEngine = newEng
      bindEngineConfigObserverLocked(for: newEng)
      openNextClassroomSliceLocked(inputSampleRate: sr)
      classroomRecoveryCount += 1
      classroomLastError = ""
      if classroomSpeechEnabled {
        classroomSpeechErrorStreak = 0
        startSpeechSegmentLocked()
      }
      persistClassroomManifestLocked(status: "recording")
      sendEvent("onClassroomStateChange", [
        "event": "recovered",
        "reason": reason,
        "interrupted": false,
        "recoveryCount": classroomRecoveryCount,
        "sliceCount": classroomSliceUris.count,
        "message": "录音已自动恢复续录",
      ])
    } catch {
      classroomLastError = error.localizedDescription
      sendEvent("onClassroomStateChange", [
        "event": "recovery_failed",
        "reason": reason,
        "interrupted": classroomInterrupted,
        "recoveryCount": classroomRecoveryCount,
        "message": "录音恢复重试中：\(error.localizedDescription)",
      ])
    }
  }

  private func startClassroomLocked(sessionId: String, enableSpeech: Bool) -> [String: Any] {
    _ = stopClassroomLocked()

    // Ensure duplex call engine is stopped before claiming mic for classroom recording
    audioQueue.sync {
      self.teardownLocked(deactivateSession: false)
    }

    let safeId = sessionId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
      ? "cls-\(Int(Date().timeIntervalSince1970))"
      : sessionId.replacingOccurrences(of: "[^A-Za-z0-9_-]", with: "_", options: .regularExpression)

    let fm = FileManager.default
    guard let docs = fm.urls(for: .documentDirectory, in: .userDomainMask).first else {
      return ["ok": false, "error": "文档目录不可用"]
    }
    let sliceDir = docs.appendingPathComponent("edupi-classroom-slices/\(safeId)", isDirectory: true)
    try? fm.createDirectory(at: sliceDir, withIntermediateDirectories: true)

    do {
      try configureClassroomAudioSessionLocked()
    } catch {
      return ["ok": false, "error": "无法激活后台录音会话：\(error.localizedDescription)"]
    }

    // Pre-allocate FFT setup & Hann window ONCE per lesson (avoids 60,000+ allocs over 45 min!)
    let fftN = 1024
    classroomFftSetup = vDSP_create_fftsetup(vDSP_Length(10), FFTRadix(kFFTRadix2))
    classroomHannWindow = [Float](repeating: 0, count: fftN)
    vDSP_hann_window(&classroomHannWindow, vDSP_Length(fftN), Int32(vDSP_HANN_NORM))

    classroomSessionId = safeId
    classroomSliceDir = sliceDir
    classroomSliceUris = []
    classroomSliceIndex = 0
    classroomSliceWriteErrorCount = 0
    classroomStartAt = Date().timeIntervalSince1970
    classroomLastEmitAt = classroomStartAt
    classroomLastLiveActivityAt = classroomStartAt
    classroomSilenceStreakSec = 0
    classroomHadSpeech = false
    classroomCommittedTranscript = ""
    classroomCurrentPartial = ""
    classroomSpeechGeneration = 0
    classroomSpeechErrorStreak = 0
    classroomSpeechRestartPending = false
    classroomEnergySum = 0
    classroomLowSum = 0
    classroomMidSum = 0
    classroomHighSum = 0
    classroomCentroidSum = 0
    classroomFramesInSec = 0
    classroomModeCounts = ["teacher": 0, "student": 0, "discuss": 0, "silence": 0]
    classroomLongestMonologueSec = 0
    classroomMonologueStreakSec = 0
    classroomWaitTimeCount = 0
    classroomPrevWaitTime = false
    classroomTimelineBins = []
    classroomInterrupted = false
    classroomRecoveryCount = 0
    classroomLastError = ""
    classroomRunning = true

    let eng: AVAudioEngine
    let hwSampleRate: Double
    do {
      let built = try buildAndStartClassroomEngineLocked()
      eng = built.engine
      hwSampleRate = built.sampleRate
      classroomEngine = eng
    } catch {
      _ = stopClassroomLocked()
      return ["ok": false, "error": "启动课堂录音引擎失败：\(error.localizedDescription)"]
    }

    openNextClassroomSliceLocked(inputSampleRate: hwSampleRate)
    installClassroomObserversLocked(for: eng)

    // Configure Apple On-Device Chinese Speech Recognition (0 Token!)
    var onDeviceSupported = false
    var speechAuthGranted = false
    classroomSpeechEnabled = false
    if enableSpeech {
      let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "zh-CN"))
      classroomSpeechRecognizer = recognizer
      if #available(iOS 13.0, *) {
        onDeviceSupported = recognizer?.supportsOnDeviceRecognition ?? false
      }
      classroomOnDeviceSpeechSupported = onDeviceSupported
      let currentAuth = SFSpeechRecognizer.authorizationStatus()
      if currentAuth == .authorized {
        speechAuthGranted = true
        classroomSpeechEnabled = true
        startSpeechSegmentLocked()
      } else if currentAuth == .notDetermined {
        SFSpeechRecognizer.requestAuthorization { [weak self] status in
          guard let self = self else { return }
          self.classroomQueue.async {
            if status == .authorized && self.classroomRunning {
              self.classroomSpeechEnabled = true
              self.startSpeechSegmentLocked()
            }
          }
        }
      }
    } else {
      classroomOnDeviceSpeechSupported = false
    }

    persistClassroomManifestLocked(status: "recording")

    return [
      "ok": true,
      "sessionId": safeId,
      "sliceDir": sliceDir.absoluteString,
      "onDeviceSpeechSupported": onDeviceSupported,
      "speechAuthorized": speechAuthGranted,
      "sampleRate": hwSampleRate,
    ]
  }

  private func processClassroomAudioBufferLocked(_ buffer: AVAudioPCMBuffer) {
    guard classroomRunning, !classroomInterrupted else { return }
    let frames = Int(buffer.frameLength)
    guard frames > 0, let ch0 = buffer.floatChannelData?[0] else { return }
    let sr = buffer.format.sampleRate
    let now = Date().timeIntervalSince1970

    // 1. Feed on-device speech recognizer (0 Token) with proactive 50s rollover
    if classroomSpeechEnabled {
      classroomSpeechRequest?.append(buffer)
      let segAge = now - classroomSpeechSegStartAt
      if classroomSpeechTask != nil && segAge >= 50.0 {
        commitCurrentSpeechPartialLocked()
        startSpeechSegmentLocked()
      }
    }

    // 2. Write crash-safe 2-minute 16kHz/24kbps compressed .m4a audio slice
    writeClassroomSliceBufferLocked(buffer)
    if now - classroomSliceStartAt >= 120.0 {
      openNextClassroomSliceLocked(inputSampleRate: sr > 0 ? sr : 44100.0)
    }

    // 3. Pure on-device vDSP 0-Token Acoustic Analysis (reusing pre-allocated FFT setup!)
    var meanSq: Float = 0
    vDSP_measqv(ch0, 1, &meanSq, vDSP_Length(frames))
    let rms = sqrt(max(Double(meanSq), 1e-10))
    let db = max(-65.0, min(0.0, 20.0 * log10(rms)))

    let fftN = 1024
    let log2n = vDSP_Length(10)
    var lowEnergy: Double = 0
    var midEnergy: Double = 0
    var highEnergy: Double = 0
    var centroidHz: Double = 320

    if frames >= fftN, let fftSetup = classroomFftSetup, classroomHannWindow.count == fftN {
      var windowed = [Float](repeating: 0, count: fftN)
      vDSP_vmul(ch0, 1, classroomHannWindow, 1, &windowed, 1, vDSP_Length(fftN))

      let halfN = fftN / 2
      var real = [Float](repeating: 0, count: halfN)
      var imag = [Float](repeating: 0, count: halfN)
      var mags = [Float](repeating: 0, count: halfN)

      real.withUnsafeMutableBufferPointer { rPtr in
        imag.withUnsafeMutableBufferPointer { iPtr in
          var split = DSPSplitComplex(realp: rPtr.baseAddress!, imagp: iPtr.baseAddress!)
          windowed.withUnsafeBytes { rawBuf in
            let complexPtr = rawBuf.bindMemory(to: DSPComplex.self)
            vDSP_ctoz(complexPtr.baseAddress!, 2, &split, 1, vDSP_Length(halfN))
          }
          vDSP_fft_zrip(fftSetup, &split, 1, log2n, FFTDirection(FFT_FORWARD))
          vDSP_zvmags(&split, 1, &mags, 1, vDSP_Length(halfN))
        }
      }

      let binHz = sr / Double(fftN)
      var weightedFreqSum: Double = 0
      var totalMag: Double = 0
      for b in 1..<halfN {
        let freq = Double(b) * binHz
        if freq < 80 || freq > 3800 { continue }
        let m = Double(mags[b])
        totalMag += m
        weightedFreqSum += m * freq
        if freq < 260 {
          lowEnergy += m
        } else if freq < 900 {
          midEnergy += m
        } else {
          highEnergy += m
        }
      }
      if totalMag > 1e-9 {
        centroidHz = weightedFreqSum / totalMag
        lowEnergy /= totalMag
        midEnergy /= totalMag
        highEnergy /= totalMag
      }
    }

    classroomEnergySum += db
    classroomLowSum += lowEnergy
    classroomMidSum += midEnergy
    classroomHighSum += highEnergy
    classroomCentroidSum += centroidHz
    classroomFramesInSec += 1

    // Emit & natively aggregate acoustic summary at crisp 1Hz (survives JS sleep/lock!)
    if now - classroomLastEmitAt >= 1.0 && classroomFramesInSec > 0 {
      let count = Double(classroomFramesInSec)
      let avgDb = classroomEnergySum / count
      let avgLow = classroomLowSum / count
      let avgMid = classroomMidSum / count
      let avgHigh = classroomHighSum / count
      let avgCentroid = classroomCentroidSum / count

      classroomEnergySum = 0
      classroomLowSum = 0
      classroomMidSum = 0
      classroomHighSum = 0
      classroomCentroidSum = 0
      classroomFramesInSec = 0
      classroomLastEmitAt = now

      let mode: String
      if avgDb < -45.5 {
        mode = "silence"
        classroomSilenceStreakSec += 1
      } else {
        classroomHadSpeech = true
        classroomSilenceStreakSec = 0
        if avgDb > -30.5 && avgHigh > 0.34 {
          mode = "discuss"
        } else if avgCentroid > 860 && avgMid > 0.36 {
          mode = "student"
        } else {
          mode = "teacher"
        }
      }

      classroomModeCounts[mode] = (classroomModeCounts[mode] ?? 0) + 1
      if mode == "teacher" {
        classroomMonologueStreakSec += 1
        if classroomMonologueStreakSec > classroomLongestMonologueSec {
          classroomLongestMonologueSec = classroomMonologueStreakSec
        }
      } else {
        classroomMonologueStreakSec = 0
      }

      let isWaitTime = mode == "silence" && classroomHadSpeech && classroomSilenceStreakSec >= 3 && classroomSilenceStreakSec <= 25
      if isWaitTime && !classroomPrevWaitTime {
        classroomWaitTimeCount += 1
      }
      classroomPrevWaitTime = isWaitTime

      let participationScore: Int
      switch mode {
      case "discuss":
        participationScore = min(98, max(72, Int(78 + (avgDb + 35) * 1.1)))
      case "student":
        participationScore = min(95, max(68, Int(76 + avgMid * 22)))
      case "silence":
        participationScore = isWaitTime ? 64 : 28
      default:
        participationScore = min(70, max(38, Int(52 + (avgDb + 42) * 0.6)))
      }

      let elapsedSec = Int(now - classroomStartAt)
      let currentMinute = elapsedSec / 60
      let lastBinMinute = (classroomTimelineBins.last?["minute"] as? Int) ?? 0
      if currentMinute > lastBinMinute && classroomTimelineBins.count < 180 {
        classroomTimelineBins.append([
          "minute": currentMinute,
          "energyDb": (avgDb * 10).rounded() / 10,
          "participationScore": participationScore,
          "mode": mode,
        ])
      }

      sendEvent("onClassroomMetrics", [
        "elapsedSec": elapsedSec,
        "energyDb": (avgDb * 10).rounded() / 10,
        "spectralCentroidHz": avgCentroid.rounded(),
        "lowBandRatio": (avgLow * 100).rounded() / 100,
        "midBandRatio": (avgMid * 100).rounded() / 100,
        "highBandRatio": (avgHigh * 100).rounded() / 100,
        "mode": mode,
        "participationScore": participationScore,
        "isWaitTime": isWaitTime,
        "sliceCount": classroomSliceUris.count,
      ])
    }
  }

  private func stopClassroomLocked() -> [String: Any] {
    let wasRunning = classroomRunning
    classroomRunning = false
    classroomInterrupted = false

    removeClassroomObserversLocked()

    classroomSpeechGeneration += 1
    classroomSpeechRestartPending = false
    classroomSpeechRequest?.endAudio()
    classroomSpeechTask?.cancel()
    classroomSpeechRequest = nil
    classroomSpeechTask = nil
    classroomSpeechRecognizer = nil

    if let eng = classroomEngine {
      eng.inputNode.removeTap(onBus: 0)
      eng.stop()
      eng.reset()
      classroomEngine = nil
    }

    if let setup = classroomFftSetup {
      vDSP_destroy_fftsetup(setup)
      classroomFftSetup = nil
    }
    classroomHannWindow.removeAll(keepingCapacity: false)

    // Flush & close final audio slice cleanly
    classroomSliceFile = nil
    classroomSliceConverter = nil
    classroomSliceConverterSig = ""
    classroomSliceTargetFormat = nil

    let finalText = combinedClassroomTranscriptLocked()
    let elapsed = wasRunning ? max(1, Int(Date().timeIntervalSince1970 - classroomStartAt)) : 0
    let acoustics = buildClassroomAcousticsLocked(elapsedSec: elapsed)
    let uris = classroomSliceUris
    let sid = classroomSessionId
    let recoveries = classroomRecoveryCount
    let lastErr = classroomLastError

    if wasRunning {
      persistClassroomManifestLocked(status: "completed")
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    return [
      "ok": true,
      "sessionId": sid,
      "elapsedSec": elapsed,
      "sliceUris": uris,
      "finalTranscript": finalText,
      "acoustics": acoustics,
      "recoveryCount": recoveries,
      "lastError": lastErr,
    ]
  }

  private static func extractFilenameFromContentDisposition(_ header: String) -> String {
    guard !header.isEmpty else { return "" }
    // 1. RFC 5987: filename*=UTF-8''%E4%B8%AD%E6%96%87.docx
    if let range = header.range(of: #"filename\*\s*=\s*(?:UTF-8|utf-8)?''([^;]+)"#, options: .regularExpression) {
      let matched = String(header[range])
      if let sep = matched.range(of: "''") {
        let encoded = String(matched[sep.upperBound...]).trimmingCharacters(in: CharacterSet(charactersIn: " \"'\r\n"))
        if let decoded = encoded.removingPercentEncoding, !decoded.isEmpty {
          return decoded
        }
      }
    }
    // 2. Quoted or unquoted filename="..."
    if let range = header.range(of: #"filename\s*=\s*("[^"]+"|[^;]+)"#, options: .regularExpression) {
      let matched = String(header[range])
      if let eq = matched.firstIndex(of: "=") {
        let rawVal = String(matched[matched.index(after: eq)...]).trimmingCharacters(in: CharacterSet(charactersIn: " \"'\r\n"))
        if let decoded = rawVal.removingPercentEncoding, !decoded.isEmpty {
          return decoded
        }
        // Handle ISO-8859-1 transported UTF-8/GBK bytes common on Chinese web servers
        if let latinData = rawVal.data(using: .isoLatin1) {
          if let utf8 = String(data: latinData, encoding: .utf8), !utf8.isEmpty {
            return utf8
          }
          let gbkEnc = String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(CFStringEncoding(CFStringEncodings.GB_18030_2000.rawValue)))
          if let gbk = String(data: latinData, encoding: gbkEnc), !gbk.isEmpty {
            return gbk
          }
        }
        if !rawVal.isEmpty { return rawVal }
      }
    }
    return ""
  }

  private static func sanitizeDownloadFilename(_ raw: String, mimeType: String) -> String {
    let cleaned = raw
      .trimmingCharacters(in: .whitespacesAndNewlines)
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "\\", with: "_")
      .replacingOccurrences(of: "..", with: "_")
      .replacingOccurrences(of: ":", with: "_")
    var name = cleaned.isEmpty ? "试卷下载_\(Int(Date().timeIntervalSince1970))" : cleaned
    if name.count > 120 {
      let ext = (name as NSString).pathExtension
      let stem = String(((name as NSString).deletingPathExtension).prefix(100))
      name = ext.isEmpty ? stem : "\(stem).\(ext)"
    }
    let currentExt = (name as NSString).pathExtension.lowercased()
    if currentExt.isEmpty {
      let inferredExt: String
      if mimeType.contains("wordprocessingml") {
        inferredExt = "docx"
      } else if mimeType.contains("msword") {
        inferredExt = "doc"
      } else if mimeType.contains("pdf") {
        inferredExt = "pdf"
      } else if mimeType.contains("presentationml") {
        inferredExt = "pptx"
      } else if mimeType.contains("spreadsheetml") {
        inferredExt = "xlsx"
      } else if mimeType.contains("zip") {
        inferredExt = "zip"
      } else if mimeType.contains("png") {
        inferredExt = "png"
      } else if mimeType.contains("jpeg") || mimeType.contains("jpg") {
        inferredExt = "jpg"
      } else {
        inferredExt = "docx"
      }
      name = "\(name).\(inferredExt)"
    }
    return name
  }
}

private final class WebViewCookieRedirectDelegate: NSObject, URLSessionTaskDelegate {
  private var cookies: [HTTPCookie]
  private let userAgent: String

  init(cookies: [HTTPCookie], userAgent: String) {
    self.cookies = cookies
    self.userAgent = userAgent
    super.init()
  }

  func applyCookies(to request: inout URLRequest) {
    guard let url = request.url, let host = url.host?.lowercased() else { return }
    let path = url.path.isEmpty ? "/" : url.path
    let isSecure = url.scheme?.lowercased() == "https"
    let now = Date()

    let matching = cookies.filter { cookie in
      if let exp = cookie.expiresDate, exp < now { return false }
      if cookie.isSecure && !isSecure { return false }
      let cDomain = cookie.domain.lowercased()
      let domainMatches: Bool
      if cDomain.hasPrefix(".") {
        let bare = String(cDomain.dropFirst())
        domainMatches = host == bare || host.hasSuffix(cDomain)
      } else {
        domainMatches = host == cDomain || host.hasSuffix("." + cDomain)
      }
      if !domainMatches { return false }
      let cPath = cookie.path.isEmpty ? "/" : cookie.path
      if cPath == "/" { return true }
      let normalized = cPath.hasSuffix("/") ? cPath : cPath + "/"
      return path == cPath || path.hasPrefix(normalized)
    }

    if !matching.isEmpty {
      let headers = HTTPCookie.requestHeaderFields(with: matching)
      for (k, v) in headers {
        request.setValue(v, forHTTPHeaderField: k)
      }
    }
    if request.value(forHTTPHeaderField: "User-Agent") == nil {
      request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
    }
  }

  func urlSession(
    _ session: URLSession,
    task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) {
    if let respUrl = response.url {
      var stringHeaders: [String: String] = [:]
      for (k, v) in response.allHeaderFields {
        if let ks = k as? String, let vs = v as? String {
          stringHeaders[ks] = vs
        }
      }
      let fresh = HTTPCookie.cookies(withResponseHeaderFields: stringHeaders, for: respUrl)
      for c in fresh {
        cookies.removeAll { $0.name == c.name && $0.domain.lowercased() == c.domain.lowercased() && $0.path == c.path }
        cookies.append(c)
      }
    }
    var nextReq = request
    applyCookies(to: &nextReq)
    completionHandler(nextReq)
  }
}

// MARK: - Native QuickLook Presenter (Always-Visible Top Return & Share Bar)

private final class EduPiPreviewItem: NSObject, QLPreviewItem {
  let previewItemURL: URL?
  let previewItemTitle: String?

  init(url: URL, title: String) {
    self.previewItemURL = url
    self.previewItemTitle = title
    super.init()
  }
}

private final class LockedNavBarNavigationController: UINavigationController {
  weak var pinnedRootController: UIViewController?
  var pinnedLeftBarButtonItem: UIBarButtonItem?
  var pinnedRightBarButtonItem: UIBarButtonItem?

  override var isNavigationBarHidden: Bool {
    get { return false }
    set { super.setNavigationBarHidden(false, animated: false) }
  }

  override func setNavigationBarHidden(_ hidden: Bool, animated: Bool) {
    super.setNavigationBarHidden(false, animated: false)
    navigationBar.isHidden = false
    navigationBar.alpha = 1.0
    ensurePinnedButtons()
  }

  override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    super.setNavigationBarHidden(false, animated: false)
    navigationBar.isHidden = false
    navigationBar.alpha = 1.0
    ensurePinnedButtons()
  }

  override func viewWillLayoutSubviews() {
    super.viewWillLayoutSubviews()
    if navigationBar.isHidden || navigationBar.alpha < 1.0 {
      super.setNavigationBarHidden(false, animated: false)
      navigationBar.isHidden = false
      navigationBar.alpha = 1.0
    }
    ensurePinnedButtons()
  }

  func ensurePinnedButtons() {
    guard let root = pinnedRootController, topViewController === root else { return }
    root.navigationItem.hidesBackButton = true
    if let left = pinnedLeftBarButtonItem, root.navigationItem.leftBarButtonItem !== left {
      root.navigationItem.leftBarButtonItem = left
    }
    if let right = pinnedRightBarButtonItem, root.navigationItem.rightBarButtonItem !== right {
      root.navigationItem.rightBarButtonItem = right
    }
  }
}

private final class EduPiQuickLookPresenter: NSObject,
  QLPreviewControllerDataSource,
  QLPreviewControllerDelegate,
  UIAdaptivePresentationControllerDelegate
{
  private static var activePresenter: EduPiQuickLookPresenter?

  private let fileURL: URL
  private let titleText: String
  private let previewItem: EduPiPreviewItem
  private let promise: Promise
  private weak var navController: LockedNavBarNavigationController?
  private var shareBarButtonItem: UIBarButtonItem?
  private var didFinish = false

  private init(fileURL: URL, titleText: String, promise: Promise) {
    self.fileURL = fileURL
    self.titleText = titleText
    self.previewItem = EduPiPreviewItem(url: fileURL, title: titleText)
    self.promise = promise
    super.init()
  }

  static func dismissActiveIfNeeded() {
    guard let existing = activePresenter else { return }
    if let nav = existing.navController, nav.presentingViewController != nil {
      nav.dismiss(animated: false) {
        existing.finish(with: true)
      }
    } else {
      existing.finish(with: true)
    }
  }

  static func present(rawUri: String, title: String?, promise: Promise) {
    guard let fileURL = resolveFileURL(from: rawUri),
          FileManager.default.fileExists(atPath: fileURL.path) else {
      promise.resolve(false)
      return
    }

    let trimmedTitle = (title ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let resolvedTitle = !trimmedTitle.isEmpty
      ? trimmedTitle
      : (!fileURL.lastPathComponent.isEmpty ? fileURL.lastPathComponent : "预览")

    let candidateItem = EduPiPreviewItem(url: fileURL, title: resolvedTitle)
    guard QLPreviewController.canPreview(candidateItem) else {
      promise.resolve(false)
      return
    }

    let startPresentation = {
      guard let hostVC = topMostViewController() else {
        promise.resolve(false)
        return
      }
      let presenter = EduPiQuickLookPresenter(
        fileURL: fileURL,
        titleText: resolvedTitle,
        promise: promise
      )
      activePresenter = presenter
      presenter.presentFrom(hostVC)
    }

    if let existing = activePresenter {
      if let existingNav = existing.navController, existingNav.presentingViewController != nil {
        existingNav.dismiss(animated: false) {
          existing.finish(with: true)
          startPresentation()
        }
        return
      }
      existing.finish(with: true)
    }

    startPresentation()
  }

  private static func resolveFileURL(from rawUri: String) -> URL? {
    let trimmed = rawUri.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return nil }
    if trimmed.lowercased().hasPrefix("file://") {
      if let parsed = URL(string: trimmed), parsed.isFileURL {
        return parsed
      }
      let stripped = String(trimmed.dropFirst("file://".count))
      let decoded = stripped.removingPercentEncoding ?? stripped
      return URL(fileURLWithPath: decoded)
    }
    return URL(fileURLWithPath: trimmed)
  }

  private static func topMostViewController() -> UIViewController? {
    let windowScenes = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
    let preferredScene =
      windowScenes.first(where: { $0.activationState == .foregroundActive }) ??
      windowScenes.first(where: { $0.activationState == .foregroundInactive }) ??
      windowScenes.first
    guard let scene = preferredScene else { return nil }
    let visibleNormalWindows = scene.windows.filter {
      !$0.isHidden && $0.alpha > 0 && $0.rootViewController != nil && $0.windowLevel == .normal
    }
    let keyWindow =
      visibleNormalWindows.first(where: { $0.isKeyWindow }) ??
      visibleNormalWindows.last
    guard var top = keyWindow?.rootViewController else { return nil }
    while let presented = top.presentedViewController, !presented.isBeingDismissed {
      top = presented
    }
    return top
  }

  private func presentFrom(_ hostVC: UIViewController) {
    let ql = QLPreviewController()
    ql.dataSource = self
    ql.delegate = self
    ql.title = titleText
    ql.currentPreviewItemIndex = 0
    ql.navigationItem.title = titleText
    ql.navigationItem.hidesBackButton = true

    let closeButton = UIBarButtonItem(
      title: "返回",
      style: .done,
      target: self,
      action: #selector(handleClose)
    )
    closeButton.accessibilityLabel = "返回"

    let shareButton = UIBarButtonItem(
      barButtonSystemItem: .action,
      target: self,
      action: #selector(handleShare)
    )
    shareButton.accessibilityLabel = "分享"
    self.shareBarButtonItem = shareButton

    ql.navigationItem.leftBarButtonItem = closeButton
    ql.navigationItem.rightBarButtonItem = shareButton

    let nav = LockedNavBarNavigationController(rootViewController: ql)
    nav.pinnedRootController = ql
    nav.pinnedLeftBarButtonItem = closeButton
    nav.pinnedRightBarButtonItem = shareButton

    let appearance = UINavigationBarAppearance()
    appearance.configureWithOpaqueBackground()
    appearance.backgroundColor = UIColor.systemBackground
    appearance.titleTextAttributes = [.foregroundColor: UIColor.label]
    appearance.buttonAppearance.normal.titleTextAttributes = [.foregroundColor: UIColor.label]
    appearance.doneButtonAppearance.normal.titleTextAttributes = [.foregroundColor: UIColor.label]

    let navBar = nav.navigationBar
    navBar.standardAppearance = appearance
    navBar.scrollEdgeAppearance = appearance
    navBar.compactAppearance = appearance
    if #available(iOS 15.0, *) {
      navBar.compactScrollEdgeAppearance = appearance
    }
    navBar.isTranslucent = false
    navBar.tintColor = UIColor.label
    navBar.barTintColor = UIColor.systemBackground
    nav.setNavigationBarHidden(false, animated: false)

    nav.modalPresentationStyle = .fullScreen
    nav.presentationController?.delegate = self
    self.navController = nav

    performPresent(nav, on: hostVC)
  }

  private func performPresent(_ nav: LockedNavBarNavigationController, on hostVC: UIViewController) {
    if hostVC.presentedViewController?.isBeingDismissed == true {
      if let coordinator = hostVC.transitionCoordinator {
        coordinator.animate(alongsideTransition: nil) { [weak self, weak hostVC] _ in
          guard let self = self else { return }
          guard let hostVC = hostVC, hostVC.presentedViewController == nil else {
            self.finish(with: false)
            return
          }
          self.performPresent(nav, on: hostVC)
        }
      } else {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self, weak hostVC] in
          guard let self = self else { return }
          guard let hostVC = hostVC, hostVC.presentedViewController == nil else {
            self.finish(with: false)
            return
          }
          self.performPresent(nav, on: hostVC)
        }
      }
      return
    }
    guard hostVC.presentedViewController == nil, hostVC.viewIfLoaded?.window != nil else {
      finish(with: false)
      return
    }
    hostVC.present(nav, animated: true) { [weak nav] in
      nav?.setNavigationBarHidden(false, animated: false)
      nav?.ensurePinnedButtons()
    }
  }

  @objc private func handleClose() {
    guard let nav = navController else {
      finish(with: true)
      return
    }
    if nav.presentingViewController != nil {
      nav.dismiss(animated: true) { [weak self] in
        self?.finish(with: true)
      }
    } else {
      finish(with: true)
    }
  }

  @objc private func handleShare() {
    guard let nav = navController else { return }
    let activity = UIActivityViewController(activityItems: [fileURL], applicationActivities: nil)
    if let popover = activity.popoverPresentationController {
      if let barButton = shareBarButtonItem {
        popover.barButtonItem = barButton
      } else {
        popover.sourceView = nav.view
        popover.sourceRect = CGRect(x: nav.view.bounds.midX, y: 64, width: 1, height: 1)
        popover.permittedArrowDirections = .up
      }
    }
    nav.present(activity, animated: true)
  }

  private func finish(with result: Bool) {
    guard !didFinish else { return }
    didFinish = true
    navController = nil
    shareBarButtonItem = nil
    if Self.activePresenter === self {
      Self.activePresenter = nil
    }
    promise.resolve(result)
  }

  // MARK: QLPreviewControllerDataSource

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int {
    return 1
  }

  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
    return previewItem
  }

  // MARK: QLPreviewControllerDelegate

  func previewControllerDidDismiss(_ controller: QLPreviewController) {
    finish(with: true)
  }

  // MARK: UIAdaptivePresentationControllerDelegate

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    finish(with: true)
  }
}
