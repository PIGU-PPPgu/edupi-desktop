import SwiftUI
import WidgetKit
#if canImport(ActivityKit)
import ActivityKit
#endif

private let edupiAppGroup = "group.com.abcwyc.edupi"

// MARK: - Shared App Group Snapshot Models

struct EduPiWidgetClassItem: Codable, Hashable {
  let time: String
  let title: String
  let subtitle: String?
  let status: String? // "done" | "current" | "upcoming"
  // M155: Wall-clock fields so Lock Screen widgets auto-advance all day without opening app
  let startMin: Int?
  let endMin: Int?
  let className: String?
  let subject: String?
  let recordUrl: String?
  let podiumUrl: String?
}

struct EduPiWidgetTaskItem: Codable, Hashable {
  let id: String?
  let title: String
  let dueLabel: String?
}

struct EduPiWidgetSnapshot: Codable {
  let updatedAt: String?
  let snapshotDateIso: String?
  let phaseLabel: String?
  let className: String?
  let nextClassTitle: String?
  let nextClassSub: String?
  let topTaskTitle: String?
  let pendingTaskCount: Int?
  let absentToday: Int?
  let attentionCount: Int?
  // Rich fields for 5-Widget Pro Suite (all optional for backward compatibility)
  let todayClasses: [EduPiWidgetClassItem]?
  let topTasks: [EduPiWidgetTaskItem]?
  let zhixueClassName: String?
  let zhixueAvgRate: Double?
  let zhixueFocusCount: Int?
  let zhixueLatestReport: String?
  let aiRunningTitle: String?
  let aiRunningStep: String?
  let aiRunningSessionId: String?
  let aiLastFileName: String?
  // M122: Synced Today Progress Ring & Homeroom Daily Clearance
  let todayRingPercent: Int?
  let todayClassesDone: Int?
  let todayClassesTotal: Int?
  let todaySummaryText: String?
  let homeroomDoneCount: Int?
  let homeroomTotalCount: Int?
  let homeroomAllClear: Bool?
  let homeroomSummaryText: String?
  let homeroomNextGapLabel: String?
  let homeroomNextGapUrl: String?
  // M154: Lock Screen Classroom Recording & Podium Presentation Widget fields
  let nextClassTime: String?
  let nextClassSubject: String?
  let nextClassRoomOrClass: String?
  let classroomRecordUrl: String?
  let podiumRemoteUrl: String?
  let isClassroomRecording: Bool?
}

struct EduPiEntry: TimelineEntry {
  let date: Date
  let snapshot: EduPiWidgetSnapshot
}

