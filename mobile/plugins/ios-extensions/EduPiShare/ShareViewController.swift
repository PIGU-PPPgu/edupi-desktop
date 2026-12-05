import Foundation
import UIKit
import UniformTypeIdentifiers

private let edupiAppGroup = "group.com.abcwyc.edupi"

final class ShareViewController: UIViewController {
  private let statusLabel = UILabel()
  private var didProcess = false

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = UIColor.black.withAlphaComponent(0.28)

    let card = UIView()
    card.backgroundColor = UIColor.systemBackground
    card.layer.cornerRadius = 18
    card.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(card)

    statusLabel.text = "正在转入 EduPi…"
    statusLabel.font = UIFont.systemFont(ofSize: 16, weight: .semibold)
    statusLabel.textAlignment = .center
    statusLabel.numberOfLines = 2
    statusLabel.translatesAutoresizingMaskIntoConstraints = false
    card.addSubview(statusLabel)

    NSLayoutConstraint.activate([
      card.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      card.centerYAnchor.constraint(equalTo: view.centerYAnchor),
      card.widthAnchor.constraint(equalToConstant: 240),
      card.heightAnchor.constraint(greaterThanOrEqualToConstant: 88),
      statusLabel.leadingAnchor.constraint(equalTo: card.leadingAnchor, constant: 18),
      statusLabel.trailingAnchor.constraint(equalTo: card.trailingAnchor, constant: -18),
      statusLabel.topAnchor.constraint(equalTo: card.topAnchor, constant: 22),
      statusLabel.bottomAnchor.constraint(equalTo: card.bottomAnchor, constant: -22),
    ])
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    guard !didProcess else { return }
    didProcess = true
    processIncomingAttachments()
  }

  private func processIncomingAttachments() {
    guard let container = FileManager.default.containerURL(
      forSecurityApplicationGroupIdentifier: edupiAppGroup
    ) else {
      finish(openHost: false)
      return
    }
    let inboxDir = container.appendingPathComponent("shared-inbox", isDirectory: true)
    try? FileManager.default.createDirectory(at: inboxDir, withIntermediateDirectories: true)

    let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
    var providers: [NSItemProvider] = []
    for item in items {
      if let list = item.attachments {
        providers.append(contentsOf: list)
      }
    }

    guard let firstProvider = providers.first else {
      finish(openHost: false)
      return
    }

    let itemId = UUID().uuidString
    let nowIso = ISO8601DateFormatter().string(from: Date())

    if firstProvider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
      firstProvider.loadItem(forTypeIdentifier: UTType.fileURL.identifier, options: nil) { [weak self] data, _ in
        guard let self = self else { return }
        if let url = data as? URL {
          self.saveFileAndFinish(fileUrl: url, inboxDir: inboxDir, itemId: itemId, nowIso: nowIso)
        } else {
          self.finish(openHost: false)
        }
      }
      return
    }

    if firstProvider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
      firstProvider.loadItem(forTypeIdentifier: UTType.image.identifier, options: nil) { [weak self] data, _ in
        guard let self = self else { return }
        if let url = data as? URL {
          self.saveFileAndFinish(fileUrl: url, inboxDir: inboxDir, itemId: itemId, nowIso: nowIso)
        } else if let img = data as? UIImage, let jpeg = img.jpegData(compressionQuality: 0.85) {
          let relName = "\(itemId).jpg"
          let dst = inboxDir.appendingPathComponent(relName)
          try? jpeg.write(to: dst)
          self.writeManifest(
            inboxDir: inboxDir,
            itemId: itemId,
            payload: [
              "id": itemId,
              "kind": "image",
              "fileName": "wechat-share.jpg",
              "mimeType": "image/jpeg",
              "relativeFile": relName,
              "createdAt": nowIso,
            ]
          )
          self.finish(openHost: true)
        } else {
          self.finish(openHost: false)
        }
      }
      return
    }

    if firstProvider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
      firstProvider.loadItem(forTypeIdentifier: UTType.plainText.identifier, options: nil) { [weak self] data, _ in
        guard let self = self else { return }
        let text = (data as? String) ?? ""
        self.writeManifest(
          inboxDir: inboxDir,
          itemId: itemId,
          payload: [
            "id": itemId,
            "kind": "text",
            "text": text,
            "createdAt": nowIso,
          ]
        )
        self.finish(openHost: true)
      }
      return
    }

    if firstProvider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
      firstProvider.loadItem(forTypeIdentifier: UTType.url.identifier, options: nil) { [weak self] data, _ in
        guard let self = self else { return }
        let urlStr = (data as? URL)?.absoluteString ?? ""
        self.writeManifest(
          inboxDir: inboxDir,
          itemId: itemId,
          payload: [
            "id": itemId,
            "kind": "url",
            "url": urlStr,
            "createdAt": nowIso,
          ]
        )
        self.finish(openHost: true)
      }
      return
    }

    finish(openHost: false)
  }

  private func saveFileAndFinish(fileUrl: URL, inboxDir: URL, itemId: String, nowIso: String) {
    let origName = fileUrl.lastPathComponent.isEmpty ? "shared-file" : fileUrl.lastPathComponent
    let safeName = origName.replacingOccurrences(of: "/", with: "_")
    let relName = "\(itemId)-\(safeName)"
    let dst = inboxDir.appendingPathComponent(relName)
    let needsRelease = fileUrl.startAccessingSecurityScopedResource()
    defer {
      if needsRelease { fileUrl.stopAccessingSecurityScopedResource() }
    }
    try? FileManager.default.copyItem(at: fileUrl, to: dst)
    let ext = fileUrl.pathExtension.lowercased()
    let kind = ["jpg", "jpeg", "png", "heic", "webp"].contains(ext) ? "image" : "file"
    let mime = UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
    writeManifest(
      inboxDir: inboxDir,
      itemId: itemId,
      payload: [
        "id": itemId,
        "kind": kind,
        "fileName": origName,
        "mimeType": mime,
        "relativeFile": relName,
        "createdAt": nowIso,
      ]
    )
    finish(openHost: true)
  }

  private func writeManifest(inboxDir: URL, itemId: String, payload: [String: Any]) {
    let manifestUrl = inboxDir.appendingPathComponent("\(itemId).json")
    if let jsonData = try? JSONSerialization.data(withJSONObject: payload, options: []) {
      try? jsonData.write(to: manifestUrl, options: .atomic)
    }
  }

  private func finish(openHost: Bool) {
    DispatchQueue.main.async {
      if openHost, let url = URL(string: "edupi://chat?from=share") {
        var responder: UIResponder? = self
        while let current = responder {
          if let application = current as? UIApplication {
            application.open(url, options: [:], completionHandler: nil)
            break
          }
          responder = current.next
        }
      }
      self.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
    }
  }
}
