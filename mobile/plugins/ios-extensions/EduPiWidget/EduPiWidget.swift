import SwiftUI
import WidgetKit

private let edupiAppGroup = "group.com.abcwyc.edupi"

struct EduPiWidgetSnapshot: Codable {
  let updatedAt: String?
  let phaseLabel: String?
  let className: String?
  let nextClassTitle: String?
  let nextClassSub: String?
  let topTaskTitle: String?
  let pendingTaskCount: Int?
  let absentToday: Int?
  let attentionCount: Int?
}

struct EduPiEntry: TimelineEntry {
  let date: Date
  let snapshot: EduPiWidgetSnapshot
}

private func loadEduPiSnapshot() -> EduPiWidgetSnapshot {
  let fallback = EduPiWidgetSnapshot(
    updatedAt: nil,
    phaseLabel: "今日节奏",
    className: "EduPi 教学空间",
    nextClassTitle: "打开 EduPi 查看课表",
    nextClassSub: "轻点直达首页或实时语音",
    topTaskTitle: "长按小派随时语音记事",
    pendingTaskCount: 0,
    absentToday: 0,
    attentionCount: 0
  )
  guard let container = FileManager.default.containerURL(
    forSecurityApplicationGroupIdentifier: edupiAppGroup
  ) else {
    return fallback
  }
  let fileUrl = container.appendingPathComponent("widget-snapshot.json")
  guard let data = try? Data(contentsOf: fileUrl),
        let decoded = try? JSONDecoder().decode(EduPiWidgetSnapshot.self, from: data) else {
    return fallback
  }
  return decoded
}

struct EduPiProvider: TimelineProvider {
  func placeholder(in context: Context) -> EduPiEntry {
    EduPiEntry(date: Date(), snapshot: loadEduPiSnapshot())
  }

  func getSnapshot(in context: Context, completion: @escaping (EduPiEntry) -> Void) {
    completion(EduPiEntry(date: Date(), snapshot: loadEduPiSnapshot()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<EduPiEntry>) -> Void) {
    let now = Date()
    let entry = EduPiEntry(date: now, snapshot: loadEduPiSnapshot())
    let nextRefresh = Calendar.current.date(byAdding: .minute, value: 15, to: now) ?? now.addingTimeInterval(900)
    completion(Timeline(entries: [entry], policy: .after(nextRefresh)))
  }
}

struct EduPiWidgetView: View {
  @Environment(\.widgetFamily) var family
  let entry: EduPiEntry

  private let accent = Color(red: 0.85, green: 0.33, blue: 0.12)
  private let bgCream = Color(red: 0.97, green: 0.96, blue: 0.94)

  var body: some View {
    switch family {
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 2) {
        Text(entry.snapshot.phaseLabel ?? "EduPi")
          .font(.caption2.bold())
          .foregroundStyle(.secondary)
        Text(entry.snapshot.nextClassTitle ?? "今日无排课")
          .font(.headline)
          .lineLimit(1)
        Text(entry.snapshot.topTaskTitle ?? "")
          .font(.caption)
          .lineLimit(1)
          .foregroundStyle(.secondary)
      }
      .widgetURL(URL(string: "edupi://"))

    case .systemSmall:
      VStack(alignment: .leading, spacing: 6) {
        HStack {
          Text(entry.snapshot.phaseLabel ?? "今日")
            .font(.caption2.bold())
            .foregroundColor(accent)
            .padding(.horizontal, 7)
            .padding(.vertical, 3)
            .background(accent.opacity(0.14))
            .clipShape(Capsule())
          Spacer()
          Image(systemName: "waveform.circle.fill")
            .font(.system(size: 16))
            .foregroundColor(accent)
        }
        Spacer(minLength: 2)
        Text(entry.snapshot.nextClassTitle ?? "今日无排课")
          .font(.system(size: 15, weight: .bold))
          .lineLimit(2)
          .foregroundColor(.primary)
        Text(entry.snapshot.nextClassSub ?? "轻点打开 EduPi")
          .font(.caption2)
          .lineLimit(1)
          .foregroundColor(.secondary)
        Divider()
        HStack {
          Text("待办 \(entry.snapshot.pendingTaskCount ?? 0)")
            .font(.caption2.weight(.semibold))
            .foregroundColor(.secondary)
          Spacer()
          if (entry.snapshot.absentToday ?? 0) > 0 {
            Text("缺勤 \(entry.snapshot.absentToday ?? 0)")
              .font(.caption2.bold())
              .foregroundColor(accent)
          }
        }
      }
      .padding(14)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .edupiWidgetBackground(bgCream)
      .widgetURL(URL(string: "edupi://"))

    default:
      VStack(alignment: .leading, spacing: 8) {
        HStack(spacing: 8) {
          Text(entry.snapshot.phaseLabel ?? "今日节奏")
            .font(.caption.bold())
            .foregroundColor(accent)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(accent.opacity(0.14))
            .clipShape(Capsule())
          Text(entry.snapshot.className ?? "EduPi")
            .font(.caption)
            .foregroundColor(.secondary)
            .lineLimit(1)
          Spacer()
          Link(destination: URL(string: "edupi://chat?call=realtime")!) {
            HStack(spacing: 4) {
              Image(systemName: "phone.fill")
                .font(.system(size: 11, weight: .semibold))
              Text("呼叫小派")
                .font(.caption2.bold())
            }
            .foregroundColor(.white)
            .padding(.horizontal, 9)
            .padding(.vertical, 5)
            .background(accent)
            .clipShape(Capsule())
          }
        }

        VStack(alignment: .leading, spacing: 2) {
          Text(entry.snapshot.nextClassTitle ?? "今日无排课")
            .font(.system(size: 16, weight: .bold))
            .lineLimit(1)
          Text(entry.snapshot.nextClassSub ?? "")
            .font(.caption)
            .foregroundColor(.secondary)
            .lineLimit(1)
        }

        Divider()

        HStack(spacing: 10) {
          Image(systemName: "checkmark.circle")
            .font(.system(size: 13))
            .foregroundColor(accent)
          Text(entry.snapshot.topTaskTitle ?? "暂无待办任务")
            .font(.caption)
            .lineLimit(1)
            .foregroundColor(.primary)
          Spacer()
          Text("\(entry.snapshot.pendingTaskCount ?? 0) 项")
            .font(.caption2.bold())
            .foregroundColor(.secondary)
        }
      }
      .padding(14)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .edupiWidgetBackground(bgCream)
      .widgetURL(URL(string: "edupi://"))
    }
  }
}

private extension View {
  @ViewBuilder
  func edupiWidgetBackground(_ color: Color) -> some View {
    if #available(iOS 17.0, *) {
      self.containerBackground(for: .widget) {
        color
      }
    } else {
      self.background(color)
    }
  }
}

@main
struct EduPiWidgetBundle: WidgetBundle {
  var body: some Widget {
    EduPiTodayWidget()
  }
}

struct EduPiTodayWidget: Widget {
  let kind: String = "EduPiTodayWidget"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: EduPiProvider()) { entry in
      EduPiWidgetView(entry: entry)
    }
    .configurationDisplayName("EduPi 今日课表与待办")
    .description("随时掌握下一节课、待办事项，并一键发起实时语音。")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
  }
}