private func loadEduPiSnapshot() -> EduPiWidgetSnapshot {
  let fallback = EduPiWidgetSnapshot(
    updatedAt: nil,
    snapshotDateIso: nil,
    phaseLabel: "今日节奏",
    className: "EduPi 教学空间",
    nextClassTitle: "打开 EduPi 查看课表",
    nextClassSub: "轻点直达首页或实时语音",
    topTaskTitle: "长按小派随时语音记事",
    pendingTaskCount: 0,
    absentToday: 0,
    attentionCount: 0,
    todayClasses: nil,
    topTasks: nil,
    zhixueClassName: nil,
    zhixueAvgRate: nil,
    zhixueFocusCount: nil,
    zhixueLatestReport: nil,
    aiRunningTitle: nil,
    aiRunningStep: nil,
    aiRunningSessionId: nil,
    aiLastFileName: nil,
    todayRingPercent: nil,
    todayClassesDone: nil,
    todayClassesTotal: nil,
    todaySummaryText: nil,
    homeroomDoneCount: nil,
    homeroomTotalCount: nil,
    homeroomAllClear: nil,
    homeroomSummaryText: nil,
    homeroomNextGapLabel: nil,
    homeroomNextGapUrl: nil,
    nextClassTime: nil,
    nextClassSubject: nil,
    nextClassRoomOrClass: nil,
    classroomRecordUrl: nil,
    podiumRemoteUrl: nil,
    isClassroomRecording: nil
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

private func edupiCurrentBeijingDateIso(for date: Date) -> String {
  var cal = Calendar(identifier: .gregorian)
  cal.timeZone = TimeZone(secondsFromGMT: 8 * 3600) ?? .current
  let c = cal.dateComponents([.year, .month, .day], from: date)
  return String(format: "%04d-%02d-%02d", c.year ?? 2026, c.month ?? 1, c.day ?? 1)
}

private func edupiBeijingMinutesOfDay(for date: Date) -> Int {
  var cal = Calendar(identifier: .gregorian)
  cal.timeZone = TimeZone(secondsFromGMT: 8 * 3600) ?? .current
  let c = cal.dateComponents([.hour, .minute], from: date)
  return (c.hour ?? 0) * 60 + (c.minute ?? 0)
}

private func edupiDateAtBeijingMinutes(baseDate: Date, minutesOfDay: Int) -> Date? {
  var cal = Calendar(identifier: .gregorian)
  cal.timeZone = TimeZone(secondsFromGMT: 8 * 3600) ?? .current
  var comps = cal.dateComponents([.year, .month, .day], from: baseDate)
  comps.hour = minutesOfDay / 60
  comps.minute = minutesOfDay % 60
  comps.second = 5
  return cal.date(from: comps)
}

private func edupiResolveLiveClass(
  snapshot: EduPiWidgetSnapshot,
  at date: Date
) -> (time: String, title: String, sub: String, recordUrl: URL, podiumUrl: URL) {
  let fallbackRecord = snapshot.classroomRecordUrl.flatMap(URL.init(string:))
    ?? URL(string: "edupi://classroom-live?autoStart=1")!
  let fallbackPodium = snapshot.podiumRemoteUrl.flatMap(URL.init(string:))
    ?? URL(string: "edupi://podium-remote")!

  let todayIso = edupiCurrentBeijingDateIso(for: date)
  let snapshotFresh = snapshot.snapshotDateIso == nil || snapshot.snapshotDateIso == todayIso
  let nowMins = edupiBeijingMinutesOfDay(for: date)

  if snapshotFresh, let classes = snapshot.todayClasses, !classes.isEmpty {
    let timed = classes
      .filter { $0.startMin != nil }
      .sorted { ($0.startMin ?? 9999) < ($1.startMin ?? 9999) }

    if let active = timed.first(where: { ($0.endMin ?? (($0.startMin ?? 0) + 45)) >= nowMins }) {
      let startM = active.startMin ?? 0
      let endM = active.endMin ?? (startM + 45)
      let room = active.className?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
      let subj = active.subject?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
      let label: String
      if !room.isEmpty && !subj.isEmpty {
        label = "\(room) · \(subj)"
      } else {
        label = active.title
      }
      let diff = startM - nowMins
      let sub: String
      if diff <= 0 && nowMins <= endM {
        sub = "正在上课 · 轻点立即息屏记录"
      } else if diff > 0 && diff <= 60 {
        sub = "\(diff) 分钟后上课 · 轻点做好准备"
      } else {
        sub = "轻点立即开始息屏课堂记录"
      }
      let recUrl = active.recordUrl.flatMap(URL.init(string:)) ?? fallbackRecord
      let podUrl = active.podiumUrl.flatMap(URL.init(string:)) ?? fallbackPodium
      return (active.time, label, sub, recUrl, podUrl)
    }

    if !timed.isEmpty {
      return (
        "已结束",
        "今日课程已完成",
        "轻点仍可随时补录或进讲台",
        URL(string: "edupi://classroom-live?autoStart=1")!,
        fallbackPodium
      )
    }
  }

  let room = snapshot.nextClassRoomOrClass?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
  let subj = snapshot.nextClassSubject?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
  let fallbackTitle: String
  if !snapshotFresh {
    fallbackTitle = "打开 EduPi 同步今日课表"
  } else if !room.isEmpty && !subj.isEmpty {
    fallbackTitle = "\(room) · \(subj)"
  } else if let t = snapshot.nextClassTitle, !t.isEmpty {
    fallbackTitle = t
  } else {
    fallbackTitle = "一键课堂实录"
  }
  let timeBadge = snapshotFresh && (snapshot.nextClassTime?.isEmpty == false)
    ? (snapshot.nextClassTime ?? "随时")
    : "随时"
  let sub = snapshotFresh ? (snapshot.nextClassSub ?? "轻点立即开始息屏课堂记录") : "轻点同步最新课表与铃声"
  return (timeBadge, fallbackTitle, sub, fallbackRecord, fallbackPodium)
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
    let snap = loadEduPiSnapshot()
    var dates: [Date] = [now]

    // Pre-schedule exact Lock Screen widget refresh entries at every class start/end transition today
    let todayIso = edupiCurrentBeijingDateIso(for: now)
    if snap.snapshotDateIso == nil || snap.snapshotDateIso == todayIso,
       let classes = snap.todayClasses {
      var minuteMarks = Set<Int>()
      for cls in classes {
        if let s = cls.startMin {
          if s >= 5 { minuteMarks.insert(s - 5) }
          minuteMarks.insert(s)
          minuteMarks.insert(cls.endMin ?? (s + 45))
        }
      }
      for m in minuteMarks.sorted() {
        if let d = edupiDateAtBeijingMinutes(baseDate: now, minutesOfDay: m),
           d > now.addingTimeInterval(15) {
          dates.append(d)
        }
      }
    }

    // Also add periodic 20-minute refreshes for the next 2 hours so countdowns stay fresh
    for step in 1...6 {
      dates.append(now.addingTimeInterval(TimeInterval(step * 20 * 60)))
    }

    let sortedUnique = dates.sorted().reduce(into: [Date]()) { acc, d in
      if let last = acc.last, d.timeIntervalSince(last) < 30 { return }
      acc.append(d)
    }
    let entries = sortedUnique.prefix(24).map { EduPiEntry(date: $0, snapshot: snap) }
    completion(Timeline(entries: entries, policy: .atEnd))
  }
}

// MARK: - Editorial Theme Tokens

private struct EduPiWidgetTheme {
  let scheme: ColorScheme

  var accent: Color {
    scheme == .dark
      ? Color(red: 0.36, green: 0.62, blue: 1.0) // Electric Blue (Dark #3)
      : Color(red: 0.85, green: 0.33, blue: 0.12) // Terracotta Orange (Light #1)
  }

  var warmOrange: Color {
    Color(red: 0.88, green: 0.38, blue: 0.16)
  }

  var success: Color {
    Color(red: 0.13, green: 0.72, blue: 0.45)
  }

  var background: Color {
    scheme == .dark
      ? Color(red: 0.10, green: 0.10, blue: 0.095)
      : Color(red: 0.97, green: 0.96, blue: 0.94)
  }

  var cardFill: Color {
    scheme == .dark
      ? Color(red: 0.16, green: 0.16, blue: 0.15)
      : Color.white
  }

  var subtleBorder: Color {
    scheme == .dark
      ? Color.white.opacity(0.08)
      : Color.black.opacity(0.06)
  }
}

// M122: Reusable Pure-SwiftUI Mini Progress Ring for Home & Lock Screen Widgets
private struct EduPiMiniRingView: View {
  let percent: Int
  let tint: Color
  let size: CGFloat
  let lineWidth: CGFloat

  var body: some View {
    let clamped = min(100, max(0, percent))
    let ratio = Double(clamped) / 100.0
    ZStack {
      Circle()
        .stroke(tint.opacity(0.18), lineWidth: lineWidth)
      Circle()
        .trim(from: 0, to: ratio)
        .stroke(tint, style: StrokeStyle(lineWidth: lineWidth, lineCap: .round))
        .rotationEffect(.degrees(-90))
      Text("\(clamped)%")
        .font(.system(size: max(8, size * 0.27), weight: .bold, design: .rounded))
        .foregroundColor(.primary)
        .minimumScaleFactor(0.6)
        .lineLimit(1)
    }
    .frame(width: size, height: size)
  }
}

// MARK: - Widget 1: 今日课表与待办 (Small / Medium / Lock Screen Circular & Rectangular)

struct EduPiTodayWidgetView: View {
  @Environment(\.widgetFamily) var family
  @Environment(\.colorScheme) var scheme
  let entry: EduPiEntry

  var body: some View {
    let theme = EduPiWidgetTheme(scheme: scheme)
    let ringPct = entry.snapshot.todayRingPercent ?? 0
    let ringTint = ringPct >= 100 ? theme.success : theme.accent
    let classesDone = entry.snapshot.todayClassesDone ?? 0
    let classesTotal = entry.snapshot.todayClassesTotal ?? (entry.snapshot.todayClasses?.count ?? 0)
    switch family {
    case .accessoryCircular:
      ZStack {
        Circle()
          .stroke(Color.primary.opacity(0.22), lineWidth: 4.5)
        Circle()
          .trim(from: 0, to: Double(min(100, max(0, ringPct))) / 100.0)
          .stroke(Color.primary, style: StrokeStyle(lineWidth: 4.5, lineCap: .round))
          .rotationEffect(.degrees(-90))
        VStack(spacing: 0) {
          Text("\(ringPct)%")
            .font(.system(size: 13, weight: .heavy, design: .rounded))
          if classesTotal > 0 {
            Text("\(classesDone)/\(classesTotal)节")
              .font(.system(size: 8.5, weight: .semibold))
              .foregroundStyle(.secondary)
          }
        }
      }
      .padding(3)
      .widgetURL(URL(string: "edupi://"))

    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 2) {
        HStack(spacing: 4) {
          Image(systemName: "sparkles")
            .font(.system(size: 10, weight: .bold))
          Text(entry.snapshot.todayRingPercent != nil
            ? "\(entry.snapshot.phaseLabel ?? "今日") · \(ringPct)%"
            : (entry.snapshot.phaseLabel ?? "EduPi"))
            .font(.caption2.bold())
        }
        .foregroundStyle(.secondary)
        Text(entry.snapshot.nextClassTitle ?? "今日无排课")
          .font(.headline)
          .lineLimit(1)
        Text(entry.snapshot.homeroomSummaryText ?? entry.snapshot.topTaskTitle ?? "")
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
            .foregroundColor(theme.accent)
            .padding(.horizontal, 7)
            .padding(.vertical, 3)
            .background(theme.accent.opacity(0.14))
            .clipShape(Capsule())
          Spacer()
          if entry.snapshot.todayRingPercent != nil {
            EduPiMiniRingView(percent: ringPct, tint: ringTint, size: 32, lineWidth: 3.5)
          } else {
            Image(systemName: "waveform.circle.fill")
              .font(.system(size: 16))
              .foregroundColor(theme.accent)
          }
        }
        Spacer(minLength: 2)
        Text(entry.snapshot.nextClassTitle ?? "今日无排课")
          .font(.system(size: 14.5, weight: .bold))
          .lineLimit(2)
          .foregroundColor(.primary)
        Text(entry.snapshot.nextClassSub ?? "轻点打开 EduPi")
          .font(.caption2)
          .lineLimit(1)
          .foregroundColor(.secondary)
        Divider()
        HStack {
          if classesTotal > 0 {
            Text("课 \(classesDone)/\(classesTotal)")
              .font(.caption2.weight(.semibold))
              .foregroundColor(.secondary)
          } else {
            Text("待办 \(entry.snapshot.pendingTaskCount ?? 0)")
              .font(.caption2.weight(.semibold))
              .foregroundColor(.secondary)
          }
          Spacer()
          if (entry.snapshot.homeroomTotalCount ?? 0) > 0 {
            let hrClear = entry.snapshot.homeroomAllClear == true
            Text("班务 \(entry.snapshot.homeroomDoneCount ?? 0)/\(entry.snapshot.homeroomTotalCount ?? 0)")
              .font(.caption2.bold())
              .foregroundColor(hrClear ? theme.success : theme.warmOrange)
          } else if (entry.snapshot.absentToday ?? 0) > 0 {
            Text("缺勤 \(entry.snapshot.absentToday ?? 0)")
              .font(.caption2.bold())
              .foregroundColor(theme.warmOrange)
          }
        }
      }
      .padding(14)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .edupiWidgetBackground(theme.background)
      .widgetURL(URL(string: "edupi://"))

    default:
      VStack(alignment: .leading, spacing: 8) {
        HStack(spacing: 8) {
          if entry.snapshot.todayRingPercent != nil {
            EduPiMiniRingView(percent: ringPct, tint: ringTint, size: 34, lineWidth: 3.5)
          }
          VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 5) {
              Text(entry.snapshot.phaseLabel ?? "今日节奏")
                .font(.caption2.bold())
                .foregroundColor(theme.accent)
                .padding(.horizontal, 7)
                .padding(.vertical, 2)
                .background(theme.accent.opacity(0.14))
                .clipShape(Capsule())
              Text(entry.snapshot.className ?? "EduPi")
                .font(.caption2)
                .foregroundColor(.secondary)
                .lineLimit(1)
            }
            if let summary = entry.snapshot.todaySummaryText, !summary.isEmpty {
              Text(summary)
                .font(.system(size: 10.5, weight: .medium))
                .foregroundColor(.secondary)
                .lineLimit(1)
            }
          }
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
            .background(theme.accent)
            .clipShape(Capsule())
          }
        }

        VStack(alignment: .leading, spacing: 3) {
          Text(entry.snapshot.nextClassTitle ?? "今日无排课")
            .font(.system(size: 15.5, weight: .bold))
            .lineLimit(1)
          if let todayList = entry.snapshot.todayClasses, !todayList.isEmpty {
            HStack(spacing: 4) {
              ForEach(Array(todayList.prefix(8).enumerated()), id: \.offset) { _, cls in
                let isCurrent = cls.status == "current"
                let isDone = cls.status == "done"
                Capsule()
                  .fill(isCurrent ? theme.accent : (isDone ? theme.success.opacity(0.75) : Color.secondary.opacity(0.25)))
                  .frame(width: isCurrent ? 18 : 10, height: 4)
              }
              Spacer()
              Text(entry.snapshot.nextClassSub ?? "")
                .font(.caption2)
                .foregroundColor(.secondary)
                .lineLimit(1)
            }
          } else {
            Text(entry.snapshot.nextClassSub ?? "")
              .font(.caption)
              .foregroundColor(.secondary)
              .lineLimit(1)
          }
        }

        Divider()

        HStack(spacing: 10) {
          if let hrSummary = entry.snapshot.homeroomSummaryText, !hrSummary.isEmpty {
            let hrClear = entry.snapshot.homeroomAllClear == true
            Link(destination: URL(string: entry.snapshot.homeroomNextGapUrl ?? "edupi://homeroom")!) {
              HStack(spacing: 4) {
                Image(systemName: hrClear ? "checkmark.seal.fill" : "exclamationmark.circle.fill")
                  .font(.system(size: 11))
                  .foregroundColor(hrClear ? theme.success : theme.warmOrange)
                Text(hrSummary)
                  .font(.caption2.bold())
                  .foregroundColor(hrClear ? theme.success : theme.warmOrange)
                  .lineLimit(1)
              }
            }
          } else {
            Image(systemName: "checkmark.circle")
              .font(.system(size: 13))
              .foregroundColor(theme.accent)
            Text(entry.snapshot.topTaskTitle ?? "暂无待办任务")
              .font(.caption)
              .lineLimit(1)
              .foregroundColor(.primary)
          }
          Spacer()
          Text("待办 \(entry.snapshot.pendingTaskCount ?? 0) 项")
            .font(.caption2.bold())
            .foregroundColor(.secondary)
        }
      }
      .padding(14)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .edupiWidgetBackground(theme.background)
      .widgetURL(URL(string: "edupi://"))
    }
  }
}

