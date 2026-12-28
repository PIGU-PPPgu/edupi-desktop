import Foundation
#if canImport(ActivityKit)
import ActivityKit
#endif

/// Compiled directly inside the main `EduPi` app target (NOT inside a CocoaPod static framework)
/// so `EduPiAiActivityAttributes` matches `EduPiWidget` extension target cleanly per Apple ActivityKit rules.
@objc(EduPiLiveActivityBridge)
public final class EduPiLiveActivityBridge: NSObject {

  @objc public static func handleCommand(_ rawPayload: NSDictionary) -> NSDictionary {
    guard let payload = rawPayload as? [String: Any],
          let command = payload["command"] as? String else {
      return ["ok": false, "error": "invalid_payload"]
    }

    #if canImport(ActivityKit)
    if #available(iOS 16.2, *) {
      switch command {
      case "isEnabled":
        let enabled = ActivityAuthorizationInfo().areActivitiesEnabled
        let count = Activity<EduPiAiActivityAttributes>.activities.count
        return ["ok": true, "enabled": enabled, "activeCount": count]

      case "startOrUpdate":
        return startOrUpdate(payload: payload)

      case "end":
        return endActivity(payload: payload)

      case "endAll":
        return endAllActivities()

      default:
        return ["ok": false, "error": "unknown_command"]
      }
    }
    #endif

    return ["ok": false, "error": "unsupported_ios_version"]
  }

  #if canImport(ActivityKit)
  @available(iOS 16.2, *)
  private static func startOrUpdate(payload: [String: Any]) -> NSDictionary {
    guard ActivityAuthorizationInfo().areActivitiesEnabled else {
      return ["ok": false, "error": "live_activities_disabled"]
    }

    let sessionId = (payload["sessionId"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
    let safeSessionId = (sessionId?.isEmpty == false) ? sessionId! : "edupi-bg-run"
    let activityKind = (payload["activityKind"] as? String) ?? "ai_task"
    let status = (payload["status"] as? String) ?? "running"
    let taskTitle = String(((payload["taskTitle"] as? String) ?? "小派后台任务").prefix(44))
    let stepText = String(((payload["stepText"] as? String) ?? "正在思考与处理…").prefix(56))
    let runnerLabel = String(((payload["runnerLabel"] as? String) ?? "云端").prefix(12))
    let rawProgress = (payload["progress"] as? Double) ?? ((payload["progress"] as? NSNumber)?.doubleValue ?? 0.35)
    let progress = min(1.0, max(0.05, rawProgress))
    let fileName = (payload["fileName"] as? String).flatMap { $0.isEmpty ? nil : String($0.prefix(44)) }
    let startedAtEpoch = (payload["startedAtEpoch"] as? Double)
      ?? ((payload["startedAtEpoch"] as? NSNumber)?.doubleValue ?? Date().timeIntervalSince1970)

    let state = EduPiAiActivityAttributes.ContentState(
      status: status,
      taskTitle: taskTitle,
      stepText: stepText,
      runnerLabel: runnerLabel,
      progress: progress,
      fileName: fileName,
      startedAtEpoch: startedAtEpoch
    )
    let staleSeconds: TimeInterval = activityKind == "classroom_live" ? 95 * 60 : 30 * 60
    let staleDate = Date().addingTimeInterval(staleSeconds)
    let content = ActivityContent(state: state, staleDate: staleDate)

    let existing = Activity<EduPiAiActivityAttributes>.activities
    if let match = existing.first(where: {
      $0.attributes.sessionId == safeSessionId && $0.attributes.activityKind == activityKind
    }) {
      Task {
        await match.update(content)
      }
      return ["ok": true, "activityId": match.id, "mode": "updated"]
    }

    // Reuse or cleanly replace stale/superseded activities:
    // When starting classroom_live or podium_demo, immediately clear any lingering class_bell prompt card.
    for old in existing {
      let shouldClearBell =
        (activityKind == "classroom_live" || activityKind == "podium_demo") &&
        old.attributes.activityKind == "class_bell"
      if shouldClearBell ||
        old.content.state.status == "completed" ||
        old.content.state.status == "error" ||
        existing.count >= 2 {
        Task {
          await old.end(nil, dismissalPolicy: .immediate)
        }
      }
    }

    let attrs = EduPiAiActivityAttributes(sessionId: safeSessionId, activityKind: activityKind)
    do {
      let activity = try Activity<EduPiAiActivityAttributes>.request(
        attributes: attrs,
        content: content,
        pushType: nil
      )
      return ["ok": true, "activityId": activity.id, "mode": "started"]
    } catch {
      return ["ok": false, "error": error.localizedDescription]
    }
  }

  @available(iOS 16.2, *)
  private static func endActivity(payload: [String: Any]) -> NSDictionary {
    let sessionId = (payload["sessionId"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let finalStatus = (payload["status"] as? String) ?? "completed"
    let taskTitle = String(((payload["taskTitle"] as? String) ?? "后台任务已完成").prefix(36))
    let stepText = String(((payload["stepText"] as? String) ?? "轻点直接预览、下载或发微信").prefix(48))
    let runnerLabel = String(((payload["runnerLabel"] as? String) ?? "云端").prefix(12))
    let fileName = (payload["fileName"] as? String).flatMap { $0.isEmpty ? nil : String($0.prefix(40)) }
    let dismissAfter = (payload["dismissAfterSeconds"] as? Double)
      ?? ((payload["dismissAfterSeconds"] as? NSNumber)?.doubleValue ?? 25.0)

    let targets = Activity<EduPiAiActivityAttributes>.activities.filter {
      sessionId.isEmpty || $0.attributes.sessionId == sessionId
    }
    guard !targets.isEmpty else {
      return ["ok": true, "ended": 0]
    }

    let finalState = EduPiAiActivityAttributes.ContentState(
      status: finalStatus,
      taskTitle: taskTitle,
      stepText: stepText,
      runnerLabel: runnerLabel,
      progress: 1.0,
      fileName: fileName,
      startedAtEpoch: Date().timeIntervalSince1970
    )
    let finalContent = ActivityContent(state: finalState, staleDate: nil)
    let policy: ActivityUIDismissalPolicy = dismissAfter <= 0
      ? .immediate
      : .after(Date().addingTimeInterval(min(180, dismissAfter)))

    for act in targets {
      Task {
        await act.end(finalContent, dismissalPolicy: policy)
      }
    }
    return ["ok": true, "ended": targets.count]
  }

  @available(iOS 16.2, *)
  private static func endAllActivities() -> NSDictionary {
    let all = Activity<EduPiAiActivityAttributes>.activities
    for act in all {
      Task {
        await act.end(nil, dismissalPolicy: .immediate)
      }
    }
    return ["ok": true, "ended": all.count]
  }
  #endif
}
