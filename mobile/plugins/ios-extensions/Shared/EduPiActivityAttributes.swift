import Foundation
#if canImport(ActivityKit)
import ActivityKit

@available(iOS 16.2, *)
public struct EduPiAiActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    public var status: String         // "queued" | "running" | "completed" | "error"
    public var taskTitle: String
    public var stepText: String
    public var runnerLabel: String    // "云端" | "电脑端"
    public var progress: Double       // 0.0 ... 1.0
    public var fileName: String?
    public var startedAtEpoch: Double

    public init(
      status: String,
      taskTitle: String,
      stepText: String,
      runnerLabel: String,
      progress: Double,
      fileName: String? = nil,
      startedAtEpoch: Double
    ) {
      self.status = status
      self.taskTitle = taskTitle
      self.stepText = stepText
      self.runnerLabel = runnerLabel
      self.progress = progress
      self.fileName = fileName
      self.startedAtEpoch = startedAtEpoch
    }
  }

  public var sessionId: String
  public var activityKind: String     // "ai_task" | "zhixue_sync" | "voice_dispatch" | "urgent_call" | "classroom_live" | "podium_demo" | "class_bell"

  public init(sessionId: String, activityKind: String = "ai_task") {
    self.sessionId = sessionId
    self.activityKind = activityKind
  }
}
#endif