// MARK: - Widget 2: 一秒直达快捷工具箱 (Small / Medium)

struct EduPiQuickActionsWidgetView: View {
  @Environment(\.widgetFamily) var family
  @Environment(\.colorScheme) var scheme
  let entry: EduPiEntry

  private struct ActionTile: Identifiable {
    let id: String
    let title: String
    let sub: String
    let icon: String
    let url: String
    let tint: Color
  }

  var body: some View {
    let theme = EduPiWidgetTheme(scheme: scheme)
    let tiles: [ActionTile] = [
      ActionTile(
        id: "call",
        title: "实时通话",
        sub: "秒连小派",
        icon: "phone.fill",
        url: "edupi://chat?call=realtime",
        tint: theme.warmOrange
      ),
      ActionTile(
        id: "chat",
        title: "AI 出卷",
        sub: "Word/PPT",
        icon: "sparkles",
        url: "edupi://chat",
        tint: theme.accent
      ),
      ActionTile(
        id: "attendance",
        title: "考勤点名",
        sub: "早读快刷",
        icon: "person.badge.clock.fill",
        url: "edupi://homeroom?open=attendance",
        tint: theme.success
      ),
      ActionTile(
        id: "zhixue",
        title: "智学学情",
        sub: "抓数诊断",
        icon: "chart.bar.doc.horizontal.fill",
        url: "edupi://zhixue",
        tint: Color(red: 0.48, green: 0.36, blue: 0.90)
      ),
    ]

    if family == .systemSmall {
      VStack(alignment: .leading, spacing: 8) {
        HStack {
          Text("EduPi 捷径")
            .font(.caption2.bold())
            .foregroundColor(.secondary)
          Spacer()
          Image(systemName: "bolt.fill")
            .font(.system(size: 11))
            .foregroundColor(theme.accent)
        }
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 7), GridItem(.flexible(), spacing: 7)], spacing: 7) {
          ForEach(tiles) { tile in
            Link(destination: URL(string: tile.url)!) {
              VStack(spacing: 4) {
                Image(systemName: tile.icon)
                  .font(.system(size: 15, weight: .semibold))
                  .foregroundColor(tile.tint)
                Text(tile.title)
                  .font(.system(size: 10.5, weight: .bold))
                  .foregroundColor(.primary)
                  .lineLimit(1)
              }
              .frame(maxWidth: .infinity, minHeight: 48)
              .background(theme.cardFill)
              .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
              .overlay(
                RoundedRectangle(cornerRadius: 11, style: .continuous)
                  .stroke(theme.subtleBorder, lineWidth: 0.5)
              )
            }
          }
        }
      }
      .padding(12)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .edupiWidgetBackground(theme.background)
    } else {
      VStack(alignment: .leading, spacing: 9) {
        HStack {
          Text("EduPi 教学快捷工具箱")
            .font(.caption.bold())
            .foregroundColor(.primary)
          Spacer()
          Text(entry.snapshot.className ?? "一秒直达")
            .font(.caption2)
            .foregroundColor(.secondary)
            .lineLimit(1)
        }
        HStack(spacing: 8) {
          ForEach(tiles) { tile in
            Link(destination: URL(string: tile.url)!) {
              VStack(alignment: .leading, spacing: 6) {
                ZStack {
                  RoundedRectangle(cornerRadius: 9, style: .continuous)
                    .fill(tile.tint.opacity(0.15))
                    .frame(width: 32, height: 32)
                  Image(systemName: tile.icon)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundColor(tile.tint)
                }
                Spacer(minLength: 2)
                Text(tile.title)
                  .font(.system(size: 12.5, weight: .bold))
                  .foregroundColor(.primary)
                  .lineLimit(1)
                Text(tile.sub)
                  .font(.system(size: 10))
                  .foregroundColor(.secondary)
                  .lineLimit(1)
              }
              .padding(9)
              .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
              .background(theme.cardFill)
              .clipShape(RoundedRectangle(cornerRadius: 13, style: .continuous))
              .overlay(
                RoundedRectangle(cornerRadius: 13, style: .continuous)
                  .stroke(theme.subtleBorder, lineWidth: 0.5)
              )
            }
          }
        }
      }
      .padding(13)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .edupiWidgetBackground(theme.background)
    }
  }
}

// MARK: - Widget 3: 今日课表时间轴 & 待办清单 (Medium / Large)

struct EduPiScheduleBoardWidgetView: View {
  @Environment(\.widgetFamily) var family
  @Environment(\.colorScheme) var scheme
  let entry: EduPiEntry

