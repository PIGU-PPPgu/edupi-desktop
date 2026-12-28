import AppIntents
import Foundation
import UIKit

@available(iOS 16.0, *)
struct StartEduPiVoiceCallIntent: AppIntent {
  static var title: LocalizedStringResource = "呼叫小派实时语音"
  static var description = IntentDescription("立即打开 EduPi 与小派进行硬件全双工实时语音通话。")
  static var openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult {
    if let url = URL(string: "edupi://chat?call=realtime") {
      await UIApplication.shared.open(url)
    }
    return .result()
  }
}

@available(iOS 16.0, *)
struct OpenEduPiChatIntent: AppIntent {
  static var title: LocalizedStringResource = "打开 EduPi AI 协作"
  static var description = IntentDescription("打开 EduPi 进入教学与班务 AI 对话。")
  static var openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult {
    if let url = URL(string: "edupi://chat") {
      await UIApplication.shared.open(url)
    }
    return .result()
  }
}

@available(iOS 16.0, *)
struct OpenEduPiScheduleIntent: AppIntent {
  static var title: LocalizedStringResource = "查看 EduPi 今日课表"
  static var description = IntentDescription("直接打开 EduPi 周课表与校历行事历。")
  static var openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult {
    _ = EduPiLiveActivityBridge.self
    if let url = URL(string: "edupi://schedule") {
      await UIApplication.shared.open(url)
    }
    return .result()
  }
}

@available(iOS 16.0, *)
struct OpenEduPiZhixueIntent: AppIntent {
  static var title: LocalizedStringResource = "打开智学网学情"
  static var description = IntentDescription("直达 EduPi 智学网班级学情同步与诊断页面。")
  static var openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult {
    _ = EduPiLiveActivityBridge.self
    if let url = URL(string: "edupi://zhixue") {
      await UIApplication.shared.open(url)
    }
    return .result()
  }
}

@available(iOS 16.0, *)
struct StartEduPiClassroomRecordIntent: AppIntent {
  static var title: LocalizedStringResource = "一键记录这节课"
  static var description = IntentDescription("立即开启 EduPi 息屏课堂实录，并在锁屏显示实时计时组件。")
  static var openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult {
    _ = EduPiLiveActivityBridge.self
    if let url = URL(string: "edupi://classroom-live?autoStart=1") {
      await UIApplication.shared.open(url)
    }
    return .result()
  }
}

@available(iOS 16.0, *)
struct OpenEduPiPodiumRemoteIntent: AppIntent {
  static var title: LocalizedStringResource = "打开讲台演示"
  static var description = IntentDescription("直达 EduPi 讲台遥控器，进行翻牌点名、加分表扬与锁屏倒计时演示。")
  static var openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult {
    _ = EduPiLiveActivityBridge.self
    if let url = URL(string: "edupi://podium-remote") {
      await UIApplication.shared.open(url)
    }
    return .result()
  }
}

@available(iOS 16.0, *)
struct EduPiAppShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    _ = EduPiLiveActivityBridge.self
    return [
      AppShortcut(
        intent: StartEduPiClassroomRecordIntent(),
        phrases: [
          "用\(.applicationName)记录这节课",
          "用\(.applicationName)开始课堂记录",
          "打开\(.applicationName)录课",
        ],
        shortTitle: "记录课堂",
        systemImageName: "record.circle.fill"
      ),
      AppShortcut(
        intent: OpenEduPiPodiumRemoteIntent(),
        phrases: [
          "用\(.applicationName)打开讲台演示",
          "打开\(.applicationName)讲台遥控器",
        ],
        shortTitle: "讲台演示",
        systemImageName: "play.tv.fill"
      ),
      AppShortcut(
        intent: StartEduPiVoiceCallIntent(),
        phrases: [
          "用\(.applicationName)呼叫小派",
          "打开\(.applicationName)实时语音",
          "在\(.applicationName)给小派打电话",
        ],
        shortTitle: "呼叫小派",
        systemImageName: "phone.fill"
      ),
      AppShortcut(
        intent: OpenEduPiChatIntent(),
        phrases: [
          "用\(.applicationName)记一笔",
          "打开\(.applicationName)对话",
        ],
        shortTitle: "AI 协作",
        systemImageName: "sparkles"
      ),
      AppShortcut(
        intent: OpenEduPiScheduleIntent(),
        phrases: [
          "查看\(.applicationName)今日课表",
          "打开\(.applicationName)日程",
        ],
        shortTitle: "今日课表",
        systemImageName: "calendar"
      ),
      AppShortcut(
        intent: OpenEduPiZhixueIntent(),
        phrases: [
          "用\(.applicationName)看智学网学情",
          "打开\(.applicationName)智学网",
        ],
        shortTitle: "智学学情",
        systemImageName: "chart.bar.doc.horizontal.fill"
      ),
    ]
  }
}