  private var chineseTodayLabel: String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "zh_CN")
    f.dateFormat = "M月d日 EEE"
    return f.string(from: entry.date)
  }

  var body: some View {
    let theme = EduPiWidgetTheme(scheme: scheme)
    let classes = Array((entry.snapshot.todayClasses ?? []).prefix(family == .systemLarge ? 5 : 3))
    let tasks = Array((entry.snapshot.topTasks ?? []).prefix(family == .systemLarge ? 4 : 2))

    VStack(alignment: .leading, spacing: 8) {
      HStack {
        HStack(spacing: 5) {
          Image(systemName: "calendar")
            .font(.system(size: 12, weight: .bold))
            .foregroundColor(theme.accent)
          Text("今日课表 · \(chineseTodayLabel)")
            .font(.caption.bold())
            .foregroundColor(.primary)
            .lineLimit(1)
        }
        Spacer()
        if (entry.snapshot.todayClassesTotal ?? 0) > 0 {
          Text("已上 \(entry.snapshot.todayClassesDone ?? 0)/\(entry.snapshot.todayClassesTotal ?? 0)")
            .font(.system(size: 10, weight: .bold))
            .foregroundColor(theme.accent)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(theme.accent.opacity(0.12))
            .clipShape(Capsule())
        }
        Link(destination: URL(string: "edupi://schedule")!) {
          Text("完整课表 →")
            .font(.caption2.bold())
            .foregroundColor(theme.accent)
        }
      }

      if classes.isEmpty {
        HStack(spacing: 8) {
          Image(systemName: "sun.max.fill")
            .foregroundColor(theme.warmOrange)
          VStack(alignment: .leading, spacing: 1) {
            Text(entry.snapshot.nextClassTitle ?? "今日暂无排课")
              .font(.caption.bold())
              .foregroundColor(.primary)
            Text(entry.snapshot.nextClassSub ?? "点此查看周课表或导入校历")
              .font(.caption2)
              .foregroundColor(.secondary)
          }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.cardFill)
        .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
      } else {
        VStack(spacing: 5) {
          ForEach(Array(classes.enumerated()), id: \.offset) { _, cls in
            let isCurrent = cls.status == "current"
            let isDone = cls.status == "done"
            HStack(spacing: 8) {
              Circle()
                .fill(isCurrent ? theme.accent : (isDone ? Color.secondary.opacity(0.35) : theme.warmOrange.opacity(0.8)))
                .frame(width: 6, height: 6)
              Text(cls.time)
                .font(.system(size: 11, weight: .semibold, design: .monospaced))
                .foregroundColor(isCurrent ? theme.accent : .secondary)
                .frame(width: 44, alignment: .leading)
              Text(cls.title)
                .font(.system(size: 12.5, weight: isCurrent ? .bold : .semibold))
                .foregroundColor(isDone ? .secondary : .primary)
                .lineLimit(1)
              Spacer()
              if let sub = cls.subtitle, !sub.isEmpty {
                Text(sub)
                  .font(.caption2)
                  .foregroundColor(.secondary)
                  .lineLimit(1)
              }
            }
            .padding(.horizontal, 9)
            .padding(.vertical, 5)
            .background(isCurrent ? theme.accent.opacity(0.10) : theme.cardFill)
            .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
          }
        }
      }

      if family == .systemLarge {
        Divider()
        HStack {
          Text("待办清单（\(entry.snapshot.pendingTaskCount ?? tasks.count)）")
            .font(.caption.bold())
            .foregroundColor(.secondary)
          Spacer()
          Link(destination: URL(string: "edupi://tasks")!) {
            Text("全部任务 →")
              .font(.caption2.bold())
              .foregroundColor(theme.accent)
          }
        }
        if tasks.isEmpty {
          Text("今日待办已清零，轻松备课")
            .font(.caption)
            .foregroundColor(.secondary)
            .padding(.vertical, 4)
        } else {
          VStack(spacing: 5) {
            ForEach(Array(tasks.enumerated()), id: \.offset) { _, t in
              Link(destination: URL(string: "edupi://tasks")!) {
                HStack(spacing: 7) {
                  Image(systemName: "circle")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundColor(theme.accent)
                  Text(t.title)
                    .font(.caption)
                    .foregroundColor(.primary)
                    .lineLimit(1)
                  Spacer()
                  if let due = t.dueLabel, !due.isEmpty {
                    Text(due)
                      .font(.caption2)
                      .foregroundColor(.secondary)
                  }
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 5)
                .background(theme.cardFill)
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
              }
            }
          }
        }
      }
      Spacer(minLength: 0)
    }
    .padding(14)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .edupiWidgetBackground(theme.background)
    .widgetURL(URL(string: "edupi://schedule"))
  }
}

// MARK: - Widget 4: 班务与智学网学情脉搏 (Small / Medium)

struct EduPiClassPulseWidgetView: View {
  @Environment(\.widgetFamily) var family
  @Environment(\.colorScheme) var scheme
  let entry: EduPiEntry

  var body: some View {
    let theme = EduPiWidgetTheme(scheme: scheme)
    let rateText = entry.snapshot.zhixueAvgRate.map { String(format: "%.1f%%", $0) } ?? "--"
    let focusText = entry.snapshot.zhixueFocusCount.map { "\($0)人" } ?? "未同步"
    let clsName = entry.snapshot.zhixueClassName ?? entry.snapshot.className ?? "班级学情"

    if family == .systemSmall {
      VStack(alignment: .leading, spacing: 6) {
        HStack {
          Text(clsName)
            .font(.caption2.bold())
            .foregroundColor(.secondary)
            .lineLimit(1)
          Spacer()
          Image(systemName: "chart.bar.fill")
            .font(.system(size: 12))
            .foregroundColor(theme.accent)
        }
        Spacer(minLength: 2)
        Text(rateText)
          .font(.system(size: 28, weight: .heavy, design: .rounded))
          .foregroundColor(.primary)
        Text(entry.snapshot.zhixueAvgRate != nil ? "智学网班级均分率" : "点此连接智学网")
          .font(.caption2)
          .foregroundColor(.secondary)
        Spacer(minLength: 2)
        HStack {
          if (entry.snapshot.homeroomTotalCount ?? 0) > 0 {
            let hrClear = entry.snapshot.homeroomAllClear == true
            Text("班务 \(entry.snapshot.homeroomDoneCount ?? 0)/\(entry.snapshot.homeroomTotalCount ?? 0)")
              .font(.caption2.bold())
              .foregroundColor(hrClear ? theme.success : theme.warmOrange)
          } else {
            Text("关注 \(focusText)")
              .font(.caption2.bold())
              .foregroundColor(theme.warmOrange)
          }
          Spacer()
          Text("缺勤 \(entry.snapshot.absentToday ?? 0)")
            .font(.caption2)
            .foregroundColor(.secondary)
        }
      }
      .padding(14)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .edupiWidgetBackground(theme.background)
      .widgetURL(URL(string: "edupi://zhixue"))
    } else {
      VStack(alignment: .leading, spacing: 9) {
        HStack {
          HStack(spacing: 5) {
            Image(systemName: "chart.bar.doc.horizontal.fill")
              .font(.system(size: 12))
              .foregroundColor(theme.accent)
            Text("\(clsName) · 班务与智学脉搏")
              .font(.caption.bold())
              .foregroundColor(.primary)
              .lineLimit(1)
          }
          Spacer()
          Link(destination: URL(string: "edupi://zhixue")!) {
            Text("智学网 →")
              .font(.caption2.bold())
              .foregroundColor(theme.accent)
          }
        }

        HStack(spacing: 8) {
          metricBox(title: "班级均分率", value: rateText, tint: theme.accent, theme: theme)
          metricBox(title: "重点关注", value: focusText, tint: theme.warmOrange, theme: theme)
          metricBox(title: "今日缺勤", value: "\(entry.snapshot.absentToday ?? 0)", tint: theme.success, theme: theme)
          metricBox(title: "待办审核", value: "\(entry.snapshot.attentionCount ?? 0)", tint: Color.purple, theme: theme)
        }

        if let rate = entry.snapshot.zhixueAvgRate {
          ProgressView(value: min(1.0, max(0.0, rate / 100.0)))
            .tint(theme.accent)
        }

        if let hrSummary = entry.snapshot.homeroomSummaryText, !hrSummary.isEmpty {
          let hrClear = entry.snapshot.homeroomAllClear == true
          Link(destination: URL(string: entry.snapshot.homeroomNextGapUrl ?? "edupi://homeroom")!) {
            HStack(spacing: 5) {
              Image(systemName: hrClear ? "checkmark.circle.fill" : "clock.badge.exclamationmark")
                .font(.system(size: 11))
                .foregroundColor(hrClear ? theme.success : theme.warmOrange)
              Text(entry.snapshot.homeroomNextGapLabel ?? hrSummary)
                .font(.caption2.bold())
                .foregroundColor(hrClear ? theme.success : theme.warmOrange)
                .lineLimit(1)
              Spacer()
              Text(hrClear ? "今日全清" : "去处理 →")
                .font(.caption2.bold())
                .foregroundColor(theme.accent)
            }
          }
        } else if let rep = entry.snapshot.zhixueLatestReport, !rep.isEmpty {
          Text("最近作业：\(rep)")
            .font(.caption2)
            .foregroundColor(.secondary)
            .lineLimit(1)
        } else {
          Text("点此打开智学网网页登录或抓数，AI 自动生成分层巩固卷")
            .font(.caption2)
            .foregroundColor(.secondary)
            .lineLimit(1)
        }
      }
      .padding(13)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .edupiWidgetBackground(theme.background)
      .widgetURL(URL(string: "edupi://zhixue"))
    }
  }

  private func metricBox(title: String, value: String, tint: Color, theme: EduPiWidgetTheme) -> some View {
    VStack(alignment: .leading, spacing: 3) {
      Text(value)
        .font(.system(size: 15, weight: .heavy, design: .rounded))
        .foregroundColor(tint)
        .lineLimit(1)
        .minimumScaleFactor(0.7)
      Text(title)
        .font(.system(size: 9.5, weight: .medium))
        .foregroundColor(.secondary)
        .lineLimit(1)
    }
    .padding(.horizontal, 8)
    .padding(.vertical, 8)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(theme.cardFill)
    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
    .overlay(
      RoundedRectangle(cornerRadius: 10, style: .continuous)
        .stroke(theme.subtleBorder, lineWidth: 0.5)
    )
  }
}

// MARK: - Widget 5: 小派 AI 工作台与后台状态 (Small / Medium / Lock Screen Circular & Inline)

struct EduPiAiStudioWidgetView: View {
  @Environment(\.widgetFamily) var family
  @Environment(\.colorScheme) var scheme
  let entry: EduPiEntry

  var body: some View {
    let theme = EduPiWidgetTheme(scheme: scheme)
    let isRunning = (entry.snapshot.aiRunningTitle?.isEmpty == false)
    let targetUrl: URL = {
      if let sid = entry.snapshot.aiRunningSessionId, !sid.isEmpty {
        return URL(string: "edupi://chat?sessionId=\(sid)") ?? URL(string: "edupi://chat")!
      }
      return URL(string: "edupi://chat")!
    }()

    switch family {
    case .accessoryCircular:
      ZStack {
        Circle()
          .fill(Color.primary.opacity(0.14))
        Image(systemName: isRunning ? "gearshape.2.fill" : "sparkles")
          .font(.system(size: 20, weight: .bold))
      }
      .widgetURL(targetUrl)

    case .accessoryInline:
      Label(
        isRunning
          ? "小派制作中：\(entry.snapshot.aiRunningTitle ?? "任务")"
          : "EduPi · 待办 \(entry.snapshot.pendingTaskCount ?? 0)",
        systemImage: isRunning ? "sparkles" : "graduationcap.fill"
      )
      .widgetURL(targetUrl)

    case .systemSmall:
      VStack(alignment: .leading, spacing: 6) {
        HStack {
          Circle()
            .fill(isRunning ? theme.warmOrange : theme.success)
            .frame(width: 8, height: 8)
          Text(isRunning ? "后台制作中" : "小派待命")
            .font(.caption2.bold())
            .foregroundColor(isRunning ? theme.warmOrange : theme.success)
          Spacer()
          Image(systemName: "sparkles")
            .font(.system(size: 13, weight: .bold))
            .foregroundColor(theme.accent)
        }
        Spacer(minLength: 2)
        if isRunning {
          Text(entry.snapshot.aiRunningTitle ?? "后台任务")
            .font(.system(size: 14, weight: .bold))
            .lineLimit(2)
          Text(entry.snapshot.aiRunningStep ?? "正在处理…")
            .font(.caption2)
            .foregroundColor(.secondary)
            .lineLimit(1)
        } else if let file = entry.snapshot.aiLastFileName, !file.isEmpty {
          Text("刚生成文档")
            .font(.caption2)
            .foregroundColor(.secondary)
          Text(file)
            .font(.system(size: 13.5, weight: .bold))
            .lineLimit(2)
        } else {
          Text("一秒出试卷、PPT 与学情图")
            .font(.system(size: 14, weight: .bold))
            .lineLimit(2)
          Text("轻点立即对话或语音派单")
            .font(.caption2)
            .foregroundColor(.secondary)
        }
        Spacer(minLength: 0)
      }
      .padding(14)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .edupiWidgetBackground(theme.background)
      .widgetURL(targetUrl)

    default:
      VStack(alignment: .leading, spacing: 9) {
        HStack {
          Circle()
            .fill(isRunning ? theme.warmOrange : theme.success)
            .frame(width: 8, height: 8)
          Text(isRunning ? "小派正在后台工作" : "小派 AI 创作工作台")
            .font(.caption.bold())
            .foregroundColor(.primary)
          Spacer()
          Link(destination: targetUrl) {
            Text(isRunning ? "查看进度 →" : "进入对话 →")
              .font(.caption2.bold())
              .foregroundColor(theme.accent)
          }
        }

        if isRunning {
          VStack(alignment: .leading, spacing: 3) {
            Text(entry.snapshot.aiRunningTitle ?? "后台文档生成")
              .font(.system(size: 15, weight: .bold))
              .lineLimit(1)
            Text(entry.snapshot.aiRunningStep ?? "正在执行云端技能，完成后推送通知")
              .font(.caption)
              .foregroundColor(.secondary)
              .lineLimit(1)
          }
          .padding(10)
          .frame(maxWidth: .infinity, alignment: .leading)
          .background(theme.cardFill)
          .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
        } else {
          HStack(spacing: 8) {
            studioChip(icon: "doc.text.fill", title: "Word 试卷", url: "edupi://chat?preset=word", tint: theme.accent, theme: theme)
            studioChip(icon: "play.rectangle.fill", title: "PPT 课件", url: "edupi://chat?preset=ppt", tint: theme.warmOrange, theme: theme)
            studioChip(icon: "chart.bar.fill", title: "智学诊断", url: "edupi://zhixue", tint: Color.purple, theme: theme)
          }
        }

        if let file = entry.snapshot.aiLastFileName, !file.isEmpty, !isRunning {
          Text("最近产物：\(file)")
            .font(.caption2)
            .foregroundColor(.secondary)
            .lineLimit(1)
        }
      }
      .padding(13)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .edupiWidgetBackground(theme.background)
      .widgetURL(targetUrl)
    }
  }

  private func studioChip(icon: String, title: String, url: String, tint: Color, theme: EduPiWidgetTheme) -> some View {
    Link(destination: URL(string: url)!) {
      VStack(spacing: 5) {
        Image(systemName: icon)
          .font(.system(size: 16, weight: .semibold))
          .foregroundColor(tint)
        Text(title)
          .font(.system(size: 11, weight: .bold))
          .foregroundColor(.primary)
          .lineLimit(1)
      }
      .frame(maxWidth: .infinity, minHeight: 54)
      .background(theme.cardFill)
      .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
      .overlay(
        RoundedRectangle(cornerRadius: 11, style: .continuous)
          .stroke(theme.subtleBorder, lineWidth: 0.5)
      )
    }
  }
}

// MARK: - Widget 6: 锁屏课堂记录组件 (Lock Screen Rectangular / Circular / Inline + Home Small)

struct EduPiClassroomLockWidgetView: View {
  @Environment(\.widgetFamily) var family
  @Environment(\.colorScheme) var scheme
  let entry: EduPiEntry

  private var isRecording: Bool {
    entry.snapshot.isClassroomRecording == true
  }

  var body: some View {
    let theme = EduPiWidgetTheme(scheme: scheme)
    let crimson = Color(red: 0.92, green: 0.25, blue: 0.24)
    let live = edupiResolveLiveClass(snapshot: entry.snapshot, at: entry.date)
    let recordUrl = live.recordUrl
    let timeBadge = live.time
    let classTitle = live.title

    switch family {
    case .accessoryCircular:
      ZStack {
        AccessoryWidgetBackground()
        VStack(spacing: 2) {
          Image(systemName: isRecording ? "waveform" : "record.circle.fill")
            .font(.system(size: 19, weight: .bold))
          Text(isRecording ? "录课中" : "录课")
            .font(.system(size: 9.5, weight: .bold))
        }
      }
      .edupiAccessoryBackground()
      .widgetURL(recordUrl)

    case .accessoryInline:
      Label(
        isRecording
          ? "正在录课 · \(classTitle)"
          : "\(timeBadge) \(classTitle) · 点此录课",
        systemImage: isRecording ? "waveform" : "record.circle.fill"
      )
      .edupiAccessoryBackground()
      .widgetURL(recordUrl)

    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 2.5) {
        HStack(spacing: 4) {
          Image(systemName: isRecording ? "waveform.circle.fill" : "record.circle.fill")
            .font(.system(size: 11, weight: .bold))
          Text(isRecording ? "课堂记录中" : "课堂记录")
            .font(.system(size: 11, weight: .bold))
          Spacer(minLength: 4)
          Text(timeBadge)
            .font(.system(size: 11, weight: .bold, design: .monospaced))
        }
        Text(classTitle)
          .font(.system(size: 13.5, weight: .bold))
          .lineLimit(1)
        Text(isRecording ? "点此返回实录与一键打点" : live.sub)
          .font(.system(size: 10.5))
          .foregroundStyle(.secondary)
          .lineLimit(1)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .edupiAccessoryBackground()
      .widgetURL(recordUrl)

    default:
      VStack(alignment: .leading, spacing: 7) {
        HStack {
          HStack(spacing: 5) {
            Circle()
              .fill(crimson)
              .frame(width: 8, height: 8)
            Text(isRecording ? "实录中" : "课堂记录")
              .font(.caption2.bold())
              .foregroundColor(crimson)
          }
          Spacer()
          Text(timeBadge)
            .font(.system(size: 11, weight: .bold, design: .monospaced))
            .foregroundColor(.secondary)
        }
        Spacer(minLength: 2)
        Text(classTitle)
          .font(.system(size: 15, weight: .bold))
          .foregroundColor(.primary)
          .lineLimit(2)
        Text(live.sub)
          .font(.caption2)
          .foregroundColor(.secondary)
          .lineLimit(1)
        Spacer(minLength: 2)
        HStack(spacing: 5) {
          Image(systemName: isRecording ? "waveform" : "mic.fill")
            .font(.system(size: 11, weight: .bold))
          Text(isRecording ? "返回实时录课" : "一键开始录课")
            .font(.system(size: 11, weight: .bold))
        }
        .foregroundColor(.white)
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity)
        .background(crimson)
        .clipShape(Capsule())
      }
      .padding(13)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .edupiWidgetBackground(theme.background)
      .widgetURL(recordUrl)
    }
  }
}

// MARK: - Widget 7: 锁屏讲台演示组件 (Lock Screen Rectangular / Circular / Inline + Home Small)

struct EduPiPodiumLockWidgetView: View {
  @Environment(\.widgetFamily) var family
  @Environment(\.colorScheme) var scheme
  let entry: EduPiEntry

  var body: some View {
    let theme = EduPiWidgetTheme(scheme: scheme)
    let amber = Color(red: 0.92, green: 0.56, blue: 0.12)
    let live = edupiResolveLiveClass(snapshot: entry.snapshot, at: entry.date)
    let podiumUrl = live.podiumUrl
    let timeBadge = live.time
    let classTitle = live.title

    switch family {
    case .accessoryCircular:
      ZStack {
        AccessoryWidgetBackground()
        VStack(spacing: 2) {
          Image(systemName: "play.tv.fill")
            .font(.system(size: 17, weight: .bold))
          Text("演示")
            .font(.system(size: 9.5, weight: .bold))
        }
      }
      .edupiAccessoryBackground()
      .widgetURL(podiumUrl)

    case .accessoryInline:
      Label("讲台演示 · \(classTitle)", systemImage: "play.tv.fill")
        .edupiAccessoryBackground()
        .widgetURL(podiumUrl)

    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 2.5) {
        HStack(spacing: 4) {
          Image(systemName: "play.tv.fill")
            .font(.system(size: 10.5, weight: .bold))
          Text("讲台演示")
            .font(.system(size: 11, weight: .bold))
          Spacer(minLength: 4)
          Text(timeBadge)
            .font(.system(size: 11, weight: .bold, design: .monospaced))
        }
        Text(classTitle)
          .font(.system(size: 13.5, weight: .bold))
          .lineLimit(1)
        Text("翻牌点名 · 随堂加分 · 锁屏倒计时")
          .font(.system(size: 10.5))
          .foregroundStyle(.secondary)
          .lineLimit(1)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .edupiAccessoryBackground()
      .widgetURL(podiumUrl)

    default:
      VStack(alignment: .leading, spacing: 7) {
        HStack {
          Image(systemName: "play.tv.fill")
            .font(.system(size: 12, weight: .bold))
            .foregroundColor(amber)
          Text("讲台演示")
            .font(.caption2.bold())
            .foregroundColor(amber)
          Spacer()
          Text(timeBadge)
            .font(.system(size: 11, weight: .bold, design: .monospaced))
            .foregroundColor(.secondary)
        }
        Spacer(minLength: 2)
        Text(classTitle)
          .font(.system(size: 15, weight: .bold))
          .foregroundColor(.primary)
          .lineLimit(2)
        Text("翻牌点名 · 加分 · 课堂计时")
          .font(.caption2)
          .foregroundColor(.secondary)
          .lineLimit(1)
        Spacer(minLength: 2)
        HStack(spacing: 5) {
          Image(systemName: "sparkles")
            .font(.system(size: 11, weight: .bold))
          Text("进入讲台控场")
            .font(.system(size: 11, weight: .bold))
        }
        .foregroundColor(.white)
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity)
        .background(amber)
        .clipShape(Capsule())
      }
      .padding(13)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .edupiWidgetBackground(theme.background)
      .widgetURL(podiumUrl)
    }
  }
}

// MARK: - REAL iOS Dynamic Island & Lock Screen Live Activity (ActivityKit)

#if canImport(ActivityKit)
@available(iOS 16.2, *)
struct EduPiAiLiveActivity: Widget {
  private let terracotta = Color(red: 0.88, green: 0.38, blue: 0.16)
  private let emerald = Color(red: 0.16, green: 0.78, blue: 0.50)
  private let crimson = Color(red: 0.94, green: 0.27, blue: 0.27)
  private let amber = Color(red: 0.96, green: 0.62, blue: 0.14)

  private func statusColor(_ status: String, kind: String) -> Color {
    if kind == "classroom_live" { return status == "completed" ? emerald : crimson }
    if kind == "podium_demo" { return status == "completed" ? emerald : amber }
    if kind == "class_bell" { return terracotta }
    if kind == "urgent_call" { return crimson }
    if status == "completed" { return emerald }
    if status == "error" { return crimson }
    return terracotta
  }

  private func statusSymbol(_ status: String, kind: String) -> String {
    if kind == "classroom_live" { return status == "completed" ? "checkmark.circle.fill" : "record.circle.fill" }
    if kind == "podium_demo" { return "play.tv.fill" }
    if kind == "class_bell" { return "bell.badge.fill" }
    if kind == "urgent_call" { return "phone.arrow.down.left.fill" }
    if status == "completed" { return "checkmark.circle.fill" }
    if status == "error" { return "exclamationmark.triangle.fill" }
    return "sparkles"
  }

  private func headerLabel(_ status: String, kind: String) -> String {
    if kind == "classroom_live" { return status == "completed" ? "课堂录音已封存" : "课堂记录中" }
    if kind == "podium_demo" { return status == "completed" ? "讲台计时结束" : "讲台演示中" }
    if kind == "class_bell" { return "上课铃响" }
    if kind == "urgent_call" { return "小派紧急来电" }
    if status == "completed" { return "小派已完成" }
    if status == "error" { return "任务中断" }
    return "小派后台工作中"
  }

  private func classBellRecordUrl(lessonTitle: String?) -> URL {
    guard let raw = lessonTitle?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty,
          let encoded = raw.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
          let url = URL(string: "edupi://classroom-live?autoStart=1&lessonTitle=\(encoded)") else {
      return URL(string: "edupi://classroom-live?autoStart=1")!
    }
    return url
  }

  private func destinationUrl(for sessionId: String, kind: String, fileName: String?) -> URL {
    let encoded = sessionId.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? sessionId
    if kind == "classroom_live" {
      return URL(string: "edupi://classroom-live")!
    }
    if kind == "podium_demo" {
      return URL(string: "edupi://podium-remote")!
    }
    if kind == "class_bell" {
      return classBellRecordUrl(lessonTitle: fileName)
    }
    if kind == "urgent_call" {
      return URL(string: "edupi://urgent-call?answer=1&callId=\(encoded)") ?? URL(string: "edupi://urgent-call?answer=1")!
    }
    return URL(string: "edupi://chat?sessionId=\(encoded)") ?? URL(string: "edupi://chat")!
  }

  var body: some WidgetConfiguration {
    ActivityConfiguration(for: EduPiAiActivityAttributes.self) { context in
      // Lock Screen / Banner Live Activity
      let kind = context.attributes.activityKind
      let isUrgentCall = kind == "urgent_call"
      let isClassroomLive = kind == "classroom_live"
      let isPodiumDemo = kind == "podium_demo"
      let isClassBell = kind == "class_bell"
      let tint = statusColor(context.state.status, kind: kind)
      let isDone = context.state.status == "completed"
      let isErr = context.state.status == "error"
      let now = Date()
      let anchorDate = Date(timeIntervalSince1970: context.state.startedAtEpoch)
      let hasFutureCountdown = isPodiumDemo && anchorDate.timeIntervalSince(now) > 1 && !isDone
      let bellStartUrl = classBellRecordUrl(lessonTitle: context.state.fileName)

      VStack(alignment: .leading, spacing: 10) {
        HStack(spacing: 10) {
          ZStack {
            Circle()
              .fill(tint.opacity(isClassroomLive ? 0.28 : 0.22))
              .frame(width: 34, height: 34)
            Image(systemName: statusSymbol(context.state.status, kind: kind))
              .font(.system(size: 15, weight: .bold))
              .foregroundColor(tint)
          }

          VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 6) {
              Text(headerLabel(context.state.status, kind: kind))
                .font(.system(size: 12, weight: .bold))
                .foregroundColor(tint)
              Text(context.state.runnerLabel)
                .font(.system(size: 10, weight: .semibold))
                .foregroundColor(.white.opacity(0.78))
                .padding(.horizontal, 6)
                .padding(.vertical, 2)
                .background(Color.white.opacity(0.13))
                .clipShape(Capsule())
            }
            Text(isClassroomLive || isClassBell ? context.state.taskTitle : (context.state.fileName ?? context.state.taskTitle))
              .font(.system(size: 15.5, weight: .bold))
              .foregroundColor(.white)
              .lineLimit(1)
          }

          Spacer(minLength: 6)

          if isUrgentCall {
            HStack(spacing: 4) {
              Image(systemName: "phone.fill")
                .font(.system(size: 11, weight: .bold))
              Text("接听对话")
                .font(.system(size: 11.5, weight: .bold))
            }
            .foregroundColor(.white)
            .padding(.horizontal, 11)
            .padding(.vertical, 6)
            .background(emerald)
            .clipShape(Capsule())
          } else if isClassroomLive && !isDone && !isErr {
            Text(anchorDate, style: .timer)
              .font(.system(size: 17, weight: .bold, design: .monospaced))
              .foregroundColor(crimson)
              .multilineTextAlignment(.trailing)
              .frame(minWidth: 52, alignment: .trailing)
          } else if hasFutureCountdown {
            Text(timerInterval: now...anchorDate, countsDown: true)
              .font(.system(size: 17, weight: .bold, design: .monospaced))
              .foregroundColor(amber)
              .multilineTextAlignment(.trailing)
              .frame(minWidth: 52, alignment: .trailing)
          } else if isClassBell {
            Text("到点")
              .font(.system(size: 11.5, weight: .bold))
              .foregroundColor(.white)
              .padding(.horizontal, 9)
              .padding(.vertical, 4)
              .background(terracotta)
              .clipShape(Capsule())
          } else if isDone {
            Text("点此打开")
              .font(.system(size: 11, weight: .bold))
              .foregroundColor(.black)
              .padding(.horizontal, 9)
              .padding(.vertical, 5)
              .background(emerald)
              .clipShape(Capsule())
          } else if !isErr {
            Text(anchorDate, style: .timer)
              .font(.system(size: 14, weight: .bold, design: .monospaced))
              .foregroundColor(.white)
              .multilineTextAlignment(.trailing)
              .frame(minWidth: 44, alignment: .trailing)
          }
        }

        HStack(spacing: 8) {
          Text(context.state.stepText)
            .font(.system(size: 12.5))
            .foregroundColor(.white.opacity(0.84))
            .lineLimit(2)
          Spacer()
        }

        if isClassroomLive && !isDone {
          ProgressView(value: context.state.progress)
            .tint(crimson)
          HStack(spacing: 8) {
            Link(destination: URL(string: "edupi://classroom-live?action=mark")!) {
              HStack(spacing: 4) {
                Image(systemName: "bookmark.fill")
                  .font(.system(size: 10.5, weight: .bold))
                Text("标记重点")
                  .font(.system(size: 11.5, weight: .bold))
              }
              .foregroundColor(.white)
              .padding(.horizontal, 11)
              .padding(.vertical, 6)
              .background(Color.white.opacity(0.16))
              .clipShape(Capsule())
            }
            Link(destination: URL(string: "edupi://podium-remote")!) {
              HStack(spacing: 4) {
                Image(systemName: "play.tv.fill")
                  .font(.system(size: 10.5, weight: .bold))
                Text("讲台演示")
                  .font(.system(size: 11.5, weight: .bold))
              }
              .foregroundColor(.white)
              .padding(.horizontal, 11)
              .padding(.vertical, 6)
              .background(Color.white.opacity(0.16))
              .clipShape(Capsule())
            }
            Spacer()
            Link(destination: URL(string: "edupi://classroom-live")!) {
              Text("实录页")
                .font(.system(size: 11.5, weight: .bold))
                .foregroundColor(.white)
                .padding(.horizontal, 11)
                .padding(.vertical, 6)
                .background(crimson)
                .clipShape(Capsule())
            }
          }
        } else if isPodiumDemo && !isDone {
          ProgressView(value: context.state.progress)
            .tint(amber)
          HStack(spacing: 8) {
            Link(destination: URL(string: "edupi://classroom-live?autoStart=1")!) {
              HStack(spacing: 4) {
                Image(systemName: "record.circle.fill")
                  .font(.system(size: 10.5, weight: .bold))
                Text("录这节课")
                  .font(.system(size: 11.5, weight: .bold))
              }
              .foregroundColor(.white)
              .padding(.horizontal, 11)
              .padding(.vertical, 6)
              .background(crimson.opacity(0.88))
              .clipShape(Capsule())
            }
            Spacer()
            Link(destination: URL(string: "edupi://podium-remote")!) {
              HStack(spacing: 4) {
                Image(systemName: "play.tv.fill")
                  .font(.system(size: 10.5, weight: .bold))
                Text("回到讲台演示")
                  .font(.system(size: 11.5, weight: .bold))
              }
              .foregroundColor(.black)
              .padding(.horizontal, 12)
              .padding(.vertical, 6)
              .background(amber)
              .clipShape(Capsule())
            }
          }
        } else if isClassBell {
          HStack(spacing: 8) {
            Link(destination: bellStartUrl) {
              HStack(spacing: 5) {
                Image(systemName: "record.circle.fill")
                  .font(.system(size: 11, weight: .bold))
                Text("帮我记录课堂")
                  .font(.system(size: 12, weight: .bold))
              }
              .foregroundColor(.white)
              .padding(.horizontal, 13)
              .padding(.vertical, 7)
              .background(crimson)
              .clipShape(Capsule())
            }
            Link(destination: URL(string: "edupi://podium-remote")!) {
              HStack(spacing: 5) {
                Image(systemName: "play.tv.fill")
                  .font(.system(size: 11, weight: .bold))
                Text("讲台演示")
                  .font(.system(size: 12, weight: .bold))
              }
              .foregroundColor(.white)
              .padding(.horizontal, 12)
              .padding(.vertical, 7)
              .background(Color.white.opacity(0.16))
              .clipShape(Capsule())
            }
            Spacer()
          }
        } else if !isUrgentCall {
          ProgressView(value: isDone ? 1.0 : context.state.progress)
            .tint(tint)
        }
      }
      .padding(14)
      .activityBackgroundTint(
        isUrgentCall || isClassroomLive
          ? Color(red: 0.12, green: 0.09, blue: 0.10)
          : (isPodiumDemo
              ? Color(red: 0.12, green: 0.11, blue: 0.08)
              : Color(red: 0.11, green: 0.11, blue: 0.10))
      )
      .activitySystemActionForegroundColor(.white)
      .widgetURL(destinationUrl(for: context.attributes.sessionId, kind: kind, fileName: context.state.fileName))
    } dynamicIsland: { context in
      let kind = context.attributes.activityKind
      let isUrgentCall = kind == "urgent_call"
      let isClassroomLive = kind == "classroom_live"
      let isPodiumDemo = kind == "podium_demo"
      let isClassBell = kind == "class_bell"
      let tint = statusColor(context.state.status, kind: kind)
      let isDone = context.state.status == "completed"
      let isErr = context.state.status == "error"
      let now = Date()
      let anchorDate = Date(timeIntervalSince1970: context.state.startedAtEpoch)
      let hasFutureCountdown = isPodiumDemo && anchorDate.timeIntervalSince(now) > 1 && !isDone
      let bellStartUrl = classBellRecordUrl(lessonTitle: context.state.fileName)

      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          HStack(spacing: 6) {
            Image(systemName: statusSymbol(context.state.status, kind: kind))
              .font(.system(size: 15, weight: .bold))
              .foregroundColor(tint)
            Text(headerLabel(context.state.status, kind: kind))
              .font(.system(size: 12.5, weight: .bold))
              .foregroundColor(.white)
          }
          .padding(.leading, 4)
        }

        DynamicIslandExpandedRegion(.trailing) {
          if isUrgentCall {
            Text("点此接听")
              .font(.system(size: 12, weight: .bold))
              .foregroundColor(emerald)
              .padding(.trailing, 4)
          } else if isClassroomLive && !isDone && !isErr {
            Text(anchorDate, style: .timer)
              .font(.system(size: 13.5, weight: .bold, design: .monospaced))
              .foregroundColor(crimson)
              .multilineTextAlignment(.trailing)
              .frame(maxWidth: 60, alignment: .trailing)
              .padding(.trailing, 4)
          } else if hasFutureCountdown {
            Text(timerInterval: now...anchorDate, countsDown: true)
              .font(.system(size: 13.5, weight: .bold, design: .monospaced))
              .foregroundColor(amber)
              .multilineTextAlignment(.trailing)
              .frame(maxWidth: 60, alignment: .trailing)
              .padding(.trailing, 4)
          } else if isClassBell {
            Text("到点")
              .font(.system(size: 12, weight: .bold))
              .foregroundColor(terracotta)
              .padding(.trailing, 4)
          } else if isDone {
            Text("完成")
              .font(.system(size: 12, weight: .bold))
              .foregroundColor(emerald)
              .padding(.trailing, 4)
          } else if !isErr {
            Text(anchorDate, style: .timer)
              .font(.system(size: 13, weight: .bold, design: .monospaced))
              .foregroundColor(tint)
              .multilineTextAlignment(.trailing)
              .frame(maxWidth: 56, alignment: .trailing)
              .padding(.trailing, 4)
          }
        }

        DynamicIslandExpandedRegion(.center) {
          Text(isClassroomLive || isClassBell ? context.state.taskTitle : (context.state.fileName ?? context.state.taskTitle))
            .font(.system(size: 14, weight: .bold))
            .foregroundColor(.white)
            .lineLimit(1)
        }

        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 6) {
            if isClassroomLive && !isDone {
              HStack(spacing: 8) {
                Link(destination: URL(string: "edupi://classroom-live?action=mark")!) {
                  Text("标记重点")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(.white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .background(Color.white.opacity(0.16))
                    .clipShape(Capsule())
                }
                Link(destination: URL(string: "edupi://podium-remote")!) {
                  Text("讲台演示")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(.white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .background(Color.white.opacity(0.16))
                    .clipShape(Capsule())
                }
                Spacer()
                Text(context.state.runnerLabel)
                  .font(.system(size: 10.5, weight: .semibold))
                  .foregroundColor(.white.opacity(0.68))
              }
              ProgressView(value: context.state.progress)
                .tint(crimson)
            } else if isClassBell {
              HStack(spacing: 8) {
                Link(destination: bellStartUrl) {
                  Text("帮我记录课堂")
                    .font(.system(size: 11.5, weight: .bold))
                    .foregroundColor(.white)
                    .padding(.horizontal, 11)
                    .padding(.vertical, 5)
                    .background(crimson)
                    .clipShape(Capsule())
                }
                Link(destination: URL(string: "edupi://podium-remote")!) {
                  Text("讲台演示")
                    .font(.system(size: 11.5, weight: .bold))
                    .foregroundColor(.white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(Color.white.opacity(0.16))
                    .clipShape(Capsule())
                }
                Spacer()
              }
            } else {
              HStack {
                Text(context.state.stepText)
                  .font(.system(size: 12))
                  .foregroundColor(.white.opacity(0.78))
                  .lineLimit(1)
                Spacer()
                Text(context.state.runnerLabel)
                  .font(.system(size: 10.5, weight: .semibold))
                  .foregroundColor(.white.opacity(0.68))
              }
              if !isUrgentCall {
                ProgressView(value: isDone ? 1.0 : context.state.progress)
                  .tint(tint)
              }
            }
          }
          .padding(.horizontal, 6)
          .padding(.bottom, 4)
        }
      } compactLeading: {
        Image(systemName: statusSymbol(context.state.status, kind: kind))
          .font(.system(size: 13, weight: .bold))
          .foregroundColor(tint)
      } compactTrailing: {
        if isUrgentCall {
          Text("来电")
            .font(.system(size: 11, weight: .bold))
            .foregroundColor(emerald)
        } else if isClassBell {
          Text("上课啦")
            .font(.system(size: 11, weight: .bold))
            .foregroundColor(terracotta)
        } else if isClassroomLive && !isDone && !isErr {
          Text(anchorDate, style: .timer)
            .font(.system(size: 12, weight: .bold, design: .monospaced))
            .foregroundColor(crimson)
            .frame(maxWidth: 46, alignment: .trailing)
        } else if hasFutureCountdown {
          Text(timerInterval: now...anchorDate, countsDown: true)
            .font(.system(size: 12, weight: .bold, design: .monospaced))
            .foregroundColor(amber)
            .frame(maxWidth: 46, alignment: .trailing)
        } else if isPodiumDemo {
          Text("演示")
            .font(.system(size: 11, weight: .bold))
            .foregroundColor(amber)
        } else if isDone {
          Text("完成")
            .font(.system(size: 11, weight: .bold))
            .foregroundColor(emerald)
        } else if isErr {
          Text("重试")
            .font(.system(size: 11, weight: .bold))
            .foregroundColor(crimson)
        } else {
          Text(anchorDate, style: .timer)
            .font(.system(size: 12, weight: .bold, design: .monospaced))
            .foregroundColor(tint)
            .frame(maxWidth: 42, alignment: .trailing)
        }
      } minimal: {
        Image(systemName: statusSymbol(context.state.status, kind: kind))
          .font(.system(size: 12, weight: .bold))
          .foregroundColor(tint)
      }
      .widgetURL(destinationUrl(for: context.attributes.sessionId, kind: kind, fileName: context.state.fileName))
      .keylineTint(tint)
    }
  }
}
#endif

// MARK: - Helpers & WidgetBundle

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

  @ViewBuilder
  func edupiAccessoryBackground() -> some View {
    if #available(iOS 17.0, *) {
      self.containerBackground(for: .widget) {
        Color.clear
      }
    } else {
      self
    }
  }
}

struct EduPiTodayWidget: Widget {
  let kind: String = "EduPiTodayWidget"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: EduPiProvider()) { entry in
      EduPiTodayWidgetView(entry: entry)
    }
    .configurationDisplayName("今日课表与待办")
    .description("随时掌握今日教学进度环、下一节课、班务清零进度，并一键发起实时语音。")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
  }
}

struct EduPiClassroomLockWidget: Widget {
  let kind: String = "EduPiClassroomLockWidget"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: EduPiProvider()) { entry in
      EduPiClassroomLockWidgetView(entry: entry)
    }
    .configurationDisplayName("锁屏课堂记录")
    .description("像苹果原生锁屏组件一样显示下一节上课时间与班级，锁屏抬手一键开始息屏课堂记录。")
    .supportedFamilies([.accessoryRectangular, .accessoryCircular, .accessoryInline, .systemSmall])
  }
}

struct EduPiPodiumLockWidget: Widget {
  let kind: String = "EduPiPodiumLockWidget"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: EduPiProvider()) { entry in
      EduPiPodiumLockWidgetView(entry: entry)
    }
    .configurationDisplayName("锁屏讲台演示")
    .description("锁屏直达讲台遥控演示：翻牌点名、随堂加分表扬与锁屏实时倒计时。")
    .supportedFamilies([.accessoryRectangular, .accessoryCircular, .accessoryInline, .systemSmall])
  }
}

struct EduPiQuickActionsWidget: Widget {
  let kind: String = "EduPiQuickActionsWidget"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: EduPiProvider()) { entry in
      EduPiQuickActionsWidgetView(entry: entry)
    }
    .configurationDisplayName("教学快捷工具箱")
    .description("桌面一秒直达实时通话、AI 出卷、考勤点名与智学网学情。")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

struct EduPiScheduleBoardWidget: Widget {
  let kind: String = "EduPiScheduleBoardWidget"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: EduPiProvider()) { entry in
      EduPiScheduleBoardWidgetView(entry: entry)
    }
    .configurationDisplayName("今日课表时间轴")
    .description("完整浏览今日全部课节时间轴与待办任务清单。")
    .supportedFamilies([.systemMedium, .systemLarge])
  }
}

struct EduPiClassPulseWidget: Widget {
  let kind: String = "EduPiClassPulseWidget"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: EduPiProvider()) { entry in
      EduPiClassPulseWidgetView(entry: entry)
    }
    .configurationDisplayName("班务与智学网脉搏")
    .description("一眼查看班级均分率、重点关注人数、今日缺勤与待审核项。")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

struct EduPiAiStudioWidget: Widget {
  let kind: String = "EduPiAiStudioWidget"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: EduPiProvider()) { entry in
      EduPiAiStudioWidgetView(entry: entry)
    }
    .configurationDisplayName("小派 AI 工作台")
    .description("查看小派后台任务进度、最近生成文档，或一键出试卷/课件。")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryInline])
  }
}

@main
struct EduPiWidgetBundle: WidgetBundle {
  var body: some Widget {
    EduPiTodayWidget()
    EduPiClassroomLockWidget()
    EduPiPodiumLockWidget()
    EduPiQuickActionsWidget()
    EduPiScheduleBoardWidget()
    EduPiClassPulseWidget()
    EduPiAiStudioWidget()
    #if canImport(ActivityKit)
    if #available(iOS 16.2, *) {
      EduPiAiLiveActivity()
    }
    #endif
  }
}
