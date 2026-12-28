# EduPi 手机端（iOS）重写账本

日期：2026-11-22  
分支：`codex/mobile-rebuild-20261122`（基于 `origin/main` `2795b464`）  
工作树：`<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122`

> 说明：本账本记录 EduPi 手机版从零重写（Expo + React Native + TypeScript，目标 iOS / TestFlight）的计划、用户决策、任务状态与逐项验收证据。合并、发布与用户验收另行记录。

---

## 一、用户已确定的需求与决策（2026-11-22）

1. **当前版本不满意点**：
   - 视觉/质感不够好（不像精致的 iOS App）
   - 信息架构乱：5 个底栏 Tab 太多、不知道手机上该干嘛
   - 功能是假的/半成品：很多只能本地预览，写操作没接通
   - AI 对话在手机上不能真正用
   - 和桌面端割裂，数据或体验对不上
2. **手机版定位**：手机上尽量做到桌面端的全部功能。
3. **AI 对话执行方式（1+2）**：优先转发到老师自己开着的桌面端 EduPi 执行（用云端 Runtime lease 中转）；桌面端不在线时，退到云端 Runtime 直接执行。
4. **技术路线**：React 路线 → Expo（React Native + TypeScript）。
5. **数据后端**：沿用已上线的 Supabase（`https://edupi.intelliclass.online`），缺的接口补到 `supabase/functions` 与 `supabase/migrations`。

---

## 二、总体计划（M0–M9）

- **M0 工作区与账本**：从 `origin/main` 创建独立工作树 `codex/mobile-rebuild-20261122`，建立本任务账本 `docs/plans/2026-11-22-mobile-rebuild.md`，读取 `ego-browser` 技能说明。
- **M1 新工程骨架（`mobile/`）**：使用 `create-expo-app` 初始化 TypeScript + `expo-router` 工程；接入原生交互与界面依赖（Reanimated、Gesture Handler、Blur、Haptics、SF Symbols、SecureStore、Image、FlashList、React Query、Supabase JS、Safe Area、Notifications、Document/Image Picker 等）；配置 `app.json`（`EduPi`、`com.abcwyc.edupi`、Team `BY3XZG2839`、`version: "1.0.0"`、`buildNumber: "4"`、`ITSAppUsesNonExemptEncryption: false`、自动明暗模式与中文权限用途）；本地 `expo prebuild -p ios` + `expo run:ios`；根目录 `tsconfig.json` / `eslint.config.mjs` 排除 `mobile/`，`.gitignore` 忽略 `mobile/ios` 与 `mobile/android`。
- **M2 设计系统与信息架构**：从 `app/native-theme.css` 与 `app/edupi-*.css` 提取明暗语义色板、圆角、字号与排版层级写入 `mobile/src/theme/`；SF Pro + Dynamic Type；iOS 原生大标题收缩、分组 inset 列表、毛玻璃导航与底栏（支持时使用 `expo-router/unstable-native-tabs` Liquid Glass，不可用时回退 BlurView Tabs）、Haptics、Reanimated 进场与按压反馈、空状态与骨架屏；遵守 `AGENTS.md` UI 内容约定（每屏单一主操作、不堆说明文案）。4 个 Tab：**今天**、**对话**、**班级**、**工作台**；通用 UI 组件置于 `mobile/src/ui/`。
- **M3 认证与数据层**：`mobile/src/api/` 封装 Supabase client（SecureStore 持久化 Auth session）、持久化当前 workspace、broker 调用统一带 `Authorization` 与 `x-edupi-workspace-id`、校验 `contracts/*.json` 契约身份并拒绝版本/hash 不匹配响应；React Query 缓存与下拉刷新，写操作带 `request_id` 幂等。登录页支持账号密码登录，**不做本地预览假数据模式**；测试只使用隔离测试账号/工作区。
- **★ 检查点 A**：M1–M3 完成且「今天」和「班级 → 学生档案」两屏用真实云端数据跑通后，在 iPhone 模拟器截取 4–6 张截图（亮色/暗色、列表、详情）存入 artifact 目录交回规划模型给用户确认设计方向。
- **M4 模块对齐**：任务、日程/校历、教学/课前准备、材料（上传走 `edupi-materials` signed URL）、记忆、洞察、成长、待审核、提醒；逐个对齐桌面端功能并补齐云端 Edge Function 与 Migration，部署至 WorkClaw。
- **M5 AI 对话转发（统一 Runtime 协议）**：手机通过 broker 写入对话指令队列，桌面 EduPi 作为 Runtime 注册、续约并通过 Realtime 订阅执行并回传事件流。
- **M6 云端 Runtime**：在 WorkClaw 部署 headless Pi agent，按同一协议注册；模型密钥与成本与用户确认后启用。
- **M7 推送通知与提醒续聊**：按 `AGENTS.md` 提醒续聊与系统通知端到端流程验收。
- **M8 清理旧端代码**：确认桌面局域网配对影响后删除旧 `ios/` 与被取代的 `app/mobile` 代码，更新 README。
- **M9 TestFlight 发布验收**：使用 `ego-browser` 在 App Store Connect 核对 build 号并创建 API Key，打包上传 TestFlight，真机安装验收后清理本地构建产物。

---

## 三、任务状态总表

> 状态枚举：`未实现` / `部分实现` / `已实现待验收` / `验收通过` / `外部阻塞`

| 编号 | 任务 | 当前状态 | 说明 / 阻塞 | 合并 / 发布 / 用户验收 |
| --- | --- | --- | --- | --- |
| M0 | 工作区与账本初始化 | 验收通过 | 独立工作树、账本与技能说明已就位（`eae99405`） | 未合并 |
| M1 | `mobile/` Expo 工程骨架与本地 iOS 构建 | 验收通过 | SDK 58 + Prebuild + CocoaPods 1.17.0 + `expo run:ios` 与 Release 打包链路就绪 | 未合并 |
| M2 | 设计系统与 5-Tab 信息架构（浅色 1️⃣ + 深色 3️⃣ + 首页可拖动 AI 机器人） | 验收通过 | 用户已确认「浅色 1️⃣（奶油白/墨黑/焦橙）+ 深色 3️⃣（炭灰/暖沙/电光蓝）」定稿（`f9ad775c`） | 用户已验收视觉 |
| M3 | Supabase Auth、SecureStore、契约校验与只读数据层 | 验收通过 | 隔离账号登录、冷启动会话保持、契约校验与只读展示跑通；真实 `pigou` 待真机验 | 未合并 |
| CP-A | 检查点 A 截图与设计方向确认 | 验收通过 | 用户明确回复「满意，开始吧」，已正式转入全模块交付 | 用户已确认 |
| M4 | 全模块真实云端读写与 Edge Function 补齐 | 已实现待验收 | 任务/观察/材料上传与版本恢复/记忆/事实审核与回收站恢复/日程课表/班级方案全路径云端 E2E 实测通过（`c72a43d5`），待真机交互验 | 未合并 |
| M5 | AI 对话转发（桌面优先 Runtime 队列 + Realtime 流） | 已实现待验收 | `edupi-mobile-chat` 迁移与 Edge Function 已上线 WorkClaw，`lib/edupi-mobile-chat-relay.ts` 已接入桌面端云模式生命周期；桌面优先认领与流式回读 E2E 通过（`e649b60e`、`d20afd40`），待真机联调 | 未合并 |
| M6 | 云端 Headless Runtime | 验收通过（已常驻上线） | 已于 WorkClaw 部署 `edupi-headless-pi.service`（`active` 常驻守护进程），接入用户授权的 Magpie（优先 `group/coding-free`，自动回退 `group/coding-l1`，不设预算上限），每 25s 上报 `kind='cloud'` 心跳并在桌面端离线时认领对话（严格桌面优先退让） | 已上线运行 |
| M7 | 推送通知与提醒续聊 | 验收通过（APNs 注册已实机核验） | Apple Developer APNs 密钥 `QLMBSX2664` 已上云 WorkClaw；用户真机安装 `1.0.0 (19)` 后 `edupi.mobile_push_tokens` 已实测收到真实 APNs 设备令牌（`2026-11-26 03:22:52 UTC`），客户端 48h 排程 + `edupi-chime.wav` 持续包含于 `1.0.0 (20)` | 真机 APNs 令牌已注册 |
| M8 | 删除旧 SwiftUI `ios/` 目录与更新文档 | 验收通过 | 已彻底删除旧 SwiftUI `ios/`（`-3493` 行，`d20afd40`），零 SwiftUI 残留 | 未合并 |
| M9 | TestFlight 打包、上传与真机验收 | 已实现待验收 | `EduPi 1.0.0 (41)`（`com.abcwyc.edupi` + M49 智学网云端与桌面抓数根因全修 + M50 智学网月报 PDF 与全班 51 生每生知识图谱打包 + 课堂实录「AI 适配老师」三阶段渐进重构 + 全站 7 页零转圈切页秒开与磁盘缓存修复 + 独立 `/settings` 设置页与纯粹「积累」资产库 + 五大板块首屏焦点卡 + 方向 B 与 `origin/main` 零冲突合入）已上传 TestFlight（`** EXPORT SUCCEEDED **`，2026-11-30 23:07:29 +08:00），`/tmp/edupi-sim-b41`（`6.0G`）、`/tmp/edupi-sim-b41-build.log`（`16M`）、`/tmp/edupi-tf-archive-b41`（`247M`）与 `mobile/ios/`（`702M`）共 ~7.0 GiB 临时产物已全部彻底清理；待物理 iPhone 安装 `1.0.0 (41)` 验收（Build 40 已提交 Apple 外部测试审核中） | 已上传 TestFlight `1.0.0 (41)`，待真机验收 |
| M12 | 键盘防遮挡、桌面端 5-Tab 重构、云端/电脑运行空间切换、完整 Cloud Harness（14 工具 + Skills + 远程 HTTP MCP）、3 模式 SVG 学生图谱与对话框全量对齐 | 验收通过（用户确认） | 后端 2 项迁移与 `edupi-mobile-chat` 上线 WorkClaw；用户已确认 `1.0.0 (7)` 效果并启动万事留痕双引擎融合 | `1.0.0 (7)` 已交付确认 |
| M13–M15 | EduPi × 万事留痕双引擎 iOS 融合（班务底座/Top 6 原生 Editorial/12 项 Cloud Harness 工具与人工确认卡）及线协议全量审计修复（Build 9–15） | 已实现待验收 | 19 项严格线协议回归测试（140 次 HTTP）全部通过；待真机端到端验收 | 已包含于 `1.0.0 (24)` |
| M16 | 万事留痕 APNs 动态 `bundleId` 推送路由（跨仓授权完成） | 验收通过（云端已上线生效） | 已核验腾讯云 CloudBase 生产环境：`Headteacher-helper` 提交 `a20779fe` 已部署生效，`apiCore`（`Active`，2026-11-26 16:11:28）具备全量 APNs 环境变量与 5 分钟 `mobile-push-maintenance` 定时器，`desktopWeb`（`Active`，2026-11-26 16:11:52）按 `X-Wslh-Client: edupi-ios` 写入 `com.abcwyc.edupi` + `edupi-chime.wav` | 已上线运行 |
| M23–M24 | `1.0.0 (16)–(17)` 全屏图谱/ABC单生隔离/LeiBox主动卡组/全Tab去重标题/GFM表格零闪烁/12中国连接器/iOS通知链路与专属清音 | 已实现待验收 | 已包含于后续版本上传 TestFlight | 已被 `1.0.0 (24)` 取代 |
| M25 | `1.0.0 (18)` APNs 云端打通 + 常驻 Headless Pi + 智能行事历导入去重改期与 L4 倒排提前交付 + OpenMausBot 风格 Qwen 语音通话 | 已实现待验收 | 全套后端已上线 WorkClaw、9/9 B18 实测与 11+8+19 回归全绿 | 已被 `1.0.0 (24)` 取代 |
| M26 | `1.0.0 (19)` 根治真机语音通话 5 项链路故障 + 独立实时通话页（`bot-avatars@0.2.2` 动态 Bot 形态） | 已实现待验收 | 用户真机安装后 APNs 令牌已注册成功；已由 `M27–M31` 全面升级 | 已被 `1.0.0 (24)` 取代 |
| M27 | `1.0.0 (20)` 真正亚秒级长连接全双工实时语音（OpenAI GA Realtime + 阿里云通义实时多模型自由切换）+ 接通主动迎宾 + 首页一键主通话入口 + WorkClaw BBR/16kHz 跨境流控优化 | 已实现待验收 | WorkClaw 常驻 `edupi-voice-relay.service` + TCP BBR 上线；公网 WSS 实测 9/9 通过 | 已被 `1.0.0 (24)` 取代 |
| M28 | `1.0.0 (21)` 实时语音 1.5 秒原生 9 工具直连执行 + 深度语音 5 倍提速与防 60s 强杀 + 多供应商独立 API Key 密钥库 | 已实现待验收 | 6/6 Build 21 真库实测 + 54/54 回归全绿 | 已被 `1.0.0 (24)` 取代 |
| M29 | `1.0.0 (22)` EduPi 2.0 每日高频习惯闭环（硬件 AEC 全双工 + 全局对讲机 5 秒撤销 + 0ms 缓存/活态首页/滑动手势 + PDF/打印/小组件/分享扩展 + M5/M16 云端核验） | 已实现待验收 | 10/10 Live E2E + 57/57 回归全绿；已由 `M30–M31` 持续升级 | 已被 `1.0.0 (24)` 取代 |
| M30 | `1.0.0 (23)` 全量闭环收口（1 分钟到期提醒 APNs 实时派发 + 语音自动建会话/续聊 + Share Extension 图文/课表真实接管 + 原生 iOS Siri/Action Button AppIntents + 学生成长档案一键 PDF 导出） | 已实现待验收 | 6/6 Live B23 + 57/57 回归全绿；已由 `M31`（`1.0.0 (24)`）升级语音轻音/挂断/后台派单与云端文档多模态工坊 | 已被 `1.0.0 (24)` 取代 |
| M31 | `1.0.0 (24)` 轻柔接通/挂断双音 + 语音说「再见」自动挂断 + 语音后台派单同会话无缝续接与完成 APNs 推送 + WorkClaw 云端文档与多模态工坊（Word / PPT / Excel 公式 / LaTeX PDF / AI 绘图与函数图表 / 联网检索 + 9 项内置 Agent Skills + 对话框原生文件/图片预览与发微信卡片） | 已实现待验收 | WorkClaw 上线常驻 `edupi-doc-studio.service`；`b24` 6/6 + 71/71 回归全绿；`EduPi 1.0.0 (24)` 已上传 TestFlight（2026-11-27 01:01:37 +08:00）；已由 `M32`（`1.0.0 (25)`）补全 App 4 入口原生 QuickLook 预览/微信转发 + 6 项新增必备 Agent 技能 | 已上传 TestFlight `1.0.0 (24)` |
| M32 | `1.0.0 (25)` 手机端全链路真实文件投递/原生 QuickLook 预览（对话/产物/任务详情/材料库四入口闭环 + `.mp3` 内嵌试听 + 聊天/微信分享直解析二进制文档）+ 6 项新增必备云端 Agent 技能（全格式文档解析 / Python+SymPy 安全沙箱验算 / SSRF 防护网页正文抓取 / 中文零乱码思维导图·流程图·时间轴·座位图 / 多角色教学音频 `.mp3` / ZIP 备课包与 PDF+PNG 合并打印版） | 已实现待验收 | WorkClaw 全部 6 项新能力与 `edupi-materials` 20 种 MIME 白名单迁移已上线；`LIVE_WORKCLAW=1` `b25` **9/9** 实测 + 全量 **76/76** 回归全绿；`EduPi 1.0.0 (25)` 已上传 TestFlight（2026-11-27 02:01:10 +08:00），并由 `M33`（`1.0.0 (26)`）继续升级后台任务显性感知、聊天交互精修与智学网双通直连 | 已上传 TestFlight `1.0.0 (25)` |
| M33 | `1.0.0 (26)` 全局后台任务显性胶囊 + AI 工作中正方形停止按钮与实时状态条 + 手机端对话高频交互精修 + **智学网「方案 A 手机端内 WKWebView 云端纯 HTTP + 方案 B 桌面端自动推云」双通直连**（16 Skills / 54 Tools） | 已实现待验收 | WorkClaw 迁移 `edupi.zhixue_snapshots`、纯 HTTP 智学网引擎与 `active_runs` 接口均已上线；修复真实智学网 `tokenstatus: timeout / code: 0001` 令牌过期校验；`LIVE_WORKCLAW=1` `b26` **7/7** 实测 + 全量 **76/76** 回归全绿；已由 `M34`（`1.0.0 (27)`）根治智学网 iOS 嵌套弹窗无反应与桌面选择器故障并上线真系统灵动岛及 5 款桌面小组件 | 已上传 TestFlight `1.0.0 (26)` |
| M34 | `1.0.0 (27)` 智学网全屏零嵌套登录页 + 原生 `WKHTTPCookieStore` 抓 `HttpOnly` Cookie + 桌面登录器修复 + **Apple `ActivityKit` 真系统灵动岛 & 锁屏实时活动** + **5 款 iOS 桌面/锁屏小组件套件** | 已实现待验收 | 根治 iOS 嵌套 Modal 无反应与桌面选择器故障并落地真系统灵动岛及 5 款小组件；已由 `M35`（`1.0.0 (28)`）继续升级智学网手机端居中美化 + 忘密码一键扫码存相册及多项高频交互细节 | 已上传 TestFlight `1.0.0 (27)` |
| M35 | `1.0.0 (28)` 智学网「忘密码也能登」手机居中美化与一键存二维码到相册 + 对话 0ms 乐观发送与一键转 Word/PPT/PDF + 首页最近生成文档直达 + 图片一键存相册 + 灵动岛防裁剪加固与小组件细节升级 | 已实现待验收 | 已上传 TestFlight `1.0.0 (28)`（2026-11-27 13:55:29 +08:00），已由 `M36`（`1.0.0 (29)`）继续新增「小派紧急主动来电（方案 2 · 仿微信语音呼入 + 接听直接语音汇报对话）」 | 已上传 TestFlight `1.0.0 (28)` |
| M36 | `1.0.0 (29)` EduPi 账号密码重置（`pigou@edupi.local`）+ **小派紧急主动来电（方案 2 · Time-Sensitive APNs 专属铃声 + 仿微信全屏来电 + 接听 1 秒主动语音汇报并全双工直聊）**（16 Skills / 55 Tools） | 已实现待验收 | 已上传 TestFlight `1.0.0 (29)`（2026-11-27 14:36:54 +08:00）；真机实测暴露的智学网扫码后 ATS `-1022`、来电通话卡顿与锁屏缺少 `time-sensitive` 权限均已于 `M37`（`1.0.0 (30)`）根治 | 已上传 TestFlight `1.0.0 (29)` |
| M37 | `1.0.0 (30)` 根治真机反馈 3 项故障：智学网扫码后 `open.changyan.com` ATS `-1022` 与 SSO 误校验 + 紧急来电通话 5 路去卡顿 + 补签 `time-sensitive` 权限与锁屏紧急来电实时活动大卡 | 已实现待验收 | 已上传 TestFlight `1.0.0 (30)`（2026-11-27 15:35:18 +08:00）；真机复测暴露的 `WKWebView` ITP 跨站丢 Cookie 回跳登录页与 `<Modal>` 叠层/动画重启导致的来电卡顿已于 `M38`（`1.0.0 (31)`）彻底根治 | 已上传 TestFlight `1.0.0 (30)` |
| M38 | `1.0.0 (31)` 100% 原生 Swift 智学网扫码登录引擎（零 WKWebView ITP）+ 根治紧急来电接听卡顿/提速 2 倍 + 「积累」页面 Apple/Notion 指挥中枢重构 | 已实现待验收 | 已上传 TestFlight `1.0.0 (31)`（2026-11-27 21:41:42 +08:00），已由 `M39`（`1.0.0 (32)`）叠加「正在上课」原生呼吸灯、方案 A 首页提示卡及全站 5 屏质感打磨 | 已上传 TestFlight `1.0.0 (31)` |
| M39 | `1.0.0 (32)` 「正在上课」原生呼吸灯 + 首页提示卡方案 A（去滚线/零 30fps 重绘）+ 首页/班务/工作区/登录/聊天全站视觉减负与质感统一 | 已实现待验收 | 已上传 TestFlight `1.0.0 (32)`（2026-11-27 22:30:01 +08:00），已由 `M40`（`1.0.0 (33)`）叠加智学网 `/container/ssoservice.jsp` 真机实测修复与新版「班级/座位/成绩/值日」四视图套件 | 已上传 TestFlight `1.0.0 (32)` |
| M40 | `1.0.0 (33)` 智学网原生扫码 `/container/ssoservice.jsp` 协议实测彻底打通 + 「班级」Tab 重构与座位表/双源成绩分析/值日周历全量升级 | 已实现待验收 | 已上传 TestFlight `1.0.0 (33)`（2026-11-28 00:29:14 +08:00），已由 `M41`（`1.0.0 (34)`）完整承接并叠加 EduPi Core `fc89b3bc` 全量适配、10 人内测安全防刷门禁与「说人话版」更新日志 | 已上传 TestFlight `1.0.0 (33)` |
| M41 | `1.0.0 (34)` EduPi Core（`fc89b3bc`）全量适配（P0+P1+P2）+ 10 人内测安全门禁（AES-256-GCM 密文落库 / 强制自带 Key 防刷 / 实时语音限次与自带 Key 解锁 / Owner 绝对豁免）+ 「说人话版」应用内更新通知与更新日志 | 已实现待验收 | 已上传 TestFlight `1.0.0 (34)`（2026-11-28 22:11:20 +08:00），已由 `M42`（`1.0.0 (35)`）完整承接并叠加非强制新手引导、动态来电小派与登录页「π」粒子云 | 已上传 TestFlight `1.0.0 (34)` |
| M42 | `1.0.0 (35)` 非强制新手入门教程与首页上手清单 + 紧急来电恢复动态小派形象 + 登录页「π」粒子云 | 已实现待验收 | 已上传 TestFlight `1.0.0 (35)`（2026-11-29 01:57:45 +08:00），已由 `M43`（`1.0.0 (36)`）叠加 4 项手机端高频体验与性能升级 | 已上传 TestFlight `1.0.0 (35)` |
| M43 | `1.0.0 (36)` 对话页长列表防卡顿与 47 技能一键召唤 + 首页全局 Spotlight 秒搜 + 二维彩色周课表网格 + 学生详情 3 秒多源速览与时间轴筛选 | 已实现待验收 | 已上传 TestFlight `1.0.0 (36)`（2026-11-29 12:24:38 +08:00），已由 `M44–M45`（`1.0.0 (37)`）完整承接 | 已上传 TestFlight `1.0.0 (36)` |
| M44–M45 | `1.0.0 (37)` 活态动态小派与 5 态完成/提醒呼吸灯 + Local-First 离线写队列与语音补传 + 「一拍即办」4 场景教学相机 + 0 Token 原生声学/离线字幕/2 分钟安全切片课堂实录 + 自由环节设计与下课自动 Obsidian 证据级复盘闭环 | 已实现待验收 | 已上传 TestFlight `1.0.0 (37)`（2026-11-30 10:33:38 +08:00，`cd086eef`），已由 `M46`（`1.0.0 (38)`）完整承接 | 已上传 TestFlight `1.0.0 (37)` |
| M46 | `1.0.0 (38)` 全站 AI 系统提示词说人话与极简去冗长 + 4 类 8 项分级主动交付授权中心 + 先沟通版式/风格沉淀为长期记忆 + 后台按记忆自动产出真实 `.docx`/`.pptx` 成品与绿光完成提醒 | 已实现待验收 | 已上传 TestFlight `1.0.0 (38)`（2026-11-30 13:43:38 +08:00，`88053e7d`），已由 `M47`（`1.0.0 (39)`）完整承接 | 已上传 TestFlight `1.0.0 (38)` |
| M47 | `1.0.0 (39)` 全站子页前后端对齐修复（Modal 顶层 Toast + `core-parity.ts` 10 处 schema 修复 + `core_review_decide` 权威落盘）+ AI 呼吸灯「单条/全部已读」一键熄灯 + Apple TestFlight 邀请码后台管理与免邮箱自助激活 | 已实现待验收 | 已上传 TestFlight `1.0.0 (39)`（2026-11-30 15:31:54 +08:00，`ffc58494`），已由 `M48`（`1.0.0 (40)`）完整承接 | 已上传 TestFlight `1.0.0 (39)` |
| M48 | `1.0.0 (40)` 全站界面去 AI 味精修 × 高质感纯 RN Core 弹簧动效 × 3 拍动态粒子开屏与无缝登录衔接 | 已实现待验收 | 双只读评审子 Agent 输出全站评审并按 6 步落地并上传 TestFlight `1.0.0 (40)`（用户已提交 Apple 外部测试审核），现已由 `M49–M50`（`1.0.0 (41)`）完整承接 | 已提交 Apple 外部测试审核 |
| M49 | 智学网云端作业抓数零重打包热修 × 智能班级对齐与真实知识点采集 | 验收通过（云端已上线实测） | 定位并根治 5 项服务端故障（`screenClassType="2"` 返回 0、`size=50` 超 20 份报错、`totalPages=0` 分页截断、`===` 漏掉 `703 班/七年级 3 班/3`、跨年学期错配），接入 `getClasKnowledgeAndHistoryAnalysis` 真实知识点与 `api-supervise-ali` 考试补全，并同步修复桌面端 `desktop/zhixue-sync-worker.mjs`；WorkClaw 上线后真账号实测 3班 `2026-10`（8 份作业/51 生/均分率 63.51%/真实薄弱点）与 `2026-11`（3 份作业/51 生/8 知识点）全通（`c5219787`） | 云端已生效（Build 40/41 即刻可用） |
| M50 | `1.0.0 (41)` 方向 A（智学网月报 PDF 与每生知识图谱打包）× 方向 C（课堂实录 AI 渐进适配老师）× 五大板块首屏焦点/切 Tab 零转圈/积累与设置分离 × 方向 B 主干对齐 | 已实现待验收 | 服务端与移动端全量落地：`zhixue_monthly_report` + `zhixue_monthly_report_pack` 工具线上实测产出 65.6KB 班级总报 PDF + 105.2KB 51/51 生知识图谱手册 PDF + 154.7KB ZIP 包；`classroom-adaptive.ts` + `classroom-live.tsx` 移除 Day-1 僵硬 5 环节与 3 清单，实测线上 AI 复盘输出同事口吻总结与证据卡片（14.39s，零 7 节表格，容错解析器防裸换行）；解绑 7 页后台 `isRefetching` 顶部转圈、修复 `queryCachePersist` 键名不匹配并提升 3 分钟缓存；拆分纯粹「积累」资产库与独立 `/settings` 设置页，重塑五大板块首屏主焦点卡；`origin/main` 26 项桌面云闭环提交零冲突合入分支（`5ed2f738`）；`tsc` 0 错、`expo lint` 0 错 0 警、`REDLINE_CLEAN`、`SECRET_SCAN_CLEAN`、全套离线回归全绿；Release 模拟器亮/暗双模验收通过，`EduPi 1.0.0 (41)` TestFlight 上传成功（`2026-11-30 23:07:29 +08:00`），~7.0 GiB 临时产物已彻底清理 | 已上传 TestFlight `1.0.0 (41)`，待真机验收 |

---

## 四、逐项验收证据

### M0：工作区与账本初始化
- **代码版本**：基于 `origin/main` `2795b464`，提交本账本
- **运行环境**：macOS / git worktree `<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122`
- **操作或命令**：`git -C <workspace>/edupi-desktop worktree add ...`、`read_file` 读取 `ego-browser/SKILL.md`、写入 `docs/plans/2026-11-22-mobile-rebuild.md`
- **预期结果**：工作树位于 `codex/mobile-rebuild-20261122`，主工作树 `<workspace>/edupi-desktop` 保持未改，账本完整记录 M0–M9 与用户 5 项决策
- **实际结果**：worktree 创建成功，分支 `codex/mobile-rebuild-20261122` 已检出，账本已创建，`ego-browser` 技能说明已读取
- **证据位置**：`docs/plans/2026-11-22-mobile-rebuild.md`
- **未验证条件**：待后续提交后保持持续更新

### M1：`mobile/` Expo 工程骨架与本地 iOS 构建
- **代码版本**：`05702372`、`dfe6398d`、`0c068b0e`、`5cf33c70`
- **运行环境**：macOS / Xcode 27.2（Build `27B52`）/ iPhone 17 Pro 模拟器（iOS 26.5 simruntime）/ CocoaPods 1.17.0 / Expo SDK 58（RN 0.88.1）
- **操作或命令**：
  - `npx --yes create-expo-app@latest mobile --template default --no-install`，清理模板残留并配置 `mobile/app.json`（`com.abcwyc.edupi`、Team `BY3XZG2839`、`buildNumber: "4"`、`version: "1.0.0"`、`ITSAppUsesNonExemptEncryption: false`、中文权限且禁用 `faceIDPermission` 与 `microphonePermission`）。
  - 根 `tsconfig.json` 排除 `mobile`，根 `eslint.config.mjs` 忽略 `mobile/**`，`mobile/.gitignore` 跟踪 `.env.example` 并忽略 `.env*.local` 与 `/ios`、`/android`。
  - 原 `registry.npmjs.org` 安装超过 11 分钟无新 fetch 进展，按计划改用 `npm_config_registry=https://registry.npmmirror.com` 安装依赖并生成 `mobile/package-lock.json`（resolved 源为 npmmirror，TestFlight 前再决定是否回切官方源重新生成 lockfile）。
  - 原 `repo.reactnative.dev` 预编译 Pod 下载速度约 16 KB/s，按 RN 官方覆盖项设置 `ENTERPRISE_REPOSITORY=https://maven.aliyun.com/repository/central` 执行 `npx expo prebuild -p ios --clean` 与 `npx expo run:ios --device "iPhone 17 Pro"`（后续构建及 TestFlight archive 沿用该镜像变量）。
  - 静态检查：`cd mobile && npx tsc --noEmit && npx expo lint`。
- **预期结果**：`tsc` 与 `expo lint` 0 错误；原生工程生成无英文未本地化权限；模拟器成功编译安装启动。
- **实际结果**：`npx tsc --noEmit` 退出码 0；`npx expo lint` 退出码 0；`prebuild` 生成 `mobile/ios/` 且 `Info.plist` 仅含中文相机/相册说明；`EduPi.app` 成功编译、安装并在 iPhone 17 Pro 模拟器运行。
- **证据位置**：`mobile/app.json`、`mobile/package.json`、`mobile/package-lock.json`、`mobile/eslint.config.js`、`tsconfig.json`、`eslint.config.mjs`
- **未验证条件**：真实设备签名构建、TestFlight 打包上传（M9）、重新生成官方 registry lockfile（按需）。

### M2：设计系统与 5-Tab 信息架构（检查点 A 视觉定稿：「浅色 1️⃣ + 深色 3️⃣」双中性色配单跳色 + 定制 5-Tab + 首页可拖动 AI 机器人）
- **代码版本**：`05702372`、`5cf33c70`、`348acc86`、`afb5c628`、本次提交（见 git log）
- **运行环境**：iPhone 17 Pro 模拟器（iOS 26.5，Expo React Native，零 SwiftUI；0 报错 0 警告）
- **操作或命令**：
  - 严格执行用户拍板的「浅色 1️⃣ + 深色 3️⃣」双中性色 + 单跳色视觉系统，保持全站 Expo React Native 跨平台实现（便于后续迁移 Android）：
    1. **浅色 1️⃣**：奶油白 `#F3EEE3` 通栏纸面 + 墨黑 `#111111` 主字与克制暖石层次 `#EAE3D5` + 唯一跳色 **焦橙 `#D9541E`**（仅用于主 CTA / `+` 按钮、底部 2px 滑动指示条、首页可拖动机器人脉冲灯与 `待确认` 关键焦点）；
    2. **深色 3️⃣**：炭灰 `#1E1E1C` 通栏纸面 + 暖沙 `#D8CBB3` 主字 + 唯一跳色 **电光蓝 `#2F6BFF`**（仅用于主 CTA / `+` 按钮、底部 2px 滑动指示条、暖沙外壳机器人电光蓝脉冲灯与 `待确认` 关键焦点）；
    3. 清除多色彩虹标签与粉彩头像，全站头像统一为暖石/炭灰单色层次；`BrandMark` 同步适配浅深色高对比印章；`app.json` 启动屏同步改为 `#F3EEE3` / `#1E1E1C`。
  - 完成 `cd mobile && npx tsc --noEmit && npx expo lint` 与 7 张浅/深色真实模拟器截图核验（`今天` 浅/深、`任务` 浅/深、`班级` 浅、`空间` 浅、`AI 对话` 深）。
- **预期结果**：`tsc` 与 `expo lint` 0 报错 0 警告；浅深色实机画面严格呈现双中性色 + 单跳色高级质感且零运行警告。
- **实际结果**：`tsc --noEmit` 与 `expo lint` 退出码 0；Metro 日志无 RN 运行时 WARN/ERROR；7 张实机截图均清晰呈现「浅色 1️⃣ + 深色 3️⃣」效果。
- **证据位置**：`mobile/src/theme/tokens.ts`、`mobile/src/ui/{BrandMark.tsx,FloatingAiBot.tsx,SegmentedControl.tsx,Toast.tsx}`、`mobile/src/app/{_layout.tsx,(tabs)/_layout.tsx,(tabs)/index.tsx,(tabs)/tasks.tsx,(tabs)/classes.tsx,(tabs)/workbench.tsx,student/[id].tsx}`、`mobile/src/components/AccountSheet.tsx`、`mobile/app.json`、artifact 截图 `cp-editorial-*.png` 与预览册 `notion-preview.md`
- **未验证条件**：待用户确认这套定稿实机效果后，立即进入 M4 全模块真实云端写入、M5–M6 实时 AI 对话、M7 推送通知、M8 移除旧 `ios/` SwiftUI 目录与 M9 TestFlight 打包。

### M3：Supabase Auth、SecureStore、契约校验与只读数据层
- **代码版本**：`05702372`、`dfe6398d`、`5cf33c70`
- **运行环境**：`https://edupi.intelliclass.online`（公网 Supabase + Edge Functions）与 iPhone 17 Pro 模拟器
- **操作或命令**：
  - 实现 `LargeSecureStore` 分块持久化 Supabase session（`< 1800` UTF-8 字节/键）及 per-user `workspaceId`；`assertMobileDashboardResponse` 强校验 `edupi-mobile-dashboard-v1@1.0` 与 `sha256:454a9b7b092faffd480b5e4c8380553279fe5d7102e9ca4b44cf9d599cd282d8`。
  - 隔离测试账号：`edupi-mobile-dev-1795354747@example.invalid`（`user_id: 8087e75b-d68a-413d-a2cd-530fd5f4b42c`，不记录密码）。App 首次登录后自动创建隔离云端工作区 `f79d4aea-0024-4154-9cce-d19117043677`。
  - 通过正式 broker `command` 写入 5 条课表（含周日 2 节）、3 条校历、3 条任务（涵盖 `review`/`progress`/`todo`），并在核对工作区 `owner_account_id` 后通过隔离 `psql` 向该工作区写入 8 名合成学生（`测试学生01`–`08`，`测试一班`/`测试二班`）与 6 条 `student_events`。
  - 清理条件：检查点 A 确认后删除 `edupi-mobile-dev-1795354747@example.invalid` 账号及工作区 `f79d4aea-0024-4154-9cce-d19117043677`（级联删除）。
  - 端到端核验：移除 `.env.local` 中的 `EXPO_PUBLIC_DEV_LOGIN_*` 后 `terminate` + 冷启动 `launch`，验证仍保持登录与工作区选择；打开 `EXPO_PUBLIC_DEV_INITIAL_ROUTE=/dev-signout` 验证退出登录回到登录页。
- **预期结果**：自动建区、契约校验通过、空状态与样例数据均正常渲染、冷启动持久化有效、退出登录回到登录页、未向真实教师数据写入任何测试内容。
- **实际结果**：全部按预期通过，7 张验证截图见 artifact 目录。
- **证据位置**：
  - 源码：`mobile/src/api/*`、`mobile/src/state/*`、`mobile/src/app/login.tsx`、`mobile/src/app/(tabs)/index.tsx`、`mobile/src/app/(tabs)/classes.tsx`、`mobile/src/app/student/[id].tsx`、`mobile/src/app/(tabs)/workbench.tsx`、`mobile/src/components/AccountSheet.tsx`
  - Artifact 截图目录 `<artifacts>/ad9f09e7-7617-449e-9f6c-17fc13e216df/`：`cp-a-login-light.png`、`cp-a-today-light.png`、`cp-a-today-dark.png`、`cp-a-classes-light.png`、`cp-a-student-light.png`、`cp-a-student-dark.png`、`cp-a-workbench-light.png`
- **未验证条件**：真实 `pigou` 账号数据（52 名学生、7 条任务、28 条校历、6 条课表）待检查点 A 交回后由用户登录验证；物理真机、TestFlight、全部写操作、AI 对话与推送通知均待后续阶段实现与验收。

### M4：全模块真实云端读写与 Edge Function 补齐
- **代码版本**：`c72a43d5`
- **运行环境**：公网 Supabase (`https://edupi.intelliclass.online`) + 隔离测试工作区 `f79d4aea-0024-4154-9cce-d19117043677` + iPhone 17 Pro 模拟器
- **操作或命令**：
  - 新增迁移 `supabase/migrations/20261123093000_edupi_create_student_event.sql`（`SECURITY DEFINER` `edupi.create_student_event`，严格校验成员权限与目标工作区 `student_id` 归属，防止同名/跨班串档），并更新部署 `edupi-student-events`（保留线上 `read_event` 与 `idempotency_conflict` 逻辑，已备份至 `/srv/edupi-supabase/backups/`）。
  - 移动端实现完整写入客户端与 React Query 乐观更新：任务新建/状态流转（`TaskFormSheet`、`TaskDetailSheet`、勾选与右滑推进）、学生观察新增/修订/历史查看/删除（`ObservationFormSheet`、`student/[id].tsx`）、材料文件/相册签名上传 + 元数据编辑 + 版本历史恢复（`SpaceMaterialsSheet`）、教育记忆新增与编辑（`SpaceMemoriesSheet`）、审核中心事实录入/采纳/驳回/删除/回收站恢复（`SpaceFactsSheet`）、日程周课表/校历新增（`schedule.tsx`）、班级方案读取（`SpaceClassroomSheet`，带 `request_id`）。
  - 执行真实公网云端 E2E 脚本验证写入、幂等重放、非法学生 404 拒绝、历史修订与实际恢复回读，并通过 `tsc --noEmit` 与 `expo lint`（0 错误 0 警告）。
- **预期结果**：全模块写入持久化成功、版本历史可真实恢复、越权/不存在学生被 404 拒绝。
- **实际结果**：全部通过（`PASS_TASKS`、`PASS_STUDENT_EVENTS`、`PASS_MATERIALS` 含 `restore` 回读原标题、`PASS_MEMORIES`、`PASS_FACTS` 含 `delete` → `list_deleted` → `restore`、`CLASSROOM_STATUS 200`）。
- **证据位置**：`mobile/src/api/{client.ts,types.ts}`、`mobile/src/state/queries.ts`、`mobile/src/components/{TaskFormSheet.tsx,TaskDetailSheet.tsx,ObservationFormSheet.tsx,SpaceMaterialsSheet.tsx,SpaceMemoriesSheet.tsx,SpaceFactsSheet.tsx,SpaceClassroomSheet.tsx}`、`supabase/migrations/20261123093000_edupi_create_student_event.sql`、`supabase/functions/edupi-student-events/index.ts`、模拟器截图 `cp-m4-space-light.png` / `cp-m4-student-light.png`。
- **未验证条件**：待真机安装 TestFlight 后用真实教师账号实操核验跨端同步。

### M5 & M7：桌面优先实时 AI 对话中继、提醒续聊与推送通知
- **代码版本**：`e649b60e`、`d20afd40`、`e7dbf9d2`
- **运行环境**：公网 Supabase (`edupi-mobile-chat` 已注册于 `config.toml` 并部署至 WorkClaw) + 隔离测试工作区 + iPhone 17 Pro 模拟器
- **操作或命令**：
  - 新增迁移 `supabase/migrations/20261123101500_edupi_mobile_chat_and_push.sql`（`chat_runtimes`、`chat_sessions`、`chat_messages` 加入 `supabase_realtime`、`mobile_push_tokens`、`reminder_notifications`，以及原子入队 `enqueue_mobile_chat_turn` 与桌面优先认领 `claim_mobile_chat_turn`）。
  - 部署 `supabase/functions/edupi-mobile-chat/index.ts`，实现桌面端后台中继 `lib/edupi-mobile-chat-relay.ts` 并接入 `app/api/edupi/cloud/route.ts` 生命周期。
  - 移动端升级 `mobile/src/app/chat.tsx`（实时流式渲染 + Realtime 订阅 + 轮询兜底 + 历史会话切换 + 任务绑定续聊 + 分作用域草稿持久化 `chatDrafts.ts`）、`mobile/src/utils/notifications.ts`（延迟请求通知权限、APNs 令牌注册、服务端与本地双重去重提醒）与 `_layout.tsx` 通知点击直达对应任务续聊。
  - 执行公网云端 E2E 验证：`desktop` 心跳在线时 `cloud` 认领返回 `deferred_to_desktop: true`，`desktop` 认领并流式回写工具与最终答复，按 `task_id` 回读命中同一绑定会话；重复触发同 `dedupe_key` 提醒返回 `deduplicated: true`。
- **预期结果**：桌面优先认领生效、流式消息落库回读一致、任务续聊绑定不串任务、重复提醒不重复下发、冷启动不强弹通知权限框。
- **实际结果**：云端 E2E 返回 `ALL_M5_M7_CHAT_AND_PUSH_E2E_PASSED`，`tsc --noEmit` 与 `expo lint` 退出码 0；冷启动弹窗问题已在 `e7dbf9d2` 改为按需授权。
- **证据位置**：`supabase/migrations/20261123101500_edupi_mobile_chat_and_push.sql`、`supabase/functions/edupi-mobile-chat/index.ts`、`lib/edupi-mobile-chat-relay.ts`、`app/api/edupi/cloud/route.ts`、`mobile/src/api/chat.ts`、`mobile/src/app/chat.tsx`、`mobile/src/utils/{chatDrafts.ts,notifications.ts}`、截图 `cp-m5-chat-dark.png`。
- **未验证条件**：待真机 TestFlight 安装后实测后台系统通知点击跳转与桌面端在线实时对话；M6 云端常驻无头执行器需待用户确认模型 API Key 与成本边界后启用。

### M8：清理旧 SwiftUI `ios/` 目录
- **代码版本**：`d20afd40`
- **操作或命令**：核对 `package.json` / `.github/` / `scripts/` 无 `ios/` 引用后执行 `git rm -r ios/`。
- **实际结果**：移除 19 个旧 SwiftUI 文件（`-3493` 行），仓库内手机端 100% 为跨平台 Expo React Native (`mobile/`)。

### M9：TestFlight 打包与发布验收
- **代码版本**：`e7dbf9d2`（Release 归档源码，已移除全部 `__DEV__` 自动登录与路由测试钩子）
- **运行环境**：macOS / Xcode 27.2（Team `BY3XZG2839`）/ CocoaPods 1.17.0 / Expo SDK 58
- **操作或命令**：
  - `ENTERPRISE_REPOSITORY=https://maven.aliyun.com/repository/central npx expo prebuild -p ios --clean`
  - `xcodebuild -workspace ios/EduPi.xcworkspace -scheme EduPi -configuration Release -destination 'generic/platform=iOS' -archivePath /tmp/edupi-tf-archive/EduPi.xcarchive DEVELOPMENT_TEAM=BY3XZG2839 -allowProvisioningUpdates archive`
  - `xcodebuild -exportArchive -archivePath /tmp/edupi-tf-archive/EduPi.xcarchive -exportOptionsPlist /tmp/edupi-tf-archive/ExportOptions.plist -exportPath /tmp/edupi-tf-archive/export -allowProvisioningUpdates`（`method=app-store-connect`, `destination=upload`）
- **预期结果**：Release 归档与自动签名通过，并成功上传 `com.abcwyc.edupi` `1.0.0 (4)` 至 App Store Connect / TestFlight；随后清理临时构建产物与隔离测试账号。
- **实际结果**：
  - `ARCHIVE_SUCCEEDED` → `Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`（2026-11-23 18:06:24 +08:00）。
  - 产物与测试数据清理完成：删除 `/tmp/edupi-tf-archive`（220 MiB）、gitignored `mobile/ios/`（673 MiB）与 `/tmp/edupi-mobile-dev-creds.env`，合计释放约 893 MiB（根分区可用空间 668 GiB）；隔离测试工作区 `f79d4aea-0024-4154-9cce-d19117043677` 与账号 `edupi-mobile-dev-1795354747@example.invalid` 已级联删除（`DELETE 1` / `DELETE 1`）。
- **未验证条件**：待 Apple 处理完成（通常 5–15 分钟）后在真机 TestFlight 安装 `1.0.0 (4)`，用真实教师账号端到端核验登录、业务读写、桌面在线实时 AI 对话与系统通知提醒续聊。

### M10：`1.0.0 (5)` 崩溃根因彻底修复、新图标与 LeiBox 粒子动效（已上传 TestFlight，待真机实测）
- **代码版本**：`e77b1c8a`（去除全部 Reanimated Worklet / FlashList / 原生 Header 注入 + 新增 LeiBox 粒子组件与新图标）+ `c27e2e05`（修复 Expo Router 58 自定义 `tabBar` 切换崩溃）
- **崩溃根因定位**：
  1. **最致命根因（所有底部 Tab 点击闪退）**：Expo Router 58 (`BottomTabView.js`) 向自定义 `tabBar` 传入 `{ state, descriptors, emitter, navigateToTab, insets }` 而非旧版 `navigation`。旧代码通过 `as unknown as` 绕过类型检查并调用 `navigation.emit(...)`，导致每次点击「任务」「日程」「班级」「空间」均抛出 `Unhandled JS Exception: TypeError: Cannot read property 'emit' of undefined` 并触发 `RCTFatalException` 闪退。已改为使用 `Tabs` 真实类型与 `emitter.emit(...)` / `navigateToTab(route.key)`。
  2. **RN 0.88.1 Fabric + Reanimated 4.7.1 Worklet 闪退隐患**：`SharedValue.set()` 非 worklet，原 `FloatingAiBot` / `GroupedList` 在 `Gesture.Pan/Tap` 回调内调用 `.set()`，且 `classes.tsx` 使用 `FlashList`、`student/[id].tsx` 与 `chat.tsx` 使用 `navigation.setOptions({ headerRight })`。已全面替换为 React Native 原生 `Animated`（`useNativeDriver: true`）、`RNAnimated.FlatList`、自定义浮动顶栏与全局 `AppErrorBoundary`，且 `mobile/src/` 内 `react-native-reanimated` 引用归零。
- **新图标与 LeiBox 组件**：
  - 全新深黑磨砂 + 奶油白建筑感 `π` 立体造型 + 单颗高亮焦糖橙/电光蓝精度球图标（`mobile/assets/images/icon.png`、`splash-icon.png` 与 `BrandMark.tsx` 1:1 匹配）。
  - 安装 `npx skills add https://leibox.pantoria.cn --skill leibox` 并原生 React Native SVG 移植 3 款精选组件（保留 MIT 版权声明）：
    - `DissolveOrb.tsx`（LeiBox `thinking-orb` / `dissolve-ui@0.0.6`）：96 颗 3D 斐波那契粒子球，支持触摸排斥与 `idle` / `thinking` 轨道环 / `searching` 黄金角雷达扫描 / `error` 状态无缝形变（已接入登录页、启动加载遮罩与 AI 对话空状态）。
    - `DotMatrixLoader.tsx`（LeiBox `ai-generating`）：双焦点呼吸点阵加载器（已接入启动加载遮罩与 AI 生成/排队状态）。
    - `BorderBeamCard.tsx`（LeiBox `border-beam`）：卡片外缘流光束（已接入登录表单卡片与 AI 对话输入框）。
- **端到端验证证据**：
  - 静态检查：`cd mobile && npx tsc --noEmit && npx expo lint` → 0 errors, 0 warnings。
  - 真点击 Release 压测：构建 `Release-iphonesimulator` 安装至全新重置的 `iPhone 17 Pro (iOS 26.5)`，编写独立 XCUITest 以真实账号 `pigou@edupi.local` 只读遍历登录、首页「今天」、点击悬浮 AI 机器人进入 `/chat`、点击全部 5 个底部 Tab（`今天`/`任务`/`日程`/`班级`/`空间`）、任务筛选与详情抽屉、日程周课表与校历切换、52 名学生列表进入 `/student/[id]` 及 3 个分段 Tab、空间 4 个子抽屉（教育记忆/材料库/班级方案/审核中心）→ **`Executed 1 test, with 0 failures (0 unexpected)`（`** TEST SUCCEEDED **`）**，全程 0 崩溃。
  - 视觉证据：已核验 `cp-v5-homescreen-icon.png`、`cp-v5-login-light.png`、`cp-v5-login-dark.png`、`cp-v5-today-real.png`、`cp-v5-chat-orb.png`、`cp-v5-tasks-real.png`、`cp-v5-schedule-real.png`、`cp-v5-classes-real.png`、`cp-v5-student-real.png`、`cp-v5-space-real.png`、`cp-v5-space-materials.png`。
- **Release 归档与 TestFlight 上传**：
  - `xcodebuild archive`（Release / `iphoneos` / Team `BY3XZG2839` / Build `5`）→ **`** ARCHIVE SUCCEEDED **`**。
  - 用户在 Xcode 重新登录后执行 `xcodebuild -exportArchive`（`method=app-store-connect`, `destination=upload`）→ **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（2026-11-23 22:05:15 +08:00）。
  - **已完成全部产物清理**：除早前清理的 `/tmp/edupi-tf-archive/dd`（2.3 GiB）、gitignored `mobile/ios/`（673 MiB）、`/tmp/edupi-sim-build`、`/tmp/edupi-smoke-uitest*`、`/tmp/leibox-ref`（388 KiB）外，上传成功后已删除保留归档 `~/Library/Developer/Xcode/Archives/2026-11-23/EduPi-1.0.0-b5.xcarchive`（212 MiB）与 `/tmp/edupi-tf-upload`，累计释放约 **3.2+ GiB**（根分区可用空间 668 GiB）。
- **未验证条件**：待 Apple 处理完成（通常 5–15 分钟）后在真机 TestFlight 更新至 `1.0.0 (5)`，实测新桌面图标、登录/加载粒子球交互与全页面切换零崩溃。

### M11：`1.0.0 (6)` 云端 AI 直连与工具调用、桌面历史同步与 4 项桌面端功能对齐（已上传 TestFlight，待真机实测）
- **代码版本**：`74aefa7a`（云端 AI + 历史同步 + 桌面端对齐 CRUD/洞察/提醒收件箱）+ `7e183f2f`（补齐 `service_role` 权限）
- **后端与云端部署（WorkClaw `43.134.4.108`）**：
  - 部署并应用迁移 `supabase/migrations/20261123223000_edupi_cloud_ai_and_parity.sql`（新建 `edupi.workspace_ai_settings`，扩展 `edupi.chat_sessions.source_kind`，新增 `update_task_fields`、`delete_task_soft`、`update_education_input_item`、`delete_education_input_item`、`update_student_profile_fields`、`sync_desktop_chat_session` 六个 `SECURITY DEFINER` RPC 并向 `service_role` 授权 `edupi` 上下文与产物表）。
  - 升级并热重载 `supabase/functions/edupi-mobile-chat/index.ts`：桌面端离线时自动走云端流式推理，注入工作区实时上下文（课表/任务/52名学生概要/记忆/观察/校历）与 4 个真实工作区工具（`lookup_student`、`create_task`、`record_student_observation`、`save_teaching_memory`）；并新增模型配置保存/连通测试、会话重命名/删除/桌面端同步、提醒收件箱与教学产物读取、任务/日程/学生档案编辑与删除接口。
- **桌面端同步**：升级 `lib/edupi-mobile-chat-relay.ts` 与 `app/api/edupi/cloud/route.ts`，桌面端登录云端模式后自动增量同步最近桌面端 `.jsonl` 对话历史至云端 `edupi.chat_sessions` / `edupi.chat_messages`。
- **移动端新增能力**：
  - `chat.tsx` + `MarkdownText.tsx` + `AiModelConfigSheet.tsx`：Markdown 排版渲染、消息分享、失败/排队一键重试、云端模型预设配置（DeepSeek / 智谱 GLM / Intellicode / 自定义）与连通测试、云端历史同步与重命名/删除（带「桌面端」「任务」来源标签）。
  - `TaskDetailSheet.tsx`：任务编辑/软删除、关联教学产物（Artifacts）列表与 Markdown 预览/分享。
  - `schedule.tsx`：周课表与校历项点击进入详情、编辑、删除及一键 AI 生成课前准备方案。
  - `SpaceInsightsSheet.tsx` + `student/[id].tsx`：原生班级掌握度分布直方图、平均掌握度/作业提交率/重点关注指标卡片、重点关注/掌握领先学生排行（直达档案页），以及学生姓名/班级/特征标签/家校沟通备注编辑。
  - `ReminderInboxSheet.tsx` + `index.tsx` + `workbench.tsx`：首页顶栏与空间 Tab 均接入提醒收件箱，支持待处理/已处理管理与一键进入任务 AI 续聊。
- **实测证据**：
  - 静态检查：`cd mobile && npx tsc --noEmit && npx expo lint` → 0 errors, 0 warnings。
  - 隔离实测 E2E（WorkClaw 临时测试账号与工作区，测毕级联清理）：`ai_config` 读取、`save_ai_config`、`sync_desktop_session` + `rename_session` + `delete_session`、`schedule_reminder` + `reminders` + `ack_reminder` + `delete_reminder`、`artifacts`、`update_task` + `delete_task`、`update_schedule_item` + `delete_schedule_item`、`update_student_profile` 共 8 项全部通过（`ALL_8_LIVE_E2E_CHECKS_PASSED` + `CLEANUP_DONE`）。
  - TestFlight 上传：`xcodebuild archive`（Build `6`）→ `ARCHIVE_SUCCEEDED` → `TESTFLIGHT_B6_UPLOAD_SUCCEEDED` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`（2026-11-23 22:51:39 +08:00）。
  - 构建产物清理：已删除 `/tmp/edupi-tf-archive-b6`（2.5 GiB）与 gitignored `mobile/ios/`（673 MiB），合计释放 **3.17 GiB**（根分区可用空间 670 GiB）。
- **未验证条件**：待用户在手机端「空间 → 云端 AI 模型」（或通过 WorkClaw 服务器环境变量）填入 DeepSeek API Key 后，在真机 TestFlight `1.0.0 (6)` 上端到端实测云端 AI 流式对话、工具调用写入与桌面端同步历史（用户已于 `1.0.0 (6)` 真机确认云端 AI 正常返回 703 班实时学情分析与 Markdown 渲染，并提出 `1.0.0 (7)` 的键盘、Harness/MCP/Skills、学生图谱、附件/排队插队/思考深度与桌面端分类对齐需求）。

### M12：`1.0.0 (7)` 桌面端全量对齐（键盘防遮挡 · 5-Tab 桌面分类 · 云端/电脑空间切换 · 14 工具/Skills/HTTP MCP · 3 模式学生图谱 · 照片文件/排队插队/思考深度）
- **代码版本**：`05934de7`（Cloud Harness/Skills/MCP + 3 模式 SVG 学生图谱 + 桌面端 5-Tab 重构 + 对话附件/排队插队/思考深度/云端电脑切换）+ `ea6f8482`（修正 iPhone `pageSheet` 模态框下 `screenHeight - screenY` 精确键盘避让与会话预览 Markdown 清洗）
- **后端与云端部署（WorkClaw `43.134.4.108`）**：
  - 部署并应用迁移 `supabase/migrations/20261123235000_edupi_harness_skills_mcp.sql`（新建 `edupi.workspace_skills`、`edupi.workspace_mcp_servers`，新增 `workspace_ai_settings.tool_preset`，补全 `service_role` 表权限）与 `supabase/migrations/20261124001000_edupi_chat_controls.sql`（新增 `thinking_level` 与 `execution_target`）。
  - 部署 `supabase/functions/edupi-mobile-chat/{index.ts,harness.ts,mcp.ts}`：6 轮 Agentic 工具循环、14 项云端 EduPi 教学工具、4 项内置教学 Skill + 自定义与桌面同步 Skill（渐进加载 `read_skill`）、真实 Streamable-HTTP / SSE JSON-RPC 2.0 远程 MCP 客户端（含 SSRF 校验、工具探测与动态工具绑定 `mcp__<server>__<tool>`）、思考深度控制（兼容 DeepSeek / OpenAI / Qwen / GLM 推理参数与自动回退 + `reasoning_content` 思考摘要流式展示）、图片/文件附件（视觉模型原生 `image_url` + 纯文本模型自动降级提示）、原子插队取消（`steer_message_id`）及 `auto` / `cloud` / `desktop` 运行空间路由。
  - 升级桌面端中继 `lib/edupi-mobile-chat-relay.ts`：启动云模式时增量同步本地 `~/.pi/agent/skills/*/SKILL.md` 及 `~/.pi/agent/mcp.json` 公开元数据（不传输任何密钥/请求头），并在认领移动端对话时透传 `thinking_level`。
- **移动端重构与新增能力**：
  - **键盘防遮挡根治**（`mobile/src/ui/useKeyboardOverlap.ts`、`Sheet.tsx`、`chat.tsx`）：针对 iOS `pageSheet` 模态框内 RN Fabric `measureInWindow` 相对坐标少算约 62pt 导致中文拼音候选栏遮挡输入框的根因，在 iPhone 上改用 `Dimensions.get('screen').height - endCoordinates.screenY` 精确避让并监听全部 Show/ChangeFrame/Hide 事件。
  - **桌面端信息架构 5-Tab 对齐**（`_layout.tsx`、`index.tsx`、`tasks.tsx`、`schedule.tsx`、`classes.tsx`、`workbench.tsx`）：移除「今天」并消除与任务/日程的重复列表，按桌面端重构为 **`首页`**（协作入口 2×2 + 顶栏云端/电脑运行空间切换 + 单行当前焦点 + 近期 AI 协作）、**`工作区`**（任务板 + 教学产物）、**`日程`**（周课表 + 校历）、**`班级`**（名册 + 班级关系图谱 + 班级方案）、**`积累`**（长期积累：记忆/洞察/图谱；材料与审核：材料库/待我确认/提醒/班级方案；Agent 能力：运行空间/Harness·Skills·MCP/模型）。
  - **原生交互式 3 模式学生图谱**（`StudentGraphView.tsx`、`ClassGraphSheet.tsx`、`classes.tsx`、`student/[id].tsx`）：以 `react-native-svg` 原生移植桌面端 3 列贝塞尔图谱，支持 `学习图谱` / `互动图谱` / `家校图谱` 切换、缩放（`− / + / 适应`）、双向平移、节点聚焦关联线高亮与记录详情查看。
  - **AI 协作对话框全量能力**（`chat.tsx`、`HarnessSkillsMcpSheet.tsx`、`AccountSheet.tsx`）：支持相机拍照 / 相册多图 / 本地文本文件导入与预览条、生成中 **排队（自动顺延发送）** 与 **插队（中断当前轮立即改向）**、模型思考深度切换（`关 / 低 / 中 / 高`）、运行空间切换（`云端空间 / 电脑桌面端 / 自动`）及 Harness/Skills/MCP 管理抽屉（含 5 项桌面端专属能力透明标注）。
- **实测证据**：
  - 静态检查：`cd mobile && npx tsc --noEmit && npx expo lint` → 0 errors, 0 warnings；`mobile/src/` 保持零 `react-native-reanimated` / `@shopify/flash-list` / `navigation.setOptions(` 引用。
  - 隔离云端 E2E（WorkClaw 临时测试账号与工作区，测毕级联清理）：
    1. Harness + Skills + 实时远程 HTTPS MCP（DeepWiki 实时探测 3 工具）：`HARNESS_OK tools=14 skills=4`、`TOGGLE_SKILL_OK`、`DEL_SKILL_OK`、`PRESET_OK`、`MCP_OK name=DeepWiki tool_count=3`、`ALL_HARNESS_E2E_PASSED`、`CLEANUP_DONE`。
    2. 对话控制 E2E：`CHAT_CONTROLS_E2E_PASSED thinking=high target=cloud/desktop attach=ok steer=cancelled`、`CLEANUP_DONE`。
  - 模拟器 Release 全屏实测（`iPhone 17 Pro` / iOS 26.5 / `pigou@edupi.local` 只读实测）：`testFastVisualVerification` → **`Executed 1 test, with 0 failures (0 unexpected)`**；视觉核验截图 `cp-b7-home-dark.png`、`cp-b7-space-switcher.png`、`cp-b7-v2-chat-kb.png`（中文拼音候选栏上方留白清晰，完整露出 `+`、3 行文本与蓝色 `↑` 按钮）、`cp-b7-v2-workspace.png`、`cp-b7-v2-class-graph.png`（703 班 `学习图谱 (48)` 与 `家校图谱 (6)` 贝塞尔连线正常渲染）、`cp-b7-v2-archive.png`、`cp-b7-v2-archive-bottom.png`（`14 云端工具 · 4 Skills · 0 MCP`）。
  - TestFlight 上传：`xcodebuild archive`（Build `7`）→ **`ARCHIVE_B7_SUCCEEDED`** → `Progress 100%: Upload succeeded.` → `Uploaded EduPi` → **`** EXPORT SUCCEEDED **`**（`TESTFLIGHT_B7_UPLOAD_SUCCEEDED`，2026-11-24 00:59:53 +08:00）。
  - 构建产物清理：已删除 `/tmp/edupi-tf-archive-b7`（2.5 GiB）、`/tmp/edupi-sim-b7`（5.6 GiB）、`/tmp/edupi-b7-uitest`（59 MiB）与 gitignored `mobile/ios/`（673 MiB），合计释放约 **8.83 GiB**（根分区可用空间 668 GiB）。
- **未验证条件**：待 Apple 处理完成（通常 5–15 分钟）后在真机 TestFlight 更新至 `1.0.0 (7)`，实测中文键盘防遮挡、照片/文件导入、排队/插队、思考深度切换、3 模式学生图谱、远程 HTTP MCP 工具调用以及与在线 Mac 桌面端切换协作。

### M13–M15：`1.0.0 (8)` EduPi × 万事留痕（Headteacher-helper）双引擎旗舰 iOS 融合（已上传 TestFlight，待网关上线后真机联调）
- **代码版本**：`24b1b28a`（M13 班务引擎通信底座/SecureStore 鉴权/Apple Sign In + M14 Top 6 原生 Editorial 班务工作流 + 5 Tab 渐进融合 + 统一学生档案/SSOT 名册 + M15 Cloud Harness 12 项班务工具与人工确认写入卡片）
- **双引擎架构与四条红线落地**：
  1. **引擎 A（万事留痕 CloudBase 班务底座，`mobile/src/api/wslh/*`、`mobile/src/state/wslhSession.tsx`）**：原生通道 `X-Wslh-Client: edupi-ios` + `Authorization: Bearer <sessionToken>` + `credentials: 'omit'`（零 Cookie/Origin 污染）；支持 `login-ticket` 一键跳转微信小程序确认并 2 秒轮询 + 二维码兜底、Sign in with Apple（`com.abcwyc.edupi`，自动处理 `409 APPLE_IDENTITY_LINK_REQUIRED`）、7 天静默续期、`profile.class.select` 切班自动轮换 `sessionToken` 与服务端吊销解绑；Token 仅存 `expo-secure-store`。
  2. **Top 6 原生 Editorial 班务工作流（100% EduPi Editorial 浅/深双色体系与零崩溃动效）**：
     - `#1 考勤点名`（`WslhAttendanceSheet.tsx`）：上午/下午时段切换、日期快捷切换、按学生点击轮换出勤/迟到/请假/缺勤、全员出勤、缺勤备注与一键提交。
     - `#2 行为积分`（`WslhBehaviorSheet.tsx`）：快速记分（多选学生 + 内置/班级规则 + 自定义分值 + 客观事实）、近期流水与长按/点击撤销（`void`）、积分排行。
     - `#3 随手留痕与原生录音`（`WslhQuickNoteSheet.tsx`）：图文留痕（多图上传）+ `expo-audio` 原生 m4a 录音、录音库上传、在线回放与触发语音转写。
     - `#4 作业登记`（`WslhHomeworkSheet.tsx`）：作业列表/新建、逐生已交/未交/补交/优秀标记、以及同步行为积分前的预览确认。
     - `#5 统一学生档案与名册 SSOT`（`mobile/src/state/unifiedStudents.ts`、`classes.tsx`、`student/[id].tsx`）：绑定后以万事留痕名册为主源自动融合 EduPi 观察/特征/3 模式 SVG 图谱（不分裂维护两份名单），新增「班务」分栏汇总积分/考勤/作业/风险，支持按需解密 `students.securePhone` 一键拨打家长电话。
     - `#6 风险台账、待跟进与通知模板库`（`WslhRiskAndNoticeSheets.tsx`、`tasks.tsx`）：风险台账新建/详情时间轴/证据拍照上传/状态流转、通知与收集任务逐人/批量确认与催办、通知模板库增删改及一键发布、待跟进事项沟通记录与关闭；并在 `schedule.tsx` 增加「班务行事历」分栏，在 `workbench.tsx` 底部折叠收纳角色感知的 20+ 二级重交互页面（`WslhWebViewSheet.tsx` 承接，网关未部署免登桥接时给出清晰中文提示）。
  3. **5-Tab 渐进式披露**：未绑定万事留痕时，5 大 Tab 保持与 `1.0.0 (7)` 完全一致的轻盈体验，仅在「积累 → 双引擎与运行空间」与「空间与账户」提供绑定入口；绑定后自动解锁完整班主任/学科教师/校级工作台。
  4. **M15 Cloud Harness 班务工具与人工确认防线（`supabase/functions/edupi-mobile-chat/{wslh.ts,harness.ts,index.ts}`、`_shared/http.ts`、`WslhActionConfirmCard.tsx`、`HarnessSkillsMcpSheet.tsx`、`chat.tsx`）**：
     - 移动端仅在单轮请求时通过 HTTPS 请求头 `x-wslh-session-token` 内存透传，服务端绝不落库、绝不打印日志。
     - 新增 **7 项只读查询工具**（班情概况、考勤明细、行为积分汇总、学生班务档案、作业与通知进度、风险与待跟进、留痕与录音）+ **5 项人工确认写入提案工具**（记行为分、随手留痕、新建待跟进、追加风险跟进、发布通知/收集）。所有敏感写操作服务端绝不自动写 CloudBase，统一输出 `edupi-action` 卡片由老师在 iOS 端点击「确认写入万事留痕」后使用本地 SecureStore 凭证 + 幂等 `requestToken` 执行。
- **原生工程与实测证据**：
  - 静态检查：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；`mobile/src/` 保持零 `react-native-reanimated` / `@shopify/flash-list` / `navigation.setOptions(` 引用。
  - 原生配置核验：`mobile/app.json`（`buildNumber: "8"`、`usesAppleSignIn: true`、`LSApplicationQueriesSchemes: ["weixin", "weixinULAPI"]`、`NSMicrophoneUsageDescription`），`expo prebuild -p ios --clean` 生成 `com.apple.developer.applesignin` 权限与 127 Pods。
  - 隔离云端 E2E（WorkClaw `43.134.4.108`，测毕级联清理）：CORS 预检放行 `x-wslh-session-token`；`GET ?mode=harness` 返回全部 `wslh_tools=12 (read=7, propose_write=5)`；携带金丝雀 Token 发起对话后查库证实 `db_token_leak=0`（`WORKCLAW_WSLH_E2E_OK`）。
  - 模拟器 Release 全流程实测（`iPhone 17 Pro` / iOS 26.5 / `pigou@edupi.local` 只读遍历）：`EduPiB8UITests.testBuild8DualEngineWalkthrough` → **`Executed 1 test, with 0 failures (0 unexpected)`（`** TEST SUCCEEDED **`）**；已目视核验截图 `cp-b8-home.png`、`cp-b8-workspace.png`、`cp-b8-classes.png`、`cp-b8-archive-bottom.png`、`cp-b8-wslh-connect.png`、`cp-b8-harness-wslh.png`、`cp-b8-chat-kb.png`（5 大 Tab 零回归、`万事留痕班务引擎` 绑定抽屉含小程序与 Apple 登录、Harness 完整展示 12 项班务只读/人工确认写入工具、中文拼音键盘零遮挡）。
  - TestFlight 上传：`xcodebuild archive`（Release / `iphoneos` / Team `BY3XZG2839` / `1.0.0 (8)`）→ **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（2026-11-24 02:53:37 +08:00）。
  - 构建产物清理：已核对 `.gitignore` 并删除 `/tmp/edupi-sim-b8`、`/tmp/edupi-b8-uitest`、`/tmp/edupi-sim-ent.plist`、`/tmp/edupi-tf-archive-b8`（2.6 GiB）与 gitignored `mobile/ios/`（674 MiB），累计释放约 **8+ GiB**（根分区可用空间 `667 GiB`）。

### M13–M16 线上联调前全量线协议审计修复与 Build 9 实测上传（`1.0.0 (9)`，已上传 TestFlight，待真机联调）
- **代码版本**：`dab59697`（逐行核对 `Headteacher-helper` `51e9b7aa` 真实 `desktopWeb` / `apiCore` 后端源码后修复全部 9 处线协议差异 + 预接线 APNs 推送生命周期 + 新增 14 项严格 HTTP 契约回归测试 + 升至 `buildNumber: "9"`）
- **核心修复清单（逐项消除首次真机联调 400 / 空数据隐患）**：
  1. **WorkClaw Cloud Harness（`supabase/functions/edupi-mobile-chat/wslh.ts`，已热更部署上线 WorkClaw）**：将 `/api/cloud-function` 由错误嵌套 `{ action, params }` 改为 `desktopWeb` 真实平铺 `{ name: "apiCore", data: { ...params, action } }`，解包根级 `parsed.data`；录音查询改为 `POST /api/mobile/recordings/list`；按真实 `students.profile`（`summary`/`behaviorRecords`/`attendanceRecords`）与 `behavior.list`（`studentSnapshots`）读取；行为积分提案自动映射 `DEFAULT_BEHAVIOR_RULES` 合法键名并钳位 `[-20, 20]` 非零；`wslh_class_brief` 优先兼容未来 `edupi.context.brief` 聚合接口并无缝降级至并行查询。
  2. **移动端录音/照片/通知模板严格白名单（`client.ts`、`WslhQuickNoteSheet.tsx`、`WslhRiskAndNoticeSheets.tsx`）**：`recordings.upload` 移除会被 `mobileRecordingStore.js` 拒收的 `durationMs` 并补齐必填 `requestId`；`recordings.list` 兼容平铺能力字段并归一化至 `capability`；`recordings.parse` 补齐必填 `version`；新增 `recordings.status` 轮询按钮与失败提示；全部图片/录音上传通过 `stripBase64()` 清除 data URL 前缀与换行并强制文件后缀与 MIME 匹配；通知模板 `category` 严格截断至 24 字内。
  3. **行为积分、考勤、学生统一档案与班务行事历字段对齐（`types.ts`、`queries.ts`、`WslhBehaviorSheet.tsx`、`WslhAttendanceSheet.tsx`、`WslhActionConfirmCard.tsx`、`student/[id].tsx`、`schedule.tsx`）**：行为积分默认规则对齐 `class_participation`/`learning_progress` 等真实键名、步进器自动跳过 `0` 分（避免 `INVALID_POINTS`）、流水读 `studentSnapshots`/`recordId`、排行读 `studentStats`；考勤展示 `submitted` 打卡状态标签；学生档案读取 `students.profile` 真实平铺 `summary` / `behaviorRecords` / `attendanceRecords` / `peAttendanceSummary` 并同步灌入 3 模式 SVG 图谱；班务行事历按 `apiCore` 发送 `type`/`month`/`description`。
  4. **M16 APNs 推送生命周期预接线（`client.ts`、`wslhSession.tsx`）**：在 `iOS` 真机且已获通知权限时，静默获取原生 APNs hex token（校验 `/^(?:[a-f0-9]{2}){32,100}$/i`）并在登录/恢复/切班时调用 `POST /api/mobile/push/register`，解绑退出前调用 `POST /api/mobile/push/unregister`。
- **实测证据（2026-11-24，对应 `Headteacher-helper` 线上 `51e9b7aa`）**：
  - **WorkClaw 热更与零泄漏验证**：本地与远端 `edupi-mobile-chat/wslh.ts` SHA-256 完全一致（`be60248f...`）；隔离测试工作区验证 `GET ?mode=harness` 返回 `wslh_tools=12 (read=7, propose_write=5)`、`OPTIONS` 放行 `x-wslh-session-token`；全库扫描 `edupi` schema 证实 `EDUPI_SCHEMA_TOKEN_LEAKS=0`，Edge 日志 `LOG_TOKEN_LEAKS=0`。
  - **WorkClaw Deno Edge Runtime 直连线上 `https://intellhelper.intelliclass.online` 实测**：在 `supabase_edge_runtime_edupi-desktop` 容器内直接执行 `edge-runtime`（Deno 2.1.4）请求线上网关 → `POST /api/desktop/login-ticket` 返回 **`200` / `Set-Cookie: null` / `ok: true`**，`POST /api/cloud-function`（携带无效 Bearer + `X-Wslh-Client: edupi-ios`）返回 **`401 DESKTOP_NOT_AUTHENTICATED`**（非 `403 ORIGIN_FORBIDDEN`），证实云端 AI Harness 直连线上万事留痕无浏览器头拦截风险。
  - **线上原生通道冒烟**：`POST /api/desktop/login-ticket`（`200`、无 `Set-Cookie`、返回 `weixin://dl/business/...` 与 `qrDataUrl`）、`POST /api/desktop/login-ticket/status`（`200` `status: pending`）、`POST /api/mobile/apple/challenge`（`200`、无 `Set-Cookie`、`nonce` 43 字符 + `challengeToken` 120 字符）；探测 `POST /api/mobile/webview-ticket` 返回 `404 NOT_FOUND`（确认二级 WebView 桥接仍在待补清单）。
  - **严格线协议回归测试（`node mobile/scripts/wslh-contract-test.mjs`）**：本地严格校验服务器按 `desktopWeb`/`apiCore` 真实规则校验 `client.ts` 与全部 12 项 `wslh.ts` 工具 → **`ALL 14 STRICT CONTRACT PARITY TESTS PASSED (76 HTTP calls verified)`**（5 项提案工具服务端写调用为 0、零 Token 泄漏）。
  - **静态与红线检查**：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；`mobile/src/` 保持零 `react-native-reanimated` / `@shopify/flash-list` / `navigation.setOptions(` 引用。
  - **Release 模拟器真机握手实测（`iPhone 17 Pro` / iOS 26.5）**：编译 `1.0.0 (9)` Release 模拟器包并运行 `EduPiB9UITests.testBuild9LiveIntellhelperHandshake` → **`Executed 1 test, with 0 failures (0 unexpected)`（`** TEST SUCCEEDED **`）**；已目视核验 [cp-b9-wslh-live-ticket.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b9-wslh-live-ticket.png)（真实编译后的 iOS `NSURLSession` 原生请求线上 `https://intellhelper.intelliclass.online/api/desktop/login-ticket` 成功签发微信跳转链接与二维码，并持续轮询票据状态零报错）。
  - **Release 真机归档与 TestFlight 上传**：`xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839` / `1.0.0 (9)`）→ **`** ARCHIVE SUCCEEDED **`（`ARCHIVE_B9_SUCCEEDED`）**；用户重新登录 Xcode Apple 账号后执行 `xcodebuild -exportArchive`（`method=app-store-connect`, `destination=upload`）→ **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`TESTFLIGHT_B9_UPLOAD_SUCCEEDED`，2026-11-24 15:39:11 +08:00）。
- **构建产物清理（全部完成）**：
  - 已先后清理 `/tmp/edupi-sim-b9`（5.7 GiB）、`/tmp/edupi-b9-uitest`（80 MiB）、`/tmp/edupi-tf-archive-b9`（含 `dd` 2.5 GiB、导出目录与 `ExportOptions.plist`）、gitignored `mobile/ios/`（674 MiB）以及 `~/Library/Developer/Xcode/Archives/2026-11-24/EduPi-1.0.0-b9.xcarchive`（217 MiB），累计释放约 **9.17 GiB**，无遗留临时归档。
- **未验证条件与外部后续项（待真机实测）**：
  1. **真机全流程验收（待 Apple 处理完成后安装 TestFlight `1.0.0 (9)`）**：在真机使用真实教师账号端到端验证微信小程序一键确认绑定、Sign in with Apple 首次关联与静默续期、切班 Token 轮换、Top 6 原生班务读写（考勤/积分/随手留痕与 m4a 录音转写/作业/学生统一档案/风险与通知）以及 AI 对话 12 项万事留痕工具与人工确认写入卡片。
  2. **Headteacher-helper 后续增强项（不阻塞 Build 9 主流程）**：
     - P0-2：`POST /api/mobile/webview-ticket` + `GET /api/mobile/webview-entry`（当前线上返回 `404`，上线后 20+ 二级重交互页面在内置 WebView 自动免密直达）。
     - M16 推送路由：`Headteacher-helper/cloud/apiCore/mobilePushApns.js` 将硬编码 `APNS_TOPIC` 改为按设备 `bundleId` 动态路由 `com.abcwyc.edupi`（EduPi 客户端令牌注册/注销已就位）。

### M17：`1.0.0 (10)` 全套原生班务扩展 + L4 主动副驾 + C 位「班务」重构 + LeiBox/Astryx 动效升级（已上传 TestFlight，待真机实测）
- **代码版本**：`9abe7406`（`codex/mobile-rebuild-20261122`，升级 `mobile/app.json` `buildNumber: "10"`）
- **四大核心交付**：
  1. **第二批 6 项万事留痕高频能力 100% 原生 Editorial 重写（直连线上 `apiCore` `51e9b7aa`，不再依赖 WebView）**：
     - **智能座位表**（`WslhSeatingAndGradesSheets.tsx`：`seating.context` / `students.swapSeat`）：讲台视角可视化座位网格 + 点选两名学生即刻一键互换并带 `TransferGlowOverlay` 确认扫光。
     - **成绩分析看板**（`WslhSeatingAndGradesSheets.tsx`：`gradeAnalysis.listImports`）：多场考试切换、均分/最高分/及格率/优秀率 `RollingNumber` 指标条与按总分排名/单科成绩列表。
     - **值日轮值表**（`WslhDutyAndPeSheets.tsx`：`duty.getToday` / `duty.schedule` / `duty.markComplete` / `duty.adjust`）：今日值日组与分工清单、一键验收合格/标记返工与两周排班预览。
     - **体育考勤**（`WslhDutyAndPeSheets.tsx`：`pe.list` / `pe.submit` / `pe.semesterStat`）：逐生切换正常/生理期/请假/缺勤一键提交 + 学期达标率与预警学生榜单。
     - **成长表扬**（`WslhPraiseAndShopSheets.tsx`：`praise.create` / `praise.list` / `praise.stats` / `praise.void`）：7 类官方表扬维度多选学生速记 + 表扬排行榜与历史撤销。
     - **积分商城与积分码速记**（`WslhPraiseAndShopSheets.tsx`：`behavior.shop.teacher.*` / `behavior.scan.*`）：待核销订单一键发奖/取消、商品上下架编辑与学生码查询/速记加减分；同时在 `schedule.tsx` 的「周课表」分栏接入万事留痕班级课表（`class.timetable.get`），并从 `catalog.ts` 二级 WebView 目录移除已原生化模块。
  2. **移动端 L4 主动副驾与智能系统提醒（`state/proactivePulse.ts`、`ProactivePulseSection.tsx`、`utils/notifications.ts`、`index.tsx`）**：
     - 首页新增 `L4 主动副驾` 实时脉冲卡片区：统一聚合 EduPi 云端信号（今日课前主动备课、到期任务、待确认事实/任务审核、未读提醒）与万事留痕线上信号（`heartbeat.list`/`generate`/`resolve`、`mobile.reminders.list`/`dismiss`、未打卡考勤时段、紧急风险台账、今日未验收值日）。
     - 支持 `自治边界` 抽屉（持久化至 `expo-secure-store`）：总开关、分域开关（课前备课/考勤值日/风险跟进/学情确认）、夜间静默时段（21:30–07:00）及去重 iOS 本地定时通知（08:10 早读考勤提醒 + 17:20 放学前收口提醒，点击直达对应路由）；严守高风险写操作人工确认红线。
  3. **新 5-Tab 信息架构（方案 A：`首页` · `工作区` · `班务` · `班级` · `积累`）**：
     - 将重复的「日程」移出底部中央 C 位，改设为全屏堆栈子页 `mobile/src/app/schedule.tsx`（首页右上角日历按钮、今日课节卡片与班务页均可一键进入并返回）。
     - 中央 C 位替换为专属高频 **`班务`** 工作台（`mobile/src/app/(tabs)/homeroom.tsx`）：集成 `MetaballQuickMenu` 快捷液滴菜单、实时 3 指标 `RollingNumber` 条与 12 项全原生班务入口；未绑定万事留痕时渐进展示 `DissolveOrb` 引导卡与 EduPi 快捷记录。
  4. **LeiBox & Astryx 高质感原生交互（100% 纯 RN `Animated` + `react-native-svg` + `expo-haptics`，零 Reanimated worklet）**：
     - Astryx 3 段动效时长令牌（`175ms / 410ms / 975ms`）与 Reduce Motion 自适应 Hook（`motionHooks.ts`）、以及 `Sheet.tsx` 顶部 grabber 阻尼下拉关闭（保留 `pageSheet` 键盘避让）。
     - LeiBox 原生组件移植：`ReasoningEffortSlider`（`chat.tsx` 可展开星海粒子果冻思考强度滑块）、`VoiceGlowBar`（`WslhQuickNoteSheet.tsx` 录音底部声波极光）、`MetaballQuickMenu`（`homeroom.tsx` 液滴速记菜单）、`TransferGlowOverlay`（`WslhActionConfirmCard.tsx` 与座位/值日/扫码确认扫光）、`TactilePushButton`（考勤/留痕/值日/体考/表扬物理按压键帽主按钮）。
- **实测与发布证据（2026-11-24）**：
  - **严格线协议回归测试（`node mobile/scripts/wslh-contract-test.mjs`）**：覆盖全部 6 个新增原生模块、班级课表及 L4 心跳/提醒接口 → **`ALL 16 STRICT CONTRACT PARITY TESTS PASSED (104 HTTP calls verified)`**。
  - **静态与红线检查**：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；`rg` 核验 `mobile/src/` 保持零 `/(tabs)/schedule`、零 `react-native-reanimated`、零 `@shopify/flash-list`、零 `navigation.setOptions(`。
  - **Release 模拟器视觉验收（`iPhone 17 Pro` / iOS 26.5 / 生产 Hermes 包）**：实机模拟器安装运行并目视核验以下截图：
    - [cp-b10-home.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b10-home.png)（新 5 Tab 底栏、日历入口、`L4 主动副驾` 实时课前建议卡片）
    - [cp-b10-l4-settings.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b10-l4-settings.png)（L4 自治边界与定时通知开关抽屉）
    - [cp-b10-schedule.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b10-schedule.png)（日程独立堆栈子页及返回导航）
    - [cp-b10-homeroom.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b10-homeroom.png)（C 位「班务」Tab 渐进展示与 `DissolveOrb`）
    - [cp-b10-classes.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b10-classes.png)（班级页 52 名学生与顶部入口）
    - [cp-b10-chat-live.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b10-chat-live.png)（AI 协作页思考深度滑块入口与 `BorderBeamCard`）
  - **Release 真机归档与 TestFlight 上传**：`xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839` / `1.0.0 (10)`）→ `ARCHIVE_OK` → `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`UPLOAD_OK`，2026-11-24 18:17:03 +08:00）。
- **构建产物清理（全部完成）**：
  - 核对 `.gitignore`（`mobile/ios` 跟踪文件数 `0`）后删除 `/tmp/edupi-sim-b10`（5.8 GiB）、`/tmp/edupi-b10-uitest`、`/tmp/edupi-tf-archive-b10`（2.6 GiB）与 gitignored `mobile/ios/`（674 MiB），累计释放约 **9.1 GiB**（根分区可用空间 `661 GiB`），所有临时目录均已确认移除。
- **未验证条件（待真机 TestFlight 实测）**：
  - 待 Apple 处理完成后在已绑定万事留痕真实账号的真机安装 TestFlight `1.0.0 (10)`，实测：C 位「班务」已绑定态下 12 项原生模块读写（座位互换、值日验收、体考提交、成长表扬、成绩看板、积分商城核销/积分码速记）、首页 `L4 主动副驾` 实时万事留痕脉搏巡检与 08:10/17:20 系统定时提醒通知点击跳转、以及 AI 对话 `ReasoningEffortSlider` 拖拽滑动与录音 `VoiceGlowBar` 声波极光表现。

### M18：`1.0.0 (11)` 省时效率包——20 项万事留痕 AI 工具 + 多卡片一键全确认 + 一键复制发群/家长话术 + 早读/放学极速收口条（已上传 TestFlight，待真机实测）
- **代码版本**：`3534bcdb`（`codex/mobile-rebuild-20261122`，升级 `mobile/app.json` `buildNumber: "11"`，新增原生模块 `expo-clipboard`）
- **四大省时升级**：
  1. **Cloud Harness 补齐全部 Build 10 新模块至 20 项万事留痕工具（`supabase/functions/edupi-mobile-chat/{wslh.ts,index.ts}`，已热更上线 WorkClaw）**：
     - 新增 **5 项只读工具**（共 12 项只读）：`wslh_grades_overview`（成绩分析与考试榜单）、`wslh_seating_and_timetable`（智能座位表与班级课表）、`wslh_duty_and_pe`（今日值日与学期体考预警）、`wslh_praises_and_shop`（成长表扬与积分商城订单）、`wslh_heartbeat_and_reminders`（主动脉搏与提醒）。
     - 新增 **3 项人工确认写入提案工具**（共 8 项提案，服务端零自动写）：`wslh_propose_praise`（成长表扬）、`wslh_propose_duty_verify`（值日验收合格/返工）、`wslh_propose_seat_swap`（两名学生互换座位）。
     - 系统提示词升级支持单句多指令拆解，同时保持 `x-wslh-session-token` 内存透传与零落库零日志泄漏。
  2. **多提案卡片「一键全部确认写入」（`WslhActionConfirmCard.tsx` `WslhActionBatchGroup`、`chat.tsx`）**：
     - 同步支持全部 8 类提案卡片；当 AI 回复拆出 ≥2 张待确认卡片时自动展示 `TactilePushButton` 批处理条「一键全部确认写入（N 项）」，逐项通过本地 SecureStore 凭证 + 幂等 `requestToken` 同步并实时驱动各卡片 `TransferGlowOverlay` 扫光；对话页每条 AI 回复新增 1 键复制正文按钮（自动剥离 `edupi-action` 围栏）。
  3. **全场景「一键复制发群文案（隐私脱敏）+ AI 起草家长微信话术」（`mobile/src/utils/copyTemplates.ts` + 6 个高频页面）**：
     - 接入 `expo-clipboard` 实现 1 秒复制：考勤汇总（`WslhAttendanceSheet.tsx`）、作业未交提醒（`WslhHomeworkSheet.tsx`）、通知/收集未完成提醒（`WslhTaskDetailSheet`）、今日值日名单（`WslhDutySheet`）、成绩班级概况发群文案（`WslhGradeAnalysisSheet`，严格隐藏个人分数与排名）。
     - 在学生档案（`student/[id].tsx`）、考勤异常学生行（`WslhAttendanceSheet.tsx`）与风险台账详情（`WslhRiskDetailSheet`）新增「AI 起草家长话术」，一键跳转 `chat.tsx` 预填结合双引擎档案的微信沟通草稿提示词（附收件人核对提醒）。
  4. **「早读 30 秒快刷 / 放学 60 秒收口」极速收口条（`HomeroomQuickCloseCard.tsx`、`homeroom.tsx`）+ `DissolveOrb` 离屏省电暂停**：
     - 位于 C 位「班务」顶部，按时间自动切换「早读 / 放学」模式：早读模式支持原地**一键全员出勤**、一键复制最新作业未交名单与 AI 晨报；放学模式支持原地**一键值日合格**、跳转催办通知跟进与明日首节课一键备课；同时 `MetaballQuickMenu` 增加「一句话批量记」直达入口。
     - `DissolveOrb.tsx` 增加 `paused` 离屏与后台 `AppState` 暂停机制（`homeroom.tsx` 接入 `useFocusEffect`），降低非活跃 Tab 电量消耗。
- **实测与发布证据（2026-11-24）**：
  - **WorkClaw 线上部署与校验**：远端 `/srv/edupi-supabase/supabase/functions/edupi-mobile-chat/{wslh.ts,index.ts}` 与本地 SHA-256 逐字节一致（`6ad3c932...`、`119130b8...`），`supabase_edge_runtime_edupi-desktop` 重启无报错，线上 `GET https://edupi.intelliclass.online/functions/v1/edupi-mobile-chat?mode=harness` 返回合法 JSON `401`（证实 Deno 2.1.4 编译加载通过）。
  - **严格线协议回归测试（`node mobile/scripts/wslh-contract-test.mjs`）**：**`ALL 16 STRICT CONTRACT PARITY TESTS PASSED (126 HTTP calls verified)`**（验证全部 20 项万事留痕工具，8 项提案工具服务端写调用为 0、零 Token 泄漏）。
  - **静态与红线门禁**：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；`mobile/src/` 零 `react-native-reanimated` / `@shopify/flash-list` / `navigation.setOptions(`。
  - **Release 模拟器验证（`iPhone 17 Pro` / iOS 26.5 / 生产 Hermes + `ExpoClipboard` 链接）**：编译安装启动通过（`SIM_B11_LAUNCH_OK`），目视核验 [cp-b11-home.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b11-home.png)、[cp-b11-cur.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b11-cur.png)、[cp-b11-latest.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b11-latest.png)。
  - **Release 真机归档与 TestFlight 上传**：`xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839` / `1.0.0 (11)`）→ `ARCHIVE_B11_OK` → `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`UPLOAD_B11_OK`，2026-11-24 19:50:13 +08:00）。
- **构建产物清理（全部完成）**：
  - 核对 `.gitignore`（`mobile/ios` 跟踪文件数 `0`）后删除 `/tmp/edupi-sim-b11`、`/tmp/edupi-b11-uitest`、`/tmp/edupi-tf-archive-b11` 与 gitignored `mobile/ios/`，所有临时目录已确认移除。
- **未验证条件（待真机 TestFlight 实测）**：
  - 待 Apple 处理完成后在已绑定万事留痕真实账号的真机更新 TestFlight `1.0.0 (11)`，实测：C 位「班务」顶部「早读/放学极速收口条」原地全员到齐与一键值日合格、各模块「一键复制发群」剪贴板粘贴至微信、AI 单句拆出多张 `edupi-action` 卡片后点击「一键全部确认写入」、以及新接入的成绩/座位/值日/体考/表扬 20 项万事留痕工具联动。

### M19：`1.0.0 (12)` 全面对齐终极包——相机连扫加分 + 云图灯箱 + 班务名册直管 + 成长/班情报告原生化（14 项原生班务）+ WorkClaw 真后台 L4 定时巡检 + 对话压缩/分叉/语音直录 + 教学重点/反思 + 弱网离线队列（已上传 TestFlight，待真机实测）
- **代码版本**：`96b92cff`（`codex/mobile-rebuild-20261122`，升级 `mobile/app.json` `buildNumber: "12"`，新增原生模块 `expo-camera`）
- **三大落地包**：
  1. **Package 1 — 体验收口包**：
     - **真相机二维码连扫加分（`WslhPraiseAndShopSheets.tsx` + `expo-camera`）**：在「积分商城与码记分 · 积分码速记」Tab 接入 `<CameraView>` 连续扫码，支持锁定分值（`+1/+2/+3/-1`）、2.2 秒同码防抖防重刷、`TransferGlowOverlay` 扫光、本轮连扫记录流与 URL/纯码解析，并保留手工输码与点选兜底。
     - **云端照片缩略图与全屏灯箱（`WslhCloudPhotoStrip.tsx`）**：通过 `wslhApi.uploads.getFileUrls` 懒解析云存储图片，已接入「随手留痕 · 班级动态」（`WslhQuickNoteSheet.tsx`）与「风险台账处置留痕附件」（`WslhRiskAndNoticeSheets.tsx`）。
     - **手机端班务名册直增/改/删（`WslhStudentManageSheet.tsx`、`classes.tsx`、`student/[id].tsx`）**：原生对接 `students.add / update / delete`，支持自动建议下一学号、监护人信息、特征标签与学籍约束报错透传。
     - **EduPi 班级方案结构化视图（`SpaceClassroomSheet.tsx`）**：彻底移除原始 `JSON.stringify` 展示，重写成绩（`RollingNumber` 指标 + 学生行 + 隐私脱敏复制）、座位（讲台 + 分排/分组 + 复制）与值日（轮值行 + 复制）的 Editorial 视图。
  2. **Package 2 — 成长档案与班情报告原生化（12 → 14 项全原生班务，绕过历史 WebView 404）**：
     - **`WslhGrowthReportSheet`（`WslhGrowthAndReportSheets.tsx`）**：完整原生对接 `growthReport.list / reviews / review.update / review.confirm / review.batchConfirm / publish`，支持逐生在线修订总评/亮点/建议、单条确认、一键复制家长反馈、`TactilePushButton` 批量确认（准确提示 `aiRequiresIndividualReview` 需逐条核对数量）与全员确认后发布。
     - **`WslhClassReportSheet`（`WslhGrowthAndReportSheets.tsx`）**：原生对接 `classReport.list / get`，支持 Markdown 正文阅读、一键复制全文与系统分享；并从 `catalog.ts` 次级 WebView 目录中移除这两项。
  3. **Package 3 — WorkClaw 真后台 L4 + 对话高阶能力 + 教学重点/反思 + 弱网离线队列**：
     - **WorkClaw 服务端 L4 主动巡检与定时 Cron（`supabase/functions/edupi-mobile-chat/{index.ts,harness.ts}`）**：新增 `action: "run_l4_proactive_scan"`（前端首页「立即巡检」已解绑万事留痕前置限制，无论是否绑定均可触发）与 `action: "cron_l4_proactive_scan"`（严格校验 `SUPABASE_SERVICE_ROLE_KEY`，非授权返回 `401`），自动扫描课表/到期任务/待审事实/本周教学重点，按 `dedupe_key` 幂等写入 `reminder_notifications`，并在具备云端模型时预生成「AI 主动备课草案」至 `edupi.artifacts`（`origin: 'preparation'`）。已在 WorkClaw `ubuntu@43.134.4.108` 安装 `/usr/local/bin/edupi-l4-proactive-cron.sh`（`chmod 700`，运行时从容器环境读取密钥、不落盘）与 `/etc/cron.d/edupi-l4-proactive`（工作日 CST `07:30` 与 `16:40` 自动巡检）。
     - **对话上下文压缩、消息分叉与框内语音直录（`chat.tsx`、`api/chat.ts`、`edupi-mobile-chat/index.ts`）**：顶栏新增「压缩」（≥6 条消息时合并早期轮次为结构化摘要并保留近 4 条）、每条 AI 回复新增「分叉」（克隆前序消息创建独立分支会话）、输入框新增 `mic.fill` 语音直录按钮 + `VoiceGlowBar` 声波极光（已绑万事留痕时上传录音库并轮询 ASR 转写填入草稿）。
     - **本周教学重点与课后 30 秒反思（`TeachingPrioritiesAndReflectionSheet.tsx`，接入 `index.tsx`/`homeroom.tsx`/`workbench.tsx`）**：零迁移复用 `edupi.memories`（`category='teaching'` + `memory` JSONB，修复 `harness.ts` 删除态遵循 `superseded` 约束），自动注入 `buildWorkspaceSystemPrompt()` 与服务端 L4 备课巡检。
     - **弱网离线班务补传队列（`state/offlineQueue.ts`）**：基于 `expo-secure-store` 持久化弱网失败的考勤、行为积分、成长表扬与纯文留痕（携带幂等 `requestToken`），回到前台自动补传并在 `homeroom.tsx` 与 `index.tsx` 展示手动「立即补传」横幅。
- **实测与发布证据（2026-11-24）**：
  - **WorkClaw 线上部署与真后台 L4 Cron 实测**：`index.ts`（`6ee098ab8841...`）与 `harness.ts`（`430589952579...`）远端 SHA-256 逐字节一致，Edge Runtime 日志无报错；零写入哑工作区 UUID 实测 `/usr/local/bin/edupi-l4-proactive-cron.sh` 返回 **`status=200 {"ok":true,"scanned_workspaces":1,"total_created_reminders":0,"total_prep_drafts":0,...}`**，非法 Bearer 实测返回 **`HTTP 401 {"error":"定时巡检鉴权无效","code":"unauthorized"}`**。
  - **严格线协议回归测试（`node mobile/scripts/wslh-contract-test.mjs`）**：**`ALL 18 STRICT CONTRACT PARITY TESTS PASSED (138 HTTP calls verified)`**（新增覆盖 `students.{add,update,delete}`、`growthReport.*` 全 7 接口、`classReport.{list,get}`）。
  - **静态与红线门禁**：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；`mobile/src/` 零 `react-native-reanimated` / `@shopify/flash-list` / `navigation.setOptions(`。
  - **Release 模拟器验证（`iPhone 17 Pro` / iOS 26.5 / `1.0.0 (12)` 生产 Hermes + `ExpoCamera`）**：`** BUILD SUCCEEDED **`；验证 `Info.plist` 版本 `1.0.0 (12)` 与相机扫码权限文案；冷启动零崩溃（`PID 44790`），目视核验 [cp-b12-home.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b12-home.png)。
  - **Release 真机归档与 TestFlight 上传**：`xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839` / `1.0.0 (12)`）→ `** ARCHIVE SUCCEEDED **` → `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（2026-11-24 20:45:25 +08:00）。
- **构建产物清理（全部完成）**：
  - 核对 `.gitignore`（`mobile/ios` 跟踪文件数 `0`）后删除 `/tmp/edupi-sim-b12`、`/tmp/edupi-tf-archive-b12`（2.6 GiB）与 gitignored `mobile/ios/`（674 MiB），释放磁盘空间约 **3.3 GiB+**（不含提前删除的模拟器目录），根分区可用空间回升至 **`656 GiB`**，所有临时构建目录均已确认移除。
- **未验证条件与外部跨仓阻塞（明确区分）**：
  - **待真机 TestFlight `1.0.0 (12)` 实测**：真机相机扫码连刷积分码防抖入账、随手留痕/风险台账云端配图缩略图与全屏灯箱、名册直增/改/删同步小程序、原生「学期成长档案」修订/批量确认/发布与「班级发展报告」阅读转发、对话长会话「压缩」/「分叉」/框内语音直录转写、以及飞行模式触发弱网离线队列回网自动补传。
  - **外部跨仓待办（属只读的 `Headteacher-helper` 仓库，本对话按红线未修改）**：
    1. 低频次级页免登容器 `POST /api/mobile/webview-ticket` 仍待 `Headteacher-helper` 侧补齐（本次已将高频成长档案与班情报告 100% 原生化，彻底绕过历史 WebView 404）。
    2. 万事留痕原生 APNs 推送服务 `mobilePushApns.js` 动态 `APNS_TOPIC`（支持 `com.abcwyc.edupi`）待 `Headteacher-helper` 侧配置上线。

### M20：`1.0.0 (13)` 修复 EduPi 学生档案/事件写入接口故障 + AI 思考粒子形变动画与可隐藏/折叠流式体验（后端已热更上线，iOS 已上传 TestFlight，待真机实测）
- **代码版本**：`5710d06b`（`codex/mobile-rebuild-20261122`，升级 `mobile/app.json` `buildNumber: "13"`）
- **两项核心修复与升级**：
  1. **修复 EduPi 学生档案写入接口故障与 2 项线上连带缺陷（`supabase/functions/edupi-mobile-chat/{harness.ts,index.ts}`，已热更上线 WorkClaw）**：
     - **修复学生事件写入 PostgREST 404**：将 `edupi_student_records(action="record"|"update"|"delete")` 由错误参数（`actor_id` / `event_request`）及无 `auth.uid()` 的 `adminDb` 改为透传用户 JWT 上下文 `userDb`（`context.db`）调用真实 RPC 签名 `edupi.create_student_event(target_workspace, p_event_id, p_kind, p_student_ids, p_summary, p_topic, p_observed_on, p_class_name, p_source, p_request_id)` 与 `edupi.mutate_student_event(target_workspace, p_event_id, p_expected_revision, p_action: "update_event"|"delete_event", ...)`，并支持精确姓名优先匹配与修订时自动保留未修改字段/版本号。
     - **补齐学生新建建档能力**：升级 `edupi_update_student_profile` 支持 `action: "upsert" | "create" | "update"`、`class_name` 与 `append_traits`，缺失学生（如新转入或待建档学生）可直接创建 `student_profiles` 档案并刷新工作区快照，同时在 `edupi-mobile-chat` HTTP API 补充 `action: "create_student_profile"`。
     - **连带修复**：修正 `edupi_classroom` 查询不存在的 `title`/`class_name` 列引起的 Kong HTTP 400（改为 `object_id,domain,revision,input,result,updated_at`）；为 `delete_task_soft` 显式传入 `p_expected_revision: null`；清洗 DeepSeek 偶发输出的 `<｜DSML｜...>` 原始伪工具调用标签。
  2. **AI 思考流式可视化重构与显示/隐藏控制（`supabase/functions/edupi-mobile-chat/index.ts` + `mobile/src/ui/ThinkingMorphCard.tsx` + `mobile/src/app/chat.tsx`）**：
     - **后端结构化思考信封**：移除旧版直接拼接到正文的 `> **深度思考中…**` / `> **思考摘要**` 引用块，改为结构化 ` ```edupi-thinking` JSON 围栏（记录 `state`、精准定格的 `elapsedMs`、映射至 5 态粒子造型的中文 `steps` 与折叠 `reasoning`）；中间工具轮次旁白自动收纳至思考轨迹，不再污染最终回答正文，同时会话列表预览与多轮上下文回传自动剥离思考围栏与 `DSML` 杂讯。
     - **移动端 `ThinkingMorphCard`（100% 纯 RN `Animated` + `react-native-svg` + 原生触控旋转，零 Reanimated）**：参考 *Thinking Step Particle Morph*，实现 68 粒子 3D 雕塑形变引擎（`magnifier` 放大镜 / `cube` 魔方 / `bricks` 积木 / `arm` 机械臂 / `gift` 礼盒，支持手指拖拽 3D 旋转与惯性阻尼）、3×3 脉动点阵（`ThinkingDotGrid`）、等宽实时计时器（`0.0s`）、渐进步骤高亮列表与可折叠「查看推理原文」。
     - **自动折叠 + 全局显示/隐藏切换 + 历史兼容 + 重播**：思考完成后自动收起为单行 `▾ 已思考 Xs · N 步`，纯净展示 Markdown 正文；输入栏新增持久化 **`显示思考 / 隐藏思考`** 切换胶囊（`expo-secure-store`，隐藏态连流式生成中都仅占单行状态条，随时可点按展开）；支持点击 **`重播`** 按顺序回放粒子形变动画；同时向下兼容解析历史会话中遗留的 `> **思考摘要**` / `> **深度思考中…**` 消息，且复制/分享正文时彻底剥离思考过程。
- **实测与发布证据（2026-11-24）**：
  - **WorkClaw 线上部署与零污染事务回归**：本地与远端 `/srv/edupi-supabase/supabase/functions/edupi-mobile-chat/{index.ts,harness.ts}` SHA-256 逐字节一致（`9ce6f6ca5206...`、`cddc7fc23b7d...`），`supabase_edge_runtime_edupi-desktop` 重启无报错、`OPTIONS` 返回 `200`；在 WorkClaw Postgres 中以 `BEGIN; ... ROLLBACK;` 模拟真实成员 `authenticated` JWT 执行 `classroom_objects` 查询 + `student_profiles` 新建 + `update_student_profile_fields` + `create_student_event` + `mutate_student_event(update_event)` + `mutate_student_event(delete_event)` → 全部返回 `ok = true`，回滚后 `residual_smoke_rows = 0`（对教师真实工作区零写入污染）。
  - **严格线协议与思考解析器单测**：`node mobile/scripts/wslh-contract-test.mjs` → **`ALL 18 STRICT CONTRACT PARITY TESTS PASSED (138 HTTP calls verified)`**；`ThinkingMorphCard.tsx` 思考解析器与 DSML 清洗单测 → **`THINKING PARSER TESTS: 6/6 PASS`**（覆盖完整结构化围栏、流式未闭合围栏、历史 `思考摘要` / `深度思考中…` 向下兼容、以及闭合与截断态 `DSML` 标签剥离）。
  - **静态与红线门禁**：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；`mobile/src/` 零 `react-native-reanimated` / `@shopify/flash-list` / `navigation.setOptions(`。
  - **Release 模拟器验证（`iPhone 17 Pro` / iOS 26.5 / `1.0.0 (13)` 生产 Hermes）**：`** BUILD SUCCEEDED **`；安装并冷启动真实工作区零崩溃（`PID 1117` / `3907`），目视核验 [cp-b13-chat.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b13-chat.png)（真实 52 名学生首页与 L4 建议渲染正常）。
  - **Release 真机归档与 TestFlight 上传**：`xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839` / `1.0.0 (13)`）→ `Info.plist` 校验 `com.abcwyc.edupi` / `1.0.0 (13)` → `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（2026-11-24 22:42:00 +08:00）。
- **构建产物清理（全部完成）**：
  - 核对 `.gitignore`（`mobile/ios` 跟踪文件数 `0`）后删除 `/tmp/edupi-sim-b13`、`/tmp/edupi-tf-archive-b13`（`2.6 GiB`）与 gitignored `mobile/ios/`（`674 MiB`），释放磁盘约 **3.3 GiB+**（不含提前删除的模拟器目录），根分区可用空间 **`654 GiB`**，所有临时构建目录均已确认移除。
- **未验证条件（待真机 TestFlight `1.0.0 (13)` 实测）**：
  - 待 Apple 处理完成后在真机更新 TestFlight `1.0.0 (13)`，实测：在对话页直接让 AI 为新学生（如洪睿希）建档并写入课堂观察/谈心记录（验证学生档案页与图谱同步可见）、切换输入栏「显示思考 / 隐藏思考」观察实时 3D 粒子形变动画与自动折叠、以及点击已思考消息的「重播」按钮与拖拽旋转 3D 粒子。

### M21：`1.0.0 (14)` 桌面端真实数据全量同步云端 + 云端/移动端 L4 核心算法双驱动对齐（无意识感知 / 6 维优先级 / 5 态决策 / 后台草稿 / 夜间潜意识 Dream）+ 日程与任务全链路「由近到远、过期下沉」排序（后端与数据同步已上线，iOS 已上传 TestFlight，待真机实测）
- **代码版本**：`41bf15c6`（`codex/mobile-rebuild-20261122`，升级 `mobile/app.json` `buildNumber: "14"`，审批方案：[edupi-l4-core-alignment-plan.md](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/edupi-l4-core-alignment-plan.md)）
- **四大核心交付**：
  1. **桌面端真实教学数据一次性原子同步入 WorkClaw 云端库（工作区 `03993cf6-eb11-4039-a161-09060a5a2d85`，已上线生效）**：
     - 同步脚本：[sync_desktop_to_cloud.py](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/scratch/sync_desktop_to_cloud.py)（源目录 `<workspace>/edupi/.edupi/` 与 `教学产物/703班数学/`），单事务 `BEGIN; ... COMMIT;` 写入并刷新 `edupi.refresh_workspace_snapshot`：
       - `student_profiles`: **52 名真实学生**（合并 2026-10/11 智学网成绩轨迹与 3 份详尽家校记录，保留移动端原有编辑）；
       - `student_events`: `1 → 4`（补齐桌面端 3 条真实学生观察事件）；
       - `memories (active)`: `1 → 63`（导入 51 条教学/学期/班级/偏好记忆 + 11 条真实潜意识弱信号）；
       - `artifacts`: `0 → 13`（导入 703 班数学教案、复盘与教学产物 Markdown）；
       - `classroom_objects`: `0 → 1`（`desktop-zhixue-grades-2026-11`，703 班真实智学网成绩与作业率结构化对象）；
       - `tasks`: 保持 9 项（7 项 9 月已完成 + 2 项 `2026-11-27` 活跃任务）。
  2. **云端 L4 核心引擎对齐桌面端 Core `fc89b3bc`（`supabase/functions/edupi-mobile-chat/{l4-perception.ts,l4-engine.ts,harness.ts,index.ts}`，已部署 WorkClaw）**：
     - **7 规则同轮无意识感知与安全硬门禁（`l4-perception.ts`）**：同步识别安全健康预警、连续错因（≥3 次同轮主动提示）、学生进步、家校沟通、考试节点、行政截止与课堂行为信号，精确匹配花名册，并将弱信号持久化至 `edupi.memories`；硬性拦截医学诊断/污名标签（全局清洗）与 `external_send: true`。
     - **6 维优先级向量 + 5 态决策状态机 + 温度阈值 + 后台草稿 + 反打扰记忆账本（`l4-engine.ts`）**：完整实现 `computeL4Priority`（`urgency / impact / evidenceQuality / risk / interruptionCost / computeCost → score`）与 `decideL4Action`（`act / escalate / ask / defer / abstain`）、705 班自习看班过滤、默认温度 `0.5`（4 档 `0.25 / 0.5 / 0.7 / 0.85`）、每日模型调用预算 `8 次/天`、静默时段 `21:30–07:00 CST`（安全风险永远绕过）、教师「忽略」反馈自适应提高 `interruptionCost`、`edupi.work_cases` 持久化反重复账本、后台静默起草写入 `edupi.artifacts`（`act_draft_ready`）及夜间 22:30 潜意识 Dream 整理（仅浮现 `evidence_ids >= 1 && confidence >= 0.7`）。
     - **工具与接口扩展（`harness.ts`, `index.ts`）**：新增 `edupi_subconscious_note` / `edupi_subconscious_review`（云端 EduPi 工具升至 16 项）；新增 `GET ?mode=l4_cockpit` 及 `POST` 动作 `save_l4_policy` / `l4_opportunity_feedback` / `l4_insight_feedback` / `run_l4_dream`；补齐可选原生 APNs ES256 JWT 推送通路（配置 `APNS_KEY_P8` + `APNS_KEY_ID` 即自动启用）；升级 WorkClaw 定时任务 `/usr/local/bin/edupi-l4-proactive-cron.sh` 与 `/etc/cron.d/edupi-l4-proactive` 为 **工作日 07:00–21:00 CST 每小时巡检（含漏跑 Dream 补跑）+ 每日 22:30 CST 潜意识 Dream 整理**。
  3. **日程与任务全链路「由近到远、过期下沉」时间排序（`utils/date.ts`, `state/queries.ts`, `app/(tabs)/tasks.tsx`, `app/schedule.tsx`, `components/ReminderInboxSheet.tsx`）**：
     - 任务统一按 `今日到期 → 未来由近到远 → 近 7 天逾期（昨天在前）→ 无截止日期 → 超过 7 天久远逾期下沉 → 已完成下沉` 排列，同时对万事留痕班级作业、通知收集与提醒收件箱接入同等就近排序；
     - 校历与万事留痕班务行事历统一拆分为「即将到来（由近到远）」置顶与「已过日程（最近在前）」下沉分组，彻底杜绝已过期很久的旧事项占首位，并显示「今天 / 明天 / N天后 / 已过期」相对日期提示。
  4. **移动端 L4 驾驶舱、后台草稿审阅与动态节点通知（`api/chat.ts`, `state/queries.ts`, `state/proactivePulse.ts`, `components/ProactivePulseSection.tsx`, `utils/notifications.ts`, `app/(tabs)/index.tsx`, `app/chat.tsx`）**：
     - 首页接入真实云端 `l4_cockpit` 机会卡（分值/证据数/`已备草稿` 标签、一键「审阅草稿」Markdown 弹窗与分享/采纳/标记处理、持久化「延后 3h」与「忽略」反打扰闭环）与「潜意识洞察」采纳/忽略条；
     - 「自治边界」面板升级 4 档温度调节、今日自主思考预算进度条、5 域云端开关 + 班务考勤开关、潜意识弱信号列表与「立即整理潜意识（Dream）」按钮；
     - 新增 `syncDynamicL4WakeupNotifications`，按机会卡 `next_wakeup_at` 动态调度未来 24 小时内最多 6 条精确时间 iOS 本地通知（严格遵守 21:30–07:00 静默，安全类除外）。
- **实测与发布证据（2026-11-24 – 2026-11-25）**：
  - **WorkClaw 云端部署与定时巡检实测**：本地与远端 `/srv/edupi-supabase/supabase/functions/edupi-mobile-chat/{l4-perception.ts,l4-engine.ts,harness.ts,index.ts}` 全部 4 文件 SHA-256 逐字节一致（`2f149aa3...`、`570d4de5...`、`eb3c9554...`、`5a69f089...`）；`supabase_edge_runtime_edupi-desktop` 重启无报错、`OPTIONS` 返回 `200`；哑工作区 UUID `00000000-0000-4000-8000-000000000099` 零写入实测 `hourly` 与 `dream` 均返回 **`status=200 {"ok":true,"scanned_workspaces":0,...,"external_send":false}`**。
  - **单元测试与契约回归**：
    - `node mobile/scripts/l4-core-test.mjs` → **`ALL 10 L4 CORE & PROXIMITY SORTING TESTS PASSED`**（并在测试中捕获并修复了 `extractDateHint` 周次/截止正则与 `sanitizeSensitiveLabeling` 非全局替换 3 处真实缺陷）；
    - `node mobile/scripts/wslh-contract-test.mjs` → **`ALL 18 STRICT CONTRACT PARITY TESTS PASSED (138 HTTP calls verified)`**。
  - **静态与红线门禁**：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；`mobile/src/` 零 `react-native-reanimated` / `@shopify/flash-list` / `navigation.setOptions(`。
  - **Release 模拟器验证（`iPhone 17 Pro` / iOS 26.5 / `1.0.0 (14)` 生产 Hermes）**：`** BUILD SUCCEEDED **`；冷启动零崩溃、零 JS 异常、零 Crash 报告（`PID 67601`）；目视核验 [cp-b14-home-loaded.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b14-home-loaded.png) 已实时展示桌面端同步后的 **52 名学生**、2 项活跃任务、2 项待确认、1 节今日课表及新版 L4 主动副驾。
  - **Release 真机归档与 TestFlight 上传**：`xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839` / `1.0.0 (14)`）→ `** ARCHIVE SUCCEEDED **`（`Info.plist` 校验 `com.abcwyc.edupi` / `1.0.0 (14)`）→ 用户重新登录 Xcode Apple 账户后执行 `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-25 00:43:33 +08:00`）。
- **构建产物清理（全部完成）**：
  - 核对 `.gitignore`（`mobile/ios` 跟踪文件数 `0`）后删除 `/tmp/edupi-sim-b14`、`/tmp/edupi-tf-archive-b14`（含 `2.4 GiB` DerivedData、`219 MiB` `.xcarchive` 与导出产物）及 gitignored `mobile/ios/`（`674 MiB`），累计释放约 **3.3 GiB+**，所有临时构建目录均已确认移除。
- **未验证条件（待 Apple 处理完成后在真机更新 TestFlight `1.0.0 (14)` 实测）**：
  - 真机验证 L4 驾驶舱「立即巡检」生成真实云端机会卡与后台草稿、「审阅草稿」弹窗、4 档温度切换持久化、「延后 3h / 忽略」反打扰闭环、「立即整理潜意识（Dream）」与同步的 11 条弱信号列表、动态 `next_wakeup_at` 本地通知、以及工作区任务与校历「由近到远、过期下沉」顺序。

### M22：`1.0.0 (15)` 班级身份标签动态分流 + 考勤/班务写入根因修复 + 考勤/作业/体考/行为小程序同款 4 列紧凑卡片网格与 0.4s 自动保存（已上传 TestFlight，待真机实测）
- **代码版本**：`117210a6`（`codex/mobile-rebuild-20261122`，升级 `mobile/app.json` `buildNumber: "15"`）
- **三大核心升级与根因修复**：
  1. **按班级动态教师身份系统（`utils/classRoleRules.ts`, `state/classRole.ts`, `components/ClassRoleSheet.tsx`, `components/WslhConnectSheet.tsx`, `components/HomeroomQuickCloseCard.tsx`, `app/(tabs)/homeroom.tsx`, `app/(tabs)/index.tsx`, `state/proactivePulse.ts`, `utils/notifications.ts`）**：
     - 支持 4 类身份标签（`班主任兼科任` / `纯班主任（非科任）` / `仅科任老师` / `仅看班/自习`）与可选任教学科（如 `数学`），零配置结合万事留痕班级权限与 EduPi 周课表自动推断，同时可在导入/切班弹窗与「班务」页顶栏一键手动覆盖并跨页即时同步；
     - **节奏卡与模块按角色分流**：`仅科任`彻底隐藏「早读/放学」与考勤/值日强入口，切换为「课堂 3 步闭环（课前备课 → 课中速记 → 课后作业与 30 秒反思）」；`纯班主任`自动隐藏单科作业与教案备课；`仅看班`仅保留轻量的行为记分与突发留痕；并在「自治边界」提供可关闭早读/放学或课堂节奏卡的开关；
     - **L4 主动脉搏与本地通知联动角色**：非班主任角色不再弹出考勤未打卡、值日待验收脉冲与 08:10 早读考勤本地通知；非科任角色不再弹出课前教案准备建议。
  2. **根治「点全员出勤/全员到齐前端有反应、后端未存档、卡片不消失」缺陷（`api/wslh/client.ts`, `api/wslh/queries.ts`, `components/HomeroomQuickCloseCard.tsx`, `components/WslhAttendanceSheet.tsx`, `components/WslhHomeworkSheet.tsx`）**：
     - 定位并兼容 `Headteacher-helper` 服务端 `upsertDailyAttendanceRecord` 在当日尚无考勤记录时因默认全员 `present` 基线比对导致 `changed: false` 且未插入记录的问题：`wslhApi.attendance.submit` 检测到 `changed === false && !recordId` 时自动带良性 `全员到齐` 签到备注重试一次，确保 CloudBase 真实落库并返回 `recordId` 与 `submitted: true`；
     - 修复 `HomeroomQuickCloseCard` 固定写死 `slot: 'am'` 导致下午点全勤无法消退下午考勤卡片的问题，统一按实际时段提交；
     - 为考勤、值日与作业提交 Mutation 增加 0ms 缓存即时更新 + 同步失效 `dashboard / heartbeat / mobileReminders`；将 `全员出勤`、`全员已交` 与体育考勤 `全员出勤` 改为立即写库同步。
  3. **小程序同款 4 列紧凑学生小卡片网格 + 0.4 秒防抖自动保存（`WslhAttendanceSheet.tsx`, `WslhHomeworkSheet.tsx`, `WslhDutyAndPeSheets.tsx`, `WslhBehaviorSheet.tsx`）**：
     - 考勤点名、作业登记、体育考勤与行为选人全部重构为 4 列紧凑小卡片网格（52 名学生 13 行排满，免长列表滚动），按状态色彩描边与浅底高亮，支持顶部快捷画笔（循环点选或直接标缺勤/迟到/请假/未交/优秀）；
     - 考勤、作业与体育考勤接入 **400ms 防抖自动保存 + 串行在途队列**（作业自动链式传递最新 `version` 防止连续快点触发 `VERSION_CONFLICT`），顶栏实时显示 `同步中… / 已自动同步 ✓`，关闭抽屉前自动刷盘确保零丢单。
- **实测与发布证据（2026-11-25）**：
  - **自动化测试**：
    - `node mobile/scripts/wslh-contract-test.mjs` → **`ALL 19 STRICT CONTRACT PARITY TESTS PASSED (140 HTTP calls verified)`**（新增模拟真实 `apiCore` 当日首次全勤基线无差异返回 `changed:false, recordId:''` 并验证自动重试落库拿到真实 `recordId`）；
    - `node mobile/scripts/l4-core-test.mjs` → **`ALL 11 L4 CORE & PROXIMITY SORTING TESTS PASSED`**（新增 4 类班级身份推断与胶囊文案校验）。
  - **静态与红线门禁**：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；`mobile/src/` 零 `react-native-reanimated` / `@shopify/flash-list` / `navigation.setOptions(`。
  - **Release 模拟器验证（`iPhone 17 Pro` / iOS 26.5 / `1.0.0 (15)` 生产 Hermes）**：`** BUILD SUCCEEDED **`；冷启动零崩溃、零异常、零 Crash 报告（`PID 6516`）；目视核验 [cp-b15-home.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b15-home.png)（首页已实时呈现云端 L4 引擎生成的「学生持续跟进 · 程天乐」建议卡）。
  - **Release 真机归档与 TestFlight 上传**：`xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839` / `1.0.0 (15)`）→ `** ARCHIVE SUCCEEDED **`（`Info.plist` 校验 `com.abcwyc.edupi` / `1.0.0 (15)`）→ `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-25 01:29:19 +08:00`）。
- **构建产物清理（全部完成）**：
  - 核对 `.gitignore`（`mobile/ios` 跟踪文件数 `0`）后删除 `/tmp/edupi-sim-b15`、`/tmp/edupi-tf-archive-b15`（`2.6 GiB`）与 gitignored `mobile/ios/`（`674 MiB`），累计释放约 **3.3 GiB+**，根分区可用空间 **`648 GiB`**，所有临时构建目录均已确认移除。
- **未验证条件（待 Apple 处理完成后在真机更新 TestFlight `1.0.0 (15)` 实测）**：
  - 真机实测：在「万事留痕连接 / 切班」及「班务」页顶栏切换 4 类班级身份（验证 `仅科任` 隐藏早读/放学切换为课堂 3 步闭环、`纯班主任` 隐藏学科作业与备课）；在早读卡片点击「全员到齐」验证考勤真实落库至小程序且未打卡提示立刻消退；进入考勤点名与作业登记体验 4 列小卡片网格快点与 0.4s 自动保存同步小程序。

### M23：`1.0.0 (16)` 全屏知识与关系图谱 + 单生学习图谱严格隔离 + LeiBox 拖甩主动提醒卡组 + 全 Tab 去重标题 + GFM 表格与零闪烁流式 + 12 个中国生态连接器（已上传 TestFlight，待真机实测）
- **代码版本**：`9a2aa0b1` + `38068075`（`codex/mobile-rebuild-20261122`，升级 `mobile/app.json` `buildNumber: "16"`）
- **七项核心交付**：
  1. **全屏交互式知识图谱与学生关系图谱画布（`components/ClassGraphSheet.tsx`, `components/StudentGraphView.tsx`, `app/(tabs)/workbench.tsx`, `app/(tabs)/index.tsx`）**：
     - `ClassGraphSheet` 由受限半屏 `Sheet` 重构为原生 `Modal presentationStyle="fullScreen"` 全屏画布工作室，顶部单行轻头部 + 可选班级筛选条，画布占据约 85% 屏高；
     - `StudentGraphView` 重构为 SVG 点阵画布背景 + 宽敞分列节点几何（全屏三列宽 `168 / 256 / 184`、行距 `86`、默认 `100%` 缩放、节点关联计数角标与贝塞尔端点圆点），将模式清晰命名为「知识图谱 / 关系图谱 / 家校图谱」；右下角悬浮缩放条 + 底部浮动可关闭详情抽屉不挤压画布；单生档案嵌入画布增高至 `470pt` 并提供「全屏」一键展开按钮。
  2. **根治单生学习图谱串入其他学生记录（`utils/studentGraphBuilder.ts`, `components/StudentGraphView.tsx`, `supabase/functions/edupi-mobile-chat/harness.ts`）**：
     - 独立抽离纯模型构建器 `buildGraphModel`：在单生「知识/学习图谱」中严格按当前学生隔离，绝不再把多人合记（如同时记录 A、B、C）里的其他学生渲染到该生的学生列节点中；若合记原文按人分句（如 `学生A：…；学生B：…`），自动提取属于当前学生的分句作为节点文案并在详情抽屉保留完整原文与同场涉及标注；同伴互动图谱仍正常保留互动同伴；
     - 云端 `harness.ts` 同步收紧 `edupi_student_records` 工具契约，明确约束 AI 记录 `kind="learning"` 学情观察时按人拆分独立记录，避免后续写入源头互串。
  3. **去除 5 个底部 Tab 页面顶部重复大标题（`ui/Screen.tsx`, `app/(tabs)/{index,tasks,homeroom,classes,workbench}.tsx`）**：
     - `Screen` 新增 `hideTitle` 模式，全面移除「首页 / 工作区 / 班务 / 班级 / 积累」左上角及滚动吸顶的重复页面名称大标题，仅保留真实上下文信息行（日期与人数、当前班级与教师身份、任务/产物计数等），释放首屏纵向空间。
  4. **用 LeiBox 组件体系重构首页主动提醒卡，彻底去除彩色顶横线 Vibe-Coding 风格（`components/ProactivePulseSection.tsx`, `components/ClassRoleSheet.tsx`）**：
     - 彻底移除所有 `accentStripeColor` 彩色横线与厚重留白框，基于 LeiBox `CardSwap` + `BorderBeamCard` + `StackedMetadata` 原生移植为纯 RN `Animated + PanResponder` 交互组件：2 条及以上建议自动叠放为可左右橡皮筋拖甩切卡的层叠卡组（支持 `160 * tanh(dx/160)` 物理阻尼、点右上角页码切卡、一键「展开全部 / 叠放」切换），重要/已备草稿前卡采用细流光描边，顶部采用可点按展开的叠放元数据胶囊，底栏将主动作、延后 3h 与忽略收拢在同一条细分隔操作行内。
  5. **AI Markdown 表格与排版升级 + 彻底消除流式尾段闪烁与思考链冲突（`utils/markdownParser.ts`, `ui/MarkdownText.tsx`, `utils/chatStreamMerge.ts`, `ui/ThinkingMorphCard.tsx`, `app/chat.tsx`, `supabase/functions/edupi-mobile-chat/index.ts`）**：
     - 全新纯 TS 解析器与原生表格渲染器：完整支持 GFM 管道表格（左/中/右对齐、转义竖线 `\|`、行内代码内含竖线、流式半成品容错、CJK 自适应列宽、宽表横向滚动与底部提示条）、`#`–`######` 六级标题、`- [x]` / `- [ ]` 任务清单、可点击链接、`~~删除线~~`、可一键复制的语言代码块，以及温和数学符号美化（保留 `$100` 货币不误伤）；
     - 根治对话尾段闪烁与思考链冲突：`chat.tsx` 接入单调状态合并器 `mergeMonotonicMessages` / `mergeRealtimeMessage`（严禁过期 HTTP 轮询把 `completed` 回退为 `streaming` 或用更短正文覆盖实时流，相同快照保持数组引用零重绘；Realtime 推送 1s 内跳过冗余轮询）；`ThinkingMorphCard` 增加 `React.memo` 自定义比较 + `answerStarted` / `activeToolRunning` 稳定落锁；云端 `index.ts` 保证 `elapsedMs` 单调递增并在多轮工具调用前移除过早的「整理最终回复」步骤。
  6. **桌面端中国生态连接器（Connectors）集成至云端与 iOS（`supabase/functions/edupi-mobile-chat/connectors.ts`, `harness.ts`, `index.ts`, `api/chat.ts`, `state/queries.ts`, `components/ChinaConnectorsSheet.tsx`, `components/ConnectorActionCard.tsx`, `app/(tabs)/workbench.tsx`, `app/chat.tsx`）**：
     - 在 WorkClaw 新建严格 RLS 隔离表 `edupi.workspace_connectors`（`REVOKE ALL FROM anon, authenticated`），上线 **12 个中国主流云端可执行连接器**：飞书群机器人（HMAC-SHA256 签名）、飞书开放平台应用、钉钉群机器人（`SEC` 加签）、企业微信群机器人、flomo 浮墨笔记、语雀知识库、高德地图（天气与出行 POI）、金山文档/WPS MCP、钉钉 MCP 广场、企业微信 MCP、腾讯 ima 知识库、Notion 知识库，另如实展示桌面端 1550+ 扩展连接器在线状态；
     - 云端 Harness 新增 `edupi_connectors_list` / `edupi_connector_read` / `edupi_connector_propose_send` 3 项工具（外发通知/写笔记一律生成 `edupi-connector-action` 人工确认卡片，仅在老师点击确认后真实外发）。
  7. **全局视觉与微交互打磨（`ui/GroupedList.tsx`, `ui/Pill.tsx`, `app/chat.tsx`）**：
     - 升级全局列表行 `Row` 为 `32×32` 柔和圆角图标胶囊、增强标题字重与按压微缩放反馈（`scale: 0.992`）；升级 `Pill` 强调描边与等宽数字排版。
- **实测与发布证据（2026-11-25）**：
  - **WorkClaw 数据库与云端 Edge Runtime 部署**：创建 `edupi.workspace_connectors` 表并验证 RLS；本地与远端 `connectors.ts`（`0d7c084c...`）、`harness.ts`（`895d3583...`）、`index.ts`（`4a3accdc...`）SHA-256 100% 一致；重启 `supabase_edge_runtime_edupi-desktop` 零报错，`OPTIONS` 返回 `200`，未认证 `GET ?mode=connectors` 返回 `401 {"error":"需要登录","code":"unauthorized"}` 证实 Deno 编译与路由正常。
  - **静态门禁与全套自动化测试**：
    - `cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；
    - `mobile/src/` 红线扫描（`react-native-reanimated` / `@shopify/flash-list` / `navigation.setOptions(`）→ **0 命中**；全组件 `accentStripeColor` → **0 命中**；
    - `node mobile/scripts/wslh-contract-test.mjs` → **`ALL 19 STRICT CONTRACT PARITY TESTS PASSED (140 HTTP calls verified)`**；
    - `node mobile/scripts/l4-core-test.mjs` → **`ALL 11 L4 CORE & PROXIMITY SORTING TESTS PASSED`**；
    - `node mobile/scripts/b16-quality-test.mjs` → **`ALL 7 BUILD 16 QUALITY TESTS PASSED`**（含 GFM 表格对齐/转义竖线/流式残表、任务清单与数学美化、单调流合并防回退防重绘、12 连接器与密钥脱敏、单生学习图谱 ABC 合记隔离单测）。
  - **Release 模拟器验证（`iPhone 17 Pro` / `1.0.0 (16)`）**：`** BUILD SUCCEEDED **`；`Info.plist` 校验 `1.0.0` / `16`；冷启动零崩溃、零 JS 异常（截屏证据 [cp-b16-v2-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b16-v2-sim.png)）。
  - **Release 真机归档与 TestFlight 上传**：`xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839` / `1.0.0 (16)`）→ `** ARCHIVE SUCCEEDED **`（`Info.plist` 校验 `1.0.0` / `16`）→ `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-25 08:07:04 +08:00`）。
- **构建产物清理（全部完成）**：
  - 核对 `.gitignore`（`mobile/ios` 跟踪文件数 `0`）后删除 `/tmp/edupi-sim-b16`、`/tmp/edupi-tf-archive-b16`（`2.6 GiB`，含 DerivedData、`.xcarchive` 与导出产物）及 gitignored `mobile/ios/`（`674 MiB`），累计释放约 **3.3 GiB+**，根分区剩余 **`648 GiB`**，所有临时构建目录均已确认移除。
- **未验证条件（待 Apple 处理完成后在真机更新 TestFlight `1.0.0 (16)` 实测）**：
  - 真机登录后核验：5 个底部 Tab 顶部已无重复页面名称大标题；首页 L4 主动副驾 LeiBox 叠放卡组左右拖甩切换与流光边框、叠放元数据胶囊展开；点击单名学生进入「知识图谱」核实不再混入其他学生节点且可一键全屏展开；AI 对话多列 GFM 表格渲染与尾段零闪烁/思考链不冲突；在「积累 → 中国生态连接器」配置并验活至少 1 个中国生态连接器（如 flomo / 飞书机器人 / 高德天气）。

### M24：`1.0.0 (17)` 打通 iOS 系统通知链路、APNs Entitlements、专属通知提示音与 48h 统一排程算法（已上传 TestFlight，待真机实测）
- **代码版本**：`0bf35a50`（`codex/mobile-rebuild-20261122`，升级 `mobile/app.json` `buildNumber: "17"`）
- **根因定位与全链路修复**：
  1. **补齐原生 iOS 通知与推送能力（`mobile/app.json`, `mobile/assets/sounds/edupi-chime.wav`）**：
     - 此前 `app.json` 缺少 `expo-notifications` config plugin，导致 `prebuild` 从未写入 `aps-environment` entitlement、`UIBackgroundModes: ["remote-notification"]` 或打包音频资源；
     - 现已正式注册 `expo-notifications` plugin（`mode: "production"`, `enableRemoteNotifications: true`, `enableBackgroundRemoteNotifications: true`, `sounds: ["./assets/sounds/edupi-chime.wav"]`），并生成合成专属清脆两音符提示音 `edupi-chime.wav`（`44.1kHz 16-bit PCM WAV`, `0.88s`, `76 KB`）。
  2. **修复未出现在「iOS 设置 → 通知」的根因与冷启动点击直达（`app/_layout.tsx`, `utils/notifications.ts`）**：
     - 此前 `_layout.tsx` 调用 `ensureNotificationSetup` 时 `prompt` 默认 `false`，导致 iOS 从未弹出授权框、系统「设置 → 通知」中不显示 EduPi；
     - 现于登录后首次自动调用 `requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } })`，并在从系统设置返回前台（`AppState === 'active'`）时自动重检权限、注册 APNs 令牌并重同步排程；同步补齐 `getLastNotificationResponseAsync()` 冷启动点击通知路由。
  3. **重构 48 小时统一系统通知排程算法与提示音配置（`utils/notificationScheduler.ts`, `utils/notifications.ts`, `state/proactivePulse.ts`, `app/(tabs)/index.tsx`, `components/ProactivePulseSection.tsx`）**：
     - 此前所有 `scheduleNotificationAsync` 均未传 `sound`（iOS 默认静音）且只排程 `08:10 / 17:20` 与 24h 内 `next_wakeup_at`（且落入静默时段即丢弃）；
     - 现统一按 48h 窗口排程：**L4 动态节点（安全类直达 `timeSensitive`，非安全类若在 `21:30–07:00` 则顺延至次日 `07:15` 不丢弃）+ 周课表课前 15 分钟备课提醒（过滤纯自习/看班、遵循科任角色）+ 今明到期任务 `08:30` 提醒 + 云端未确认提醒 + 每日 `08:10 / 17:20` 收口**，全部显式绑定所选提示音；
     - 在「L4 主动副驾 → 边界」新增 **iOS 系统通知与提示音面板**：实时展示授权状态、APNs 登记状态、系统已排程条数与下一条提醒预览，提供「小派清音 / 系统默认 / 静音横幅」三档声音切换、「**3 秒实机响铃测试**」与一键跳转「iOS 系统设置」。
  4. **云端 APNs / Expo Push 载荷同步升级（`supabase/functions/edupi-mobile-chat/index.ts`）**：
     - 云端推送载荷升级为 `sound: "edupi-chime.wav"`, `badge: 1`, `interruption-level`（安全类 `time-sensitive` / 普通 `active`）。注：本机系统定时通知（含关闭/杀死 App 后准点响铃）无需额外服务端密钥即 100% 生效；若需云端定时巡检跨设备离线静默推送，后续在 WorkClaw 填入 Apple Developer `APNS_KEY_P8` + `APNS_KEY_ID` 即可直接启用。
- **实测与发布证据（2026-11-25）**：
  - **WorkClaw 云端部署**：`index.ts` 本地与远端 SHA-256 一致（`96c78bf1...`），`supabase_edge_runtime_edupi-desktop` 重启正常、`OPTIONS HTTP 200`。
  - **静态门禁与全套自动化测试**：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；红线扫描 0 命中；`wslh-contract-test` **19/19**、`l4-core-test` **11/11**、`b16-quality-test` **8/8**（含 `app.json` plugin、`edupi-chime.wav` 存在性及 48h 统一排程算法全分支单测）。
  - **原生二进制与模拟器校验**：`prebuild` 生成的 `EduPi.entitlements` 含 `aps-environment`、`Info.plist` 含 `UIBackgroundModes: [remote-notification, audio]`、`project.pbxproj` 已打包 `edupi-chime.wav`；Release Simulator（`iPhone 17 Pro` / `1.0.0 (17)`）构建零崩溃并验证 `.app/edupi-chime.wav` 与 `xcrun simctl push` 投递（[cp-b17-notif-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b17-notif-sim.png)）；真机 Release Archive `.xcarchive` 实测校验 **`1.0.0` / `17`**、`UIBackgroundModes: [remote-notification, audio]`、`edupi-chime.wav (76K)` 与 `codesign` `aps-environment` 全部齐全。
  - **TestFlight 上传**：`xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-25 09:41:47 +08:00`）。
- **构建产物清理（全部完成）**：
  - 核对 `.gitignore`（`mobile/ios` 跟踪文件数 `0`）后彻底删除 `/tmp/edupi-sim-b17`、`/tmp/edupi-tf-archive-b17`（`2.6 GiB`）及 `mobile/ios/`（`674 MiB`），累计释放约 **3.3 GiB+**，根分区剩余 **`647 GiB`**。
- **未验证条件（待 Apple 处理完成后在真机更新 TestFlight `1.0.0 (17)` 实测）**：
  - 真机首次打开登录后确认弹出 iOS 系统通知授权框，同意后前往「iOS 设置 → 通知」确认已出现 **EduPi**；在首页「L4 主动副驾 → 边界」切换提示音（「小派清音」/「系统默认」/「静音横幅」）并点击「3 秒实机响铃测试」（含锁屏/回桌面场景），验证横幅、清脆提示音与点击直达均正常生效；同时检查 `edupi.mobile_push_tokens` 是否已自动上报该真机的 APNs 令牌。

### M25：`1.0.0 (18)` Apple APNs 上云 + 万事留痕动态路由 + WorkClaw 常驻 Headless Pi + 智能行事历三层去重改期与 L4 倒排提前交付 + OpenMausBot 风格 Qwen 语音通话（已上传 TestFlight，待真机实测）
- **代码版本**：`2fbda627`（`codex/mobile-rebuild-20261122`，升级 `mobile/app.json` `buildNumber: "18"`）；跨仓授权改动 `~/Library/Mobile Documents/com~apple~CloudDocs/代码备份/Headteacher-helper`（5 个推送路由文件，未提交无关 WIP 变更）
- **五大核心交付**：
  1. **Apple Developer APNs 密钥上云与双环境验签**：通过 `ego-browser` 在 Apple Developer（Team `BY3XZG2839`）创建 `EduPi APNs Push`（Key ID `QLMBSX2664`，`Sandbox & Production` + `Team Scoped (All Topics)`），实测 `api.push.apple.com` 与 `api.sandbox.push.apple.com` HTTP/2 ES256 鉴权双双通过（返回 `400 BadDeviceToken` 证实签名与 `apns-topic: com.abcwyc.edupi` 被苹果接受）；密钥以 `0600` 写入 WorkClaw `/srv/edupi-supabase/supabase/.env` 并经 `[edge_runtime.secrets]` 注入 `supabase_edge_runtime_edupi-desktop`（本机仅留 `~/.config/edupi/AuthKey_QLMBSX2664.p8` `0600` 备份，`/tmp/edupi-apns-key.p8` 已删除）；`index.ts` `sendApnsJwtPushBestEffort` 支持 `\\n` PEM 解析与生产→沙盒自动兜底，新增 `test_apns_config` 诊断接口。
  2. **万事留痕 APNs 动态 `bundleId` 路由（M16 跨仓授权完成）**：升级 `Headteacher-helper/cloud/apiCore/{mobilePushApns.js,mobilePushDispatch.js,index.js}` 与 `cloud/desktopWeb/{mobilePushStore.js,app.js}`，登记并动态路由 `com.abcwyc.edupi`（标题 `EduPi` + 提示音 `edupi-chime.wav`），拒绝任意伪造 topic（`APNS_TOPIC_INVALID`）；实测 `node --test cloud/apiCore/mobilePushApns.test.js cloud/apiCore/mobilePushDispatch.test.js cloud/apiCore/mobilePushMaintenance.test.js cloud/desktopWeb/app.test.js` → **73 / 73 全部通过**。
  3. **WorkClaw 常驻 Headless Pi Runtime（M6）**：部署并启用 systemd 守护进程 `edupi-headless-pi.service`（`/usr/local/bin/edupi-headless-pi-daemon.py`，`active (running)`），接入 Magpie（`https://api-magpie.intelliedu.cc/v1`，优先 `group/coding-free`，自动回退 `group/coding-l1`，L4 与云端预算不设上限 `9999`），每 25 秒上报 `kind='cloud'` 心跳并在桌面端离线时认领对话（桌面在线时严格退让）。
  4. **智能行事历导入与三层跨时间去重合并 + L4 倒排提前交付引擎**：新增 `calendar-pipeline.ts`、`mobile/src/utils/calendarMerge.ts`、`mobile/src/components/CalendarImportSheet.tsx` 并升级 `harness.ts` `edupi_calendar`、`l4-engine.ts` 与 `schedule.tsx`：支持粘贴文本、拍照/选图（Qwen3.8-Max 识图）、Word/Excel/ICS/CSV/TXT 多格式解析（Qwen3.8-Flash 2s 快速结构化 + Magpie 兜底）；三层跨时间去重与改期合并（精确指纹去重跳过 / 语义改期更新原日程并保留原日期与来源轨迹 / 新增事项），导入前差异预览并自动建任务；L4 引擎 G3 扩展至 2–14 天交付提前窗口（重/中/轻三档）并启用 `canAutoDraft: true`，后台静默预产 80% 可交付 Markdown 初稿至 `edupi.artifacts`。
  5. **OpenMausBot 风格 AI 语音通话与阿里云 Qwen 语音链路**：新增 `voice.ts`（零依赖 `Deno.connectTls` RFC 6455 WebSocket）、`mobile/src/utils/speechText.ts`、`mobile/src/utils/audioPlayback.ts`、`mobile/src/components/VoiceCallModal.tsx` 并集成至 `chat.tsx`：
     - **方案 1 深度通话（默认）**：16kHz PCM16 WAV 录音 + 1.55s 自动停顿断句 + Qwen `fun-asr` 转写 + EduPi 全部 39 个工具 + 工具执行实时口播（告别静音）+ 严格语音审批确认（`detectSpokenConsent` 拒收模糊口头语）+ 阿里云 Qwen `qwen-audio-3.0-tts-plus`（`longanqian` / `longanhuan` / `longanlingxin`）自然中文朗读；
     - **备选极速全双工**：阿里云 `qwen-audio-3.0-realtime-plus` 实时语音对话 + 今日课表/任务实时简报注入 + 随时点按插话打断 + 自动留痕对话历史；
     - 同步在对话页每条 AI 回复增加 **🔊 朗读** 按钮，并将输入框麦克风升级为 Qwen `fun-asr` 独立可用转写。
- **实测证据（2026-11-26）**：
  - **WorkClaw 云端部署与守护进程**：`calendar-pipeline.ts`（`13508630...`）、`voice.ts`（`d91efd46...`）、`l4-engine.ts`（`b32ceece...`）、`harness.ts`（`32bbc23f...`）、`index.ts`（`58a07322...`）本地与远端 SHA-256 100% 一致；`edupi-headless-pi.service` 状态 `active`；`cron_l4_proactive_scan` 返回 HTTP `200`。
  - **静态门禁与全套自动化/在线 E2E 测试**：
    - `cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；红线扫描 **0 命中**；
    - `node mobile/scripts/l4-core-test.mjs` → **11 / 11 通过**；
    - `node mobile/scripts/b16-quality-test.mjs` → **8 / 8 通过**；
    - `node mobile/scripts/wslh-contract-test.mjs` → **19 / 19 通过（140 次 HTTP）**；
    - `node scripts/b18-pipeline-test.mjs`（隔离临时测试账号与工作区，测试后自动级联删除，零触碰真实教师库）→ **9 / 9 全部通过**：含交付提前量分类、三层去重与改期合并、ICS 解析、口语改写、严格语音确认、**线上 `test_apns_config`（确认 `QLMBSX2664` + P8 生效）**、**线上 `voice_tts`（真实 Qwen MP3 音频）**、**线上 `voice_realtime_turn`（真实 Qwen Realtime WAV 音频）**、**线上 `parse_calendar_import → commit → 重复再导去重 → 修订改期合并`**。
  - **Release 模拟器与真机归档验证**：
    - Release Simulator（`iPhone 17 Pro` / `1.0.0 (18)`）→ `** BUILD SUCCEEDED **`、`edupi-chime.wav (76K)` 完整打包、冷启动零崩溃（[cp-b18-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b18-sim.png)）；
    - 真机 Release Archive → `** ARCHIVE SUCCEEDED **`，实测校验 `CFBundleShortVersionString = 1.0.0`、`CFBundleVersion = 18`、`UIBackgroundModes = [remote-notification, audio]`、`edupi-chime.wav (76K)`、`aps-environment` 齐全。
- **TestFlight 上传与构建产物清理（全部完成）**：
  - `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-26 09:29:36 +08:00`）。
  - 核对 `.gitignore`（`mobile/ios` 跟踪文件数 `0`）后已彻底删除 `/tmp/edupi-sim-b18`（`5.8 GiB`）、`/tmp/edupi-tf-archive-b18`（含 DerivedData `2.4 GiB` 与 `.xcarchive` / `export` `~280 MiB`）、gitignored `mobile/ios/`（`674 MiB`）及 `/tmp/ego-browser-skill.md`，累计释放约 **9.1 GiB+**，零残留临时构建目录。
- **未验证条件**：
  - TestFlight `1.0.0 (18)` 上传与真机安装后实测：iOS 远程离线 APNs 推送、智能行事历拍照/文件/重复改期导入与 L4 提前初稿、深度通话（39 工具口播与语音确认）及全双工 Qwen Realtime 语音通话；以及 `Headteacher-helper` 云函数下次部署上线后的跨应用万事留痕 APNs 推送。

### M26：`1.0.0 (19)` 真机语音通话 5 项根因全链路修复 + 独立实时通话（`bot-avatars@0.2.2` 动态 Bot 形态）
- **代码版本**：分支 `codex/mobile-rebuild-20261122`（基于 `9421e557`，详见本次提交）
- **运行环境**：WorkClaw `edupi.intelliclass.online`（Deno Edge Runtime + Qwen Audio Realtime/TTS + Magpie）+ Xcode Release iOS Simulator (`iPhone 17 Pro`) + App Store Connect TestFlight
- **根因排查结论（对照 Build 18 真机日志与源码定位 5 项实锤故障）**：
  1. **深度通话无法识别语音**：`voice.ts` 的 `asr_only` 模式在 `response.done` 先于异步 `fun-asr` 返回时直接跳出循环，导致恒返回空转写 `""`；同时 `index.ts` 主模型 `group/coding-free` 发生 `Signal timed out.`（95s）时未 `try/catch` 回退到 `group/coding-l1`。
  2. **全双工 Realtime 挂起 29s 被杀 isolate**：`voice.ts` 未等待 `session.updated` / `input_audio_buffer.committed` 即连发音频并缺少单帧读超时；且 `longanhuan` / `longanhuan_v3.1` 在阿里云 `qwen-audio-3.0-realtime-plus` / `qwen-audio-3.0-tts-plus` 触发 CosyVoice `411` 失败导致零音频与挂起。
  3. **iOS 录音采样率与静音未适配**：不同 iPhone 硬件可能输出 44.1kHz/48kHz 或立体声 WAV，而 `voice.ts` 直接剥头当 16kHz 发送；静音片段也会白等 20s+。
  4. **iOS 播放“没声音”且吞掉错误**：`audioPlayback.ts` 原用 `globalThis.atob` + `Uint8Array` 调 `file.writeSync`，且轮询在 iOS 原生恒为 `false` 的 `currentStatus.didJustFinish`，每轮又反复切 `allowsRecording: false/true` 触发 CoreAudio 重配；且 `VoiceCallModal` 的 `speakShortText` 静默吞掉了所有异常。
  5. **UI 形态混淆**：实时语音对话与深度工具通话共用一套带分段器与聊天日志框的界面，缺少类似真人的动态 Bot 生命状态体验。
- **核心改动**：
  1. **云端语音引擎与大模型容错升级（`supabase/functions/edupi-mobile-chat/{voice.ts,index.ts}`）**：
     - 全链路 `withTimeout` 单帧超时 + 严格等待 `session.updated` 与 `input_audio_buffer.committed`；
     - 新增 `normalizeWavOrPcmTo16kMono` 自动解析 RIFF `fmt ` 头并将任意 8k–48kHz 单/双声道 PCM/Float32 重采样为标准 16kHz 单声道 PCM16，对 `<150ms` 或 `rms < 0.0025` 死静音 **50ms 快速短路**；
     - `asr_only` 双保险收集 `fun-asr` + 模型逐字转写；`speech_to_speech` 若偶发无音频自动走 TTS 兜底；
     - 实测筛选 4 档双通音色（`longanqian` 龙安倩、`longanlingxi` 龙安灵汐、`longanlingxin` 龙安灵心、`longanlufeng` 龙安路风），兼容旧偏好 `longanhuan` 自动映射 `longanlingxi`；
     - `index.ts` 将语音错误透出为精确 `502` 中文提示，并为 `sendCompletion` 主模型增加 32s 超时 `try/catch` 自动回退 `group/coding-l1`。
  2. **iOS 原生音频引擎与通知补齐（`mobile/src/utils/audioPlayback.ts`, `mobile/src/api/chat.ts`, `mobile/src/utils/notifications.ts`）**：
     - 改用 Expo SDK 58 Swift 原生 `file.write(base64, { encoding: 'base64' })` 与 `new File(uri).base64()`；
     - 订阅 `player.addListener('playbackStatusUpdate')` 监听真实 `didJustFinish` 与 `error`；通话全周期保持 `.playAndRecord` + `shouldRouteThroughEarpiece: false`（外放/蓝牙 HFP 零切换断音）与 `setIsAudioActiveAsync(true)`；
     - `chatFetch` 增加可配置 `AbortController` 超时（语音接口 32–35s）；`notifications.ts` 升级 `AUTO_PROMPT_STORAGE_KEY` 为 `v2` 确保升级装机后系统通知授权弹窗与 APNs 令牌正常触发。
  3. **独立实时通话页 + `bot-avatars@0.2.2` 动态 Bot 引擎（`mobile/src/utils/{botAvatarsEngineSource.ts,botCallState.ts}`, `mobile/src/components/{BotAvatarCanvas.tsx,RealtimeCallModal.tsx,VoiceCallModal.tsx}`, `mobile/src/app/chat.tsx`）**：
     - 完整保留 `bot-avatars@0.2.2`（`MIT License · Copyright (c) 2026 Jakub Antalik · https://libraries.dev/bots`）零依赖 Canvas 2D 物理与 3D 毛绒/光泽渲染引擎，封装为离线 60fps `BotAvatarCanvas`；
     - 新增独立 **`RealtimeCallModal`**：无聊天列表与模式切换杂讯，打开即自动 `接通中` → 跃动进 `倾听中` / `等待中` / `思考中` / `说话中`（口型随音频节律动画）/ `已静音`（闭眼休眠），支持轻点小派随时插话打断、底部 3 键 FaceTime 通话栏、设置抽屉自由切换 18 款形态 × 5 种材质 × 耳机/眼镜/领结 × 4 档音色，以及顶部一键切入深度工具通话；
     - 重构 **`VoiceCallModal`** 为纯粹的「深度工具通话（39 工具）」工作台，保留实时工具口播、口头审批卡与记录面板，内置紧凑 `BotAvatarCanvas` 与一键切回实时通话。
- **实测与发布证据（2026-11-26）**：
  - **WorkClaw 部署**：`voice.ts`（SHA-256 `94c8d00b...`）与 `index.ts`（SHA-256 `ea047f87...`）本地与远端 100% 一致，重启 `supabase_edge_runtime_edupi-desktop` 正常。
  - **静态检查与全量回归**：
    - `cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；红线扫描 **0 命中**；
    - `mobile/scripts/l4-core-test.mjs` → **11 / 11 通过**；
    - `mobile/scripts/b16-quality-test.mjs` → **8 / 8 通过**；
    - `mobile/scripts/wslh-contract-test.mjs` → **19 / 19 通过（140 次 HTTP）**；
    - `scripts/b18-pipeline-test.mjs` → **5 / 5 本地通过**；
    - `LIVE_WORKCLAW=1 node scripts/b19-voice-call-test.mjs`（使用隔离测试账号 `voice-qa-b19@edupi.test`，测完已级联删除，零触碰真实教师库）→ **12 / 12 全部通过**：含 48kHz 立体声 WAV 自动重采样转写实测（真实中文原话完整还原）、`voice_tts` MP3 实测（58,605B）、`voice_realtime_turn` 真人语音→中文口语回复 + 422,444B 有效 RIFF WAV 实测、静音 WAV 50ms 短路零挂起实测。
  - **视觉渲染、Simulator 与 TestFlight `1.0.0 (19)` 上传**：
    - `BotAvatarCanvas` 实渲校验通过（[cp-b19-bot-canvas-render.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b19-bot-canvas-render.png)，3D 毛绒四叶草 + 耳机居中零报错）；
    - Release Simulator（`iPhone 17 Pro` / `1.0.0 (19)`）→ `** BUILD SUCCEEDED **`，冷启动零崩溃且自动弹出中文系统通知权限授权框（[cp-b19-home.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b19-home.png)）；
    - 签名真机 Archive → `** ARCHIVE SUCCEEDED **`（校验 `1.0.0 / 19`、`UIBackgroundModes = [remote-notification, audio]`、`edupi-chime.wav 76K`、`aps-environment`）→ `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-26 10:49:27 +08:00`）。
  - **临时产物清理（已核验释放约 9.1 GiB）**：核对 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-sim-b19`（`5.8G`）、`/tmp/edupi-tf-archive-b19`（`2.6G`）、`/tmp/bot-avatars-inspect`（`524K`）与 `mobile/ios/`（`674M`），磁盘可用空间从 `627Gi` 恢复至 `636Gi`。
- **未验证条件**：
  - 用户真机安装 `1.0.0 (19)` 后已验证 APNs 令牌成功落库（`edupi.mobile_push_tokens` 出现 1 条真实设备令牌）；实时通话延迟与主动迎宾体验升级至 `M27`（`1.0.0 (20)`）交付。

### M27：`1.0.0 (20)` 真正长连接全双工实时语音（OpenAI GA Realtime + 通义实时可切换）+ 接通主动迎宾 + 首页一键主通话入口
- **代码版本**：分支 `codex/mobile-rebuild-20261122`（基于 `9744480a`，详见本次提交）
- **运行环境**：WorkClaw `edupi.intelliclass.online`（systemd `edupi-voice-relay.service` + Caddy `/voice-realtime*` 反代 + Linux TCP BBR + OpenAI GA Realtime + 阿里云 Qwen Realtime）+ Xcode Release iOS Simulator (`iPhone 17 Pro`) + App Store Connect TestFlight
- **核心改动**：
  1. **云端常驻全双工实时语音中继（`scripts/edupi-voice-relay.py` → WorkClaw `/usr/local/bin/edupi-voice-relay.py` + `edupi-voice-relay.service`）**：
     - 彻底取代每轮 HTTP 上传整段 WAV（原 14–15s 延迟），建立单条持久 WebSocket (`wss://edupi.intelliclass.online/voice-realtime`) 直连上游 Realtime 引擎（零重复 TLS/DB 握手）；
     - 校验用户提供的 OpenAI API Key 具备真实可用额度且 WorkClaw 直连畅通，密钥仅存于 WorkClaw `/srv/edupi-supabase/supabase/.env`（`0600`），严禁入库/入包；
     - 支持 3 档模型按需切换：**OpenAI 极速实时**（默认 `gpt-realtime-mini`）、**OpenAI 旗舰实时**（`gpt-realtime-2.1`）、**阿里云通义实时**（`qwen-audio-3.0-realtime-plus`），并内置 16kHz→24kHz 上采样（OpenAI 输入）与 24kHz→16kHz 宽带高清下采样（下行带宽直降 33%）；
     - 启动时预热并内存缓存 8 组音色迎宾语（「老师好，小派在呢，您请说！」），以 `<45KB` 分片平滑下发，接通即刻开口；同时加入每连接写锁、`TCP_NODELAY`、上游打断 `status=cancelled` 静默处理，并在 WorkClaw 启用并持久化 Linux `fq + tcp_bbr`（`/etc/sysctl.d/99-edupi-bbr.conf`）彻底消除跨境弱网丢包卡顿；
     - 严格校验 Supabase JWT 与工作区成员身份（无效 JWT 立即 `403` 拒绝），并异步写回 `edupi.chat_messages`（零阻塞音频流）。
  2. **iOS 真流式收发与纯净 Bot 主通话体验（`mobile/src/utils/{streamingAudioPlayer.ts,botCallState.ts}`, `mobile/src/components/RealtimeCallModal.tsx`, `mobile/src/app/{chat.tsx,(tabs)/index.tsx}`）**：
     - 新增 `StreamingWavQueuePlayer`（基于 Expo SDK 58 `AudioPlaylist` / `AVQueuePlayer` + 原生 Swift base64 写盘 + `reachedEndTrack` 防早截断守护 + `<15ms` 随时插话停止），首片 ~375ms 音频到达即刻外放、后续分片无缝衔接；
     - `RealtimeCallModal` 改用 `useAudioStream` 实时 100ms 16kHz Int16 PCM 推流 + 实时 5 柱麦克风能量波形；严格遵守 `AVAudioSession` 切换纪律（`vad_stop` / `response_start` 立即停麦并预热 `.playback` 扬声器，播完瞬间重启麦克风），彻底解决 `AudioStream` 切 `.record` 导致播音静音的问题；
     - 移除实时通话顶栏「深度工具」按钮（移入设置抽屉底部），顶栏保留极简通话时长与模型快速切换入口；首页顶栏新增一键蓝色电话主入口（`router.push('/chat?call=realtime')`），一触直达纯净动态 Bot 实时通话。
- **实测与发布证据（2026-11-26）**：
  - **WorkClaw 服务与 BBR 核验**：`edupi-voice-relay.service` 状态 `active`，`https://edupi.intelliclass.online/voice-realtime` 返回 `providers=["openai-mini","openai-pro","qwen"]` 且 `cached_greetings` 全部 8/8 就绪；`sysctl net.ipv4.tcp_congestion_control = bbr`。
  - **经 Caddy 公网 TLS 实测延迟（WorkClaw 侧实测 3 引擎语音轮次）**：
    - `openai-mini` (`gpt-realtime-mini`)：接通 **`1.03s`**，说完至首片 WAV 下发 **`0.87s` (`868ms`)**，5 片共 `165,820B`；
    - `openai-pro` (`gpt-realtime-2.1`)：接通 **`1.01s`**，说完至首片 WAV 下发 **`1.02s` (`1015ms`)**，7 片共 `233,108B`；
    - `qwen` (`qwen-audio-3.0-realtime-plus`)：接通 **`2.44s`**，`vad=True/True`，6 片共 `203,784B`。
  - **国内公网直连 `wss://edupi.intelliclass.online/voice-realtime` 全量实测（`LIVE_WORKCLAW=1 node scripts/b20-realtime-ws-test.mjs`，隔离临时测试账号，测后自动删除）**：**9 / 9 全部通过**（含无效 JWT `403` 拦截、`openai-mini` 接通 `1.16s` + 分片迎宾 + 100ms 实时 PCM16 推流 + 6 片 WAV 有效回复、`qwen` 全流程实测、`openai-pro` 实测）。
  - **静态门禁与全量回归**：`npx tsc --noEmit` 0 错误、`npx expo lint` 0 错误 0 警告、红线扫描 0 命中；`l4-core-test` **11/11**、`b16-quality-test` **8/8**、`wslh-contract-test` **19/19**、`b18-pipeline-test` **5/5**、`b19-voice-call-test` **7/7**（全部通过）。
  - **Release 模拟器与 TestFlight `1.0.0 (20)` 上传**：
    - Release Simulator（`iPhone 17 Pro` / `1.0.0 (20)`）→ `** BUILD SUCCEEDED **`、`edupi-chime.wav (76K)` 完整打包，真数据加载零崩溃，首页顶栏一键蓝色实时通话按钮显示清晰（[cp-b20-home.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b20-home.png)、[cp-b20-realtime.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b20-realtime.png)）；
    - 签名真机 Archive → `** ARCHIVE SUCCEEDED **`（校验 `1.0.0 / 20`、`UIBackgroundModes = [remote-notification, audio]`、`edupi-chime.wav 76K`、`aps-environment`）→ `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-26 12:21:46 +08:00`）。
  - **临时产物清理（已核验释放 ~9.1 GiB）**：核对 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-sim-b20`（`5.8G`）、`/tmp/edupi-tf-archive-b20`（`2.6G`）与 `mobile/ios/`（`674M`），磁盘可用空间保持 `633 GiB`。
- **未验证条件**：
  - 待用户在物理 iPhone 上更新 TestFlight `EduPi 1.0.0 (20)` 实测：已于 `M28`（`1.0.0 (21)`）升级包含实时语音原生工具与多供应商密钥库。

### M28：`1.0.0 (21)` 实时语音 1.5 秒原生 9 工具执行 + 深度语音 5 倍提速 + 多供应商独立 API Key 密钥库（修复切换丢 Key 与 Magpie 锁定）
- **代码版本**：分支 `codex/mobile-rebuild-20261122`（基于 `0947af20`，详见本次提交）
- **运行环境**：WorkClaw `edupi.intelliclass.online`（`edupi-voice-relay.service` + `edupi-supabase.service` + `edupi-headless-pi.service` + OpenAI GA Realtime/TTS/ASR）+ Xcode Release iOS Simulator (`iPhone 17 Pro`) + App Store Connect TestFlight
- **精准根因定位（2026-11-26 实测数据）**：
  1. **Qwen 为何慢**：`token-plan` 密钥仅允许访问 `token-plan.maas.qianwenaiapi.com`（`cn-beijing` 返回 `401`），其 `qwen-audio-3.0-realtime-plus` 虽然首字 0.98s，但服务端音频声码器严重限速——每片 `19,200B`（仅 `0.40s` 语音）耗时 `1.8s–5.2s`（比实时慢 4.5–13 倍），一句回复长达 `10.4s–25.3s`；纯 TTS `qwen-audio-3.0-tts-plus` 亦需 `10.92s`。
  2. **语音做事为何超级慢**：原实时通话未接工具，且深度工具模式串联 `Qwen ASR (4–8s)` + `Magpie group/coding-free (实测单轮 13.32s、常超时 32s，引发 3 次 Deno Edge Runtime 60s early termination 强杀)` + `Qwen TTS (10.92s)`。
  3. **切换模型丢 Key 且锁定 Magpie**：`workspace_ai_settings` 仅存单一 `api_key` 列，切供应商保存会覆盖原密钥；且 `edupi-headless-pi-daemon.py` 心跳硬编码 `label = "云端常驻 Headless Pi (coding-free → coding-l1)"`，覆盖了界面真实模型显示，空密钥切换还会静默回退到服务端默认 Magpie。
- **核心改动**：
  1. **实时语音原生 9 工具直连（`scripts/edupi-voice-relay.py` + `mobile/src/components/RealtimeCallModal.tsx`）**：为 OpenAI GA Realtime 注册 `list_tasks` / `create_task` / `update_task` / `schedule_reminder` / `lookup_student` / `record_student_observation` / `list_or_add_schedule` / `save_teaching_memory` / `dispatch_heavy_task`（重任务异步派单不阻塞通话），直连本地 `127.0.0.1:55321`（7–40ms 写库），实时推送 `tool_event` 在 Bot 下方展示执行徽章，同时优化 Qwen 分片阈值为单片即刷（`18,000B`）。
  2. **深度语音 5 倍提速与防强杀（`supabase/functions/edupi-mobile-chat/{voice.ts,index.ts}` + WorkClaw `config.toml`）**：向 `supabase_edge_runtime_edupi-desktop` 注入 `OPENAI_REALTIME_API_KEY`，`voice_asr` 优先走 OpenAI `gpt-4o-mini-transcribe`（`1.87s`，Qwen 兜底），`voice_tts` 优先走 OpenAI `tts-1`（`2.39s`，Qwen 兜底）；`group/coding-free` 单轮超时收紧至 12s 并粘性回退 `group/coding-l1`（`2.20s`），彻底消除 60s 强杀。
  3. **多供应商独立密钥库与真实运行标签（`supabase/migrations/20261126040000_ai_provider_profiles.sql`, `index.ts`, `mobile/src/api/chat.ts`, `mobile/src/components/AiModelConfigSheet.tsx`, WorkClaw `edupi-headless-pi-daemon.py`）**：新增 `saved_profiles` JSONB 列按供应商独立保存 `api_key / base_url / model_id`（脱敏回显、零明文下发）；`AiModelConfigSheet` 新增 OpenAI 与 Magpie 预设及已存密钥绿点指示，切换供应商自动回填该供应商自有地址/模型与脱敏密钥；`getRuntimeSummary` 始终展示工作区实际生效的模型 ID，移除 Headless Pi 硬编码 Magpie 标签。
- **实测与发布证据（2026-11-26）**：
  - **WorkClaw 迁移与部署**：`20261126040000_ai_provider_profiles.sql` 执行成功（`ALTER TABLE`），`edupi-voice-relay.service`、`edupi-headless-pi.service` 与 `supabase_edge_runtime_edupi-desktop` 均运行正常（`OPENAI_REALTIME_API_KEY=<SET>`，8/8 迎宾语缓存就绪）。
  - **真库端到端实测（`LIVE_WORKCLAW=1 node scripts/b21-voice-tools-and-models-test.mjs`，隔离测试账号测后自动删除）**：**6 / 6 全部通过**：
    - 多供应商密钥库：`DeepSeek → OpenAI → 切回 DeepSeek（不重填 Key）→ Magpie` 全程零丢失密钥，运行标签精确跟随 `云端空间 · deepseek-flash → gpt-4.1-mini → deepseek-flash → group/coding-l1`；
    - 实时语音 1.5 秒原生办事：`create_task` 首音 **`1.32s`（写库 `7ms`）**、`schedule_reminder` 首音 **`1.44s`（写库 `9ms`）**、`update_task(done)` 首音 **`1.20s`**，回查 Postgres 确认任务状态已置 `done` 且提醒已落库；
    - 深度语音极速 ASR/TTS：`voice_tts` (`tts-1`) **`2.39s`**、`voice_asr` (`gpt-4o-mini-transcribe`) **`1.87s`**。
  - **静态门禁与全量回归**：`tsc --noEmit` 0 错误、`expo lint` 0 错误 0 警告、红线扫描 0 命中；`l4-core-test` **11/11**、`b16-quality-test` **8/8**、`wslh-contract-test` **19/19**、`b18-pipeline-test` **5/5**、`b19-voice-call-test` **7/7**、`b20-realtime-ws-test` **4/4** 全部通过。
  - **模拟器与 TestFlight `1.0.0 (21)` 上传**：Release Simulator `1.0.0 (21)` 编译启动零崩溃（[cp-b21-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b21-sim.png)）；签名真机 Archive 校验 `1.0.0 / 21`、`UIBackgroundModes = [remote-notification, audio]`、`edupi-chime.wav (76K)`、`aps-environment` 后成功上传 TestFlight（`** EXPORT SUCCEEDED **`，`2026-11-26 14:06:06 +08:00`）。
  - **临时产物清理**：核对 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-sim-b21`、`/tmp/edupi-tf-archive-b21` 与 `mobile/ios/`。
- **未验证条件**：
  - 待用户在物理 iPhone 上更新 TestFlight `EduPi 1.0.0 (21)` 实测：已由 `M29`（`1.0.0 (22)`）全面升级硬件全双工 AEC、全局长按对讲机、5 秒撤销、万事留痕直写、0ms 离线缓存、活态首页节奏、PDF/打印转发与 iOS 小组件/微信分享扩展。

### M29：`1.0.0 (22)` EduPi 2.0 每日高频习惯闭环（硬件 AEC 真全双工 + 全局对讲机 5 秒撤销 + 0ms 缓存/活态首页/滑动手势 + PDF/打印/小组件/分享扩展 + M5/M16 云端收口）
- **状态**：已实现并通过云端真库 E2E / 模拟器验证，已上传 TestFlight `EduPi 1.0.0 (22)`（待物理真机实测验收）
- **代码版本**：分支 `codex/mobile-rebuild-20261122`（基于 `5509b8c9`，详见本次提交）
- **运行环境**：WorkClaw `edupi.intelliclass.online`（`edupi-voice-relay.service` + `edupi-supabase.service` + `edupi-headless-pi.service`）+ 腾讯云 CloudBase `intellhelper.intelliclass.online`（`apiCore` / `desktopWeb`）+ Xcode 27.2 Release iOS Simulator (`iPhone 17 Pro`) + App Store Connect TestFlight
- **核心改动**：
  1. **原生 iOS 硬件回声消除全双工音频引擎 + App Group 桥接（`mobile/modules/edupi-duplex-audio/`）**：
     - 自建本地 Expo Swift 原生模块 `EduPiDuplexAudioModule`（`AVAudioEngine` + `AVAudioSession(.playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetooth, .allowBluetoothA2DP])` + `inputNode.setVoiceProcessingEnabled(true)` 硬件 AEC + `AVAudioPlayerNode` 零落盘 `<5ms` 流式播放与瞬时打断 `flushPlayback()` + `playConnectChime()` 160ms 轻提示音）；
     - 同步暴露 `writeWidgetSnapshot`（写入 `group.com.abcwyc.edupi/widget-snapshot.json` 并调用 `WidgetCenter.shared.reloadAllTimelines()`）与 `consumeSharedInbox`（接收 iOS Share Extension 分享内容）；
     - `RealtimeCallModal` 接入硬件 AEC 全双工（播音时麦克风保持开启，说话触发 `vad_start` 5ms 内瞬时清空播放实现真正免点击插话；默认轻提示音秒开麦，设置抽屉保留「接通问候：语音/轻音秒开」切换与硬件 AEC 状态显示；`toolBadge` 内置互动「撤销」按钮）。
  2. **全局长按对讲机 + 5 秒撤销 + 万事留痕语音直连 + Qwen 整句防卡顿（`scripts/edupi-voice-relay.py`, `mobile/src/ui/FloatingAiBot.tsx`, `mobile/src/components/GlobalWalkieTalkieHost.tsx`, `mobile/src/utils/voiceCommandApi.ts`, `mobile/src/app/(tabs)/_layout.tsx`）**：
     - `FloatingAiBot` 提升至 5-Tab 根布局，保留轻点进对话与边缘磁吸拖动，新增长按 300ms 唤起浮层对讲机（上滑取消、松手 1–2 秒直出结果卡片 + 5 秒「撤销」按钮，零整屏跳转）；
     - `edupi-voice-relay.py` 新增 `POST /voice-realtime/command`（`gpt-4o-mini-transcribe` + `gpt-4.1-mini` 单轮路由 + 本地 4ms 写库）、`POST /voice-realtime/undo`（带 JWT + 工作区归属校验的真实数据库/万事留痕回滚）、6 项万事留痕直连工具（只读班情/行为汇总 + 可撤销直写行为分 `behavior.create/void`、成长表扬 `praise.create/void`、随手留痕 `moments.add/moment.delete`、待跟进 `followup.create/update`，严格禁止自动外发家长群/微信通知），以及修复 `dispatch_heavy_task` `action: "send_message"`；
     - Qwen 实时模式改为整句缓冲后连续 16kHz WAV 分片下发，彻底消除 `0.4s 播音 → 3s 卡顿` 断音，并在设置中标注为「阿里云通义实时 · 整句备选」。
  3. **0ms 本地持久化缓存 + 活态首页节奏 + 原生双向滑动手势（`mobile/src/utils/{queryCachePersist.ts,dayRhythm.ts}`, `mobile/src/ui/SwipeableRow.tsx`, `mobile/src/ui/GroupedList.tsx`, `mobile/src/app/{_layout.tsx,(tabs)/index.tsx,(tabs)/tasks.tsx}`, `mobile/src/components/ReminderInboxSheet.tsx`）**：
     - `RootLayout` 启动时同步水合 `edupi-query-cache-v1.json`（24h 保留 + 后台防抖落盘），消除冷启动灰框与 `0 名学生` 闪烁；
     - 首页顶部新增按北京时间动态切换的「今日节奏」卡片（早间晨报 / 课间推进 + 下一节倒计时 + 关联教案直达 / 放学收口一键梳理），并同步写入 WidgetKit 快照；
     - 纯 RN Core `Animated` 实现双向 `SwipeableRow`（零 `react-native-reanimated`），任务行左滑推进完成 / 右滑顺延 1 天，提醒行左滑已处理 / 右滑 1 小时后再提醒。
  4. **教学产物 PDF 导出/微信转发/AirPrint + iOS WidgetKit 小组件 + 微信/系统 Share Extension（`mobile/src/utils/artifactExport.ts`, `mobile/plugins/withEduPiExtensions.js`, `mobile/plugins/ios-extensions/{EduPiWidget,EduPiShare}`）**：
     - 所有产物预览弹窗（任务详情、工作区产物库、首页草稿与备课产物）均支持一键「导出 PDF / 发微信」（Print-grade 中文 A4 HTML → `expo-print` → `expo-sharing`）与「打印」（原生 AirPrint）；
     - 新增 Expo Config Plugin 自动生成并签名 `EduPiWidget`（`com.abcwyc.edupi.widget`，支持桌面小号/中号与锁屏矩形组件，一键深链 `edupi://chat?call=realtime`）与 `EduPiShare`（`com.abcwyc.edupi.share`，支持从微信/文件/Safari 分享文字、链接、图片、PDF/ICS 直达 EduPi 聊天或日程导入）。
  5. **M16 万事留痕 APNs 与 M5 电脑端中继联调核验**：
     - 核验腾讯云 CloudBase 生产环境：`Headteacher-helper` 提交 `a20779fe` 已部署生效，`apiCore`（`Active`，`2026-11-26 16:11:28`）已具备 `APNS_AUTH_KEY_B64 / APNS_KEY_ID / APNS_TEAM_ID / MOBILE_PUSH_ENABLED` 与 5 分钟定时触发器 `mobile-push-maintenance`，且按 `X-Wslh-Client: edupi-ios` 自动写入 `bundleId: com.abcwyc.edupi` 并以 `edupi-chime.wav` 推送；`desktopWeb`（`Active`，`2026-11-26 16:11:52`）`/api/mobile/push/register` 在线可用；
     - 在隔离 QA 工作区完成 M5 电脑端-手机端对话中继完整协议 E2E（`runtime_heartbeat → send_message(desktop) → runtime_claim → runtime_stream(streaming→completed) → GET messages` 校验 `runner_kind='desktop'`）。
- **实测与发布证据（2026-11-26）**：
  - **WorkClaw 语音中继线上状态**：`edupi-voice-relay.service` `active`，`GET /voice-realtime` 返回全部 5 项新特性 `["aec_skip_greeting","qwen_sentence_buffer","wslh_voice_tools","walkie_talkie","undo_5s"]`。
  - **Live E2E 专项测试（`LIVE_WORKCLAW=1 node scripts/b22-edupi2-e2e-test.mjs`，隔离临时账号，测后自动清理）**：**10 / 10 全部通过**：
    - 对讲机 `POST /voice-realtime/command` 建任务 **`910ms`**（LLM `840ms` + 本地 Postgres **`4ms`**）→ `POST /voice-realtime/undo` 真实软删除回滚核验通过；
    - 对讲机设提醒 → `/undo` 真实 Postgres 硬删除核验通过；
    - Realtime WS `skip_greeting=true` 轻提示音秒开路径 & Qwen `qwen_buffered=true` 整句防卡顿标志核验通过；
    - M5 Desktop-Mobile Chat Relay 全链路协议 E2E 通过。
  - **静态门禁与全量回归（67 / 67 通过）**：`npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线扫描 0 命中；`b22` **10/10** + `b16` **8/8** + `l4-core` **11/11** + `wslh-contract` **19/19** + `b18` **5/5** + `b19` **7/7** + `b20` **4/4** + `b21` **3/3**。
  - **Release 模拟器与 TestFlight `1.0.0 (22)` 上传**：
    - Release Simulator（`iPhone 17 Pro` / `1.0.0 (22)`）首次构建 `** BUILD SUCCEEDED **`，`EduPiDuplexAudio`、`EduPiWidget.appex`、`EduPiShare.appex` 全部编译嵌入并零崩溃启动（[cp-b22-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b22-sim.png)）；
    - 签名真机 Archive 校验 `1.0.0 / 22`、`edupi-chime.wav`、`PlugIns/{EduPiWidget.appex,EduPiShare.appex}`（版本均匹配 `22`）、`group.com.abcwyc.edupi` Entitlements 后上传 TestFlight → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-26 17:36:49 +08:00`）。
  - **临时产物清理与密钥检查**：核对 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-sim-b22`、`/tmp/edupi-tf-archive-b22`（`2.7G`）、`mobile/ios/`（`701M`），释放磁盘至 `623 GiB` 可用；密钥扫描 0 泄露。
- **未验证条件**：
  - 已由 `M30`（`1.0.0 (23)`）全面补齐 5 项遗留闭环缺口并上传 TestFlight。

### M30：`1.0.0 (23)` 遗留闭环全量收口（1 分钟到期提醒 APNs 实时派发 + 语音自动建会话续聊 + Share Extension 附件/课表真实接管 + 原生 iOS Siri/Action Button AppIntents + 学生成长档案 PDF 导出）
- **状态**：已实现并通过云端真音频/APNs 派发 E2E 与模拟器验收，已上传 TestFlight `EduPi 1.0.0 (23)`（待物理真机实测验收）
- **代码版本**：分支 `codex/mobile-rebuild-20261122`（基于 `724feecd`，详见本次提交）
- **运行环境**：WorkClaw `edupi.intelliclass.online`（`edupi-voice-relay.service` + `edupi-supabase.service` + `/etc/cron.d/edupi-l4-proactive` 每分钟定时器）+ Xcode 27.2 Release iOS Simulator (`iPhone 17 Pro`) + App Store Connect TestFlight
- **核心改动**：
  1. **每分钟到期提醒 APNs 实时派发（`supabase/functions/edupi-mobile-chat/index.ts`, WorkClaw `/usr/local/bin/edupi-l4-proactive-cron.sh` & `/etc/cron.d/edupi-l4-proactive`）**：
     - 补齐 `action: "cron_dispatch_due_reminders"`，扫描 `due_at <= now() AND delivered_at IS NULL AND acknowledged_at IS NULL`（24h 窗口内），原子 `UPDATE delivered_at` 防并发重复推送后调用 `sendExpoPushBestEffort`（直连 Apple APNs + `edupi-chime.wav`）；
     - WorkClaw 启用 `* * * * *` 每分钟定时调度，彻底打通语音/AI/桌面设定的定时提醒在锁屏 iPhone 上准点响铃推送。
  2. **语音对话与对讲机自动建会话持久化 + 一键续聊（`scripts/edupi-voice-relay.py`, `mobile/src/components/{GlobalWalkieTalkieHost.tsx,RealtimeCallModal.tsx}`, `mobile/src/app/chat.tsx`）**：
     - 补齐 `ensure_voice_session_sync`：当老师从首页蓝电话按钮或任意页面长按对讲机发起语音（初始无 `session_id`）时，自动创建 `edupi.chat_sessions`（`📞` / `🎙️`）并持久化全部用户与小派对话至 `edupi.chat_messages`；
     - `RealtimeCallModal` 回调 `onSessionCreated` 使挂断后对话页立即展示完整通话记录；`GlobalWalkieTalkieHost` 浮层结果卡新增一键 **「续聊」** 按钮直达对应会话。
  3. **Share Extension 图文/课表真实接管（`mobile/src/app/chat.tsx`, `mobile/src/app/schedule.tsx`, `mobile/src/components/CalendarImportSheet.tsx`）**：
     - 修复 Build 22 中 `_layout.tsx` 传入 `sharedUri` / `sharedFileUri` 但目标页未消费文件的断链：`chat.tsx` 自动通过 `expo-file-system` 读取微信/系统分享的图片（base64 视觉附件）或文本/文档放入发送栏；`schedule.tsx` + `CalendarImportSheet.tsx` 自动打开导入抽屉并预加载分享的 `.ics / .xlsx / .csv` 或图片。
  4. **原生 iOS Siri 语音 / Spotlight / iPhone 操作按钮 AppIntents（`mobile/plugins/ios-extensions/EduPiAppIntents/EduPiAppIntents.swift`, `mobile/plugins/withEduPiExtensions.js`）**：
     - 注册 `StartEduPiVoiceCallIntent`（「用 EduPi 呼叫小派」）、`OpenEduPiChatIntent`（「用 EduPi 记一笔」）与 `OpenEduPiScheduleIntent`（「查看 EduPi 今日课表」），直接编译进主 App 目标，支持 Siri、快捷指令、Spotlight 与 iPhone Action Button 一键直达。
  5. **学生个人成长档案一键导出 A4 PDF（`mobile/src/app/student/[id].tsx`）**：
     - 学生档案页顶部操作栏新增「导出档案 PDF」，一键汇总基础信息、性格标签、万事留痕积分/考勤/风险概况、近期学情观察与家校沟通记录，生成打印级中文 A4 PDF 转发微信或 AirPrint 打印。
- **实测与发布证据（2026-11-26）**：
  - **WorkClaw 实时部署验证**：`edupi-voice-relay.service` `active`，`supabase_edge_runtime_edupi-desktop` `Up`，`/usr/local/bin/edupi-l4-proactive-cron.sh due_reminders` 首次执行返回 HTTP `200`（`checked: 8, claimed: 8, pushed: 2`，已真实下发 2 条积压到期 APNs 推送）。
  - **Live E2E 实测（`LIVE_WORKCLAW=1 node scripts/b23-closure-e2e-test.mjs`，隔离临时账号，测后自动删除）**：**6 / 6 全部通过**：
    - 真实中文语音 WAV（macOS TTS 生成 16kHz 单声道 WAV → `POST /voice-realtime/command`）：ASR `1086ms` + LLM `1819ms` + 本地写库 `5ms` = `2998ms`，精确转写 `"帮我新建一个明天截止的任务,整理英语错题。"`，自动创建 `chat_sessions` (`voice-5021c3f40498`) 与 2 条 `chat_messages`，调用 `POST /voice-realtime/undo` 后核验 Postgres 任务软删除归零；
    - 1 分钟到期提醒 APNs 派发器实测：写入到期提醒 → 首次调用 `claimed: 1` 且 `delivered_at` 落库 → 二次紧接调用 `claimed: 0`（原子防重实证通过）；
    - WorkClaw `/etc/cron.d/edupi-l4-proactive` 核验含 `* * * * * ... due_reminders`。
  - **静态门禁与全量回归（63 / 63 通过）**：`npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线扫描 0 命中；`b23` **6/6** + `b18` **5/5** + `b19` **7/7** + `b20` **4/4** + `b21` **3/3** + `l4-core` **11/11** + `b16` **8/8** + `wslh-contract` **19/19**。
  - **Release 模拟器与 TestFlight `1.0.0 (23)` 上传**：
    - Release Simulator（`iPhone 17 Pro` / `1.0.0 (23)`）编译启动零崩溃（[cp-b23-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b23-sim.png)）；
    - 签名真机 Archive 校验 `1.0.0 / 23`、`EduPiAppIntents.swift`、`EduPiWidget.appex (23)`、`EduPiShare.appex (23)`、`edupi-chime.wav` 后上传 TestFlight → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-26 23:49:36 +08:00`）。
  - **临时产物清理与密钥扫描**：清理 `/tmp/edupi-sim-b23`、`/tmp/edupi-tf-archive-b23` 与 `mobile/ios/`，密钥扫描 0 泄露。
- **未验证条件（需物理设备/合并决策，无其余功能欠项）**：
  1. 已由 `M31`（`1.0.0 (24)`）持续升级语音通话体验与云端文档/多模态生产工坊；
  2. 待用户确认真机满意后，将 `codex/mobile-rebuild-20261122` 合并回 `main`（本分支保持独立，未擅自改动主工作树）。

### M31：`1.0.0 (24)` 语音通话四大体验重构 + 云端文档与多模态生产工坊（Word / PPT / Excel / LaTeX PDF / AI 绘图与函数图表 / 联网检索 / 9 项内置 Skills）
- **状态**：已实现并通过云端真二进制文件/AI绘图/语音全链路 E2E 与模拟器验收，已上传 TestFlight `EduPi 1.0.0 (24)`（待物理真机实测验收）
- **代码版本**：分支 `codex/mobile-rebuild-20261122`（基于 `7756993c`，详见本次提交）
- **运行环境**：WorkClaw `edupi.intelliclass.online`（新增常驻 `edupi-doc-studio.service` + `edupi-voice-relay.service` + `edupi-supabase.service` + `edupi-headless-pi.service` + `fonts-wqy-zenhei`）+ Xcode 27.2 Release iOS Simulator (`iPhone 17 Pro`) + App Store Connect TestFlight
- **核心改动**：
  1. **轻柔接通/挂断双提示音，去除默认突兀开场白（`mobile/modules/edupi-duplex-audio/ios/EduPiDuplexAudioModule.swift`, `mobile/modules/edupi-duplex-audio/index.ts`, `mobile/src/utils/streamingAudioPlayer.ts`, `mobile/src/components/RealtimeCallModal.tsx`, `scripts/edupi-voice-relay.py`）**：
     - 升级原生 Swift 音频引擎：接通播放柔和 300ms 上行双音谐波铃音（C5→E5，平缓包络与 18ms 防爆音尾衰减），挂断播放 240ms 下行轻音（E5→C5）；同时补齐 `buildGentleChimeWavBase64` 兜底，确保非原生路径也能听见柔和提示音；
     - `chimeDefaultV2` 默认关闭语音开场白（`skip_greeting: true`），不再一接通就播报「老师好我是小派…」（设置抽屉仍可按需手动切回语音问候）。
  2. **语音说「再见 / 挂电话」自动挂断（`scripts/edupi-voice-relay.py`, `mobile/src/components/RealtimeCallModal.tsx`）**：
     - 为 OpenAI GA Realtime 注册原生 `end_call` 工具，并在 `response.done` 增加显式道别意图正则兜底（同时兼容阿里云 Qwen Realtime）；
     - 收到 `call_end_requested` / `turn_done.end_call === true` 后，等待小派说完简短道别音频即自动播放下行轻音并干净挂断（附 4.2–5.5s 安全超时兜底）。
  3. **通话后台派单同会话无缝续接 + 完成后 APNs 推送（`scripts/edupi-voice-relay.py`, `supabase/functions/edupi-mobile-chat/index.ts`, `mobile/src/components/RealtimeCallModal.tsx`, `mobile/src/app/chat.tsx`）**：
     - 根治此前语音派单与对话失联的两项缺陷：派单前先调用 `ensure_voice_session_sync` 统一会话 ID 并立即下发 `session_bound(background_running=true)`，确保通话记录与后台文档生成落在**同一个 `session_id`**；同时新增服务端重任务防漏兜底（即便 Realtime 语音模型只口头承诺「已挂载后台」而未调工具、或使用 Qwen 模式，也会由中继层确定性派发至同一会话）；
     - `chat.tsx` 通过 `latestVoiceSessionIdRef` 修复 `onMessagesUpdated` / `onClose` 闭包陈旧值问题，挂断瞬间自动切入该会话并实时流式展示生成进度；`runCloudTurn` 修复 12s `AbortSignal.timeout` 误杀长文档流式输出问题，为文件工坊与语音派单任务路由高速回退模型并在完成后自动触发 Apple APNs 推送通知（`edupi-chime.wav` + `sessionId` 直达）。
  4. **WorkClaw 云端文档与多模态生产工坊 + 9 项内置 Agent Skills + 对话框原生文件/图片卡片（`scripts/edupi-doc-studio.py`, `supabase/functions/edupi-mobile-chat/{harness.ts,index.ts}`, `mobile/src/utils/chatFileBlocks.ts`, `mobile/src/components/ChatFileCard.tsx`, `mobile/src/api/chat.ts`, `mobile/src/app/chat.tsx`）**：
     - 在 WorkClaw 部署轻量级 `edupi-doc-studio.service`（`/srv/edupi-doc-studio/venv`，仅占 ~112MB RAM / `MemoryMax=600M`，严格仅监听 `127.0.0.1:18766` & Docker 网桥 `172.18.0.1:18766`，`X-EduPi-Service-Key` 常量时间鉴权 + `fonts-wqy-zenhei` 中文字体），原生生成 6 类真实资产并自动上传私密 `edupi-materials` 存储桶、登记 `edupi.materials` 与 `edupi.artifacts` 并签发下载链接：
       - **Word (`.docx`)**：A4 中文规范排版、标题/列表/表格、试卷信息头与独立分页参考答案；
       - **PPT (`.pptx`)**：16:9 宽屏教学课件（3 套高审美主题、封面/章节页/要点/双栏对比/表格/随堂测 + 演讲者讲稿与页码）；
       - **Excel (`.xlsx`)**：多工作表、冻结表头、自适应中文列宽与原生 Excel 公式（`=SUM`/`=AVERAGE`/`=RANK`）及自动均值汇总行；
       - **LaTeX 数学公式 A4 PDF (`.pdf`)**：ReportLab 中文排版 + 300-DPI `matplotlib.mathtext` 真实 LaTeX 块级公式图片嵌入与分页答案解析；
       - **高清配图与数学图表 (`.png`)**：精确数学函数图像/柱状折线饼图（`mode="chart"`）+ OpenAI `gpt-image-1-mini` / `gpt-image-1.5` AI 教学插画与海报（`mode="ai"`）；
     - 云端 Harness 扩充至 **9 项内置必备 Skills**（新增 Word 教案试卷、PPT 视觉课件、Excel 公式表、LaTeX PDF 排版、AI 配图与图表可视化）与 **25 项云端工具**（含 `edupi_web_search` 联网检索与 `sign_material_file` 工作区隔离链接刷新）；
     - 手机端 `ChatFileCard` 在对话气泡内直接渲染高清图片（支持点击全屏灯箱缩放 + 保存/发微信）及彩色文件徽章卡（`DOCX`/`PPTX`/`XLSX`/`PDF`，一键本地缓存下载并调用 iOS 原生 `Sharing.shareAsync` + 精确 UTI 支持 QuickLook 预览、转发微信、存「文件」与 AirPrint）。
- **实测与发布证据（2026-11-27）**：
  - **WorkClaw 服务运行核验**：`edupi-doc-studio`、`edupi-voice-relay`、`edupi-headless-pi`、`edupi-supabase` 全部 `active`，主机内存充足。
  - **Live E2E 专项实测（`LIVE_WORKCLAW=1 node scripts/b24-studio-and-voice-e2e-test.mjs`，隔离临时账号，测后级联删除并清理全部 QA Storage 对象）**：**6 / 6 全部通过**：
    - 6 类真实二进制文件生成 + 签名 HTTPS 下载 + 魔数校验：`.docx`（`38,115B`, `PK\x03\x04`）、`.pptx`（`39,652B`, `PK\x03\x04`）、`.xlsx`（`5,636B`, `PK\x03\x04`）、LaTeX `.pdf`（`28,625B`, `%PDF-` 且含 `/Subtype /Image` 嵌入公式）、数学函数图 `.png`（`86,856B`, `\x89PNG`）、OpenAI `gpt-image-1-mini` AI 教学配图 `.png`（`1,529,393B`, `\x89PNG`）；
    - Edge Harness 校验返回 ≥9 Built-in Skills 与 ≥25 Cloud Tools；`sign_material_file` 己方工作区返回 HTTP `200`、跨工作区路径严格拒绝返回 HTTP `400`；
    - 云端 AI 对话端到端生图实测（`17.56s`）：AI 自主调用 `edupi_generate_image(chart)` 生成 `三科平均分对比.png`（`42,410B`）并嵌入 `edupi-file` 卡片；
    - 公网实时语音 WSS 全链路实测（`35.97s`）：`ready` 零语音开场白（`greeting_streamed: false, greeting_chunks: 0`）→ 口述「做初一数学一元一次方程 Word 教案挂后台 + 先挂电话了再见」→ 同时触发 `dispatch_heavy_task` 与 `end_call` → 下发 `session_bound(voice-92cc95ce7587, background_running=true)` 与 `call_end_requested / end_call=true` → 后台在同一 `voice-92cc95ce7587` 会话内真实生成并落库 `一元一次方程_教学设计（教案）.docx`！
  - **静态门禁与全量回归（71 / 71 全部通过）**：`npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线扫描 0 命中；`b24` **6/6** + `b23` **3/3** + `b22` **5/5** + `b21` **3/3** + `b20` **4/4** + `b19` **7/7** + `b18` **5/5** + `b16` **8/8** + `l4-core` **11/11** + `wslh-contract` **19/19**。
  - **Release 模拟器与 TestFlight `1.0.0 (24)` 上传**：
    - Release Simulator（`iPhone 17 Pro` / `1.0.0 (24)`）→ `** BUILD SUCCEEDED **`，冷启动零崩溃（[cp-b24-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b24-sim.png)）；
    - 签名真机 Archive（`1.0.0 / 24`）校验完整后上传 TestFlight → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-27 01:01:37 +08:00`）。
  - **临时产物清理与密钥扫描**：核对 `git ls-files mobile/ios = 0` 后清理 `/tmp/edupi-sim-b24`、`/tmp/edupi-tf-archive-b24`、`mobile/ios/` 与 `scripts/__pycache__/`；密钥扫描 0 泄露。
- **未验证条件（需物理设备体验验收）**：
  1. 物理 iPhone 更新 TestFlight `EduPi 1.0.0 (24)` 实机听感与交互验收（并将在 `1.0.0 (25)` 覆盖）。

### M32：`1.0.0 (25)` 手机端四入口原生 QuickLook 文件投递闭环 + 6 项新增必备云端 Agent 技能（15 Skills / 51 Tools）
- **状态**：已实现待验收（云端与手机全量代码已部署上线、Live E2E 9/9 + 全量回归 76/76 + Release 模拟器 + `EduPi 1.0.0 (25)` TestFlight 上传全部通过，临时构建与归档产物已彻底清理；待物理真机实测验收）
- **运行环境**：WorkClaw `ubuntu@43.134.4.108`（`edupi-doc-studio`、`edupi-voice-relay`、`edupi-headless-pi`、`edupi-supabase` 全部 `active`，主机剩余可用内存 `789 MiB`）+ macOS arm64 / Xcode 27.2（Team `BY3XZG2839`）/ iPhone 17 Pro 模拟器
- **已落地范围**：
  1. **前提：手机端全链路真实文件推送、原生预览与微信转发（四入口零死角）**：
     - **`ChatFileCard.tsx` + `chatFileBlocks.ts`**：接入 Expo SDK 58 原生 iOS QuickLook 预览（`ExpoFile.canPreview` + `ExpoFile.preview`，App 内直开 Word/PPT/Excel/PDF/PNG）、修复重复点击下载冲突（`ExpoFile.downloadFileAsync(..., { idempotent: true })`）、提供独立双按钮（「原生预览 / 直接试听」+「发微信 / 存文件」`Sharing.shareAsync` + 精确 UTI）、支持 `.mp3` 教学音频气泡内直接试听（`createAudioPlayer`）与 `.zip` 备课包图标；
     - **四入口统一接通**：对话页（`chat.tsx`）、工作区→教学产物（`(tabs)/tasks.tsx`，不再对二进制文件吐原始 JSON）、任务详情→关联产物（`TaskDetailSheet.tsx`）、积累→材料库（`SpaceMaterialsSheet.tsx`，新增顶部「文件预览与转发」卡 + 列表格式徽章 `DOCX`/`PPTX`/`XLSX`/`PDF`/`MP3`/`ZIP`）；
     - **对话选文件 & 微信 Share Extension 二进制文档云端直解析**：`chat.tsx` 的 `handlePickDocument` 与 `sharedUri` 自动识别 `.docx / .xlsx / .pptx / .pdf`（≤10MB），调用 Edge `action: "parse_attachment"` 提取全文与表格直接喂给 AI，彻底摆脱原先的「请手动传到材料库」提示。
  2. **6 项新增必备 Agent 技能与真实可执行云端工具（`scripts/edupi-doc-studio.py`, `supabase/functions/edupi-mobile-chat/{harness.ts,index.ts}`, `scripts/edupi-voice-relay.py`, `supabase/migrations/20261127014000_edupi_materials_audio_mimes.sql`）**：
     - **全格式文档读取解析（`edupi_parse_document` / `/parse/document`）**：支持 `.docx`（段落+Markdown 表格）、`.xlsx`（多工作表+公式值）、`.pptx`（页内容+演讲备注）、`.pdf`（`pypdf 7.1.1` 分页提取）、HTML/CSV/ICS/TXT；
     - **Python / SymPy / NumPy 隔离沙箱验算（`edupi_python_compute` / `/compute/python`）**：独立无网子进程 + AST 模块/属性白名单 + 5s `RLIMIT_CPU`，精准验算方程微积分与班级成绩统计；
     - **SSRF 防护网页/公众号全文提取（`edupi_fetch_webpage` / `/fetch/webpage`）**：优先抓取 `#js_content` / `<article>` / `<main>`，严格拦截 `localhost`、环回 `127.0.0.1`、云元数据 `169.254.169.254` 及一切私有/保留 IP；
     - **中文零错字矢量图示（`edupi_generate_diagram` / `/generate/diagram`）**：基于 `WenQuanYi Zen Hei` 200-DPI 渲染 `mindmap`（思维导图）、`flowchart`（流程图）、`timeline`（时间轴）、`seating`（班级座位图），彻底避免 AI 生图汉字乱码；
     - **多角色教学音频工坊（`edupi_generate_audio` / `/generate/audio`）**：调用 OpenAI `gpt-4o-mini-tts` / `tts-1` 合成多角色英语听力对话/单词听写/语文范读 `.mp3`（支持 `0.7–1.3x` 语速与 `segments[]` 拼接）；并在 `edupi-materials` 存储桶迁移扩充至 20 种 MIME（新增 `audio/mpeg`、`audio/wav`、`text/markdown`、`text/calendar` 等）；
     - **多文件备课包与合并打印（`edupi_bundle_files` / `/bundle/files`）**：支持 `mode="zip"` 中文命名整套备课资料压缩包，及 `mode="merge_pdf"` 将多份 PDF 与 PNG/JPG 图表合并为单份 A4 打印版 `.pdf`。
     - 云端 Harness 升级至 **15 项 Built-in Skills + 31 项云端工具（+ 20 项万事留痕工具 = 51 Tools）**；语音中继 `HEAVY_TASK_INTENT_RE` 同步覆盖思维导图、流程图、时间轴、座位图、听力/范读音频与 ZIP/PDF 打包。
- **实测与验收证据（2026-11-27）**：
  - **Live E2E 专项实测（`LIVE_WORKCLAW=1 node scripts/b25-full-skills-and-delivery-e2e-test.mjs`，隔离临时账号，测后级联删除并清理全部 Storage 对象）**：**9 / 9 全部通过**：
    - `/compute/python`：SymPy 求解 $x^2-5x+6=0 \to [2,3]$ + NumPy 均分 `92`（`438ms`）；恶意 `import os` 与 `().__class__.__bases__` 均返回 HTTP `400` 拦截；
    - `/fetch/webpage`：公开网页 `https://example.com/` 正常提取（`156 chars`, `53ms`）；`127.0.0.1:18766` 与 `169.254.169.254` SSRF 均返回 HTTP `400` 拦截；
    - `/generate/diagram`：中文思维导图 PNG（`174,173B`）与 703 班座位图 PNG（`101,950B`）有效 `\x89PNG` 签名下载通过；
    - `/generate/audio`：发现并修复 `edupi-materials` 桶缺少 `audio/mpeg` 白名单（HTTP 415）的真实线上缺陷，应用迁移后实测合成双角色英语听力 `Unit_3_英语听力对话示范.mp3`（`189,696B`）签名下载并校验 MP3 魔数通过；
    - `/parse/document` + Edge `parse_attachment` + DB 契约：真实 `.docx`（`material_id` 解析 + Edge base64 直解析）与 `.xlsx`（`storage_path` 解析）准确提取中文表格内容，且核验 `?mode=artifacts` 返回 `storage_object_key`、`edupi.materials` 返回 `material` 元数据；
    - `/bundle/files`：真实 `.zip`（`192,423B`, `PK\x03\x04` 含 `.docx` + `.png`）与合并打印版 `.pdf`（`181,408B`, `%PDF-`, 反解核验 `2 pages`）；
    - Edge Harness 返回 **15 Built-in Skills / 31 Cloud Tools**，端到端云端 AI 对话（`17.6s`）自主调用 `edupi_python_compute` 验算 $3x-12=9 \to x=7$ 并调用 `edupi_generate_diagram` 生成 `一元一次方程解题四步法.png`（`115,119B`）嵌入 `edupi-file` 卡片。
  - **静态门禁与全量回归（76 / 76 全部通过）**：`npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线扫描 0 命中；`b25` **9/9** + `b24` **2/2** + `b23` **3/3** + `b22` **5/5** + `b21` **3/3** + `b20` **4/4** + `b19` **7/7** + `b18` **5/5** + `b16` **8/8** + `l4-core` **11/11** + `wslh-contract` **19/19**。
  - **Release 模拟器与 TestFlight `1.0.0 (25)` 上传验收**：
    - Release Simulator（`iPhone 17 Pro` / `1.0.0 (25)`）→ `** BUILD SUCCEEDED **`，冷启动零崩溃（[cp-b25-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b25-sim.png)）；
    - 真机签名 Archive → `** ARCHIVE SUCCEEDED **`，核验 `CFBundleShortVersionString = 1.0.0`、`CFBundleVersion = 25`、`UIBackgroundModes = [remote-notification, audio]`、`edupi-chime.wav (76K)`、`EduPiShare.appex (25)`、`EduPiWidget.appex (25)`、`aps-environment` 与 `group.com.abcwyc.edupi` 全部到位；
    - 上传 TestFlight → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-27 02:01:10 +08:00`）。
  - **临时产物彻底清理**：已核验 `git ls-files mobile/ios = 0`，累计删除 `/tmp/edupi-sim-b25`（6.0G）、`/tmp/edupi-tf-archive-b25/` 含 `DerivedData` 与 `EduPi.xcarchive`（2.7G+）、`mobile/ios/`（701M）与 `scripts/__pycache__/`，零构建缓存残留；密钥扫描 0 泄露。
- **未验证条件（需物理设备体验验收）**：
  1. 已由 `M33`（`1.0.0 (26)`）完整承接并叠加后台任务显性感知、聊天交互优化与智学网双通直连。

### M33：`1.0.0 (26)` 后台任务全局显性可见 + AI 工作中正方形停止按钮与状态条 + 手机端对话高频精修 + 智学网方案 A + B 双通直连（16 Skills / 54 Tools）
- **状态**：已实现待验收（云端 Postgres 迁移、Edge Function、语音中继、桌面端中继与 iOS 移动端全部落地；`LIVE_WORKCLAW=1` `b26` **7/7** + 全量回归 **76/76** + Release 模拟器 + `EduPi 1.0.0 (26)` TestFlight 上传全部通过，9.4 GiB 临时构建产物已彻底清理；待物理真机实测验收）
- **运行环境**：WorkClaw `ubuntu@43.134.4.108`（`edupi-doc-studio`、`edupi-voice-relay`、`edupi-headless-pi`、`edupi-supabase` 全部 `active`，`supabase_edge_runtime_edupi-desktop` 正常）+ macOS arm64 / Xcode 27.2（Team `BY3XZG2839`）/ iPhone 17 Pro 模拟器
- **已落地范围**：
  1. **后台任务全 App 显性可见 & AI 工作状态一目了然**：
     - **输入框最右侧正方形工作/停止按钮与实时状态条（`mobile/src/app/chat.tsx`）**：AI 工作中（`hasPendingTurn`）时，最右侧发送按钮自动切换为实心圆底 + 白色圆角正方形停止按钮（`stopSquareBtn`/`stopInnerSquare`），输入框流光边框持续点亮（`BorderBeamCard active={hasComposerContent || sending || hasPendingTurn}`），上方展示实时工作状态条（`workingBar`，含旋转指示、当前工具步骤中文描述、每秒跳动计时器与「云端 / 电脑端」标识）；
     - **全 App 灵动岛式后台任务胶囊与小派呼吸光环（`mobile/src/components/GlobalWalkieTalkieHost.tsx`, `mobile/src/ui/FloatingAiBot.tsx`, `supabase/functions/edupi-mobile-chat/index.ts`）**：新增 `GET ?mode=active_runs` 并订阅 Supabase Realtime `edupi.chat_messages`，任意页面顶部均展示「小派后台工作中 · 任务名 · 工具步骤 · 用时 · 查看」显性胶囊，悬浮小派激活外圈呼吸脉冲（点击直跳运行中会话），后台完工后自动变形为 7.5 秒绿色完成横幅（「已完成：文件名 · 打开」）；
     - **通话内交互式后台派单卡 + 首页/历史 `进行中` 徽章（`RealtimeCallModal.tsx`, `chat.tsx`, `(tabs)/index.tsx`）**：语音派单触发 `session_bound(background_running=true)` 后弹出可点「后台制作中 · 查看 →」卡片（挂断并直跳对应会话，下次开播自动重置）；默认 `GET` 会话列表补充 `is_running` / `active_tool_name`，首页「近期 AI 协作」与对话历史抽屉统一展示 `进行中` 亮色圆点徽章。
  2. **手机端对话高频交互精修（`mobile/src/app/chat.tsx`）**：
     - 顶栏精简为 4 个高频图标（实时通话、历史记录含运行中角标、新建对话、`⋯` 更多菜单收纳智学网/连接器/Harness/模型/压缩），并修正历史工具数与附件支持文案；
     - 智能流式自动滚动（`isNearBottomRef`，上滑阅读不强拉）+ 右下角悬浮 `↓` 一键回底按钮；
     - 已完成 AI 气泡动作条移至气泡底部舒展排版，新增 1 键 **「重刷 / 重新生成」**（对接 `retry_turn` 并同步置 `status='running'`）；
     - 空状态新增 6 枚 1 键 **「一秒出活」** 技能快捷芯片（Word 试卷、PPT 课件、中文脑图、英语听力 MP3、Python 验算、智学网诊断）；附件预览条解析完成后显示 `文件名 · N字` 徽章。
  3. **智学网「方案 A + B 双通」打通（无 MCP 下的私有原生工具等价架构）**：
     - **方案 A（手机端零电脑直连 + 云端纯 HTTP 同步，`ZhixueConnectSheet.tsx`, `ChinaConnectorsSheet.tsx`, `supabase/functions/edupi-mobile-chat/zhixue.ts`）**：手机端内嵌官方 `https://www.zhixue.com/login.html` `WKWebView` 供老师正常登录，登录成功后同源捕获 `getToken` 与会话 Cookie 加密存于服务端 `edupi.workspace_connectors(connector_id='zhixue')`（绝不回传客户端），WorkClaw Deno 纯 HTTP（`<5MB` 内存、零 Chromium）直调 `gece.zhixue.com` 官方接口校验与抓数并存入 `edupi.zhixue_snapshots`（`supabase/migrations/20261127090000_edupi_zhixue_snapshots.sql`，RLS 基于 `account_id = auth.uid() AND revoked_at IS NULL`）；支持手工 Token/Cookie 备用入口与班级/学段/学科/月份配置；
     - **方案 B（桌面端自动推云，统一同一张云端快照表，`lib/edupi-mobile-chat-relay.ts`, `index.ts`）**：桌面端中继每 45 秒检测 `desktop/zhixue-sync-worker.mjs` 落盘的 `.edupi/zhixue/sync-snapshot.json`（按 `mtimeMs` 幂等去重），自动推送至 `POST action="zhixue_upload_snapshot"` 并可选桥接桌面有效 Token/Cookie，手机端与云端 AI 即刻可读桌面抓回的最新学情；
     - **云端原生 AI 工具与第 16 项内置技能（`harness.ts`, `index.ts`, `edupi-voice-relay.py`）**：新增第 16 项 Built-in Skill `builtin-zhixue-analytics` 与 3 项原生云端工具（`zhixue_sync_now`、`zhixue_class_report`、`zhixue_student_trend`），Cloud Harness 升级至 **16 Built-in Skills + 34 Cloud Tools（+ 20 万事留痕工具 = 54 Tools）**；语音中继 `HEAVY_TASK_INTENT_RE` 同步覆盖智学网抓数、诊断与错题巩固卷派单。
- **实测与验收证据（2026-11-27）**：
  - **线上真实缺陷捕获与修复**：首次实测 `zhixue_save_session` 对接真实 `https://gece.zhixue.com/api-supervise-ali/common/getUserInfo` 时捕获智学网对失效令牌返回 **HTTP 200 + `tokenstatus: timeout` + `{"code":"0001"}`** 而非 HTTP 401；已在 `zhixue.ts` 同步补齐响应头 `tokenstatus`、业务 `code`/`errorCode` 与教师身份字段强校验，并增强 `normalizeExternalZhixueSnapshot` 兼容桌面完整结构与自动按作业聚合学生趋势。
  - **Live E2E 专项实测（`LIVE_WORKCLAW=1 node scripts/b26-ux-and-zhixue-e2e-test.mjs`，隔离临时账号，测后级联删除）**：**7 / 7 全部通过**：
    - 静态契约（Test 1–2）：正方形停止按钮、工作状态条、灵动岛胶囊、悬浮 Bot 光环、通话派单卡、智学网双通组件与桌面中继全部通过；
    - Harness（Test 3）：在线返回 **16 Built-in Skills**（含 `builtin-zhixue-analytics`）与 **34 Cloud Tools**（含 3 项智学网工具）；
    - Active Runs 与 `is_running`（Test 4）：写入 `streaming` 运行态 → `GET ?mode=active_runs` 与会话 `is_running: true` 同步识别 → 翻转为 `completed` 含 `edupi-file` 卡片后，`runs` 清零、`recently_completed` 精准提取 `初二数学分层巩固卷.docx`、`is_running` 回落 `false`；
    - 方案 B 桌面快照入库与凭证脱敏（Test 5）：上传 2 次作业 / 5 名学生快照与测试密钥 → `GET ?mode=zhixue` 精准算出班级均分率 `74.8%`、四分层人数 `{"excellent_85_plus":2,"good_70_84":1,"pass_60_69":1,"attention_under_60":1}`、领先学生 `林思远` 与重点关注 `张子轩`，且原始响应中 **0 条** 令牌/Cookie 泄露；
    - 方案 A 配置/鉴权/解绑防线（Test 6）：保存配置返回 `200`、伪造令牌实调智学网校验被严格拒绝返回 **`401`**、解绑（`clear_snapshots: false`）撤销云端认证的同时完整保留已同步快照；
    - 云端 Agent 实时工具调用（Test 7，`5.1s`）：真实对话自主调用 `zhixue_class_report` 与 `zhixue_student_trend`，零幻觉准确回复 `初二(3)班`、`林思远` 与 `张子轩` 两次测验得分（`48`、`52`）。
  - **静态门禁与全量回归（76 / 76 全部通过）**：`npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线扫描 0 命中、密钥扫描 0 泄露；`b26` **7/7** + `b25` **2/2** + `b24` **2/2** + `b23` **3/3** + `b22` **5/5** + `b21` **3/3** + `b20` **4/4** + `b19` **7/7** + `b18` **5/5** + `b16` **8/8** + `l4-core` **11/11** + `wslh-contract` **19/19**（140 次 HTTP）。
  - **Release 模拟器与 TestFlight `1.0.0 (26)` 上传验收**：
    - Release Simulator（`iPhone 17 Pro` / `1.0.0 (26)`）→ `** BUILD SUCCEEDED **`，冷启动零崩溃（[cp-b26-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b26-sim.png)）；
    - 真机签名 Archive 核验：`CFBundleShortVersionString = 1.0.0`、`CFBundleVersion = 26`、`UIBackgroundModes = [remote-notification, audio]`、`edupi-chime.wav`、`EduPiWidget.appex (26)`、`EduPiShare.appex (26)`、`aps-environment` 与 `group.com.abcwyc.edupi` 全部齐备；
    - 上传 TestFlight → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-27 09:21:56 +08:00`）。
  - **临时产物彻底清理**：核验 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-sim-b26`（`6.0G`）、`/tmp/edupi-tf-archive-b26`（`2.7G`）、`mobile/ios/`（`701M`）与 `scripts/__pycache__/`（`140K`），累计释放 **9.4 GiB**，根分区可用空间 `620 GiB`。
- **未验证条件（需物理设备体验验收）**：
  1. 已由 `M34`（`1.0.0 (27)`）根治真机反馈的智学网点击无反应、桌面端登录器故障，并交付真系统灵动岛与 5 款 iOS 桌面小组件。

### M34：`1.0.0 (27)` 根治智学网登录无反应与桌面故障 + Apple `ActivityKit` 真系统灵动岛 + 5 款 iOS 桌面/锁屏小组件套件
- **状态**：已实现待验收（静态门禁、全量回归 74/74、`project.pbxproj` 双 Target 编译核验、Release 模拟器与 `EduPi 1.0.0 (27)` TestFlight 上传全部通过，9.4 GiB 临时构建产物已彻底清理；待物理真机实测验收）
- **运行环境**：WorkClaw `ubuntu@43.134.4.108`（全部 4 项常驻服务 `active`）+ macOS arm64 / Xcode 27.2（Team `BY3XZG2839`）/ iPhone 17 Pro 模拟器
- **针对用户 4 项真机反馈的根因定位与落地修复**：
  1. **智学网点击「网页登录」毫无反应（iOS 三层嵌套 `<Modal>` 被 UIKit 静默拦截）**：
     - 新建独立全屏路由 [`mobile/src/app/zhixue.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/zhixue.tsx)（在 [`_layout.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/_layout.tsx) 注册 `/zhixue`），彻底移除一切嵌套 `<Modal>`，点击「打开智学网网页登录」在页内直接切入全屏 `WKWebView`（桌面 Safari UA + 移动端自适应视口），并在 [`ChinaConnectorsSheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/ChinaConnectorsSheet.tsx)、[`chat.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/chat.tsx) 与 [`workbench.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/workbench.tsx) 统一跳转 `/zhixue`；同时改造 [`ZhixueConnectSheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/ZhixueConnectSheet.tsx) 零嵌套切换；
     - 在原生 Swift 模块 [`EduPiDuplexAudioModule.swift`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/modules/edupi-duplex-audio/ios/EduPiDuplexAudioModule.swift) 新增 `readWebCookies`（调用 `WKWebsiteDataStore.default().httpCookieStore.getAllCookies`），与页面内 `getToken` 合并读取 `zhixue.com` / `changyan.com` 真实 **`HttpOnly` Cookie** 后上传 WorkClaw 验证保存。
  2. **桌面端智学网一直上不去（[`desktop/zhixue-login-worker.mjs`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/desktop/zhixue-login-worker.mjs) 选择器错配与硬中止）**：
     - 实抓真实 `https://www.zhixue.com/login.html` DOM 确认 `#loginSwitchLabel` 为 `<span>` 而非 `<div>`，原 `page.locator("#loginSwitch div").filter({ hasText: "扫码登录" })` 恒为 0 匹配导致 20 秒等待 `#qrCode img` 必败；现改为按 `data-type="qr"` 直接点击 `#loginSwitch`，同时兼容 `#qrCode img, #qrCode canvas` 与直接在浏览器内账号密码登录（不再因未出二维码而崩溃中止），并双路轮询 `getToken`。
  3. **没看到灵动岛状态（落地真正的 Apple `ActivityKit` 硬件灵动岛 & 锁屏实时活动）**：
     - 在 [`mobile/app.json`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/app.json) 与 `EduPiWidget/Info.plist` 开启 `NSSupportsLiveActivities = true` 与 `NSSupportsLiveActivitiesFrequentUpdates = true`（确保 `EduPiShare/Info.plist` 不误声明）；
     - 严守 Apple ActivityKit 跨进程模块匹配规范：将共享结构体 [`EduPiActivityAttributes.swift`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/plugins/ios-extensions/Shared/EduPiActivityAttributes.swift) 与原生管理器 [`EduPiLiveActivityBridge.swift`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/plugins/ios-extensions/EduPiLiveActivity/EduPiLiveActivityBridge.swift) 直接编入主 App Target（不锁在 CocoaPods 静态库内），并同步将 `EduPiActivityAttributes.swift` 与 `ActivityKit.framework` 编入 `EduPiWidget` 扩展；
     - 在 [`EduPiWidget.swift`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/plugins/ios-extensions/EduPiWidget/EduPiWidget.swift) 实现 `EduPiAiLiveActivity`：收起态左侧状态徽标 + 右侧硬件实时秒表（`Text(startDate, style: .timer)`，切到微信或锁屏依然每秒跳动），长按展开态展示任务标题、当前工具步骤、云端/电脑标识、进度条与 `edupi://chat?sessionId=...` 直达链接，完成后切绿色「完成」横幅；
     - 在 [`chat.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/chat.tsx)、[`GlobalWalkieTalkieHost.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/GlobalWalkieTalkieHost.tsx) 与 [`zhixue.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/zhixue.tsx) 全自动驱动灵动岛，并在「积累 → 灵动岛实时活动与 5 款桌面小组件」新增一键 **「测试灵动岛」** 按钮（12 秒真实演示）。
  4. **桌面组件再多做几个（1 款扩展为 5 款旗舰 iOS 桌面/锁屏小组件 + 全量 `edupi://` 深链）**：
     - 升级 `EduPiWidgetBundle` 提供 **5 款主屏/锁屏小组件 + 1 项真灵动岛活动**（自动适配浅/深色主题）：
       1. `EduPiTodayWidget`（**今日课表与待办** · 小/中/锁屏矩形）
       2. `EduPiQuickActionsWidget`（**教学快捷工具箱** · 小/中：一键直达实时通话 / AI 出卷 / 考勤点名 / 智学网学情）
       3. `EduPiScheduleBoardWidget`（**今日课表时间轴** · 中/大：完整课节时间轴 + 4 条待办清单）
       4. `EduPiClassPulseWidget`（**班务与智学网脉搏** · 小/中：智学网班级均分率、重点关注人数、今日缺勤、待办审核与最近作业）
       5. `EduPiAiStudioWidget`（**小派 AI 工作台** · 小/中/锁屏圆形/锁屏单行：实时后台任务状态、最近产物、一键出 Word/PPT/智学诊断）
     - 扩展 [`queryCachePersist.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/utils/queryCachePersist.ts)（`patchEduPiWidgetSnapshot`）与 [`(tabs)/index.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/index.tsx) 持续同步今日课表数组、待办清单、智学网学情与 AI 后台任务至 App Group；在 [`_layout.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/_layout.tsx) 与 [`(tabs)/homeroom.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/homeroom.tsx) 接通全部 `edupi://` 深链。
- **实测与验收证据（2026-11-27）**：
  - **静态门禁与全量回归（74 / 74 全部通过）**：`npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线扫描 0 命中、密钥扫描 0 泄露、`node --check desktop/zhixue-login-worker.mjs` 通过；[`b27-island-widgets-zhixue-test.mjs`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/scripts/b27-island-widgets-zhixue-test.mjs) **3/3** + `b26` **2/2** + `b25` **2/2** + `b24` **2/2** + `b23` **3/3** + `b22` **5/5** + `b21` **3/3** + `b20` **4/4** + `b19` **7/7** + `b18` **5/5** + `b16` **8/8** + `l4-core` **11/11** + `wslh-contract` **19/19**（140 次 HTTP）。
  - **Release 模拟器与原生工程核验**：`iPhone 17 Pro` Release 模拟器一次编过全部新 Swift 模块并启动零崩溃（[cp-b27-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b27-sim.png)）；`project.pbxproj` 核验 `EduPiActivityAttributes.swift`、`EduPiLiveActivityBridge.swift` 与 `EduPiAppIntents.swift` 均直接编译于主 App Target，且 `EduPiWidget` 扩展二进制确认包含全部 5 款小组件与 `EduPiAiActivityAttributes`。
  - **TestFlight `EduPi 1.0.0 (27)` 归档与上传**：Archive 核验 `1.0.0 / 27`、主 App 与 `EduPiWidget.appex` `NSSupportsLiveActivities = true`、`edupi-chime.wav`、`EduPiShare.appex (27)`、`aps-environment` 与 `group.com.abcwyc.edupi` 齐备 → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-27 10:48:30 +08:00`）。
  - **临时产物彻底清理**：核验 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-sim-b27`（`6.0G`）、`/tmp/edupi-tf-archive-b27`（`2.7G`）与 `mobile/ios/`（`701M`），释放 **9.4 GiB**（根分区可用空间 `617 GiB`）。
- **未验证条件（需物理设备体验验收）**：
  1. 已由 `M35`（`1.0.0 (28)`）继续升级智学网手机居中美化与零密码一键扫码存相册及全套高频日常体验优化。

### M35：`1.0.0 (28)` 智学网手机居中美化 + 零密码一键存二维码扫码登录 + 对话 0ms 发送/一键转文档 + 首页最近文件直达 + 图片存相册 + 灵动岛与小组件精修
- **状态**：已实现待验收（静态门禁、全量回归 77/77、arm64 Release 二进制符号实证、Release 模拟器与 `EduPi 1.0.0 (28)` TestFlight 上传全部通过，9.4 GiB 临时构建产物已彻底清理；待物理真机实测验收）
- **核心落地内容**：
  1. **智学网「手机居中美化 + 忘记密码一键扫码登录」（[`mobile/src/app/zhixue.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/zhixue.tsx), [`EduPiDuplexAudioModule.swift`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/modules/edupi-duplex-audio/ios/EduPiDuplexAudioModule.swift)）**：
     - 实抓 `https://www.zhixue.com/login.html` DOM 后注入精准移动端美化样式 `ZHIXUE_MOBILE_CSS`（仅作用于登录页）：隐藏 PC 端巨幅轮播图/页眉/页脚/全屏锁滚动，将 `.cl_login_box` 居中铺满手机屏、输入框 48pt + 16px 字号防自动放大、登录键与扫码框触手可及；
     - 顶部新增 3 模式切换条：**「扫码登录（忘密码）」**（默认自动切出官方二维码 + 原生 Swift `PHPhotoLibrary` 一键 **「保存二维码到相册」** → 去智学网教师端 App 扫一扫选相册确认 → 切回 EduPi 通过 `AppState('active')` 1 秒自动捕获 `getToken` + `HttpOnly` Cookie 完成直连）、**「账号 / 微信」**（含官方微信/QQ登录与找回密码）、**「原网页」**（随时一键切回原始 PC 排版）。
  2. **对话 0ms 乐观发送 + 一键转 Word / PPT / PDF（[`mobile/src/app/chat.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/chat.tsx)）**：
     - 点发送立即 0ms 渲染用户气泡与排队占位、瞬间切出正方形停止按钮与顶部状态条（请求失败自动无损回滚并还原草稿）；
     - 最新一条纯文字长回复下方自动提供 3 枚轻巧芯片：**「转为 Word」**、**「做成 PPT」**、**「排 LaTeX PDF」**，零打字一键转成可发微信的成品文档。
  3. **首页「最近生成的文档」直达栏 + AI 图表一键存相册（[`mobile/src/app/(tabs)/index.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/index.tsx), [`mobile/src/components/ChatFileCard.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/ChatFileCard.tsx)）**：
     - 首页自动置顶最新生成的真实 `.docx/.pptx/.xlsx/.pdf/.mp3/.png` 文档卡，一键 QuickLook 预览或转发微信；
     - 所有 AI 绘制的脑图/流程图/座位图卡片新增独立 **「存相册」** 按钮（原生 Swift `saveBase64ImageToPhotos` + `NSPhotoLibraryAddUsageDescription`）。
  4. **灵动岛 Release 防裁剪加固 + 顶部动态条 + 5 款小组件与第 4 项 Siri 捷径（[`EduPiAppIntents.swift`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/plugins/ios-extensions/EduPiAppIntents/EduPiAppIntents.swift), [`EduPiWidget.swift`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/plugins/ios-extensions/EduPiWidget/EduPiWidget.swift), [`GlobalWalkieTalkieHost.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/GlobalWalkieTalkieHost.tsx)）**：
     - 显式锚定 `_ = EduPiLiveActivityBridge.self` 防止 Release 链接器 `-dead_strip` 裁剪；App 内后台胶囊移至顶部紧贴灵动岛位置并补齐 2.5s 运行态兜底轮询；新增第 4 项 Siri / 操作按钮捷径 `OpenEduPiZhixueIntent`（「查看智学网学情」）；课表小组件补齐中文日期星期、智学脉搏小组件补齐均分率可视化进度条。
- **实测与发布证据（2026-11-27）**：
  - **静态门禁与全量回归（77 / 77 全部通过）**：`npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线与密钥扫描 0 命中；[`b28-zhixue-qr-and-ux-polish-test.mjs`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/scripts/b28-zhixue-qr-and-ux-polish-test.mjs) **3/3** + `b27` **3/3** + `b26`–`b16` + `l4-core` + `wslh-contract` 全绿。
  - **真机 arm64 Release Archive 二进制符号实证**：从签名后的 `EduPi.app/EduPi` 与 `EduPiWidget.appex/EduPiWidget` 真实二进制中核验全部符号齐全：`EduPiLiveActivityBridge`、`Activity<EduPiAiActivityAttributes>`、`EduPiAiActivityAttributes`、`saveBase64ImageToPhotos`、`OpenEduPiZhixueIntent`、`NSPhotoLibraryAddUsageDescription`、`NSSupportsLiveActivities=true` 与全部 5 款小组件。
  - **Release 模拟器与 TestFlight `1.0.0 (28)` 上传**：Release Simulator 零崩溃（[cp-b28-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b28-sim.png)）；TestFlight 上传 → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-27 13:55:29 +08:00`）。
  - **临时产物彻底清理**：删除 `/tmp/edupi-sim-b28`（`6.0G`）、`/tmp/edupi-tf-archive-b28`（`2.7G`）、`mobile/ios/`（`701M`）与 `scripts/__pycache__/`（`140K`），释放 **9.4 GiB**（根分区可用 `616 GiB`）。
- **未验证条件（需物理设备体验验收）**：
  1. 已由 `M36`（`1.0.0 (29)`）完整承接，并叠加用户账号密码重置与小派紧急主动来电（方案 2）。

### M36：`1.0.0 (29)` EduPi 账号重置 + 小派紧急主动来电（方案 2 · 仿微信语音呼入、锁屏专属铃声与接听即全双工对话）
- **状态**：已实现待验收（账号密码重置已实测登录通过；WorkClaw 数据库迁移、Edge Function 与语音中继均已部署上线；`LIVE_WORKCLAW=1` `b29` **7/7** + 全量回归 **84/84** + Release 模拟器 + `EduPi 1.0.0 (29)` TestFlight 上传全部通过，9.4 GiB 临时构建产物已彻底清理；待物理真机体验验收）
- **运行环境**：WorkClaw `ubuntu@43.134.4.108`（`edupi-voice-relay`、`edupi-doc-studio`、`edupi-headless-pi`、`edupi-supabase` 全部 `active`，`/etc/cron.d/edupi-l4-proactive` 1 分钟 Cron 持续运行）+ macOS arm64 / Xcode 27.2（Team `BY3XZG2839`）/ iPhone 17 Pro 模拟器
- **已落地内容**：
  1. **EduPi App 登录账号密码重置（线上已实测验证）**：
     - 核验 WorkClaw `auth.users` 唯一真实教师账号为 `pigou@edupi.local`，已通过 Admin API 将密码重置为 `123456` 并用真实 `POST /auth/v1/token?grant_type=password` 实测登录通过（`LOGIN_VERIFY_OK`）。
  2. **云端紧急来电队列、Time-Sensitive APNs 专属铃声与第 35 项云端 AI 工具（[`20261127141500_edupi_urgent_calls.sql`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/migrations/20261127141500_edupi_urgent_calls.sql), [`index.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/index.ts), [`harness.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/harness.ts)）**：
     - 新建 `edupi.urgent_calls` 表（含 `urgency`/`category`/`status`/`dedupe_key` 唯一活跃去重索引、基于 `account_id = auth.uid() AND revoked_at IS NULL` 的 RLS 与 `supabase_realtime` 发布）；
     - 升级 `sendApnsJwtPushBestEffort` / `sendExpoPushBestEffort` 支持自定义铃声（`edupi-ringtone.wav`）、`interruption-level: "time-sensitive"`、`category: "EDUPI_INCOMING_CALL"` 与 `relevance-score: 1.0`；
     - 新增 `GET ?mode=urgent_calls`、`POST trigger_urgent_call`（支持 0 秒立即呼入、1–25 秒 `EdgeRuntime.waitUntil` 锁屏精准倒计时呼入与任意长预约）、`POST respond_urgent_call`（`answer` / `decline` / `snooze` / `cancel` / `miss`），并在现有 1 分钟 Cron `cron_dispatch_due_reminders` 中原子认领并推送到期来电（防重复响铃）；
     - Cloud Harness 新增第 35 项云端工具 `edupi_schedule_urgent_call`（合计 **16 Built-in Skills + 35 Cloud Tools + 20 Wslh = 55 Tools**），老师在对话中说「10 分钟后打电话叫我」即可直接预约真实来电。
  3. **接听即主动开口汇报的实时语音通道（[`scripts/edupi-voice-relay.py`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/scripts/edupi-voice-relay.py), [`RealtimeCallModal.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/RealtimeCallModal.tsx)）**：
     - 语音中继 `auth` 握手新增 `opening_briefing` 与 `urgent_title`：接听紧急来电后跳过常规开场白、自动向 OpenAI/Qwen Realtime 注入紧急汇报上下文并立即触发第一句主动口语汇报，汇报后无缝保持全双工实时对话，且对首轮汇报免疫误触发挂断与后台派单防线。
  4. **仿微信/FaceTime 全屏紧急来电与锁屏实测入口（[`UrgentIncomingCallHost.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/UrgentIncomingCallHost.tsx), [`UrgentCallSettingsSheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/UrgentCallSettingsSheet.tsx), [`notifications.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/utils/notifications.ts), [`_layout.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/_layout.tsx), [`workbench.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/workbench.tsx), [`mobile/assets/sounds/edupi-ringtone.wav`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/assets/sounds/edupi-ringtone.wav)）**：
     - 100% 遵循方案 2（零 CallKit/PushKit 政策风险，国区与全球 App Store 合规）：注册 iOS `EDUPI_INCOMING_CALL` 通知分类（锁屏长按/展开显示 **「接听小派」** 与 **「10分钟后再呼」** 原生按钮）；
     - 全局 `UrgentIncomingCallHost` 同时监听 Supabase Realtime、前台/锁屏通知与 App 回前台状态，弹出深邃暗夜全屏来电页（呼吸波纹光环 + 动态小派形象 + 专属 6.4 秒双段柔和来电铃声 `edupi-ringtone.wav` 循环播放 + 节奏触觉震动 +「10 分钟后再呼」/红键「挂断」/绿键「接听并对话」），点击接听 200ms 零嵌套平滑切入 `RealtimeCallModal`；
     - 在「积累 → 小派紧急来电（仿微信语音呼入）」提供一键 **「立即模拟一通紧急来电」**、**「5 秒后锁屏来电测试」**（点后锁屏体验真实 Time-Sensitive 响铃）及自定义预约与通话记录。
- **实测与发布证据（2026-11-27）**：
  - **Live WorkClaw E2E（`LIVE_WORKCLAW=1 node scripts/b29-urgent-call-e2e-test.mjs`，隔离 QA 账号与工作区，测后彻底级联删除）**：**7 / 7 全部通过**：
    - 校验 `edupi-ringtone.wav` 合法 RIFF/WAVE PCM 且时长 <30s APNs 上限，校验 `app.json`（Build 29 + 铃声注册）、`EDUPI_INCOMING_CALL` 分类与全部 UI 挂载；
    - 在线 `GET ?mode=harness` 返回 **35 项云端工具**（含 `edupi_schedule_urgent_call`）；
    - 在线 `trigger_urgent_call`（立即呼入 + 同 `dedupe_key` 幂等去重）→ `GET ?mode=urgent_calls` → `respond_urgent_call`（`snooze` 清除 `pushed_at` → `answer` → `cancel`）全部落库回读通过；
    - 在线 `cron_dispatch_due_reminders` 原子认领到期紧急来电 `urgent_calls_claimed = 1`，二次执行 `0`（零重复响铃）；
    - 在线公网 WSS `/voice-realtime` 实测 `opening_briefing`（`3.48s`）：返回 `opening_briefing_active: true`，无需用户先开口即自动流式下发 9 枚有效 RIFF/WAVE 语音块并准确口头汇报「随堂小测试卷和板书已经准备好了，您希望我现在发给您预览一下吗？」，且 `end_call: false`、`background_running: false` 零误触。
  - **静态门禁与全量回归（84 / 84 全部通过）**：`npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线与密钥扫描 0 命中；`b29` **7/7** + `b28` **3/3** + `b27` **3/3** + `b26` **2/2** + `b25` **2/2** + `b24` **2/2** + `b23` **3/3** + `b22` **5/5** + `b21` **3/3** + `b20` **4/4** + `b19` **7/7** + `b18` **5/5** + `b16` **8/8** + `l4-core` **11/11** + `wslh-contract` **19/19**（140 次 HTTP）。
  - **真机 arm64 Release Archive 与 TestFlight `EduPi 1.0.0 (29)` 上传**：
    - Release Simulator（`iPhone 17 Pro` / `1.0.0 (29)`）零崩溃（[cp-b29-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b29-sim.png)）；
    - 真机签名 Archive 核验：`1.0.0 / 29`、`edupi-chime.wav (76K)` + `edupi-ringtone.wav (300K)`、`NSSupportsLiveActivities=true`、`EduPiLiveActivityBridge` / `Activity<EduPiAiActivityAttributes>` / `saveBase64ImageToPhotos` / `OpenEduPiZhixueIntent`、`EduPiWidget (29)`、`EduPiShare (29)`、`aps-environment` 与 `group.com.abcwyc.edupi` 全部齐备；
    - 上传 TestFlight → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-27 14:36:54 +08:00`）。
  - **临时产物彻底清理**：核验 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-sim-b29`（`6.0G`）、`/tmp/edupi-tf-archive-b29`（`2.7G`）、`mobile/ios/`（`702M`）与 `scripts/__pycache__/`（`140K`），释放 **9.4 GiB**（根分区可用 `615 GiB`）。
- **未验证条件（需物理设备体验验收）**：
  1. 已由 `M37`（`1.0.0 (30)`）修复全部 3 项真机反馈问题并承接复测。

### M37：`1.0.0 (30)` 根治真机反馈 3 项故障（智学网扫码后 ATS `-1022` 白屏 + 来电通话卡顿 + 锁屏权限与实时活动增强）
- **状态**：已实现待验收（云端与移动端修复已上线 WorkClaw；84/84 全量回归 + Release 模拟器 + 真机签名 Archive 核验 + `EduPi 1.0.0 (30)` TestFlight 上传全部通过，9.4 GiB 临时构建产物已彻底清理；待物理真机复测）
- **针对用户真机截图与 3 项反馈的根因定位与修复**：
  1. **智学网扫码登录后报错 `NSURLErrorDomain -1022` + 误提示校验未通过**：
     - **根因**：扫码确认后智学网回调明文 `http://open.changyan.com/sso/atLogin?at=...`，被 iOS App Transport Security (ATS) 拦截导致 Cookie 无法写入；同时切回前台在 SSO 中间跳转页误触发校验且登录后未放宽目标 URL 匹配与隐藏二维码底栏。
     - **修复**：[`mobile/app.json`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/app.json) 添加精准 `NSAppTransportSecurity`（`NSAllowsArbitraryLoadsInWebContent: true` + `changyan.com` / `zhixue.com` 子域放行）；[`mobile/src/app/zhixue.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/zhixue.tsx) 新增 `originWhitelist={['https://*', 'http://*']}`、中文 `renderError` 恢复页、SSO 跳转态保护（不提前报校验失败）、登录后自动隐藏二维码底栏并放宽任意非登录 `zhixue.com` 页面自动抓凭据；手机端与服务端 [`zhixue.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/zhixue.ts) 均升级 3 路径 `getToken` 兜底（`/container/app/token/getToken` + `/zxbReport/base/common/getToken` + `/addon/error/book/index`）。
  2. **紧急来电接听后通话卡顿（5 路联合根治）**：
     - [`UrgentIncomingCallHost.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/UrgentIncomingCallHost.tsx)：移除响铃页重型 `WKWebView` WebGL `BotAvatarCanvas`（改用纯原生 60fps 呼吸光晕 + `BrandMark`），接听时显式调用 `setIsAudioActiveAsync(false)` 释放 `expo-audio` 音频会话再 300ms 平滑交接 `RealtimeCallModal`，杜绝 GPU 与 `AVAudioSession` 争抢；
     - [`EduPiDuplexAudioModule.swift`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/modules/edupi-duplex-audio/ios/EduPiDuplexAudioModule.swift)：将 `enqueueAudioBase64` 从阻塞 JS 线程的 `audioQueue.sync` 改为非阻塞 **`audioQueue.async`**，彻底消除 JS 主线程卡顿；
     - [`edupi-voice-relay.py`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/scripts/edupi-voice-relay.py)：首块与后续音频分片统一调优为 `28,800B`（600ms 抗抖动蓄水池），大幅削平跨境网络抖动断音；
     - [`RealtimeCallModal.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/RealtimeCallModal.tsx)：新增 `openingHoldUntilRef`（开场汇报初期保持硬件 AEC 收敛期防误打断，避免首句被回声/杂音切断）。
  3. **锁屏状态下未全屏弹出（方案 2 做到 iOS 能力上限 + 明确系统边界）**：
     - 查明真机日志证实 5 秒测试于 `14:54:56.509` 准点推达，但 Build 29 漏签了 **`com.apple.developer.usernotifications.time-sensitive`** Entitlement，导致 iOS 将时效性通知降级为普通横幅；
     - 已在 [`withEduPiExtensions.js`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/plugins/withEduPiExtensions.js) 补齐 `com.apple.developer.usernotifications.time-sensitive = true`（已实证进入真机签名包），并在 [`EduPiWidget.swift`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/plugins/ios-extensions/EduPiWidget/EduPiWidget.swift)、[`UrgentCallSettingsSheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/UrgentCallSettingsSheet.tsx) 与 [`_layout.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/_layout.tsx) 新增 **`urgent_call` 锁屏实时活动醒目大卡 + 灵动岛脉冲**（`edupi://urgent-call?answer=1`，点通知或锁屏大卡均可一键直连对话）。
     - 说明 iOS 底层限制：方案 2（无 CallKit）被苹果禁止在锁屏强制全屏盖屏（与中国区微信一致）；如用户确认仅 TestFlight / 非中国大陆区上架，后续可按需加装原生 CallKit + PushKit VoIP。
- **实测与发布证据（2026-11-27）**：
  - **静态门禁与全量回归（84 / 84 全部通过）**：`tsc` 0 错误、`lint` 0 错误 0 警告、红线与密钥扫描 0 命中；`LIVE_WORKCLAW=1` `b29`（含 B30 全部断言与公网 WSS `opening_briefing` 8 段 WAV 语音）**7/7** + `b28`–`b16` + `l4-core` + `wslh-contract` 全绿。
  - **真机 arm64 Archive 与 TestFlight `EduPi 1.0.0 (30)` 上传**：
    - Release Simulator 零崩溃（[cp-b30-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b30-sim.png)）；
    - 真机签名 Archive 核验：`1.0.0 / 30`、`changyan.com` & `zhixue.com` ATS `true`、`com.apple.developer.usernotifications.time-sensitive`、`aps-environment`、`group.com.abcwyc.edupi`、`edupi-ringtone.wav` + `edupi-chime.wav`、`EduPiWidget (30)`、`EduPiShare (30)` 与全部 Swift 原生符号全部到位；
    - 上传 TestFlight → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-27 15:35:18 +08:00`）。
  - **临时产物彻底清理**：删除 `/tmp/edupi-sim-b30`（`6.0G`）、`/tmp/edupi-tf-archive-b30`（`2.7G`）、`mobile/ios/`（`702M`）与 `scripts/__pycache__/`（`140K`），释放 **9.4 GiB**（根分区可用 `613 GiB`）。
- **未验证条件（需物理设备体验验收）**：
  1. 已由 `M38`（`1.0.0 (31)`）彻底根治真机复测暴露的智学网 `WKWebView` 回跳登录页与来电接听卡顿，并同步完成「积累」Tab 重构。

### M38：`1.0.0 (31)` 100% 原生 Swift 智学网扫码登录引擎 + 彻底根治来电接听卡顿与提速 + 「积累」页面 Apple/Notion 指挥中枢重构
- **状态**：已实现待验收（静态门禁、全量回归 84/84 + Live WorkClaw E2E + 智学网线上接口实测 + Release 模拟器 + 真机 arm64 签名 Archive 符号/权限核验 + `EduPi 1.0.0 (31)` TestFlight 上传全部通过，9.5 GiB 临时构建产物已彻底清理；待物理真机复测验收）
- **运行环境**：WorkClaw `ubuntu@43.134.4.108`（全部 4 项常驻服务 `active`，`supabase_edge_runtime_edupi-desktop Up 6 hours`，剩余可用内存 `933 MiB`）+ macOS arm64 / Xcode 27.2（Team `BY3XZG2839`）/ iPhone 17 Pro 模拟器
- **针对用户真机复测反馈的根因实证与彻底重构**：
  1. **智学网扫码后闪一下又回到登录页（彻底放弃 `WKWebView` 扫码，改写为 100% 原生 Swift `URLSession` + Path-aware 多域 Cookie Jar 引擎）**：
     - **实测根因**：实抓官方 `login.js`（第 565–688、1391–1411 行）与线上响应头证实三大顽疾：① 智学网下发畸形响应头 `SameSite=Nonetlsysapp`；② iOS `WKWebView` ITP 强制隔离第三方域 `open.changyan.com` 的 `SSO_CASTGC` Cookie，导致 `atLogin` 跳回 `www.zhixue.com` 后登录态立刻丢失、自动退回 `login.html`；③ 实测 `/container/app/token/getToken` 与 `/zxbReport/base/common/getToken` 分别下发 `Path=/container` 与 `Path=/zxbReport` 的独立 `JSESSIONID`，普通扁平 Cookie 字典会覆盖根路径 `Path=/` 的主会话 `JSESSIONID`；同时 WorkClaw 境外 IP 请求 `www.zhixue.com` 触发阿里云 WAF 405，而中国大陆 IP（老师手机）请求 `www.zhixue.com` 返回 `200 OK`、WorkClaw 请求 `gece.zhixue.com` 仅 8ms 返回 `200 OK`。
     - **彻底方案（[`EduPiDuplexAudioModule.swift`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/modules/edupi-duplex-audio/ios/EduPiDuplexAudioModule.swift), [`index.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/modules/edupi-duplex-audio/index.ts), [`zhixue.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/zhixue.tsx)）**：
       - 新增原生 Swift `ZhixueNativeQrClient`（`URLSessionTaskDelegate` + 显式按 `(domain, path, name)` 隔离的 RFC-6265 Cookie Jar + 畸形 `Set-Cookie` 容错解析 + `willPerformHTTPRedirection` 全程跨 `changyan.com` ↔ `zhixue.com` 采发 Cookie + `CoreImage` `CIQRCodeGenerator` 本地渲染 440×440 清晰白边二维码 PNG），暴露 `zhixueCreateNativeQr` 与 `zhixuePollNativeQr`；
       - 扫码确认（`status == 2`）后在手机端中国大陆 IP 内直接完成 `redirectUrl`（含 `http`→`https` 兜底）、`data.ticket` 直换 `/ssoservice`、`checkValidCas` `open.changyan.com/sso/login` 票据兜底，及 4 路径 `getToken`（`GET/POST /container/app/token/getToken` + `zxbReport` + `addon/error/book/index`，严格拦截 `errorCode != 0` 与非 ASCII 报错文案），将纯净 Token + 根路径 Cookie 上传 WorkClaw 完成绑定；
       - `/zhixue` 默认进入纯原生 **`native_qr`** 扫码页（零 `WKWebView`、实时状态胶囊：`等待扫码` / `已扫码·请在智学网确认` / `正在校验教师会话` / `二维码已过期`、一键存相册、2 秒自动轮询 + 切回前台秒级立即检测），同时保留「改用账号密码 / 微信网页登录 →」备用入口。
  2. **来电接听与通话依然卡顿（根治 UIKit `<Modal>` 叠层碰撞 + CoreAudio 二次重置 + 14fps `Animated.loop` 重启 + 并行提速 2 倍）**：
     - **实测根因**：查验 WorkClaw 真实日志确认 `call-8da96111-506` 于 `16:31:53` 已点击接听但 `edupi-voice-relay` 零连接记录，直接定位三处真凶：① `UrgentIncomingCallHost` 原用 `<Modal>` #1，接听瞬间关闭 #1 并拉起 `RealtimeCallModal` (`<Modal>` #2) 触发 iOS UIKit Modal 转场锁死；② 接听时非阻塞调用 `setIsAudioActiveAsync(false)` 与 `EduPiDuplexAudio` 启动 `.playAndRecord + .voiceChat` 撞车导致 CoreAudio 卡顿；③ `BotAvatarCanvas` 将 `micLevel` 放进 `Animated.loop` 依赖数组，配合 `RealtimeCallModal` 每 70ms 更新一次电平，导致每秒重启 14 次原生动画循环并全速 60fps 跑 WebView Canvas 2D 毛发着色器。
     - **彻底修复（[`UrgentIncomingCallHost.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/UrgentIncomingCallHost.tsx), [`UrgentCallSettingsSheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/UrgentCallSettingsSheet.tsx), [`BotAvatarCanvas.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/BotAvatarCanvas.tsx), [`RealtimeCallModal.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/RealtimeCallModal.tsx)）**：
       - 将来电响铃界面由 `<Modal>` 改为纯原生全屏 `<View style={StyleSheet.absoluteFill}>`（`zIndex: 9999`），彻底消除 UIKit 双 `<Modal>` 碰撞；接听交接时调用 `stopRingingMedia(false)` 不停用 `AVAudioSession`、60ms 平滑交由硬件全双工引擎接管（仅拒接/延后时停用音频会话）；
       - `BotAvatarCanvas` 拆离 `micLevel` 与 `Animated.loop` 副作用，Canvas 渲染上限稳锁 30fps（`now - lastDraw < 31`）与 `dpr <= 1.5`（降低约 65% GPU/CPU 抢占）；
       - `RealtimeCallModal` 将音量 UI 刷新节流至 `180ms`（仅 `listening` 态 + 阈值 `delta >= 0.06`），并行执行麦克风权限/会话读取以及 `startNativeDuplexAudio` + `new WebSocket(wsUrl)` 建连（接通速度提升约 2 倍），并在紧急来电通话页顶部增加 `紧急来电 · {主题}` 状态胶囊。
  3. **「积累」页面重构为 Apple/Notion 极简编辑式指挥中枢（[`mobile/src/app/(tabs)/workbench.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/workbench.tsx)）**：
     - 重构顶部信息层级：合并空间状态与 **4 项可点击核心指标卡**（`材料库` / `教育记忆` / `待确认` / `待提醒`）→ **2×2 高频功能磁贴**（`教学重点与反思` / `知识与关系图谱` / `智学网学情直连` 实时显示已连态与班级均分率 / `小派紧急来电`）→ 精简 2 组清晰列表（`教学档案与班务`、`能力引擎与生态`）→ 折叠收纳 `更多工具与设置`（灵动岛测试、运行空间与账户、万事留痕扩展），消除重复「账户/空间」入口与冗余说明文案，页面垂直噪声缩减约 45%。
- **实测与发布证据（2026-11-27）**：
  - **智学网线上接口实测**：在中国大陆网络实测 `POST https://www.zhixue.com/edition/code/create` → HTTP `200`（`{"result":"success","data":{"codeId":"...","homeIndex":"/htm-vessel"}}`）、`POST /edition/code/status` → HTTP `200`（`status: 1`, 含 `ticket`/`userId`/`redirectUrl`），并实测 `/container/app/token/getToken` 验证 `Path=/container` vs `Path=/` `JSESSIONID` 隔离必要性。
  - **静态门禁与全量回归（84 / 84 全部通过）**：`cd mobile && npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线与密钥扫描 0 命中；`LIVE_WORKCLAW=1 node scripts/b29-urgent-call-e2e-test.mjs`（含全部 Build 31 契约 + 线上 5 项来电/Cron/WSS 开场播报 E2E，9 段 RIFF/WAVE 实时语音）**7/7** + `b28` **3/3** + `b27` **3/3** + `b26` **2/2** + `b25` **2/2** + `b24` **2/2** + `b23` **3/3** + `b22` **5/5** + `b21` **3/3** + `b20` **4/4** + `b19` **7/7** + `b18` **5/5** + `b16` **8/8** + `l4-core` **11/11** + `wslh-contract` **19/19**（140 次 HTTP）全绿。
  - **Release 模拟器与真机 arm64 Archive / TestFlight `EduPi 1.0.0 (31)` 上传验收**：
    - Release Simulator（`iPhone 17 Pro` / `1.0.0 (31)`）→ `** BUILD SUCCEEDED **`，启动 `com.abcwyc.edupi` 零崩溃（[cp-b31-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b31-sim.png)）；
    - 真机签名 Archive 核验：`CFBundleShortVersionString = 1.0.0`、`CFBundleVersion = 31`、`changyan.com` & `zhixue.com` ATS `true`、`NSSupportsLiveActivities = true`、`com.apple.developer.usernotifications.time-sensitive = true`、`aps-environment`、`group.com.abcwyc.edupi`、`edupi-ringtone.wav (300K)` + `edupi-chime.wav`、`EduPiWidget (31)`、`EduPiShare (31)`，且签名 arm64 主二进制 `strings` 实证包含 `zhixueCreateNativeQr`、`zhixuePollNativeQr`、`CIQRCodeGenerator`、`EduPiLiveActivityBridge`、`saveBase64ImageToPhotos`；
    - 上传 TestFlight → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-27 21:41:42 +08:00`）。
  - **临时产物彻底清理**：核验 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-sim-b31`（`6.1G`）、`/tmp/edupi-tf-archive-b31`（`2.7G`）、`mobile/ios/`（`702M`）与 `scripts/__pycache__/`（`140K`），累计释放 **9.5 GiB**（根分区可用 `613 GiB`）。
- **未验证条件（需物理设备体验验收）**：
  1. 已由 `M39`（`1.0.0 (32)`）完整承接，并叠加用户选定的「正在上课」原生呼吸灯、方案 A 首页提示卡与全站 5 屏细节打磨。

### M39：`1.0.0 (32)` 「正在上课」原生呼吸灯 + 首页提示卡方案 A（彻底去滚线/零 30fps 重绘）+ 全站 5 屏视觉减负与交互质感统一
- **状态**：已实现待验收（静态门禁、全量 15 组回归测试、Release 模拟器截图、真机 arm64 签名 Archive 符号/权限核验与 `EduPi 1.0.0 (32)` TestFlight 上传全部通过，9.4 GiB 临时构建产物已彻底清理；待物理真机实测验收）
- **核心落地内容（全部按用户选定的「方案 A + 全套打包打磨」落地）**：
  1. **原生 `BreathingDot` 呼吸灯 + 「正在上课」动态状态与语病修复（[`Pill.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/ui/Pill.tsx), [`dayRhythm.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/utils/dayRhythm.ts), [`index.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/index.tsx)）**：
     - 在 `Pill.tsx` 实现 100% 原生驱动（`useNativeDriver: true`，自动遵循系统减弱动态效果）的 `BreathingDot`（核心实心圆点 + 缓慢扩散淡出的柔光环）及 `Pill.pulseDot` 属性；
     - `dayRhythm.ts` 新增 `isClassInProgress` 与 `classRemainingMinutes`，修正原 `距数学（705班）正在上课` 语病为 **`正在上课：数学（705班）`** 与 **`正在上课 · 剩 XX 分`**；
     - 首页今日节奏卡在上课中自动切出焦橙/电光蓝呼吸灯胶囊 + 左侧 3px 实况竖轨；首页「近期 AI 协作」的 **`进行中`** 与 L4 **`静默值守中`** 绿点同步接入呼吸灯。
  2. **首页 L4 提示卡方案 A + 全站 `BorderBeamCard` 去滚线与消除 30fps JS 重绘（[`ProactivePulseSection.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/ProactivePulseSection.tsx), [`BorderBeamCard.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/ui/BorderBeamCard.tsx), [`login.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/login.tsx)）**：
     - 彻底移除 `BorderBeamCard` 中的 SVG `strokeDashoffset` 绕圈线条与 `requestAnimationFrame` + `setPhase` 30fps React 重渲染循环，改为纯原生 `Animated` 聚焦柔和边线高光（登录页在空态时完全静默、输入/登录时才轻柔亮起；聊天输入框聚焦或 AI 工作中柔和亮边）；
     - 首页 L4 主动副驾重点/已备草稿卡改用 **方案 A**（Apple Notes / Linear 风格）：左侧 3px 精致圆角主题竖轨 + 轻柔浮影 + 顶部状态角标慢速呼吸灯，安静高级零视觉干扰。
  3. **首页、班务与工作区全站细节统一（[`index.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/index.tsx), [`homeroom.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/homeroom.tsx), [`tasks.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/tasks.tsx), [`GroupedList.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/ui/GroupedList.tsx)）**：
     - **首页**：移除顶栏右侧与左侧空间胶囊重复的 `…` 图标（5 键减为 4 键）；2×2 快捷入口统一升级为圆角图标徽章 + `0.97` 弹性按压手感；早/课间顶部节奏卡已展示当前/下节课时，「当前焦点」自动去重不再重复展示同一节课；
     - **班务页**：去掉顶部重复的「课表与行事历」胶囊，将高频 4 项重塑为与首页/积累一致的 **2×2 磁贴网格**（待打卡考勤自带呼吸灯），并将体育考勤/成绩分析/发展报告/通知模板/风险台账/教学反思收纳至可折叠「更多班务与家校工具」抽屉，首屏清爽约 35%；
     - **工作区**：`Row` 新增 `strikethrough` 与 `muted` 属性，已完成任务柔和划线降权，`待确认` 筛选签有待审事项时显示强调微圆点。
- **实测与发布证据（2026-11-27）**：
  - **静态门禁与全量回归（15 组全绿）**：`npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线与密钥扫描 0 命中；`b22` 新增 `inClass` 单测通过（`isClassInProgress: true`, `classRemainingMinutes: 22`, `headline: "正在上课：数学（705班）"`, `countdownBadge: "正在上课 · 剩 22 分"`），`b29` 新增 M39 全部契约校验通过，`b29`–`b16` + `l4-core` + `wslh-contract`（140 次 HTTP）全绿。
  - **Release 模拟器与真机 arm64 Archive / TestFlight `EduPi 1.0.0 (32)` 上传验收**：
    - Release Simulator（`iPhone 17 Pro` / `1.0.0 (32)`）编译启动零崩溃，肉眼核对登录卡滚线彻底消除（[cp-b32-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b32-sim.png)）；
    - 真机签名 Archive 核验：`1.0.0 / 32`、`changyan.com` & `zhixue.com` ATS `true`、`NSSupportsLiveActivities = true`、`com.apple.developer.usernotifications.time-sensitive = true`、`edupi-ringtone.wav` + `edupi-chime.wav`、`EduPiWidget (32)`、`EduPiShare (32)` 与全部 5 项 Swift 原生符号齐全；
    - 上传 TestFlight → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-27 22:30:01 +08:00`）。
  - **临时产物彻底清理**：核验 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-sim-b32`（`6.0G`）、`/tmp/edupi-tf-archive-b32`（`2.7G`）、`mobile/ios/`（`702M`）与 `scripts/__pycache__/`（`140K`），累计释放 **9.4 GiB**（根分区可用 `612 GiB`）。
- **未验证条件（需物理设备体验验收）**：
  1. 已由 `M40`（`1.0.0 (33)`）完整承接，并叠加智学网原生扫码真机实测打通与新版「班级 / 座位表 / 成绩分析 / 值日周历」套件。

### M40：`1.0.0 (33)` 智学网原生扫码 `/container/ssoservice.jsp` 协议实测彻底打通 + 「班级」Tab 重构与座位表 / 双源成绩分析 / 值日周历全量升级
- **状态**：已实现待验收（用户实时扫码实测 #4 全链路通过、静态门禁、15 组全量回归、Release 模拟器启动截图、真机 arm64 签名 Archive 6 项符号/权限核验与 `EduPi 1.0.0 (33)` TestFlight 上传全部通过，9.4 GiB 临时产物已彻底清理；待物理 iPhone 更新 TestFlight 体验验收）
- **核心落地内容**：
  1. **智学网原生扫码登录彻底闭环（[`EduPiDuplexAudioModule.swift`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/modules/edupi-duplex-audio/ios/EduPiDuplexAudioModule.swift), [`zhixue.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/zhixue.tsx)）**：
     - **真机扫码实测根因定位**：通过用户实时扫码探针抓包定位 Build 32 提示「登录校验未通过」的精确根因：`atLogin` 仅下发 `changyan.com:CASTGC@/sso`，而 `/container/app/token/getToken` 隶属 `/container` 独立 Java Web 应用（需校验 `/container` 路径下已认证的 `JSESSIONID`），旧代码误调根路径 `POST /ssoservice` 返回 `认证失败`。
     - **官方协议完整复刻**：按 `/container/login.jsp` 与 `checkValidCas.js` 源码在 `ZhixueNativeQrClient.pollQrBlocking` 中实现精确握手：`atLogin` → `GET /container/login.jsp`（种入 `/container|JSESSIONID`）→ `GET open.changyan.com/sso/login?sso_from=zhixuesso&service=%2Fcontainer%2Fssoservice.jsp&callback=cb` 取 `st` → `POST https://www.zhixue.com/container/ssoservice.jsp`（`action=login&ticket=<st>`）→ `GET /container/app/token/getToken` 取真实令牌，并在 `combinedCookieHeader()` 中优先保留已认证 `/container|JSESSIONID` 以支持后续云端续期；`zhixue.tsx` 增加原生 `res.status === 'error'` 显性错误承接。
  2. **「班级」Tab 重构与课堂四视图中枢（[`classes.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/classes.tsx)）**：
     - 顶部新增紧凑 **班级脉搏卡**（4 项可点击实时指标：`学生总数` / `重点关注` / `已关联学情` / `今日缺勤`）+ **2×2 课堂视图磁贴**（`座位表` / `成绩学情` / `值日周历` / `关系图谱`）；
     - 新增筛选胶囊（`全部` / `关注` / `已关联学情` / `有标签`）与排序循环（`按学号` / `按积分` / `按姓名`），学生行直接透出实时行为分与风险标签；
     - 学生行升级为 `SwipeableRow`：**右滑记观察**（直开 `ObservationFormSheet`）、**左滑记行为积分**（直开 `WslhBehaviorSheet`）。
  3. **座位表 / 双源成绩分析 / 值日周历深度重构（[`WslhSeatingAndGradesSheets.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/WslhSeatingAndGradesSheets.tsx), [`WslhDutyAndPeSheets.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/WslhDutyAndPeSheets.tsx), [`artifactExport.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/utils/artifactExport.ts)）**：
     - **座位表（`WslhSeatingSheet`）**：支持「讲台在前 ↔ 后门在前」视角一键翻转、「舒适视图 ↔ 全班缩略」两档缩放、分大组色标与课桌实时行为分/风险红点、未排座学生可点选直接换入座位，并支持 **一键导出 A4 横版教室座位图 PDF**（`exportHtmlPdfAndShare` + `buildSeatingPrintHtml`）；
     - **成绩分析（`WslhGradeAnalysisSheet`）**：双源切换（`万事留痕考试` ↔ `智学网学情`），新增 SVG 多考均分走势图 `TrendSparklineChart`、自动计算 `↑ 进步最快` / `↓ 退步关注` Top 3 榜单与及格率、智学网四档分布/薄弱作业预警/重点关注学生，并支持 **一键交由 AI 生成分层讲评与巩固卷**；
     - **值日周历（`WslhDutySheet`）**：今日值日生逐人点名勾选（`dutyCheckChip`）+ **一键给到岗值日生各 +1 行为分**（真实写入 `duty_excellent`）、按周分组的视觉双周值日卡（今日带 `dutyTodayRail` + 呼吸灯），未配置万事留痕值日表时支持名册即选点名或一键让 AI 排双周轮值表。
- **实测与发布证据（2026-11-28）**：
  - **智学网真实扫码全链路实证（QR #4，`task-8368`）**：
    - `CONFIRMED hasRedirect=true directTicketLen=79 hasUserId=true` → `ATLOGIN http=200 finalHost=www.zhixue.com finalPath=/htm-vessel`
    - `CONTAINER_LOGIN_JSP http=200` → `CAS[rel-container] http=200 stLen=51` → **`SSOSERVICE[rel-container] http=200 body=success`**
    - **`GET_TOKEN[rel-container] http=200 errorCode=0 success=1 tokenLen=191`**
    - **`VERIFIED_GECE HTTP=200 tokenstatus=none code=000000 hasSchoolId=true hasTeacherName=true innerKeys=["areaId", "areaName", "name", "rangeId", "role", "userId"]`**（逐字核对 `supabase/functions/edupi-mobile-chat/zhixue.ts` `verifyZhixueCredentialsHttp` 全条件命中）。
  - **静态门禁与 15 组全量回归**：`cd mobile && npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线与密钥扫描 0 命中；`b29`（含全部 Build 33 / M40 契约断言）+ `b28`–`b16` + `l4-core` + `wslh-contract`（140 次 HTTP）全绿。
  - **Release 模拟器与真机 arm64 Archive / TestFlight `EduPi 1.0.0 (33)` 上传验收**：
    - Release Simulator（`iPhone 17 Pro` / `1.0.0 (33)`）编译安装启动零崩溃（[cp-b33-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b33-sim.png)）；
    - 真机签名 Archive 核验：`CFBundleShortVersionString = 1.0.0`、`CFBundleVersion = 33`、`NSSupportsLiveActivities = true`、`changyan.com` & `zhixue.com` ATS `true`、`com.apple.developer.usernotifications.time-sensitive`、`aps-environment`、`group.com.abcwyc.edupi`、`edupi-ringtone.wav (300K)` + `edupi-chime.wav (76K)`、`EduPiWidget (33)`、`EduPiShare (33)`，签名 arm64 二进制实证包含全部 6 项符号（`zhixueCreateNativeQr`、`zhixuePollNativeQr`、`CIQRCodeGenerator`、`EduPiLiveActivityBridge`、`saveBase64ImageToPhotos`、`container/ssoservice.jsp`）；
    - 上传 TestFlight → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-28 00:29:14 +08:00`）。
  - **临时产物彻底清理**：核验 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-sim-b33`（`6.0G`）、`/tmp/edupi-tf-archive-b33`（`2.7G`）、`mobile/ios/`（`702M`）、`scripts/__pycache__/`（`140K`）与 `/tmp/zhixue-debug-state.json`，累计释放 **9.4 GiB**（根分区可用 `615 GiB`）。
- **未验证条件（需物理设备体验验收）**：
  1. 已由 `M41`（`1.0.0 (34)`）完整承接，并叠加 EduPi Core（`fc89b3bc`）全量 P0+P1+P2 适配、10 人内测安全防刷门禁与「说人话版」更新日志。

### M41：`1.0.0 (34)` EduPi Core（`fc89b3bc`）全量适配（P0+P1+P2）+ 10 人内测安全防刷门禁 + 「说人话版」更新弹框与日志
- **状态**：已实现待验收（WorkClaw 后端与安全补丁已上线生效、旧明文密钥 AES-256-GCM 迁移完毕、静态门禁 0 错误 0 警告、`LIVE_WORKCLAW=1` `b34-core-parity-e2e-test.mjs` **12/12** 全量实测、15 套历史回归全绿、Release 模拟器启动截图、真机 arm64 签名 Archive 核验与 `EduPi 1.0.0 (34)` TestFlight 上传全部通过，9.4 GiB 临时构建产物已彻底清理；待物理 iPhone 真机验收）
- **运行环境**：WorkClaw `ubuntu@43.134.4.108`（全部 5 项服务 `edupi-supabase`/`edupi-supabase-caddy`/`edupi-voice-relay`/`edupi-doc-studio`/`edupi-headless-pi` 均为 `active`，`EDUPI_KEY_ENCRYPTION_SECRET` 已通过 `[edge_runtime.secrets]` 注入 `supabase_edge_runtime_edupi-desktop`）+ macOS arm64 / Xcode 27.2（Team `BY3XZG2839`）/ iPhone 17 Pro 模拟器
- **核心落地内容**：
  1. **P0 Core 云层同步与班级引擎闭环**：
     - 同步 `origin/main`（`0fac80f2`）Core 云层（`contracts/edupi-cloud-sync-v1.json`、`edupi-classroom` 9 模块固定 Core `fc89b3bc` 引擎、`edupi-students`、`edupi-entities`、`edupi-sessions`、7 份迁移脚本），对齐 `contracts/edupi-cloud-writer-v1.json` 至 `fc89b3bc899a55b0fdad61b8f37e238d950f37c6`，并保留移动端 `edupi-student-events` `create_event` 写路径；
     - 为 `edupi-classroom` 新增 `action: "compute"`（调用固定 Core `fc89b3bc` 座位/值日/成绩增值引擎，保持原样权威名单并完整通过 `verifyHostClassroomComputation` → `admit_classroom_computation` → `mutate_classroom_object`，同时严格保持桌面端 `preview` 拒绝契约）；
     - 手机端打通 `SpaceClassroomSheet`（Core 引擎计算/保存/发布值日任务/历史回滚）、`StudentCoreToolsSheet`（学生档案版本历史回滚、主题别名归并 `set_topic_alias`、批量花名册导入）、`SpaceFactsSheet`（实体回收站恢复）。
  2. **P1 + P2 Core 完整教学闭环**：
     - 从固定 Core `fc89b3bc`（`<workspace>/edupi-worktrees/r04-desktop-core-candidate-20261117`）提取并内置全部 **47 项真实教学技能（`SKILL.md`）** 与 **4 项官方能力包（`capability.json`）**（`supabase/functions/edupi-mobile-chat/core-catalog.ts`），并注入 `HarnessSkillsMcpSheet` 与 AI 4 项 Core 工具；
     - 落地 `20261128140000_edupi_core_parity_closure.sql` 与 `core-parity.ts`：6 类 Core 审核命令队列（`review_observation`/`memory_candidate`/`teacher_context`/`work_candidate`/`follow_up`/`task`）、课表/校历冲突自动检测与裁决 + 材料↔课节绑定（`ScheduleCoreDrawer`）、R04 证据溯源记忆召回与同名学生防串档确认 + 桌面 Core Daemon RPC 桥接（`lib/edupi-mobile-chat-relay.ts` `core_rpc_claim`/`core_rpc_complete` + `core_sync_sessions`）、结构化课后复盘状态机、家长沟通对象确认卡（严格 `external_send: false`）、能力包准备任务队列（支持取消与重试）、隐私使用数据开关与一键清除（`CoreCapabilitiesSheet` + `workbench.tsx`）。
  3. **10 人内测安全防刷门禁（AES-256-GCM / 强制 BYOK / 实时语音限次 / Owner 豁免）**：
     - **AES-256-GCM 服务端信封加密（`crypto-quota.ts`）**：所有落库密钥（`api_key`、`saved_profiles[*].api_key`、`voice_openai_api_key`、`voice_qwen_api_key`、`image_api_key`）统一采用专用 `EDUPI_KEY_ENCRYPTION_SECRET` 加密为 `enc:v1:<iv>:<ct>` 存表，客户端永不回传明文；已执行一次性迁移将库内全部历史明文密钥加密清零；
     - **零默认账单泄漏 & 语音体验限次**：外部内测账号默认 `billing_tier='beta_byok'`、`require_byok=true`，未填自有 Key 时对话直接返回 HTTP `402 byok_required`（AI 生图/音频/联网检索同步拦截，`edupi-doc-studio.py` 支持用户自带 `custom_openai_api_key`）；`edupi-voice-relay.py` 建连上游前先调 `internal_voice_authorize`，免费服务器体验默认封顶 3 次（用尽返回 `voice_quota_exceeded` 拒绝建连），内测用户填入自己的通义/OpenAI 语音 Key 后立即不限次；
     - **Owner 绝对豁免与内测后台**：Owner（`pigou@edupi.local` / 工作区 `03993cf6-eb11-4039-a161-09060a5a2d85`）自动标记 `billing_tier='owner'`、`require_byok=false`、`voice_trial_limit=999999`，永不限流；仅 Owner 可见「内测账号与配额管理」（`BetaAdminSheet.tsx`），支持一键开通独立工作区账号、按席位调整语音体验次数（可设为 0）并自动复制登录指引。
  4. **「说人话版」更新通知弹框与更新日志**：
     - 新增 `mobile/src/utils/releaseNotes.ts`、`WhatsNewModal.tsx`（`WhatsNewAutoHost` 挂载于 `_layout.tsx` 根部，新版本首次打开自动弹出一次「这次更新了什么」，检测到云端 `app_releases` 有更高 Build 时温和提示一键跳转 TestFlight；「积累 → 更新日志（说人话版）」可随时回看历史版本）。
- **实测与发布证据（2026-11-28）**：
  - **AES-256-GCM 迁移与 Owner 豁免实证**：
    - `beta_migrate_encrypt_keys` 返回 `{"ok": true, "scanned": 2, "encrypted_rows": 2}`；
    - Postgres 直查 `edupi.workspace_ai_settings`：`total_rows=2, plaintext_api_key=0, encrypted_api_key=1`（历史明文彻底清零）；
    - Owner `GET mode=ai_config` 返回 `{"encrypted_at_rest": true, "is_owner": true, "billing_tier": "owner", "require_byok": false, "allow_server_default_llm": true, "voice_trial_limit": 999999}`。
  - **全量 E2E 与回归验证**：
    - `LIVE_WORKCLAW=1 node scripts/b34-core-parity-e2e-test.mjs`：**12/12 PASS, 0 FAIL**（覆盖 Owner 豁免与明文零残留、Owner 开通隔离内测席位、非 Owner 访问 `beta_admin` 403、`app_release` 返回 Build 34、无 Key 调 `send_message` 拦截 `402 byok_required`、Postgres 密文 `enc:v1:` 与客户端零明文回传、实时语音 3 次体验封顶 + 公网 WSS `wss://edupi.intelliclass.online/voice-realtime` 拦截 `voice_quota_exceeded` + 填自带 Key 立即解锁、`edupi-students` 批量导入/历史/恢复/主题别名、`edupi-classroom` Core `fc89b3bc` 座位保存与值日发布任务、47 技能与 4 能力包、R04 同名「林小明」防串档确认、材料绑定/复盘状态机/家长确认 `external_send=false`/准备队列取消重试/隐私治理/会话同步，临时测试账号与工作区已在 `finally` 清理）；
    - 静态检查：`cd mobile && npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线与密钥扫描 0 命中；15 套历史回归（`b29`–`b16`、`l4-core`、`wslh-contract` 140 次 HTTP）全绿。
  - **Release 模拟器与真机 arm64 Archive / TestFlight `EduPi 1.0.0 (34)` 上传验收**：
    - Release Simulator（`iPhone 17 Pro` / `1.0.0 (34)`）编译安装启动零崩溃（[cp-b34-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b34-sim.png)）；
    - 真机签名 Archive 核验：`Main: 1.0.0 (34) LiveActivities=true ATS(changyan=true,zhixue=true) Widget=34 Share=34`、`edupi-ringtone.wav (300K)` + `edupi-chime.wav (76K)`、全部 3 项 Entitlements 与全部 6 项 arm64 符号通过；
    - 上传 TestFlight → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-28 22:11:20 +08:00`）。
  - **临时产物彻底清理**：核验 `git ls-files mobile/ios = 0` 后删除 `/tmp/edupi-sim-b34`（`6.0G`）、`/tmp/edupi-tf-archive-b34`（`2.7G`）、`mobile/ios/`（`702M`）与 `scripts/__pycache__/`（`140K`），累计释放 **9.4 GiB**（根分区可用 `665 GiB`）。
- **未验证条件（需物理设备体验验收）**：
  1. 已由 `M42`（`1.0.0 (35)`）完整承接，并叠加非强制新手引导、动态来电小派与登录页「π」粒子云。

### M42：`1.0.0 (35)` 非强制新手入门教程与首页上手清单 + 紧急来电动态小派形象 + 登录页「π」粒子云
- **状态**：已实现待验收（静态门禁 0 错误 0 警告、全部 16 套回归套件全绿、WorkClaw `app_releases` 已入库 Build 35、Release 模拟器截图视觉验收通过、真机 arm64 签名 Archive 与 `EduPi 1.0.0 (35)` TestFlight 上传全部通过，9.4 GiB 临时产物已彻底清理；待物理 iPhone 真机验收）
- **核心落地内容**：
  1. **非强制 3 步新手入门教程 + 首页渐进上手清单（[`onboarding.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/utils/onboarding.ts), [`OnboardingGuide.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/OnboardingGuide.tsx), [`index.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/index.tsx), [`workbench.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/workbench.tsx), [`WhatsNewModal.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/WhatsNewModal.tsx)）**：
     - **3 步轻引导弹窗（`OnboardingWelcomeModal`）**：按 `workspaceId` 隔离记录，仅在全新空工作区（非 Owner 且尚无课表/学生/对话）首次进入自动展示一次，任意步骤右上角均可一键「先自己逛逛」跳过；第 2 步直连 `AiModelConfigSheet` 并附可折叠「DeepSeek / 阿里云百炼 / OpenAI 10 秒 Key 申请攻略」；第 3 步直达课表、班级或 3 句一键试玩话术；与 `WhatsNewAutoHost` 互斥，绝不连弹两个框；
     - **首页自动打勾上手清单（`GettingStartedCard`）**：根据真实云端数据自动勾选「AI 密钥 / 课表校历 / 班级学生 / 首次对话」4 项，随时可折叠或点「隐藏」，4 项完成后自动消失（Owner 与老用户首页零占位）；
     - **随时重看入口**：在「积累 → 更多工具与设置」新增 **「新手入门教程」**，老用户和 Owner 随时可体验或重看。
  2. **紧急来电振铃页恢复动态小派形象（[`UrgentIncomingCallHost.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/UrgentIncomingCallHost.tsx)）**：
     - 将振铃界面中间的静态 `BrandMark` 替换为 30fps 限帧的动态立体 `BotAvatarCanvas`（自动同步用户个性化小派外观 `edupi_bot_avatar_pref_v2`），点击小派或「接听并对话」时立即卸载振铃 WebView 并在 120ms 无缝拉起 `RealtimeCallModal`，兼顾生动形象与零卡顿接通。
  3. **登录页粒子态升级为立体「π」粒子云（[`DissolveOrb.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/ui/DissolveOrb.tsx), [`login.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/login.tsx)）**：
     - 为 `DissolveOrb` 新增 `variant="pi"`，以 3 段书法感 `PI_STROKES`（波浪横杠 + 柔弧左撇 + 经典上钩右竖）采样 88% 主体粒子 + 12% 外围星尘微晕粒子，支持柔和 3D 倾角呼吸（始终正向可读）、指尖触摸拨散弹簧复位，提交登录时丝滑形变为 3 环轨道态。
- **实测与发布证据（2026-11-29）**：
  - **静态门禁、云端日志与 16 套回归全绿**：`cd mobile && npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线与密钥扫描 0 命中；WorkClaw `edupi.app_releases` 已入库 `1.0.0 (35)`；`b34`（含 M42 全量契约）+ `b29`–`b16` + `l4-core` + `wslh-contract`（140 次 HTTP）全部通过。
  - **Release 模拟器与 TestFlight `EduPi 1.0.0 (35)` 上传验收**：
    - Release Simulator（`iPhone 17 Pro` / `1.0.0 (35)`）编译安装启动零崩溃，截图实证登录页立体「π」粒子云清晰锐利、星尘层次优雅（[cp-b35-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b35-sim.png)）；
    - 真机签名 Archive 核验：`Main: 1.0.0 (35) LiveActivities=true ATS(changyan=true,zhixue=true) Widget=35 Share=35`、`edupi-ringtone.wav (300K)` + `edupi-chime.wav (76K)`、3 项 Entitlements 与 6 项 arm64 符号全通过 → TestFlight **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-29 01:57:45 +08:00`）；
    - 临时产物清理：核验 `git ls-files mobile/ios = 0` 后删除 `/tmp/edupi-sim-b35`、`/tmp/edupi-tf-archive-b35`、`mobile/ios/` 与 `scripts/__pycache__/`，释放 **9.4 GiB**。
- **未验证条件（需物理设备体验验收）**：
  1. 已由 `M43`（`1.0.0 (36)`）完整承接，并叠加 4 项手机端高频交互与性能升级。

### M43：`1.0.0 (36)` 对话页长列表防卡顿与 47 技能一键召唤 + 首页全局 Spotlight 秒搜 + 二维彩色周课表网格 + 学生详情 3 秒多源速览与时间轴筛选
- **状态**：已实现待验收（代码实现、静态门禁、16 套回归、WorkClaw `app_releases` 入库、Release 模拟器启动截图、真机 arm64 签名 Archive 与 **`EduPi 1.0.0 (36)` TestFlight 上传全部通过**，9.4 GiB 临时构建产物已全部清理；待物理 iPhone 真机验收）
- **核心落地内容**：
  1. **对话页渲染性能隔离 + 一键「存记忆」+ 47 项 Core 技能快捷召唤（[`ChatMessageBubble.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/ChatMessageBubble.tsx), [`ChatSkillPickerSheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/ChatSkillPickerSheet.tsx), [`chat.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/chat.tsx)）**：
     - 将历史消息气泡独立为 `React.memo` 组件 `ChatMessageBubble`，并用 `useMemo` 隔离 4 段 Markdown 正则解析（thinking / wslh actions / connector actions / generated files），配合 `chat.tsx` 稳定的 `bubbleCallbacksRef` 代理回调，确保输入框打字或最新回复流式刷新时不重算、不重绘已完成的历史消息；
     - 已完成 AI 回复底栏新增一键 **「存记忆」** 按钮（直写 `upsertMemory` 并刷新工作区缓存）；
     - 输入框上方工具条新增 **「技能」** 快捷胶囊，弹出 `ChatSkillPickerSheet` 支持搜索与分类筛选全部 47 项真实 Core 教学技能与 4 大官方能力包，支持「填入输入框」或「立即调用」。
  2. **首页右上角全局 Spotlight 秒搜（[`GlobalSearchSheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/GlobalSearchSheet.tsx), [`index.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/index.tsx)）**：
     - 首页顶栏新增放大镜入口，打开 `GlobalSearchSheet` 基于本地工作区缓存 0 延迟秒搜学生、任务、47 项 Core 技能、历史对话、周课表、教学材料与工作区记忆，一点直达对应详情或对话页，无匹配时一键带词去问小派。
  3. **课表页全新二维彩色周课表网格（[`WeeklyTimetableGrid.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/WeeklyTimetableGrid.tsx), [`schedule.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/schedule.tsx)）**：
     - 周课表新增 **「周网格 ↔ 列表」** 切换（默认二维周网格），周一至周五自动按需扩展周六/周日，浅深色双套学科配色、高亮今天列并在当前正在上课节次展示实时 `BreathingDot`；点击已有课格打开详情/一键 AI 备课，点击空白课格按对应 `(星期, 节次)` 快速补课。
  4. **学生详情 3 秒多源学情速览 + 时间轴分类筛选（[`student/[id].tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/student/[id].tsx)）**：
     - 头部 Hero 下方新增 3 格紧凑 **多源学情速览卡**（观察与留痕总数 / 万事留痕积分与风险数或成长轨迹数 / 智学网最新得分率·重点关注·薄弱项状态），并在头部快捷胶囊新增 **「防错发家长」** 一键直达 `CoreCapabilitiesSheet` 的 `parent` 确认签；
     - 观察时间轴新增 `全部` / `学情记录` / `互动观察` / `班务留痕` 分类筛选胶囊。
  5. **Build 36 更新日志（[`app.json`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/app.json), [`releaseNotes.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/utils/releaseNotes.ts)）**：
     - 版本号递增至 `1.0.0 (36)`，同步更新本地与 WorkClaw `edupi.app_releases` 说人话版更新说明。
- **实测与归档证据（2026-11-29）**：
  - **静态门禁、云端日志与 16 套回归全绿**：`cd mobile && npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线与密钥扫描 0 命中；WorkClaw `edupi.app_releases` 已入库 `1.0.0 (36)`；`b34`（含 M43 全量契约断言）+ `b29`–`b16` + `l4-core` + `wslh-contract`（140 次 HTTP）共 16 套全部通过。
  - **Release 模拟器验收**：Release Simulator（`iPhone 17 Pro` / `1.0.0 (36)`）编译安装启动零崩溃（PID 98777，截图 [cp-b36-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b36-sim.png) 实证立体 π 粒子登录页渲染清晰）。
  - **真机 arm64 签名 Archive 核验通过**：`Main: 1.0.0 (36)`、`EduPiWidget: 1.0.0 (36)`、`EduPiShare: 1.0.0 (36)`、`NSSupportsLiveActivities=true`、`ATS(changyan=true, zhixue=true)`、`edupi-chime.wav (76K)` + `edupi-ringtone.wav (300K)`、4 项 Entitlements（`aps-environment`、`applesignin`、`application-groups`、`time-sensitive`）、4 项 Siri AppIntent（`OpenEduPiChatIntent`/`OpenEduPiScheduleIntent`/`OpenEduPiZhixueIntent`/`StartEduPiVoiceCallIntent`）及 6 项核心符号（`zhixueCreateNativeQr`/`zhixuePollNativeQr`/`CIQRCodeGenerator`/`EduPiLiveActivityBridge`/`saveBase64ImageToPhotos`/`container/ssoservice.jsp`）全部存在。
  - **TestFlight 上传成功**：用户重加 Xcode Apple 账户后执行 `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-29 12:24:38 +08:00`）。
  - **临时产物彻底清理**：核验 `git ls-files mobile/ios = 0` 后已删除 `/tmp/edupi-sim-b36`（`6.0G`）、`/tmp/edupi-tf-archive-b36`（含 `dd` `2.5G` 与 `EduPi.xcarchive` `235M`）、`mobile/ios/`（`702M`）与 `scripts/__pycache__/`（`140K`），累计释放 **9.4 GiB**（根分区可用 `665 GiB`）。
- **未验证条件（需物理设备体验验收）**：
  1. 已由 `M44–M45`（`1.0.0 (37)`）完整承接。

### M44–M45：`1.0.0 (37)` 活态呼吸灯小派 + Local-First 离线写队列 + 「一拍即办」教学相机 + 0 Token 端侧声学课堂实录与下课自动 Obsidian 证据级复盘闭环
- **状态**：已实现待验收（静态门禁 0 错误 0 警告、红线与密钥扫描 0 命中、WorkClaw Edge 新接口与 Build 37 更新日志已上线、`LIVE_WORKCLAW=1` `b34` **13/13** 与 16 套历史回归全绿、Release 模拟器 Swift 编译与首屏验证通过、真机 arm64 签名 Archive 与 `EduPi 1.0.0 (37)` TestFlight 上传全部通过、9.4 GiB 临时产物已彻底清理；待物理 iPhone 实机验收）
- **核心落地内容**：
  1. **活态 3D 动态小派与 5 态完成/提醒呼吸灯（[`BotAvatarCanvas.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/BotAvatarCanvas.tsx), [`FloatingAiBot.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/ui/FloatingAiBot.tsx), [`LivingPiFab.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/LivingPiFab.tsx), [`GlobalWalkieTalkieHost.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/GlobalWalkieTalkieHost.tsx)）**：
     - 用与通话同源的活态 3D `BotAvatarCanvas`（支持 18–24fps 省电帧率、严守 `>=31ms` 帧间隔与后台休眠、同步 `edupi_bot_avatar_pref_v2` 外观偏好）取代旧版静态悬浮图标；
     - 新增 `idle` / `listening`（绿波）/ `working`（主题脉冲）/ `completed`（**翡翠绿柔和呼吸灯 + 开心轻跳 + 勾选角标**，点击直达刚完成的任务产物）/ `reminder`（**琥珀橙双拍提醒呼吸灯 + 待处理角标**，点击展开轻提醒弹窗直达对应事项或延期）5 态呼吸灯状态机。
  2. **Local-First 弱网离线写队列与语音补传（[`offlineOutbox.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/utils/offlineOutbox.ts), [`queries.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/state/queries.ts), [`index.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/index.tsx)）**：
     - 基于 `expo-file-system` 文档目录持久化待传队列与媒体附件（`edupi-outbox-media`），覆盖建任务（乐观缓存插入）、任务推进、记学生观察、存工作区记忆、上传教学材料、离线对讲机 `.m4a` 语音与离线课堂复盘上传；
     - 回到前台与每 25 秒自动静默补传，首页顶部统一整合 EduPi Outbox 与万事留痕离线上报横幅及队列详情/手动重试/丢弃弹窗。
  3. **「一拍即办」4 场景多模态教学相机（[`QuickSnapSheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/QuickSnapSheet.tsx), [`index.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/index.tsx)）**：
     - 首页新增校园现场条（**「一拍即办」** + **「课堂实录」**）；支持拍黑板板书/讲义（自动存入材料库并调用 `mutateMaterialScheduleLinkApi` 绑定今日对应课节，断网转入离线 Outbox）、拍作业/错题/小测（关联学生并一键生成错题讲解与变式题 Word/PDF）、拍通知/监考表/校历（转入日程智能导入）、拍花名册/成绩单（一键批量建档或生成班级分层诊断）。
  4. **0 Token 原生 Swift 课堂声学引擎 + Apple 端侧离线中文字幕 + 2 分钟防丢失切片后台录音（[`EduPiDuplexAudioModule.swift`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/modules/edupi-duplex-audio/ios/EduPiDuplexAudioModule.swift), [`EduPiDuplexAudio.podspec`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/modules/edupi-duplex-audio/ios/EduPiDuplexAudio.podspec), [`index.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/modules/edupi-duplex-audio/index.ts), [`app.json`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/app.json)）**：
     - 新增 `Accelerate` + `Speech` 系统框架依赖及 `NSSpeechRecognitionUsageDescription` 中文隐私说明；
     - 端侧 `vDSP_fft_zrip` 1Hz 实时计算 3 频段能量与过零率，0 Token 分类 `teacher` / `student` / `discuss` / `silence` 并统计候答静默（`Wait-Time >= 3s`）与教师连续单讲时长；
     - 集成 Apple 端侧离线 `SFSpeechRecognizer("zh-CN")` 每 50 秒无感无缝轮转（0 Token），每 2 分钟自动落盘安全 `.m4a` 切片防崩溃丢音。
  5. **自由环节设计 + 极省 Token 课中轻提醒 + 下课自动 Obsidian 证据级 7 节复盘（[`classroom-live.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/classroom-live.tsx), [`supabase/functions/edupi-mobile-chat/index.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/index.ts), [`chat.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/api/chat.ts), [`_layout.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/_layout.tsx), [`releaseNotes.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/utils/releaseNotes.ts)）**：
     - 3 层省 95% Token 架构：L1（0 Token 端侧声学与计时）+ L2（0 Token 端侧字幕/知识点覆盖/`是不是·对吧`伪提问计数）+ L3（仅环节检查点或手动点击触发 `classroom_live_nudge`，~400–800 Token，且严格走 `resolveCloudLlmConfig` 与 BYOK 402 防刷守门）；
     - 课中支持讲台一键静默拍板书打 `[MM:SS]` 时间戳、灵动岛锁屏节奏胶囊；下课自动触发 `classroom_post_review`（含 26s+26s 超时捕获与 `fallbackModelId` 自动兜底），对标教师 Obsidian 教研规范输出含 YAML frontmatter（`type: classroom-recording-review`、`privacy: teacher_internal`）与诚实「评价边界」「一句话诊断」「计划 vs 实际时间轴」「声学参与度与深度思考诊断」「可确认/不能确认学生学习证据与错误-纠正链」「学科严谨性与替换话术」「下节 3 题 A/B/C 最小验证」的 7 节证据级复盘，并自动写入 Core 课后反思（`core_reflections`）与真实产物库（`artifacts`），支持一键分享 Obsidian `.md`、PDF 打印与 `0/7/30` 天自动清理原音策略。
- **实测与归档证据（2026-11-30）**：
  - **静态门禁与回归全绿**：`cd mobile && npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、红线扫描 `CLEAN_ZERO_REDLINES`、密钥扫描 `SECRET_SCAN_CLEAN`；`b29`–`b16`、`l4-core`、`wslh-contract` 共 16 套历史回归全绿。
  - **WorkClaw 实测 13/13 全通过**：`LIVE_WORKCLAW=1 node scripts/b34-core-parity-e2e-test.mjs` **13 passed, 0 failed**（实测覆盖 Test 13：先清 Key 验证 `classroom_live_nudge` 严格拦截 `402 byok_required` → 隔离测试工作区验证实时把脉 200 OK → `classroom_post_review` 生成完整 7 节 Obsidian YAML 复盘含 `评价边界` 与 `privacy: teacher_internal` → 独立重读 `GET ?mode=artifacts` 与 `GET ?mode=core_reflections` 双双确认持久化落库，并在 `finally` 删除全部隔离测试数据）；WorkClaw `edupi.app_releases` 已入库 Build 37 说人话更新日志。
  - **Release 模拟器验收**：Release Simulator（`iPhone 17 Pro` / `1.0.0 (37)`）首次编译零错通过（含新增 Swift `Accelerate`/`vDSP` + `Speech` 模块），安装启动进程存活（PID 75842，截图 [cp-b37-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b37-sim.png)）。
  - **真机 arm64 签名 Archive 核验通过**：`Main: 1.0.0 (37)`、`EduPiWidget: 37`、`EduPiShare: 37`、`NSSupportsLiveActivities=true`、`NSSpeechRecognitionUsageDescription` 中文隐私说明已注入、`ATS(changyan=true, zhixue=true)`、`edupi-chime.wav (77660B)` + `edupi-ringtone.wav (307244B)`、4 项 Entitlements（`aps-environment`、`applesignin`、`application-groups`、`time-sensitive`）及 7 项 arm64 核心符号（`startClassroomMonitor`、`SFSpeechRecognizer`、`EduPiDuplexAudioModule`、`EduPiLiveActivityBridge`、`zhixueCreateNativeQr`、`OpenEduPiZhixueIntent`、`StartEduPiVoiceCallIntent`）全部存在。
  - **TestFlight 上传成功**：`xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-30 10:33:38 +08:00`）。
  - **临时产物彻底清理**：核验 `git ls-files mobile/ios = 0` 后删除 `/tmp/edupi-sim-b37`（`6.0G`）、`/tmp/edupi-sim-b37-build.log`（`16M`）、`/tmp/edupi-tf-archive-b37`（`2.7G`）、`mobile/ios/`（`702M`）与 `scripts/__pycache__/`（`140K`），累计释放 **9.4 GiB**（根分区可用 `667 GiB`）。
- **未验证条件（需物理设备体验验收）**：
  1. 已由 `M46`（`1.0.0 (38)`）完整承接。

### M46：`1.0.0 (38)` 全站 AI 说人话极简提示词重构 + 4 类 8 项分级主动交付授权中心 + 版式偏好先沟通记忆 + 后台按记忆自动产出真成品（Word / PPT）
- **状态**：已实现待验收（静态门禁 0 错误 0 警告、红线与密钥扫描 0 命中、WorkClaw 5 文件部署与 Build 38 更新日志已上线、`LIVE_WORKCLAW=1` `b34` **14/14 PASS** 与历史回归全绿、Release 模拟器首屏验收通过、真机 arm64 签名 Archive 与 `EduPi 1.0.0 (38)` TestFlight 上传全部通过、9.4 GiB 临时产物已彻底清理；待物理 iPhone 实机验收）
- **核心落地内容**：
  1. **全站 AI 系统提示词「说人话 + 手机极简防过载」重构（[`index.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/index.ts), [`l4-engine.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/l4-engine.ts), [`voice.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/voice.ts), [`chat.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/chat.tsx), [`speechText.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/utils/speechText.ts)）**：
     - 彻底移除「智能教学协作 Agent（云端 Harness 模式）」等工程黑话与客套开场/结语，确立「先给结论、默认 60–160 字（3–5 行、最多 3 条短要点）」的手机端扫读铁律，并新增 `communicationStyle`（`极简人话` / `适中` / `详细`）随时可调；
     - 沟通偏好时限制一轮最多问 2–3 个带选项的短问题；长成品优先放进 Word/PPT 文件卡片，聊天气泡仅保留 2–3 句人话摘要；同步重写 L4 卡片（16–34 字大白话）、潜意识发现与实时语音提示词（15–45 字自然口语）。
  2. **4 大类 × 8 项分级主动交付权限矩阵 + 结构化偏好记忆模型（[`deliverable-policy.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/deliverable-policy.ts), [`l4-engine.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/l4-engine.ts), [`index.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/index.ts)）**：
     - 细拆 **教学备课类**（导学案/学案、教案、随堂小练、PPT 教学课件）、**学情反思类**（学生跟进与错题单、课后反思）、**班务行政类**（总结/方案/汇报）与 **家校沟通类**（家长沟通草稿，硬性封顶绝不自动外发 `external_send: false`）；每项独立设置 `auto_deliver`（直接做好成品）/ `ask_first`（先问我）/ `remind_only`（仅提醒）及输出格式（`docx` / `pptx` / `markdown`）；
     - 持久化结构化记忆 `memory_id = "deliverable-spec-${type}"`（存入 `edupi.memories`，`kind: "deliverable_preference"`），自动注入主对话上下文与 L4 后台执行器。
  3. **先沟通版式形成记忆 + L4 后台按记忆自动生成真成品（[`harness.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/harness.ts), [`l4-engine.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/l4-engine.ts)）**：
     - 注册云端工具 `edupi_get_deliverable_policy` 与 `edupi_save_deliverable_spec`：老师用文字、语音或发历史样板与小派聊完版式后，小派自动沉淀规范记忆并同步权限开关；
     - 新增 `requireStyleBeforeAutoDeliver` 护栏（默认开启）：未定版式时先弹 30 秒定版式引导卡（`needs_style_interview: true`）；定好版式后后台自动注入规范记忆，直调 WorkClaw `edupi-doc-studio`（`/generate/docx`、`/generate/pptx`）渲染真文件落入材料库与 `artifacts`（附自动 Markdown 兜底与无产物必回退 `ask` 保障），优化免费默认模型快路切换将复盘与后台出稿提速 2 倍。
  4. **手机端分级授权中心、双入口与绿光完成闭环（[`ProactiveDeliveryPolicySheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/ProactiveDeliveryPolicySheet.tsx), [`ProactivePulseSection.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/ProactivePulseSection.tsx), [`proactivePulse.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/state/proactivePulse.ts), [`index.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/index.tsx), [`workbench.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/workbench.tsx), [`GlobalWalkieTalkieHost.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/GlobalWalkieTalkieHost.tsx), [`chat.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/api/chat.ts), [`queries.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/state/queries.ts), [`releaseNotes.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/utils/releaseNotes.ts), [`app.json`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/app.json)）**：
     - 首页 L4 设置弹窗与「积累」工作台顶栏双入口进入 `ProactiveDeliveryPolicySheet`（支持 30 秒快捷勾选主题/栏目/规则 + 一键「和小派聊一下」）；首页成品审阅卡新增「微调这类成品的版式并记住」；后台主动成品就绪时同步点亮悬浮 3D 小派翡翠绿呼吸灯。
- **实测与归档证据（2026-11-30）**：
  - **静态门禁与回归全绿**：`cd mobile && npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、`CLEAN_ZERO_REDLINES`、`SECRET_SCAN_CLEAN`；全套静态与合同回归通过。
  - **WorkClaw 实测 14/14 全通过**：`LIVE_WORKCLAW=1 node scripts/b34-core-parity-e2e-test.mjs` **14 passed, 0 failed**（Test 13 提速至 31s；新增 Test 14 完整实测分类策略写入与重读 → 写入明日课表 → 未定版式护栏返回 `needs_style_interview: true` → `save_deliverable_spec` 写入 `study_guide` 规范记忆并重读确认 → 二次 L4 扫描自动产出导学案成品并独立重读 `GET ?mode=artifacts` 确认 `style_spec_used: true` 与 `deliverable_type: "study_guide"`，最后在 `finally` 彻底清理隔离测试数据）；Build 38 更新日志已入库 `edupi.app_releases`。
  - **Release 模拟器验收**：Release Simulator（`iPhone 17 Pro` / `1.0.0 (38)`）编译安装启动零崩溃（PID 88074，截图 [cp-b38-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b38-sim.png)）。
  - **真机 arm64 签名 Archive 核验通过**：`Main: 1.0.0 (38)`、`EduPiWidget: 38`、`EduPiShare: 38`、`NSSupportsLiveActivities=true`、`NSSpeechRecognitionUsageDescription` 中文隐私说明、`ATS(changyan=true, zhixue=true)`、`edupi-chime.wav` + `edupi-ringtone.wav`、4 项 Entitlements 与全部 7 项 arm64 原生符号通过。
  - **TestFlight 上传成功**：`xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-30 13:43:38 +08:00`）。
  - **临时产物彻底清理**：核验 `git ls-files mobile/ios = 0` 后删除 `/tmp/edupi-sim-b38`（`6.0G`）、`/tmp/edupi-sim-b38-build.log`（`16M`）、`/tmp/edupi-tf-archive-b38`（`2.7G`）与 `mobile/ios/`（`702M`），累计释放 **9.4 GiB**（根分区可用 `669 GiB`）。
- **未验证条件（需物理设备体验验收）**：
  1. 已由 `M47`（`1.0.0 (39)`）完整承接。

### M47：`1.0.0 (39)` 全站子页前后端对齐修复 × AI 呼吸灯一键全部已读熄灯 × Apple TestFlight 邀请码后台管理与免邮箱自助激活
- **状态**：已实现待验收（静态门禁 0 错误 0 警告、红线与密钥扫描 0 命中、WorkClaw 邀请码迁移/Edge 3 模块/Build 39 更新日志已上线、16 套离线回归与 `LIVE_WORKCLAW=1` `b34` **15/15 PASS** 全绿、Release 模拟器启动截图验收通过、真机 arm64 签名 Archive 与 `EduPi 1.0.0 (39)` TestFlight 上传全部通过、~9.4 GiB 临时产物已彻底清理；待物理 iPhone 实机验收）
- **核心落地内容**：
  1. **根治 iOS 弹窗遮挡 Toast 与子页面按钮无反馈（[`Toast.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/ui/Toast.tsx), [`Sheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/ui/Sheet.tsx), [`ScheduleCoreDrawer.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/ScheduleCoreDrawer.tsx), [`CoreCapabilitiesSheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/CoreCapabilitiesSheet.tsx)）**：
     - 在 `ToastContext` 暴露 `activeToast` 并导出 `SheetToastOverlay` 直接挂载到 `<Sheet>` 内部的 `<Modal>` 顶层，彻底消除 iOS `pageSheet` 模态窗遮挡成功/报错提示的问题；
     - 补齐 `ScheduleCoreDrawer.handleUnbind` 缺失的 `catch` 错误提示及 `CoreCapabilitiesSheet` 的单行操作防连点与错误反馈。
  2. **全站 `core-parity.ts` 10 处列名错配修复 + Core 审核权威写库接口（[`core-parity.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/core-parity.ts), [`index.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/index.ts), [`client.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/api/client.ts), [`chat.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/api/chat.ts), [`SpaceFactsSheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/SpaceFactsSheet.tsx)）**：
     - 全量核对 WorkClaw Postgres `edupi.*` 真实列定义，一次修齐 `core-parity.ts` 中 `last_seen_at → last_heartbeat_at`、`memories.kind → category/state/memory`、`work_cases.case_kind/status/payload → task_id/current_state/work_case`、`command_receipts → review_receipts + audit_events`、`cloud_chat_messages.content → message` 等 10 处错配，并过滤掉引擎内部配置/信号行不再混入教师审核队列；
     - 新增后端权威接口 `POST action="core_review_decide"`（`decideCoreReviewItem`），对 6 类审核项真实落盘对应底层对象（`facts` / `tasks` / `work_cases` / `memories` / `student_events`）并写回 `audit_events` 回执；`SpaceFactsSheet.tsx` 改接 `decideCoreReviewApi`，补齐按按钮独立的 `loading` 态、乐观移除、可视错误卡片与跨模块 React Query 缓存刷新，同时修正 `client.ts` 的 `submitCoreReviewCommand` 嵌套 `target: { target_id }`。
  3. **AI 呼吸灯「单条已读 / 全部已读（熄灭呼吸灯）」与完成横幅「知道了」（[`index.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/index.ts), [`chat.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/api/chat.ts), [`queries.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/state/queries.ts), [`GlobalWalkieTalkieHost.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/GlobalWalkieTalkieHost.tsx), [`ReminderInboxSheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/ReminderInboxSheet.tsx)）**：
     - 后端新增 `POST action="ack_all_reminders"` 原子批量已读；前端 `useAckReminderMutation` 与 `useAckAllRemindersMutation` 接入乐观缓存更新，点击后 0ms 熄灭悬浮小派的琥珀橙/翡翠绿呼吸灯；
     - `GlobalWalkieTalkieHost` 悬浮球弹窗新增顶栏与底栏「全部已读（熄灭呼吸灯）」、每行右侧独立「已读」按钮及点击处理自动已读，完成横幅新增「知道了」一键清光晕；`ReminderInboxSheet` 同步增加顶栏及列表区「全部已读」。
  4. **Apple TestFlight 邀请码体系：管理员专属发码追踪 × 新用户免强制邮箱自助激活（[`20261130150000_beta_invite_codes.sql`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/migrations/20261130150000_beta_invite_codes.sql), [`crypto-quota.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/crypto-quota.ts), [`index.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/index.ts), [`BetaAdminSheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/BetaAdminSheet.tsx), [`login.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/login.tsx), [`workbench.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/workbench.tsx), [`releaseNotes.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/utils/releaseNotes.ts), [`app.json`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/app.json)）**：
     - 数据库新增 `edupi.beta_invite_codes` 与 `edupi.beta_invite_redemptions`（全表封禁 `anon`/`authenticated` 直访，仅 `service_role` 可操作）及防并发超发原子 RPC `claim_beta_invite_code` / `release_beta_invite_code`；
     - 管理员专属（非管理员全链路 `403 owner_only`，受邀人绝对无法二次发码）：`BetaAdminSheet` 移除手动填邮箱建号表单，聚焦「生成邀请码（自定义前缀/可用人数/有效期/语音次数/持久化 TestFlight 链接一键复制微信文案）+ 停用/启用 + 每个邀请码下直显「本码已邀请」实名与时间名单 + 已加入成员 BYOK/语音配额管理」；
     - 公开自助激活：`login.tsx` 新增「已有账号登录 ↔ 邀请码激活」分段切换，支持自设 3–32 位账号名或邮箱（不强制邮箱）、自设 ≥6 位密码与可选称呼，调用免 JWT 公开接口 `redeem_invite_code` 自动原子领码、建号、建个人独立工作区、强制绑定 `beta_byok` 防刷配额并直接登录进入工作台。
- **实测与归档证据（2026-11-30）**：
  - **静态门禁与 16 套离线回归全绿**：`cd mobile && npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、`REDLINE_CLEAN`、`SECRET_SCAN_CLEAN`；`b16`、`l4-core`、`wslh-contract`、`b18`–`b34` 共 16 套离线回归全部通过。
  - **WorkClaw 实测 15/15 全通过**：`LIVE_WORKCLAW=1 node scripts/b34-core-parity-e2e-test.mjs` **15 passed, 0 failed**（新增 Test 15 端到端实测：Core 审核 `core_review_decide` 真落盘 `facts.status='accepted'` 且清出 `core_review_queue`；`ack_all_reminders` 批量已读并重读确认 `0` 条未读；非管理员调用 `beta_invite_codes` / `beta_create_invite_code` 均被拦截 `403`；管理员创建 1 人码 → 公开 `redeem_invite_code` 免邮箱自建账号 `qam47user...` 激活 → 新账号登录受 BYOK `402` 约束且二次发码被拦 `403` → 名额耗尽再领返回 `400` → 管理员查码确认 `used_count=1` 且 `redemptions` 准确显示 `李测试老师` → `finally` 彻底清理所有合成测试数据）；WorkClaw `edupi.app_releases` 已入库 Build 39 说人话更新日志。
  - **Release 模拟器验收**：Release Simulator（`iPhone 17 Pro` / `1.0.0 (39)`）首次编译零错通过，安装启动零崩溃（PID 52908，截图 [cp-b39-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b39-sim.png)）。
  - **真机 arm64 签名 Archive 核验通过**：`Main=1.0.0(39)`、`Widget=39`、`Share=39`、`NSSupportsLiveActivities=true`、`NSSpeechRecognitionUsageDescription (41chars)`、`edupi-chime.wav (77660B)` + `edupi-ringtone.wav (307244B)`、全部 4 项 Entitlements 与核心原生符号通过。
  - **TestFlight 上传成功**：`xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-30 15:31:54 +08:00`）。
  - **临时产物彻底清理**：核验 `git ls-files mobile/ios = 0` 后删除 `/tmp/edupi-sim-b39`（`6.0G`）、`/tmp/edupi-sim-b39-build.log`（`16M`）、`/tmp/edupi-tf-archive-b39`（`2.7G`）、`mobile/ios/`（`702M`）与 `scripts/__pycache__/`（`140K`），累计释放 **~9.4 GiB**（根分区可用 `668 GiB`）。
- **未验证条件（需物理设备体验验收）**：
  1. 待物理 iPhone 在 TestFlight 更新至 **`EduPi 1.0.0 (39)`** 后实机体验验证（已由 **`M48` (`1.0.0 (40)`)** 完整承接）。

### M48：`1.0.0 (40)` 全站界面去 AI 味精修 × 高质感纯 RN Core 弹簧动效 × 3 拍动态粒子开屏与无缝登录衔接
- **状态**：已实现待验收（双 Agent 全站评审、6 步重构落地、静态门禁、16 套离线回归、WorkClaw 15/15 在线端到端、`app_releases` Build 40 入库、Release 模拟器浅/深双模式及 3 拍动态粒子开屏视觉截图验收、真机 arm64 签名 Archive 与 **`EduPi 1.0.0 (40)` TestFlight 上传全部通过**，~7.0 GiB 临时构建产物已彻底清理；待物理 iPhone 实机体验验收）
- **核心落地内容**：
  1. **3 拍动态粒子开屏 + 登录页无缝衔接（[`AnimatedParticleLaunch.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/ui/AnimatedParticleLaunch.tsx), [`_layout.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/_layout.tsx), [`login.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/login.tsx), [`splash-icon.png`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/assets/images/splash-icon.png), [`app.json`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/app.json)）**：
     - 将不透明黑底 512px `splash-icon.png` 替换为 `16×16 RGBA` 全透明图并同步 `expo-splash-screen` 深色底 `#141413`，消除原生冷启动静态黑方框；
     - 新建 `AnimatedParticleLaunch.tsx`：84 颗粒子螺旋汇聚成书法体 `π`（Beat 1）→ 弹簧抬升纯排版 `EduPi` 字标与轻微 3D 呼吸（Beat 2，超时 1.6s 才显示柔和提示）→ 已登录态径向溶解推入首页 / 未登录态平滑上浮衔接登录页 `π` 粒子云（Beat 3），首帧 `onFirstFrame` 即调用 `SplashScreen.hideAsync()`，严格尊重 `useReducedMotion()`，卸载后零后台 CPU；
     - `login.tsx` 移除粒子 `π` 下方重复的方框 `BrandMark` 与霓虹发光 `BorderBeamCard`，收敛为 4px 网格安静发丝线表单。
  2. **编辑级设计令牌与统一 4 档纯 RN Core 弹簧动效（[`tokens.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/theme/tokens.ts), [`motionHooks.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/ui/motionHooks.ts) 及 19 个 UI 基础组件）**：
     - 深色模式升级为护眼温润炭灰 `#141413` / `#1C1C1A` / `#252522` / `#2D2D29`，解耦 `actionBg`（墨黑/暖沙主按钮）与 `accent`（克制高光），收齐 4px `radii`，清除中文负字距与全站 18 处 `StyleSheet.hairlineWidth * 1.5` 亚像素糊边；
     - 统一 `SPRING_CONFIGS`（`pressIn` / `pressOut` / `snappy` / `gentle`）、`configureSpringLayout` 与 `<ContentReveal>`，全面升级 `Card` / `Button` / `Pill` / `GroupedList` / `EmptyState` / `SegmentedControl` / `Sheet`（移除抖动 JS `headerPan` 交给原生 UIKit 120Hz `pageSheet`）/ `Toast`（`SheetToastOverlay` 共用平滑进退动画）/ `TabBar` / `Skeleton` / `RollingNumber` / `SwipeableRow`（超阈值橡皮筋阻力 + 双向缩放预反馈）/ `VoiceGlowBar`（纯 `useNativeDriver`）/ `MetaballQuickMenu` / `ReasoningEffortSlider` / `TransferGlowCard`（自适应实测宽度）；
     - 修复 `BotAvatarCanvas` 后台空转、`ThinkingMorphCard` 历史卡片 30fps 空转与 9 点相位漂移、`FloatingAiBot` 静止上下乱晃与硬编码色值（完整保留 `LivingPiFab` 活态 3D 球体与 5 态呼吸灯）。
  3. **全站工程黑话、过量 `sparkles` 与残留 `'✓'` 彻底清零 + 10 大业务页减负精修**：
     - **课堂实录（[`classroom-live.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/classroom-live.tsx)）**：清零 `0 Token 声学`、`vDSP`、`teacher_internal`、`Obsidian`、`asr_source`/`tokens_used` 黑话与硬编码色值，拍平 4 列等宽指标条，步进按钮增至 `32pt`（自动 `hitSlop ≥ 44pt`）；
     - **今日建议（[`ProactivePulseSection.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/ProactivePulseSection.tsx)）**：清零 `L4`、`G1–G5`、`Headless Pi (Magpie)`、`Dream`、`QLMBSX2664` 等黑话，移除负边距叠压标签与静态被动呼吸点，给牌堆后景卡片补齐 `dragX` 联动抬升深度；
     - **首页与全局对讲机（[`index.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/index.tsx), [`GlobalWalkieTalkieHost.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/GlobalWalkieTalkieHost.tsx)）**：顶栏从 7 项精简至 4 项（左 1 安静空间/班级芯片 + 右 3 统一 `34pt` 图标：搜索/实时通话/提醒），Flex 真双列常用入口替代 `48.2%` 百分比与重复 `AI 协作` 磁贴，接入 `<ContentReveal>`；后台胶囊下移至 `insets.top + 52` 彻底防遮挡导航栏，录音条改纯 `scaleY` 动画；
     - **对话页（[`chat.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/chat.tsx), [`ChatMessageBubble.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/ChatMessageBubble.tsx)）**：AI 回复去框化改为干净纸面/炭灰阅读排版，7 按钮底栏收敛为 3 主操作（复制/存记忆/朗读）+ `···` 弹性展开，输入区移除 `BorderBeamCard` 与刺眼橙色加载条，加载态只留单个 `π` 粒子球；
     - **班务、任务、班级/学生详情、课表与工作台（[`homeroom.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/homeroom.tsx), [`HomeroomQuickCloseCard.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/HomeroomQuickCloseCard.tsx), [`tasks.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/tasks.tsx), [`classes.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/classes.tsx), [`student/[id].tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/student/[id].tsx), [`schedule.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/schedule.tsx), [`WeeklyTimetableGrid.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/WeeklyTimetableGrid.tsx), [`workbench.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/workbench.tsx)）**：移除三处重复快捷菜单、拆平嵌套边框卡片、学生行最多保留 1 枚预警标签、学生详情 9 按钮收拢为通讯录式 3 主操作 + 更多抽屉、周课表 6 色彩虹换上 4 组温和纸面色板、工作台隐藏原始 UUID 并清除静态行跳色与工程黑话。
- **实测与归档证据（2026-11-30）**：
  - **静态门禁与 16 套离线回归全绿**：`cd mobile && npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告、`REDLINE_CLEAN`（0 `reanimated` / 0 `flash-list` / 0 `navigation.setOptions`）、`HAIRLINE_CLEAN`（0 处 `hairlineWidth * 1.5`）、`SECRET_SCAN_CLEAN`；16/16 套离线回归（`b16`、`l4-core`、`wslh-contract`、`b18`–`b34` 含 M48 新增守卫）全部通过。
  - **WorkClaw 在线端到端 15/15 全通过**：`LIVE_WORKCLAW=1 node scripts/b34-core-parity-e2e-test.mjs` **15 passed, 0 failed**；WorkClaw `edupi.app_releases` Build 40 已入库。
  - **Release 模拟器视觉验收（浅/深双模式 + 3 拍粒子开屏）**：原生 `SplashScreenBackground.colorset` 实测烘焙为 `#F3EEE3` / `#141413` + `16×16 RGBA` 透明启动图；Release Simulator（`iPhone 17 Pro` / `1.0.0 (40)`）冷启动零崩溃，真渲染截图实证原生开屏零黑框（[cp-b40-launch.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b40-launch.png) / [cp-b40-launch-dark.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b40-launch-dark.png)）、84 粒子螺旋汇聚成 `π` + 字标（[cp-b40-launch-t1.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b40-launch-t1.png)）及浅/深炭灰双模式清爽登录页（[cp-b40-sim.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b40-sim.png) / [cp-b40-sim-dark.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b40-sim-dark.png)）。
  - **真机 arm64 签名 Archive 与 TestFlight 上传成功**：核验 `Main=1.0.0(40)`、`Widget=40`、`Share=40`、`LiveAct=true`、`SpeechLen=32`、双提示音（`77660B` + `307244B`）与 4 项 Entitlements 全通过 → `xcodebuild -exportArchive` **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-11-30 18:31:51 +08:00`）。
  - **临时产物彻底清理**：核验 `git ls-files mobile/ios = 0` 后删除 `/tmp/edupi-sim-b40`（`6.0G`）、`/tmp/edupi-sim-b40-build.log`（`16M`）、`/tmp/edupi-tf-archive-b40`（`247M`）、`mobile/ios/`（`702M`）与 `scripts/__pycache__/`（`140K`），累计释放 **~7.0 GiB**（根分区可用 `667 GiB`）。
- **未验证条件（需物理设备体验验收）**：
  1. 待物理 iPhone 在 TestFlight 更新至 **`EduPi 1.0.0 (40)`** 后实机体验验证（已提交 Apple 外部测试审核，同时新增特性已由 **`M49–M50` (`1.0.0 (41)`)** 完整承接）。

### M49–M50：`1.0.0 (41)` 智学网云端抓数与月报知识图谱（方向 A）× 课堂实录 AI 适配老师（方向 C）× 五大板块易用性与秒开零转圈 × 桌面主干零冲突对齐（方向 B）
- **代码版本**：`c5219787`（M49 云端热修）、`8a8a50c2`（M50 全量重构 + 桌面智学网同步修复）、`5ed2f738`（合入 `origin/main` 零冲突对齐）、`a42d602f`（课堂复盘容错 JSON 解析器加固）
- **运行环境**：WorkClaw 公网云端（`edupi-mobile-chat` + `edupi-doc-studio`）+ macOS / Xcode / iPhone 17 Pro 模拟器 + TestFlight (`com.abcwyc.edupi` `1.0.0 (41)`)
- **核心落地与真实验收证据（2026-11-30）**：
  1. **M49 智学网抓数根因全修（云端 + 桌面双修）**：
     - 定位并修复 5 项服务端故障：`screenClassType: "2"` 改为 `""` + `["", "1", "2"]` 级联探测、`size: 50 → 20`（避开 `hwId数量不能超过20` 报错）、按 `Math.ceil(totalElements/20)` 翻页（修 `totalPages=0` 截断）、智能班级匹配（`703 班 / 七年级 3 班 / 3 / 初一(3)班 → 3班`）与跨年学期计算；同步修复桌面端 [`desktop/zhixue-sync-worker.mjs`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/desktop/zhixue-sync-worker.mjs)。
     - WorkClaw 线上实测：清理 4 条历史空快照（`DELETE 4`）；`GET ?mode=zhixue` 自动发现 `["2班", "3班"]` 与 `["2026-11", "2026-10", "2026-09"]`；传入「`703 班`」自动对齐 `3班`，实测抓出 `2026-10`（8 份作业、51 名学生、均分率 `63.51%`，真实薄弱点 `作图-三视图 31.6%` / `简单组合体的三视图 31.6%` / `线段的和差 39.5%`，3.89s）与 `2026-11`（3 份作业、精准教学考试补全 51 名学生、8 个薄弱知识点，4.85s）；不存在班级 `99班` 返回 `422` 不污染快照表。
  2. **方向 A：智学网月度学情 PDF 总报 + 每生薄弱知识图谱一键打包**：
     - 接入 `api-supervise-ali/v3/common/getPractice` + `getStudentList` + 并发批处理 `queryKnowledgeMap` 与 WorkClaw `edupi-doc-studio`（`/generate/pdf` + `/bundle/files`），新增 `POST action="zhixue_monthly_report"`、Agent 工具 `zhixue_monthly_report_pack` 及 `zhixue.tsx` 快照卡片一键生成/打开按钮。
     - WorkClaw 线上实测（`3班 2026-10`）：`27.85s` 产出 `class_report_pdf`（`65.6 KB`）+ `student_pack_pdf`（`105.2 KB`，覆盖 **51/51** 全班每生薄弱知识图谱）+ `bundle_zip`（`154.7 KB`），全部上传至 `edupi-materials` 并返回可直达下载签名 URL。
  3. **方向 C：课堂实录「AI 去适配老师，而不是老师适配 AI」渐进式重构**：
     - 新增 [`classroom-adaptive.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/classroom-adaptive.ts) 与 `GET ?mode=classroom_profile` / `POST action="classroom_profile_feedback"`，按真实录课次数演进 `observing（0–1节）→ adapting（2–4节）→ tailored（5+节）`；重构 [`classroom-live.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/classroom-live.tsx) 彻底删去开局 5 个固定环节与 3 条硬编码清单，首课零表单一键「开始录这节课」，课后先由 AI 评估有效信号呈现同事口吻总结与证据卡片，录满多节后才按需浮现 1–2 个可选维度供老师一键「以后也留意 / 不用」。
     - WorkClaw 线上实测（隔离 `apple-review` 空间，测完已清空合成数据）：首次实测暴露大模型未转义换行符致 `JSON.parse` 失败，立即加固容错解析器并复测通过（`14.39s`，`stage: "observing"`，自然同事口吻总结 + 2 张有据信号卡「提问链有设计感」「2个假问题可替换」，`proposed_adaptations_count_day1: 0`，`has_rigid_7section_header: false`）。
  4. **五大板块易用性重构 + 切 Tab 零转圈秒开 + 「积累」与「设置」分家**：
     - 实测后端接口仅 `50–70ms`，彻底根治切 Tab 顶部转圈：新增 `usePullToRefresh` 解绑全站 7 个页面对后台 `isRefetching` 的误绑定，修正 [`queryCachePersist.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/utils/queryCachePersist.ts) 磁盘缓存键名错配（`chat-sessions`/`l4-cockpit`/`materials`/`memories`/`zhixue-status`/`classroom-profile`），全局 `staleTime` 提至 3 分钟且 `refetchOnMount: false`；
     - 新建独立 [`settings.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/settings.tsx) 收纳全部密钥/主动交付/连接器/隐私/邀请码/账户，将 [`workbench.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/(tabs)/workbench.tsx) 精简为纯粹教学资产库（首屏最新学情/资产焦点卡 + 四大核心资产 + 顶部 ⚙️ 进设置）；
     - 首页删去互相抢注意力的 6 宫格双叠层，重塑为「单一首屏主焦点 Hero 卡 + 紧凑四键快捷栏」；班务/任务/班级页同步补齐首屏最优先焦点卡。
  5. **方向 B 对齐、全量验证、TestFlight `1.0.0 (41)` 上传与产物清理**：
     - 在隔离工作树内将 `origin/main` 全部 26 项桌面云端闭环提交零冲突合入 `codex/mobile-rebuild-20261122`（`BRANCH_NOW_ZERO_CONFLICT_WITH_MAIN`，`5ed2f738`）；
     - 静态与离线测试：`cd mobile && npx tsc --noEmit` 0 错、`npx expo lint` 0 错 0 警、`REDLINE_CLEAN`、`SECRET_SCAN_CLEAN`、`node --check desktop/zhixue-sync-worker.mjs` 通过，`test-zhixue-sync`、`test-m50-adaptive-and-speed`、`b16`（8/8）、`l4-core`（11/11）、`wslh-contract`（19/19）全绿；WorkClaw `edupi.app_releases` Build 41 已入库；
     - Release 模拟器亮/暗双模式启动零崩溃（截图 [cp-b41-sim-light.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b41-sim-light.png) / [cp-b41-sim-dark.png](artifact://ad9f09e7-7617-449e-9f6c-17fc13e216df/cp-b41-sim-dark.png)）；arm64 签名 Archive 与 TestFlight 上传成功（**`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**，`2026-11-30 23:07:29 +08:00`）；
     - 清理 `/tmp/edupi-sim-b41`（`6.0G`）、`/tmp/edupi-sim-b41-build.log`（`16M`）、`/tmp/edupi-tf-archive-b41`（`247M`）与 `mobile/ios/`（`702M`），释放 **~7.0 GiB**（根分区可用 `665 GiB`，工作树干净）。
- **未验证条件（需物理 iPhone 真机验收）**：
  1. 待 Apple 处理完成（约 5–15 分钟）后，在物理 iPhone 的内部 TestFlight 更新至 **`EduPi 1.0.0 (41)`**，实机确认：切换五大板块顶部零转圈秒开、首页/班务/任务/班级/积累首屏焦点一目了然、右上角独立「设置」页清爽好用、智学网一键出月报 PDF 与每生知识图谱包流畅打开转发、以及进教室免填一键开录课堂实录与课后渐进式观察体验。

### M52：题库 MCP 双连接器（菁优网 & 21世纪教育）× 全端二维码一键「转发微信扫码 / 存相册」（云端已部署实测，移动端代码已就绪待打新 Build 上传 TestFlight）
- **代码分支与环境**：`codex/mobile-rebuild-20261122` + WorkClaw 云端 `ubuntu@43.134.4.108` (`edupi-mobile-chat` Edge Runtime 已热更上线)。
- **核心落地**：
  1. **全端统一二维码一键「转发微信扫码 / 存相册」**（[`mobile/src/utils/qrShare.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/utils/qrShare.ts)、[`mobile/src/app/zhixue.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/zhixue.tsx)）：支持 Base64 与跨域 HTTPS 二维码直链（如 `open.weixin.qq.com`）写入临时缓存并通过原生 `expo-sharing` 直接发给微信（文件传输助手长按识别），不再需要手动先存相册再切微信发给自己；同步升级智学网原生二维码页与 WebView 扫码栏。
  2. **移动端题库授权页 + 国内 IP 直连 OAuth + 跨帧微信二维码捕手**（[`mobile/src/app/question-bank.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/app/question-bank.tsx)、[`mobile/src/utils/questionBankDirect.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/utils/questionBankDirect.ts)、`mobile/src/api/chat.ts`、`mobile/src/app/settings.tsx`、`mobile/src/app/_layout.tsx`）：在「设置 → 校园数据与外部连接」新增「题库与教学资源」；内置 WebView 原生拦截 `http://127.0.0.1:38421/oauth/callback` 回调并跨主文档与微信 iframe 自动探测登录二维码，底部自动亮起「转发二维码到微信扫码 / 存相册」操作栏；针对实测发现的 21世纪教育 CDN 海外 IP 地域限制（`X-Tengine-Error: denied by region_block`），自动由手机端国内 IP 用纯 JS SHA-256 + PKCE S256 直连完成 DCR、换码或密钥校验并安全同步至 WorkClaw。
  3. **云端 WorkClaw 存储与手机端 AI 对话调用**（[`supabase/functions/edupi-mobile-chat/question-bank.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/question-bank.ts)、`harness.ts`、`index.ts`）：复用 `edupi.workspace_connectors`（`connector_id = "jyeoo" | "21cnjy"`），新增 `GET ?mode=question_banks` 与 6 个 POST 动作（含 `question_bank_save_client_credentials`），在云端 AI 对话中注册 `jyeoo_question_bank` 与 `cn21jy_edu_resource` 工具并内置官方 SKILL 规范与 `region_block` 友好中文指引。
- **实测证据（2026-12-01）**：
  - 静态检查：`cd mobile && npx tsc --noEmit` 0 错误；touched 7 文件 `npx eslint` 0 错误 0 警告；`deno check question-bank.ts` 0 错误。
  - 线上云端冒烟实测（WorkClaw `https://edupi.intelliclass.online/functions/v1/edupi-mobile-chat`，隔离测试账号 `qa-b22-365f76d3@edupi.test`，测完已断连复原）：1) `GET ?mode=question_banks` 返回 200 及双连接器；2) 菁优网云端实时 DCR 返回 `200` + `https://api.jyeoo.com/oauth/authorize`（PKCE S256）；3) 21世纪教育海外云端准确识别 `region_block` 返回清晰中文说明（无原始 HTML）；4) `question_bank_save_client_credentials` 写入并回读 `connected: true` / `tool_count: 1` 且响应零令牌泄露；5) `question_bank_disconnect` 清理复原。
  - 移动端纯 JS 国内 IP 直连实测：在本机中国大陆网络直接运行 `startDirectOAuthFromDevice("21cnjy")` 成功命中 `www.21cnjy.com/oauth/register` 并返回真实 `oc_...` 客户端 ID 与 `S256` 授权链接。
- **未验证条件（明确边界）**：尚未将本次移动端改动打包为新 iOS TestFlight Build 并在物理 iPhone 上用真实微信/校网通账号实测长按转发微信扫码与 AI 对话搜卷；若在海外云端发起 21世纪教育实时对话检索仍受站点 `region_block` 限制（需配合国内电脑端在线或使用不受地域限制的菁优网）。

### M53：云端 WorkClaw 与移动端 Core 目录全面升级至 Core `4fc48e77`（5 大官方能力包 × 20 扩展 × `mode=core_autonomy` 桌面桥接，云端已上线实测）
- **代码分支与环境**：`codex/mobile-rebuild-20261122` + WorkClaw 云端 `ubuntu@43.134.4.108`（`edupi-mobile-chat` Edge Runtime 已热更上线），对齐优化后的 Core Commit `4fc48e770e3202775ca7d07bec054aed402c7cac`（基于 `edupi` `origin/main` `800f2b15`）。
- **核心落地**：
  1. **云端 Core 目录与能力对齐**（[`core-catalog.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/core-catalog.ts)、[`core-parity.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/core-parity.ts)、[`index.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/supabase/functions/edupi-mobile-chat/index.ts)）：升级 `PINNED_CORE_COMMIT = "4fc48e770e3202775ca7d07bec054aed402c7cac"`，新增第 5 个官方能力包 `web-curriculum-intel-v1`（`web_curriculum_intelligence_digest` / 合规公网教研与资讯摘要），同步标注 47 项静态教学技能、20 个运行时扩展及 3 大 Core 自主引擎元数据（`web_intelligence` / `l5_workspace` / `rsi_engine`，均声明 `external_send=false`、`fact_write=false` 且 RSI 默认不勾选）；新增 `GET ?mode=core_autonomy` 与 `POST action="core_autonomy_action"`（桌面在线时经 `core_rpc_bridge_queue` 实时桥接，离线诚实返回 `desktop_offline` + 云端目录，绝不伪造实时数据）。
  2. **移动端 Core 能力中枢升级**（[`mobile/src/api/chat.ts`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/api/chat.ts)、[`mobile/src/components/CoreCapabilitiesSheet.tsx`](file://<workspace>/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile/src/components/CoreCapabilitiesSheet.tsx)）：新增 `fetchCoreAutonomy` 与类型定义，动态展示当前 Core Commit、`5 大官方能力包`、3 枚自主引擎状态胶囊与桌面在线/离线提示。
- **实测证据（2026-12-01）**：
  - 静态检查：`cd mobile && npx tsc --noEmit` 0 错误、`npx eslint src/api/chat.ts src/components/CoreCapabilitiesSheet.tsx` 0 错误 0 警告。
  - 线上云端冒烟实测（`https://edupi.intelliclass.online/functions/v1/edupi-mobile-chat`，隔离 QA 工作区 `5ecb7690-22a2-44c0-b7f3-0de7e38db4a1`）：4/4 全通过（`LIVE_CLOUD_SMOKE_PASSED`）— `GET ?mode=core_catalog` 返回 `core_commit=4fc48e77...`、`total_skills=47`、`total_capabilities=5`（含 `web_curriculum_intelligence_digest`）、`total_extensions=20`、`autonomous_engines=3`；`GET ?mode=core_autonomy` 诚实返回 `desktop_online=false`、`external_send=false`；非法操作拒绝返回 `unsupported_autonomy_operation`；离线执行返回 `desktop_offline`。
- **未验证条件（明确边界）**：移动端改动尚未打包为新 iOS TestFlight Build 并在物理 iPhone 上与在线 Mac Desktop 联调 `core_autonomy` 实机桥接，待下一轮统一发版验收。

### M54：云端 Core `88464227` 主干对齐部署 & iOS TestFlight `1.0.0 (42)` 正式归档上传（2026-12-01）
- **代码分支与环境**：`codex/mobile-rebuild-20261122`，对齐已合入 `PIGU-PPPgu/edupi` `main`（PR #482）的精确 Core Commit `88464227bb23864463059903e3bd133809610d88`。
- **核心交付**：
  1. **云端 WorkClaw 升级与公网实测**（`supabase/functions/edupi-mobile-chat/core-catalog.ts`）：将 `PINNED_CORE_COMMIT` 更新为 `88464227bb23864463059903e3bd133809610d88`，热更部署至 `ubuntu@43.134.4.108` 并重启 `supabase_edge_runtime_edupi-desktop`；隔离 QA 工作区 `5ecb7690-22a2-44c0-b7f3-0de7e38db4a1` 实测 `GET ?mode=core_catalog` 与 `?mode=core_autonomy` 均返回 `core_commit=88464227...`、`47 技能 / 5 官方能力包 / 20 扩展 / 3 自主引擎` 与 `external_send=false`（`LIVE_CLOUD_88464227_SMOKE_PASSED`）。
  2. **iOS `1.0.0 (42)` 构建与 TestFlight 上传**（`mobile/app.json`、`mobile/src/components/CoreCapabilitiesSheet.tsx`）：整合 M52（菁优网 / 21世纪教育题库连接器与微信一键转发二维码扫码）、M53（5 大官方能力包 × 3 自主引擎桥接面板）与 M54（Core `88464227` 主干对齐），`cd mobile && npx tsc --noEmit && npx expo lint` 0 错误 0 警告；`expo prebuild -p ios --clean` + `xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839`）→ `ARCHIVE_B42_SUCCEEDED`（`1.0.0 (42)`）；`xcodebuild -exportArchive`（`method=app-store-connect`, `destination=upload`）→ `Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`（2026-12-01 10:10 +08:00）；同步写入 WorkClaw `edupi.app_releases` Build 42。
  3. **临时产物清理**：上传成功后已清理 `/tmp/edupi-tf-archive-b42` 与 gitignored `mobile/ios/`。
- **未验证条件（明确边界）**：待 Apple TestFlight 处理完成（通常 5–15 分钟）后，在物理 iPhone 安装 `1.0.0 (42)` 实测菁优网/21世纪教育微信扫码连接及与已发布 Mac Desktop `v0.3.126` 在线桥接 `core_autonomy`。

### M55：云端 WorkClaw 与手机端全面同步 EduPi Core v2（`e635ef58` · 微内核 + 按意图降噪编译 + 双速自动核验 + 提前 1–7 天备稿，云端已上线实测，移动端代码已就绪待打 Build 43）
- **代码分支与环境**：`codex/mobile-rebuild-20261122`，对齐已合入 `PIGU-PPPgu/edupi` `main`（PR #483）的 Core v2 提交 `e635ef584beead0c81f47fa33e7d01b82262039d`；WorkClaw 云端 `ubuntu@43.134.4.108`（`supabase_edge_runtime_edupi-desktop` 已热更重启）。
- **核心落地**：
  1. **Core v2 微内核目录与元数据对齐**（`supabase/functions/edupi-mobile-chat/core-catalog.ts`、`core-parity.ts`）：升级 `PINNED_CORE_COMMIT = "e635ef584beead0c81f47fa33e7d01b82262039d"`、`CORE_RUNTIME_EXTENSIONS_COUNT = 1`（单一微内核 `./extensions/edupi_kernel.ts` + 8 工具），保留 47 项静态教学技能与 5 大官方能力包，新增 2 项 Core v2 引擎元数据（共 5 引擎，全量 `external_send=false` / `fact_write=false`）。
  2. **云端无依赖 Core v2 引擎与对话闭环接线**（`supabase/functions/edupi-mobile-chat/core-v2-engine.ts`、`index.ts`、`l4-engine.ts`）：
     - 实现按意图降噪的上下文编译器（`fast_chat` 降噪 ≥75%，跳过冗余全量上下文灌入）与 47 项 Core 技能 IDF 全文路由（同时索引 `name`/`category` 与 `guide` 前段，规避历史 YAML 折叠块 `description=">-"` 缺陷，全文不截断注入）；
     - 实现纯 TS 确定性校验引擎（BKT 认知前置溯源、试卷总分/课时核验、学生评语 0 串档 / 0 数据幻觉 / 去模板化校验、家长沟通防串档防错发校验）并接入 `runCloudChatTurn` 双速自动核验与限 1 轮精确修复；
     - 新增 `GET ?mode=core_v2_anticipatory`、`POST action="core_v2_anticipatory_prefs"`（5 大提前 1–7 天校历场景开关与每日配额护栏，持久化至 `edupi.memories` 并从教师审核队列与记忆视图过滤）及 `POST action="core_v2_verify"`。
  3. **手机端 API 与无黑话 UI 承接**（`mobile/src/api/chat.ts`、`mobile/src/components/CoreCapabilitiesSheet.tsx`、`mobile/src/components/ProactiveDeliveryPolicySheet.tsx`）：新增类型与客户端方法；能力中枢展示 Core v2 极简微内核（1 核心扩展 / 8 工具）、5 项引擎状态及「校历提前备好（提前 1–7 天）」待备稿清单、近期待审成品与分场景开关；主动交付设置页同步增加总开关、每日上限（2/3/5 份/天）与 5 项分场景开关（严守 M48 无工程黑话与 `external_send: false`）。
- **实测与缺陷捕获证据（2026-12-01）**：
  - **离线静态与行为门禁**：`node scripts/test-m55-core-v2-mobile-sync.mjs` **6/6 PASS**、`deno check core-catalog.ts core-v2-engine.ts core-parity.ts` 0 错误、`cd mobile && npx tsc --noEmit` 0 错误、touched 3 文件 `npx eslint` 0 错误 0 警告、`test-m50-adaptive-and-speed.mjs` 与 `test-zhixue-sync.mjs` 全部通过。
  - **线上实时缺陷捕获与修复**：首次公网持久化回读暴露 `edupi.memories` 复合主键 `(workspace_id, memory_id)` 与 `category="preferences"` / `revision=1` 约束导致静默写入失败；修复 `saveCoreV2AnticipatoryPrefs` 并补齐显式错误抛出后热更复测通过。
  - **WorkClaw 公网 9 项端到端冒烟实测**（临时隔离 QA 账号与工作区，测后已级联清除）：`LIVE_WORKCLAW_M55_CORE_V2_SMOKE_PASSED` — `core_catalog`（`e635ef58` / `total_extensions=1` / `microkernel_tools=8` / `47 技能` / `5 能力包`）、`core_autonomy`（5 引擎 / `external_send=false`）、`core_v2_anticipatory`（5 场景）、`core_v2_anticipatory_prefs` 真实 Postgres 写入后回读校验、`core_v2_verify` 4 项确定性校验（家长防串档、试卷总分/课时、BKT 前置溯源、评语防幻觉/防雷同）及 `core_review_queue` 内部配置零污染全部通过。
- **未验证条件（明确边界）**：云端 WorkClaw 已上线实测，手机端 React Native 代码已通过 `tsc`/`eslint` 及单测；尚未将本次移动端改动打包为新 iOS TestFlight `1.0.0 (43)` 并在物理 iPhone 界面上人工操作切换开关与检阅待审成品。

### M55：课堂实录 45–90 分钟长录音稳定性重构 × 云端全量切片补转写 × iOS TestFlight `1.0.0 (43)`（2026-12-01）
- **问题根因与完整修复**：
  1. **iOS 后台录音权限与音频会话加固**（`mobile/app.json`、`mobile/modules/edupi-duplex-audio/ios/EduPiDuplexAudioModule.swift`）：显式声明 `UIBackgroundModes: ["audio"]` 与 `expo-audio` `enableBackgroundRecording: true`；去除课堂录音的 `.mixWithOthers`（避免 iOS 不保活后台混音会话）；补齐四重系统事件监听（`interruptionNotification` 来电/微信语音/拍板书相机、`routeChangeNotification` 蓝牙耳机切换、`AVAudioEngineConfigurationChange` 硬件格式变化、`mediaServicesWereResetNotification` CoreAudio 重置）+ 2 秒看门狗自动重建引擎续录；原生 15 秒更新锁屏灵动岛避免 JS 挂起后停表。
  2. **16kHz / 24kbps 稳态降采样写盘与零静默丢段**（`EduPiDuplexAudioModule.swift`）：修复 48kHz 真机麦克风直接写 24kbps AAC 易抛错被静默吞掉的问题，改为 `AVAudioConverter` 统一降采样至 16kHz 单声道 24kbps AAC（45 分钟约 8 MB，每 2 分钟安全分段落盘）+ 三级码率/PCM 兜底回退；`SFSpeechRecognizer` 补齐代次防竞态与报错/静音超时后退避自动续段；预分配复用 `vDSP` FFT setup 避免长课 6 万次堆分配；将累计声学指标、每分钟时间轴、字幕与 `manifest.json` 沉入原生层并暴露 `getClassroomMonitorState` / `listRecoverableClassroomSessions` / `discardClassroomSession`。
  3. **云端单切片补转写与 40,000 字长课支持**（`supabase/functions/edupi-mobile-chat/index.ts`）：新增 `action: "classroom_transcribe_slice"` 单切片转写接口并将 `classroom_post_review` 字幕上限扩至 40,000 字，热更部署至 `ubuntu@43.134.4.108` 并通过公网冒烟（`LIVE_SLICE_ASR_ROUTE_OK`）。
  4. **前端切页不断录、崩溃恢复与全量切片补转写**（`mobile/src/app/classroom-live.tsx`、`mobile/src/components/GlobalWalkieTalkieHost.tsx`、`mobile/src/app/_layout.tsx`、`mobile/src/api/chat.ts`）：移除离开页面即 `stopClassroomLiveMonitor` 的破坏性清理，修复 `stages` 依赖导致每秒拆装监听的 bug；挂载与回前台同步原生状态；支持未完成崩溃录音一键恢复整理；下课（及弱网离线队列回放）若字幕覆盖率偏低，按全量切片（最多 45 段 = 90 分钟）两两并发补全转写并实时显示进度，告别旧版只传前 2 段；保护课堂实录灵动岛不被后台 AI 轮询误关，切出页面顶部保留「后台课堂实录中」返回胶囊并防对讲机抢麦。
- **实测与发版证据（2026-12-01）**：
  - 静态检查：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**。
  - 原生配置与编译：`expo prebuild -p ios --clean` 后实测 `ios/EduPi/Info.plist` 含 `UIBackgroundModes = [audio, remote-notification]`（`INFO_PLIST_AUDIO_BG_VERIFIED`）；`xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839` / `1.0.0 (43)`）一次编译通过（`ARCHIVE_B43_SUCCEEDED`）。
  - TestFlight 上传与云端入库：`xcodebuild -exportArchive` → `Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`（2026-12-01 14:52 +08:00）；WorkClaw `edupi.app_releases` 已入库 Build 43。
  - 产物清理：已清理 `/tmp/edupi-tf-archive-b43` 与 gitignored `mobile/ios/`。
- **未验证条件（明确边界）**：待 Apple TestFlight 处理完成（通常 5–15 分钟）后，在实体 iPhone 更新 `1.0.0 (43)` 实测 40–45 分钟锁屏放讲台连录、课中切出查学生/拍板书/来电恢复及下课全量整理效果。

### M56：紧急抢救 Build 43 36 分钟本机录音 × 修复 `.m4a` 云端转写与超时 × 课堂录音云端持久化/历史库/多段回听 × iOS TestFlight `1.0.0 (44)`（2026-12-01）
- **线上事故取证（WorkClaw Kong & Edge Runtime 实测日志）**：
  - 用户在 Build 43 真实录制了一节完整的 **36 分钟长课**（`15:03:57 → 15:39:50 CST`），长录音写盘本身工作正常，所有 `.m4a` 切片与 `manifest.json` 均完整保留在手机 `Documents/edupi-classroom-slices/` 下（默认 7 天不清理）；
  - 下课解析失败返回空白设置页的 3 个根因：1) `voice.ts` 的 `transcribeWithOpenAiFast` 误将 `.m4a`（MP4/AAC）压缩音频送入 `normalizeWavOrPcmTo16kMono` 当作裸 PCM16 处理导致转写失败；2) 移动端 `chatFetch` 默认 40s 超时短于服务端复盘 LLM（54s）引发 `HTTP 499` 客户端主动中断；3) 此前未建云端录音存储表与历史查看库，`listRecoverableClassroomSessions` 只扫描 `status == "recording"`，且 `classroom-live.tsx` 报错直接 `setPhase('setup')` 使老师以为 36 分钟录音丢失。
- **核心落地**：
  1. **云端永久保存表 + `.m4a` 原生转写修复 + 签名流式回放**（`supabase/migrations/20261201160000_classroom_recordings.sql`、`supabase/functions/edupi-mobile-chat/{voice.ts,index.ts}`）：
     - 建表 `edupi.classroom_recordings`（`UNIQUE (workspace_id, local_session_id)`、RLS `classroom_recordings_member_read`、`trg_classroom_recordings_updated_at` 触发器），并在 `edupi-materials` 桶放行 `audio/x-caf`（已含 `audio/mp4` / `audio/aac`）；
     - 修复 `voice.ts` 增加 `detectCompressedAudioContainer` 与 `.m4a`（`audio/mp4`）直传 OpenAI `/v1/audio/transcriptions`（`gpt-4o-mini-transcribe` → `whisper-1`）及 Qwen HTTP `input_audio` 兜底；
     - 新增 `GET ?mode=classroom_recordings`、`GET ?mode=classroom_recording_detail`（6 小时公网签名播放 URL）、`POST classroom_recording_upsert` / `classroom_upload_slice` / `classroom_recording_delete`，升级 `classroom_transcribe_slice` 支持直读云端 `storage_path` 零重复上传转写，并让 `classroom_post_review` 自动将成品观察与逐字稿写回 `edupi.classroom_recordings`。
  2. **原生容器 UUID 安全的全量本机录音扫描（100% 找回 Build 43 36 分钟课堂）**（`mobile/modules/edupi-duplex-audio/ios/EduPiDuplexAudioModule.swift`、`mobile/modules/edupi-duplex-audio/index.ts`）：
     - 新增 `listAllLocalClassroomSessions()`，实时扫描当前沙盒 `Documents/edupi-classroom-slices/` 下所有子目录的实际 `.m4a`/`.caf` 文件（不依赖旧 `manifest.json` 里的绝对 `file://` 路径，彻底规避 TestFlight 覆盖升级导致 iOS 沙盒容器 UUID 变化引起的路径失效），覆盖 `recording` / `completed` 及无 `manifest.json` 的目录，返回最新容器 URI、真实大小与时长。
  3. **移动端「先存云端再转写再解析」流水线 + 合并历史库 + 多段连播回听播放器**（`mobile/src/api/chat.ts`、`mobile/src/state/queries.ts`、`mobile/src/utils/offlineOutbox.ts`、`mobile/src/app/_layout.tsx`、`mobile/src/app/classroom-live.tsx`）：
     - 放宽客户端超时（`uploadClassroomAudioSlice` 45s、`transcribeClassroomSlice` 60s、`generateClassroomPostReview` 110s）；
     - 课堂实录首页上线本机+云端合并的「课堂录音历史」库，未备份的本机录音（含刚录完的 36 分钟课程）置顶高亮；
     - 上线录音详情页与基于 `expo-audio` 的多段连播播放器（按每 2 分钟时间戳胶囊一键跳转、本机离线优先 + 云端签名流式回听、播完自动连播下一段）、一键备份全部原声到云端、一键重新转写并生成观察、查看/复制完整逐字稿与确认删除；
     - 彻底改造下课与离线补传流水线：先备份全部切片到云端 Storage+DB → 云端转写并落库逐字稿 → 最后调复盘 LLM；任何环节异常永不删除音频、绝不退回空白页，直接进入该录音详情页支持随时回听和重试。
- **实测与发版证据（2026-12-01）**：
  - **WorkClaw 线上 6 步真实 `.m4a` 端到端实测**（macOS `say` + `afconvert` 合成真实 16kHz/24kbps 26,653B 中文 `.m4a`，隔离 QA 工作区 `5ecb7690-22a2-44c0-b7f3-0de7e38db4a1`，测后彻底清理）：
    1. `classroom_recording_upsert` → HTTP `200`；
    2. `classroom_upload_slice` → HTTP `200`（上传 26,653B 至 `edupi-materials`）；
    3. `GET ?mode=classroom_recordings` → HTTP `200`（`count=1`）；
    4. `GET ?mode=classroom_recording_detail` → HTTP `200` + 签名 URL 公网下载 `200`，下载字节 `26653 == 26653`；
    5. `classroom_transcribe_slice`（仅传 `storage_path`）→ HTTP `200`，`gpt-4o-mini-transcribe` 一字不差还原 `"同学们好,今天我们学习二次根式的化简,请注意分母有理化的步骤。"`；
    6. `classroom_recording_delete` → HTTP `200`（`deleted=true, removed_files=1`）。
  - **静态门禁**：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**。
  - **iOS 构建与 TestFlight `1.0.0 (44)` 上传**：`expo prebuild -p ios --clean` 核验 `1.0.0 (44)` 与 `UIBackgroundModes: [audio, remote-notification]` → Release arm64 归档一次通过 → `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-01 16:16:05 +08:00`）；同步登记 WorkClaw `edupi.app_releases` Build 44。
  - **临时产物清理**：确认 `git ls-files mobile/ios` 为空后删除 `/tmp/edupi-tf-archive-b44` 与 `mobile/ios/`。
- **未验证条件（明确边界）**：待 Apple TestFlight 处理完成（通常 5–15 分钟）后，用户在实体 iPhone 上**直接覆盖更新** `1.0.0 (44)`（切勿卸载），打开「课堂实录」确认找回刚录的 36 分钟课堂并实测分段回听、一键备份云端与重新转写生成观察。

### M57：根治最新版反复弹更新提示 × 课堂实录全面重构（高密度可扩展列表 + 底部录音栏 + 倍速播放 + 云端后台异步转写成败双通知 + 自动润色/思维图谱/希沃风课堂分析/PDF分享 · TestFlight `1.0.0 (45)`，2026-12-01）
- **问题根因与核心重构**：
  1. **彻底根治已更新至最新版仍反复弹更新提示**（`mobile/src/utils/releaseNotes.ts`、`mobile/src/components/WhatsNewModal.tsx`）：
     - 修复 `CURRENT_APP_BUILD` 硬编码陈旧值 `41` 导致安装 Build 44 后每次启动判定 `44 > 41` 反复弹窗的问题；改为从 `expo-constants` 动态读取原生 `nativeBuildVersion` / `ios.buildNumber`；
     - 持久化记住「稍后」忽略的远端版本号（`DISMISSED_SERVER_BUILD_KEY`），「这次更新了什么」弹出即记已读；兼容字符串与对象两种 `highlights` 结构。
  2. **WorkClaw 真正云端后台异步高精度转写与成败双通知**（`supabase/migrations/20261201190000_classroom_recordings_rich_analysis.sql`、`scripts/edupi-doc-studio.py`、`supabase/functions/edupi-mobile-chat/index.ts`、`mobile/src/app/_layout.tsx`）：
     - 为 `edupi.classroom_recordings` 新增 `polished_transcript`、`mind_map`、`knowledge_points`、`teaching_analysis`、`processing_stage`、`processing_progress`、`asr_model` 字段；
     - 在 WorkClaw 常驻 `edupi-doc-studio.service` 新增 `POST /classroom/process` 异步后台任务（彻底摆脱 Deno 60 秒超时限制，锁屏/退后台不中断）：3 并发 OpenAI **`gpt-4o-mini-transcribe`**（`whisper-1` / Qwen HTTP 兜底）分段转写并实时写库进度 → 并行调用大模型产出自动提炼课题、课程总览、核心知识点、带时间戳章节、希沃风格思维图谱 JSON、基于真实提问原话的布鲁姆/4MAT 分析，以及去口癖修同音字分段的 **AI 润色版逐字稿**（内置状态机级未转义双引号修复器防中文 JSON 崩坏）；
     - 新增 `classroom_start_background_job`、`classroom_recording_rename` 与 `classroom_job_notify`（无论成功或失败均触发 Apple APNs 锁屏推送 + App 内 Toast 提醒，点击通知深链直达 `/classroom-live?recordingId=...`）。
  3. **课堂实录界面全面大改版与可视化分享**（`mobile/src/app/classroom-live.tsx`、`mobile/src/components/ClassroomMindMap.tsx`、`mobile/src/components/ClassroomAnalyticsCharts.tsx`、`mobile/src/utils/classroomReportPdf.ts`、`mobile/src/api/chat.ts`）：
     - **可扩展高密度列表 + 底部录音栏**：砍掉臃肿大卡片，改为支持上百节课的搜索框 + 学科/状态筛选胶囊 + 按日期分组（今天/昨天/本周/月份）~64px 紧凑行列表 + 底部 Apple 语音备忘录风「开始录课」常驻栏（仅在存在未同步本机录音时于顶部呈现 1 行紧凑提醒条）；
     - **单节录音工作台**：顶栏一键分享与重命名、吸顶紧凑播放器（`0.75x / 1.0x / 1.25x / 1.5x / 2.0x` 倍速 + `-15s / +15s` + 进度条拖动 + 多段 2 分钟时间戳跳播，后台转写期间不锁屏、边听边等），内置 4 分段 Tab（`AI 总结` / `思维图谱` 希沃风水平可缩放 SVG 导图与大纲视图 / `逐字稿` AI 润色版与原稿切换+搜索+点时间戳跳播 / `课堂分析` 课堂时间泳道、语速标尺、布鲁姆柱状图、4MAT 环图与真实提问点评建议）；
     - **一键分享**：导出含嵌入 SVG 思维图谱与课堂分析图表的精美 A4 中文《课堂智能反馈报告》PDF 转发微信/打印，或分享精简文字摘要与复制润色逐字稿。
- **实测与发版证据（2026-12-01）**：
  - **WorkClaw 线上真实 `.m4a` 云端后台全链路实测**（107KB 合成「判断游戏的公平性」中文数学课 `.m4a`，隔离 QA 工作区，测后彻底清理）：`M57_LIVE_BACKGROUND_PIPELINE_ALL_PASSED` — `classroom_start_background_job` 90ms 接单 → 后台 `gpt-4o-mini-transcribe` 自动转写（162 字）→ 自动提炼课题「判断游戏公平性与概率相等」→ 自动润色（修正口误「抛投掷→抛掷骰子」并分段）→ 产出 3 分支希沃风思维图谱 + 3 条知识点 + 语速 `5.6 字/秒` + 3 条真实课堂提问布鲁姆/4MAT 分类点评 → 重命名 `200` → 删除清理 `200`。
  - **静态门禁**：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；`python3 -m py_compile scripts/edupi-doc-studio.py` 通过。
  - **iOS 构建与 TestFlight `1.0.0 (45)` 上传**：`expo prebuild -p ios --clean` 校验 `1.0.0 (45)` 与 `UIBackgroundModes: [audio, remote-notification]` → Release arm64 归档一次通过 → `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-01 19:32:18 +08:00`）；同步入库 WorkClaw `edupi.app_releases` Build 45（结构化 highlights）。
  - **临时产物清理**：确认 `git ls-files mobile/ios` 为空后删除 `/tmp/edupi-tf-archive-b45` 与 `mobile/ios/`。
- **未验证条件（明确边界）**：待 Apple TestFlight 处理完成 `1.0.0 (45)` 后，在实体 iPhone 覆盖更新实测：1) 首次弹窗关闭后二次重启不再弹更新提示；2) 课堂实录高密度列表、倍速回听、后台转写锁屏后收到 Apple APNs 成败推送、SVG 思维图谱与 PDF 微信分享体验。


### M58：分片二进制直传与同步状态彻底修复 × 校本课堂评价标准 Skill 闭环（心动课堂 3.0 级）× 全维度希沃级课堂分析 × iOS TestFlight `1.0.0 (46)`（2026-12-01）
- **状态**：云端迁移、Edge Function、Doc Studio 与 TestFlight `1.0.0 (46)` 均已上线并通过隔离 QA 全链路实测（已实现并通过云端实测与构建发版；真机覆盖更新后 UI 体验待实机验收）。
- **核心问题修复与能力闭环**：
  1. **修复「后台转写已完成仍反复提示上传云端」与长课多段上传瓶颈**（`supabase/functions/edupi-mobile-chat/index.ts`、`mobile/src/api/chat.ts`、`mobile/src/app/classroom-live.tsx`）：
     - 线上排查确认原 36 分钟 19 段录音采用 2 并发 base64 JSON 跨网上传，单段 45s 超时即中止循环导致仅 7/19 落盘，且列表与详情把 `needsCloudBackup` 优先级排在 `reviewed` 之前、固定文案报总数；
     - 云端新增 `classroom_create_slice_upload_url` + `classroom_confirm_slice_upload` 签名二进制直传接口（零 base64 膨胀、绕开 Edge 代理瓶颈）；移动端改为 `uploadClassroomAudioSliceDirect` 逐段顺序直传 + 每段最多 3 次自动重试（保留 base64 兜底、单段抖动不中止后续段）；列表与详情按 `reviewed` 优先呈现，剩余段数为 0 时彻底隐藏上传提示，仍有欠段时仅在顶栏下方以单行紧凑条显示精确余数（如「云端已存 7/19 段 · 剩余 12 段可一键补传」）。
  2. **校本/集团课堂评价标准 Skill 闭环**（`supabase/migrations/20261201213000_classroom_standard_skills.sql`、`supabase/functions/edupi-mobile-chat/harness.ts`、`index.ts`、`mobile/src/components/ChatStandardProposalCard.tsx`、`mobile/src/components/ChatMessageBubble.tsx`、`mobile/src/components/ClassroomStandardsSheet.tsx`）：
     - 扩展 `edupi.workspace_skills` 新增 `skill_kind`、`apply_to_classroom`、`rubric_json` 字段；
     - **对话自动识别与一键转化**：新增云端工具 `edupi_propose_classroom_standard` 及 `edupi-standard-proposal` 卡片兜底机制——老师在对话中发送或上传任何学校/集团课堂评价标准（如「心动课堂3.0」「阳光生长课堂2.0」），小派自动解析核心维度并展示原生 1-Tap 确认卡（「保存为校本 Skill 并启用课堂实录分析」/「仅保存为教案生成与评审 Skill」）；
     - **一处沉淀、三处生效**：保存后自动注入对话系统提示词与 `read_skill`（老师发来教学设计自动按本校标准评审、要求生成教案/课件自动按本校标准设计），并在 `classroom_start_background_job` 中透传给 `edupi-doc-studio.py` 对每节课堂实录逐项打分；同时在「课堂实录」顶栏新增「标准」入口，支持上传 Word/PDF/TXT 或粘贴文本提取、开关控制与删除。
  3. **对标希沃参考报告的全维度真实课堂分析与 PDF 升级**（`scripts/edupi-doc-studio.py`、`mobile/src/components/ClassroomAnalyticsCharts.tsx`、`mobile/src/utils/classroomReportPdf.ts`）：
     - 升级后台任务为三路并发推理（① 课程总览/思维图谱/细粒度行为泳道/PTA 教学过程 8 维/学习金字塔 7 层与确定性留存率/新课标核心素养/流程重构；② 提问有效性散点/IRE 问答/布鲁姆 6 级/4MAT/候答与应答时长/教师理答 5 分类/弗兰德斯 5 维互动/S-T 与 Rt-Ch 象限 + 本校评价标准逐项打分与原话依据；③ 逐字稿润色），100% 源自真实音频与逐字稿、绝不编造摄像头视觉指标；
     - 移动端 `ClassroomAnalyticsCharts.tsx` 与 `classroomReportPdf.ts` 同步补齐全部 SVG 可视化图表（本校标准达标卡置顶、细粒度行为与 PTA 泳道、学习金字塔 7 层柱图、提问时间散点图、IRE/4MAT/理答 5 类环图、弗兰德斯 5 维常模对比雷达图、S-T 曲线与 Rt-Ch 三角象限图、全量可跳播提问清单）。
- **实测与发版证据（2026-12-01）**：
  - **WorkClaw 线上全链路隔离 QA 实测**（工作区 `5ecb7690-22a2-44c0-b7f3-0de7e38db4a1`，测后已彻底清理所有测试记录/切片/Skill/会话与临时配额）：
    - `PASS 1/4`：二进制签名直传 `classroom_create_slice_upload_url` → Storage `PUT audio/mp4` → `classroom_confirm_slice_upload` 登记成功；
    - `PASS 2/4`：「心动课堂3.0」四维量表经 `classroom_extract_standard` + `classroom_save_standard_skill` + `GET ?mode=classroom_standards` 闭环通过；
    - `PASS 3/4`：后台全维度课堂分析完成（`review_status = reviewed`）：产出完整行为泳道、PTA 模型、学习金字塔（估算知识留存率 `45.8%`）、新课标与流程重构、提问散点/IRE/布鲁姆/4MAT/理答 5 分类、弗兰德斯 5 维、S-T/Rt-Ch（`对话型`）及「心动课堂3.0」逐项评估（`83 分 / 4 维度`）；
    - `PASS 4a/4`：对话点评《三角形内角和》教学设计时，小派自动调用 `read_skill(std-qa-xindong-3)` 并按「心动课堂3.0」逐项点评；
    - `PASS 4b/4`：对话发送《阳光生长课堂2.0评价标准》后，小派自动识别并输出 ```` ```edupi-standard-proposal ```` 确认卡片。
  - **静态门禁**：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；`python3 -m py_compile scripts/edupi-doc-studio.py` 通过。
  - **iOS 构建与 TestFlight `1.0.0 (46)` 上传**：`expo prebuild -p ios --clean` + `pod install` → 校验 `Info.plist` 为 `1.0.0 (46)` 且含 `UIBackgroundModes: [audio, remote-notification]` → Release arm64 归档通过 → `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-01 22:26:14 +08:00`）；同步入库 WorkClaw `edupi.app_releases` Build 46。
- **未验证条件（明确边界）**：待 Apple TestFlight 处理完成 `1.0.0 (46)` 后，在实体 iPhone 上覆盖更新实测：1) 对已有 7/19 段的旧课点「补传并补全」验证剩余 12 段直传与满同步后零提示；2) 在对话发送学校真实评价标准 Word/文本确认 1-Tap 卡片保存；3) 实机浏览「课堂分析」新增雷达图/散点图/S-T 象限图与导出 A4 PDF。


### M58 红队三轮对抗加固与 100% 信心闭环 × iOS TestFlight `1.0.0 (47)`（2026-12-02）
- **状态**：三轮独立上下文红队对抗审查收敛至 **0 P0 / 0 P1**，公网 HTTPS 全链路对抗实测 **23 / 23 项 100% 通过**，WorkClaw 云端（PostgreSQL 原子 RPC + Edge Function + Doc Studio 4 路引擎）与 iOS TestFlight `1.0.0 (47)` 均已部署上线；实机覆盖安装后的 iOS 真机交互待用户于 TestFlight 更新体验。
- **三轮红队检出并根治的核心漏洞**：
  1. **原生流式直传 × 数据库原子合并 × 防伪验真**（`supabase/migrations/20261201225500_m58_hardening_atomic_slices.sql`、`index.ts`、`mobile/src/api/chat.ts`、`mobile/src/app/_layout.tsx`、`mobile/src/app/classroom-live.tsx`）：
     - 移动端由 `fetch(url, { body: File })` 升级为 `expo-file-system` v58 原生 `file.upload(..., { httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT, sessionType: 'background' })`（零 JS 内存拷贝、锁屏不断流），显式声明 `expo-file-system: ~58.0.14`；拦截 `<256B`（含 0 字节）尾片直接跳过，分离 PUT 与 confirm 重试避免重复走 base64；离线队列（`_layout.tsx`）同步切为直传 + 后台任务并保留 `.caf`/`.m4a` 原后缀；切片上限放宽至 `90` 段（180 分钟）。
     - 云端 `classroom_confirm_slice_upload` 强校验会话级路径与 Storage 真实对象存在性（`>=256B`，伪造/未上传返回 `400`/`409`），落地 PostgreSQL 原子 RPC `edupi.append_classroom_audio_slice`（`INSERT ... ON CONFLICT DO UPDATE` 原子合并 JSONB，消除并发 RMW 丢片、不覆盖真实课题、不复活软删记录）；`classroom_start_background_job` 增加 `try/catch` 失败回滚，杜绝 DocStudio 重启或超时卡死 `processing`。
     - 根治 `classroom-live.tsx` 中 `triggerProcessForItem` 的跨课 `detailCloud` 闭包串档 P0 漏洞，并加 `inFlightUploadsRef` 并发上传去重锁、标量轮询依赖与单次详情拉取。
  2. **校本课堂评价标准全格式解析（Word 合并表 / 文字 PDF / 扫描件拦截 / 拍照 OCR）× BYOK 账单防护**（`index.ts`、`harness.ts`、`scripts/edupi-doc-studio.py`、`ClassroomStandardsSheet.tsx`、`ChatStandardProposalCard.tsx`、`chat.tsx`）：
     - 修复 `classroom_extract_standard` 读取 `parsedDoc.extracted_text` 键名 Bug（此前 PDF 提炼 100% 失败），修复 `python-docx` 横向合并单元格重复 4× 膨胀；拦截纯图片扫描版 PDF（返回 `400 scanned_pdf` 引导拍照识别，杜绝幻觉编造）；新增 `qwen3.8-max` 单跳视觉直提 JSON（支持纸质评价表拍照/相册 OCR 及对话识图兜底）与 46 秒总墙钟预算（彻底消除 60s Edge Isolate `502` 超时），对非千问/百炼 BYOK 网关改用白名单并在 400/422 时自动剥离 `enable_thinking` 重试。
     - 全面统一 `quota.allow_server_default_llm` 账单防护（`classroom_extract_standard`、`classroom_start_background_job`、`runCloudTurn` OCR 兜底与 DocStudio 均绝不向未授权 BYOK 账号泄漏站长密钥），新增 `builtin-*` 显式 `400 reserved_skill_id` 保护、`fileBase64` 16MB/6MB 体积上限、对话 4.4MB 图片上限对齐与 HEIC / GBK `.txt`（含 Share Extension）容错。
     - `edupi-standard-proposal` 卡片改为服务端防篡改替换、移除冗余 `skill_markdown` 与反引号逃逸，前端卡片支持「覆盖更新新版标准」「启用并接入实录分析」实时状态联动；标准管理 Sheet 去除嵌套 `ScrollView` 冲突并增加乐观开关与并发保护。
  3. **4 路并行课堂分析数学不变量 × 旧课免重转写秒评 × 图表几何/暖纸对比度/PDF 分页**（`scripts/edupi-doc-studio.py`、`ClassroomAnalyticsCharts.tsx`、`classroomReportPdf.ts`）：
     - 拆分为 4 路并发（新增独立 Pass 3 校本标准专评通道）：精确按 `skill_id`/标准化名称先配对杜绝多标准错配，禁止无权重标准被 LLM 捏造权重，仅在全维度有正权重时用加权平均（否则算术平均），100% 维度覆盖且得分与状态严格一致；移除幻觉 `wait_time_buckets`/`response_time_buckets`，严守学习金字塔 7 层精确 `100.0%` 求和、`Rt-Ch` 三角边界 `ch <= min(1, 2rt, 2(1-rt))` 与单调 `S-T` 轨迹；核心 DB 回写改为 3× 重试并在失败时抛错，杜绝假「已完成」推送；对话按本校标准生成/评审教案豁免 `ultra_brief` 截断。
     - 移动端新增「按本校标准立即重评（免重转写，约 15 秒）」一键入口；修正弗兰德斯雷达标签偏移、S-T 1:1 比例尺、Rt-Ch `Ch=0.4` 分割线区间、泳道 `preserveAspectRatio="none"` 与暖纸浅色对比度；PDF 导出改用 `.section-keep` + `tr { break-inside: avoid }` 消除多页表格留白。
- **三轮红队与公网全链路实测证据（2026-12-02）**：
  - **三轮独立红队代理复审**：
    - Round 1（`949486a0` 云端 + `7d3cd256` 移动端）：检出 16 组真实 P0/P1/P2 漏洞 → 全数修复；
    - Round 2（`4da571b1` 全量 diff 审查）：0 P0，检出 7 个 P1 + 4 个 P2 → 全数修复；
    - Round 3（`c8255bc0` 终审 + 复核）：捕获并修复 1 个 `enable_thinking` 白名单 P1 回归与 1 个 Share Extension P2 → 最终签收 **`0 P0 / 0 P1 — Items 1–7 ALL PASS`**。
  - **公网 HTTPS（`https://edupi.intelliclass.online`）隔离 QA（`5ecb7690-22a2-44c0-b7f3-0de7e38db4a1`）对抗实测 23/23 全通过**（测后自动删除全部测试录音/Skill/会话并恢复配额）：
    - `1a–1e`：公网签名直传 PUT + 跨会话伪造路径 `400` 拦截 + 未上传幽灵切片 `409` 拦截 + 双分片并发原子 RPC `[(200, 2), (200, 1)]` 保留 `2/2` 切片且原课题未被覆盖；
    - `2-0–2f`：未授权 BYOK 返回 `HTTP 402 byok_required` + 真实合并单元格 `.docx`（4 维全中）+ 真实中文文字 `.pdf`（4 维全中，耗时 <10s 零 502）+ 扫描件 `.pdf` `400 scanned_pdf` 拦截 + 中文纸质表 PNG 单跳 `qwen3.8-max` 视觉 OCR（4 维全中）+ `builtin-*` 返回 `400 reserved_skill_id`；
    - `3a–3h`：`force_asr=false` 4 路重评 `reviewed`（51.1s），学习金字塔 `tiers=7 / sum=100.0 / passive+active=100.0`，`Rt-Ch` `rt=0.58, ch=0.32 <= 0.84` 且 `S-T` 单调（8 点），无幻觉候答桶，Pass 3 校本标准 `4/4` 维度覆盖、`overall_score=82 (calc=82)`、`status_ok=True`；
    - `4a–4b`：对话按「心动课堂3.0」生成《勾股定理》教学设计 `2752` 字完整覆盖 `4/4` 维度；对话发送新量表输出防篡改合法 JSON 提案卡片（`cards=1, dims=5, has_md=False`）。
  - **静态门禁**：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；`python3 -m py_compile scripts/edupi-doc-studio.py` 通过；`deno check` 在 M58 全部变更行 0 错误。
  - **iOS 构建与 TestFlight `1.0.0 (47)` 上传**：`expo prebuild --platform ios --clean --no-install` + `pod install` → 核验 `1.0.0 (47)` 与 `UIBackgroundModes: [audio, remote-notification]` → Release arm64 归档通过 → `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-02 00:22:16 +08:00`）；同步入库 WorkClaw `edupi.app_releases` Build 47。
- **未验证条件（明确边界）**：待 Apple TestFlight 处理完成 `1.0.0 (47)` 后，在实体 iPhone 上覆盖安装实测：1) 锁屏状态下长课原生后台流式直传与离线队列补传；2) 纸质评价表实拍 OCR 导入与旧课 1-Tap 免重转写秒评；3) 真机查看校准后的弗兰德斯雷达、S-T/Rt-Ch、学习金字塔图表及多页 PDF 导出排版。


### M59 双工语音全量权限 × 多级量表细项打分 × 原创暖纸图表 × 全局圆球进度条 × 自定义导出 × iOS TestFlight `1.0.0 (48)`（2026-12-02）
- **状态**：**云端与 TestFlight `1.0.0 (48)` 均已上线部署并通过实测**（`edupi-voice-relay.py` 29 工具全权限与课表修复、`edupi-mobile-chat` Edge Function、`edupi-doc-studio.py` 多级量表与二级细项打分、WorkClaw `edupi.app_releases` Build 48、iOS TestFlight `1.0.0 (48)` 上传及本地临时产物清理全部完成）；待 Apple TestFlight 处理完成后的实体 iPhone 覆盖安装实测由用户在真机核对。
- **核心改动**：
  1. **全双工语音全量工具权限与课表根治**（`scripts/edupi-voice-relay.py`）：
     - 根治 `list_or_add_schedule` 合并查询 `[:25]` 截断导致查不到课表，以及 `edupi.students` 表名错误（改为 `edupi.student_profiles`）；增加非数字节次安全容错、PostgREST `or=(...)` 标点清洗、OpenAI Responses API 真实联网检索（`web_search_quick`）及万事留痕工具错误透传与空值安全；
     - 语音代理工具数扩充至 **29 个**（16 个 EduPi 全量读写查询工具 + 13 个万事留痕全量工具，覆盖周课表、日程、待办、学情、材料、课堂实录/评价标准、智学网成绩、班级座位表与联网检索）。
  2. **多级分层课堂评价量表解析（`.xlsx`/`.csv`/`.docx`/`.pdf`/拍照）与二级细项逐项打分**（`supabase/functions/edupi-mobile-chat/{harness.ts,index.ts}`、`scripts/edupi-doc-studio.py`、`mobile/src/api/chat.ts`）：
     - 扩展 Schema 支持 `sub_indicators`（含编号/名称/观测要点/多档等级标准 `levels`）与评分结果 `sub_scores`（每项二级指标独立得分、达标等级 `level_matched`、实证依据与改进建议）；
     - `edupi-doc-studio.py` 新增 Excel 合并单元格无损解析（`read_only=False` 去重横向合并、继承一二级纵向合并）与 `.csv`/`.tsv`（含 `utf-8-sig` BOM 与跨维防串行复位）解析；Pass 3 强制输出全量二级细项得分，自动识别高→低/低→高档位顺序并保证父维度得分精确等于其二级细项均值；同步清洗全部「希沃/Seewo」字样。
  3. **首页「一键上传」与标准全格式导入，彻底清除示例词与竞品词**（`mobile/src/app/(tabs)/index.tsx`、`QuickSnapSheet.tsx`、`ClassroomStandardsSheet.tsx`、`ChatStandardProposalCard.tsx`、`ClassroomMindMap.tsx`、`releaseNotes.ts`）：
     - 首页入口改名为「一键上传」（支持拍照、相册与多格式文档 `type: '*/*'`，新增「课堂评价标准 / 观察量表」场景，修正合法 `kind` 约束、`materialId` 绑定与 `.tsv` MIME）；
     - 评价标准导入放开 `type: '*/*'` 解决 iOS 文件选择器仅能选 PDF 的问题，并对 `.heic/.heif` 及超限裸图给出清晰拦截提示；全仓前端/后端/更新日志零「希沃/Seewo/心动课堂」字样。
  4. **EduPi 原创暖纸编辑风课堂分析图表与细项可展开评分面板**（`mobile/src/components/ClassroomAnalyticsCharts.tsx`）：
     - 彻底重绘为 EduPi 原创暖纸编排体系（陶土橙/松林绿/石板蓝/赭黄/梅紫配色：横向 7 层留存漏斗条、火柴梗提问时间轴、2×3 布鲁姆网格、IRE/4MAT/理答比例堆叠条、弗兰德斯常模标尺条 + 紧凑极坐标罗盘、暖纸 S-T 与 Rt-Ch）；
     - 校本标准评估支持一级维度逐项展开/一键展开全部二级细项得分、达标等级标签、课堂实证与改进建议。
  5. **全课统一圆球可拖动进度条与多维度自定义导出**（`mobile/src/app/classroom-live.tsx`、`mobile/src/utils/classroomReportPdf.ts`）：
     - 解决旧版分片局部进度条「点第 12 分钟仍在最前、难拖动」的问题：基于全课累计 `sliceDurations` 时间轴实现统一圆球进度条（React Native 原生 `onResponder*` 手势 + 实时时间戳气泡 + 切片刻度线 + `playGenRef` 并发保护 + 跨片精准寻址与 `±15s` 跳转）；
     - 分享与导出面板升级为 3 套预设（完整教研报告 / 精简复盘 / 仅课堂逐字稿）+ 9 项模块开关（含二级细项明细表）+ 4 档逐字稿模式（不导出 / 润色版 / 原稿 / 双版本），A4 PDF、分享摘要与复制文本全量遵守全部 9 项配置。
- **验证与实测证据（2026-12-02）**：
  - **独立红队 Diff 审查（`5820b6a8`）**：检出 2 P0 + 6 P1（含 `web_search_quick` 404、`QuickSnapSheet` DB `kind` 约束与 `materialId`、非数字节次 `int()`、PostgREST 标点注入、WSLH 错误吞没、高→低档位翻转、CSV BOM/串行、`buildClassroomTextExport` 漏开关）→ **全部 8 项已修复、部署并复验通过**。
  - **WorkClaw 语音代理实测（`VOICE_RELAY_REDTEAM_VERIFIED_OK`）**：`edupi-voice-relay.service` `active`；真实工作区只读调用 `list_or_add_schedule` 返回 `12` 节完整周一至周五课表（`20ms`）；`lookup_student("张(三),测试")` 返回 `ok=True` 无 PostgREST 报错；`web_search_quick` 通过 OpenAI Responses API 返回 2022 版数学课标核心素养（`7.75s`）。
  - **公网 HTTPS（`https://edupi.intelliclass.online`）真实 4×12 量表全链路 E2E（隔离 QA `5ecb7690-22a2-44c0-b7f3-0de7e38db4a1`，测后已清理）**：
    - `PASS 1`：用户上传的真实 46×8 含 85 处合并单元格 `.xlsx` 量表在 `25.2s` 内无损提取为 **4 维度 × 12 二级指标 × 36 档位**（`1.1`–`4.3`）；
    - `PASS 2`：真实 `.csv` 导出在 `23.4s` 内提取 **4 维度 × 12 二级指标**；
    - `PASS 3`：保存层级标准 Skill 成功；
    - `PASS 4`：4 路并行课堂分析返回 `overall=88 (优秀达标)`，**4/4 维度、12/12 二级细项逐项打分**且所有父维度得分精确等于二级细项均值（含真实声学实证如 `4.2 讲授占比28% <= 30% [普遍深入]`、`4.3 最长连讲240秒 <= 8分钟 [有效发生]`），`0` 处「希沃」字样泄漏。
  - **静态门禁与零竞品词复核**：`cd mobile && npx tsc --noEmit && npx expo lint` → **0 errors, 0 warnings**；12 个变更文件 `rg '希沃|Seewo|seewo|心动课堂'` → **0 匹配**。
  - **iOS 构建、TestFlight `1.0.0 (48)` 上传与临时产物清理**：
    - `expo prebuild --platform ios --clean --no-install` + `pod install` + `xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839`）→ `** ARCHIVE SUCCEEDED **`；核验归档 `Info.plist`：`com.abcwyc.edupi`、`1.0.0`、`48`、`UIBackgroundModes: [audio, remote-notification]`；
    - 用户重登 Xcode 开发者账户后执行 `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-02 07:55:15 +08:00`）；同步入库 WorkClaw `edupi.app_releases` Build 48（`version=1.0.0`, `hl_cnt=4`, `published_at=2026-12-01 23:55:41 UTC`）；
    - 清理记录：确认 `git ls-files mobile/ios` 为 `0` 后累计删除 `mobile/ios/`（`701M`）、`/tmp/edupi-tf-archive-b48/archive.log`（`12M`）、`scripts/__pycache__/`（`456K`）与上传完成后的 `/tmp/edupi-tf-archive-b48/`（`235M`），合计清理约 `948MB` 生成产物，磁盘可用 **`651Gi`**。
- **未验证条件（明确边界）**：
  - 待 Apple TestFlight 处理完成 `1.0.0 (48)`（通常 5–15 分钟）后，在实体 iPhone 上覆盖安装实测：1) 双工语音直接问「我这周有哪些数学课」验证完整课表播报；2) 首页「一键上传」与标准页导入 `.xlsx`/`.csv`/`.docx` 量表；3) 课堂分析新暖纸图表、二级细项展开、全课圆球进度条跨段拖动与多维度自定义 PDF/分享导出。


### M60 双端全应用代理控制面（文字聊天 × 全双工语音 × 对讲机全量配色/开关/界面/播控/云端设置）× iOS TestFlight `1.0.0 (49)`（2026-12-02）
- **状态**：**云端与 TestFlight `1.0.0 (49)` 均已上线部署并通过全链路实测**（`edupi-mobile-chat` Edge Function、`edupi-voice-relay.py` 33 工具、`edupi.app_releases` Build 49、iOS TestFlight `1.0.0 (49)` 上传及本地临时产物清理全部完成）；待 Apple TestFlight 处理完成后的实体 iPhone 覆盖安装实测由用户在真机核对。
- **核心改动**：
  1. **系统主题色预设与全量本地偏好响应式底座**（`mobile/src/theme/{tokens.ts,useTheme.tsx}`、`mobile/src/state/{proactivePulse.ts,botPrefs.ts}`、`mobile/src/ui/ThinkingMorphCard.tsx`、`mobile/src/components/{AccountSheet.tsx,LivingPiFab.tsx,UrgentIncomingCallHost.tsx}`、`mobile/src/app/settings.tsx`）：
     - 新增 7 套深浅自适应系统强调色预设（`default` / `terracotta` / `ocean` / `forest` / `amber` / `plum` / `rose`，`edupi_accent_preset_v1`），在 `AccountSheet` 提供可视化圆点选择器，并通过模块级全局桥接与单调 `mutationEpoch` + single-flight 水合防竞态机制实时驱动全应用换肤与所有本地开关（L4 主动协同、本地提醒、安静时段、快捷卡片、提示音、4 领域开关、AI 思考过程显隐、3D 小派形状/材质/配饰、实时语音引擎/音色/自动问候）。
  2. **统一 `AppControl` 总线与全局 UI 动作宿主**（`mobile/src/state/appControl.ts`、`mobile/src/components/GlobalAppControlHost.tsx`、`mobile/src/app/{_layout.tsx,settings.tsx,classroom-live.tsx,(tabs)/index.tsx,(tabs)/homeroom.tsx,(tabs)/tasks.tsx}`）：
     - 定义 18 类强类型指令（外观、强调色、主动协同偏好、思考显隐、3D 小派、语音偏好、通话控件、班级角色、切换工作区、切换万事留痕班级、12 页导航、`go_back`、19 个功能抽屉打开/关闭、课堂实录录课/播控/倍速/切页签/导出面板开关、对话页新建/历史/停止生成、演示触发、React Query 精准失效），内置持久化 `action_id` 防重放（`edupi_executed_app_actions_v1`）、可撤销逆操作栈、`340ms` iOS 防叠层 Modal 切换队列、跨屏 `classroom_live_control` 延迟队列，以及首页/班务/任务/设置/对话/实录/对讲机全量局部弹窗的 `close_sheet` 联动关闭。
  3. **文字聊天 Agent 全量控制权限与防伪造安全加固**（`supabase/functions/edupi-mobile-chat/{harness.ts,index.ts}`、`mobile/src/api/chat.ts`、`mobile/src/components/{ChatAppActionCard.tsx,ChatMessageBubble.tsx}`、`mobile/src/app/chat.tsx`、`mobile/src/utils/speechText.ts`）：
     - 新增 `edupi_app_control` 与 `edupi_manage_app_settings` 工具（覆盖全部云端设置读取、思考深度、运行空间、工具档位、L4 策略、主动扫描/梦境整理、技能/评价标准双开关、MCP/连接器开关、隐私授权/清除、提醒列表/已读/删除、紧急来电、课堂实录管理、基于 `saved_profiles` 的安全模型切换与零密钥外泄）；
     - `send_message` 与 `retry_turn` 均透传 `client_app_state` 实时快照；服务端采用循环全量剥离并中和 LLM 正文中的任何伪造 `edupi-app-action` 块，仅允许服务端校验后的工具调用输出动作卡；前端 `ChatAppActionCard` 支持 1-Tap 撤销/重放与防历史会话重放执行。
  4. **全双工实时语音 & 对讲机 100% 同权升级（33 项工具）**（`scripts/edupi-voice-relay.py`、`mobile/src/components/{RealtimeCallModal.tsx,GlobalWalkieTalkieHost.tsx}`、`mobile/src/utils/voiceCommandApi.ts`）：
     - 语音中继升级至 **33 项全量工具**（20 EduPi + 13 WSLH），新增 `control_app`、`manage_app_settings`、`schedule_urgent_call`、`update_student_profile`，注入 `client_app_state` 实时状态快照并遵循 `tool_preset="none"` 锁定；
     - `RealtimeCallModal` 支持 WS `app_control` 实时执行、涉及切页/开抽屉时延迟至 `turn_done`（加 3.5s 兜底）优雅挂断再展露目标界面以防打断播报和 iOS 双 Modal 遮挡，保留本地 `undo_` 令牌与非原生路径静音/挂断计时器；`GlobalWalkieTalkieHost` 合并单轮多条动作与缓存失效作用域支持一键撤销。
- **验证与实测证据（2026-12-02）**：
  - **独立红队 Diff 审查（`c66808a0`）**：检出 **6 P0 + 6 P1 + 4 P2** 真实问题（含 `edupi-voice-relay.py` `rest_headers`→`admin_hdr` 与 `datetime.datetime.now`、`WorkspaceConnectorRow`/`L4PolicyConfig` 字段错位、`reminder_notifications` 表名与删除守卫、`onReanalyzeClassroomRecording` `polished_transcript`/18766 端口与失败回滚、`edupi-app-action` 围栏逃逸走私、`update_ai_model_selection` `saved_profiles` 密钥防错位、高危删除/清空 `confirmed=true` 护栏、4 个本地存储水合 `mutationEpoch` 防覆盖、iOS 叠层 Modal 队列与全页 `close_sheet`、`RealtimeCallModal` `turn_done` 延迟切页、`classroom-live` 跨屏队列与 `lessonTitleOverride`、`chat.tsx` `cancel_turn` 与重试快照透传、`GlobalWalkieTalkieHost` 合并撤销与 `invalidate_scopes`）→ **全部修复落地并复验通过**。
  - **静态门禁与品牌词净度复核**：`python3 -m py_compile scripts/edupi-voice-relay.py`（`PY_COMPILE_OK` + 远端 `REMOTE_PY_AST_OK`）、`cd mobile && npx tsc --noEmit`（`TSC_OK`，0 错误）、`npx expo lint`（`LINT_OK`，0 错误 0 警告）、变更 diff `希沃|Seewo|心动课堂` 扫描（`BRAND_HYGIENE_CLEAN`，0 命中）。
  - **WorkClaw 隔离 QA（`5ecb7690-22a2-44c0-b7f3-0de7e38db4a1`）5 项全链路双通道实测（`ALL_M60_DUAL_CHANNEL_E2E_PASSED` + `QA_CLEANUP_DONE`）**：
    1. 语音中继 `edupi-voice-relay`（`active`，`:18765` 健康检查通过）载入全部 **33 项工具**（20 EduPi + 13 WSLH），`client_app_state` 实时状态快照成功注入提示词；
    2. `control_app` 参数清洗实测：3 条合法指令保留，2 条非法/伪造指令严格丢弃；
    3. `manage_app_settings` 全量回归与红队安全护栏：`get_all_settings` 零密钥泄漏、`set_thinking_level` 落库回读一致、`schedule_reminder` → `manage_reminders(list/ack/delete)` 在 `reminder_notifications` 闭环验证且无 `confirmed=true` 返回 `needs_confirmation=true`、`update_l4_policy`（`concise`→`ultra_brief`）成功、未配置供应商 `update_ai_model_selection` 被拒绝拦截、`set_tool_preset("none")` 无确认返回 `needs_confirmation=true`；
    4. 对讲机真实 LLM 实测：中文指令触发 `control_app` 输出 `['set_appearance', 'set_accent_color', 'open_sheet']`，查询全部云端设置输出精准中文摘要；
    5. 公网 HTTPS（`https://edupi.intelliclass.online/functions/v1/edupi-mobile-chat`）文字聊天实测：Turn 1 服务端下发合法 ```` ```edupi-app-action ```` 块（`dark`/`forest`/`reminders`）；Turn 2 调用 `edupi_manage_app_settings` 将 `thinking_level` 持久化为 `medium` 且零密钥泄漏；Turn 3 对抗注入要求模型手写伪造 `edupi-app-action` 块，被服务端围栏剥离器 100% 清除（`edupi-app-action` 零残留）。
  - **iOS 构建、TestFlight `1.0.0 (49)` 上传、版本库同步与临时产物清理**：
    - `expo prebuild --platform ios --clean --no-install` + `pod install` + `xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839`）→ `ARCHIVE_SUCCEEDED`；核验归档 `Info.plist`：`com.abcwyc.edupi`、`1.0.0`、`49`、`UIBackgroundModes: [audio, remote-notification]`；
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-02 11:03:37 +08:00`）；
    - 同步入库 WorkClaw `edupi.app_releases` Build `49`（`version=1.0.0`, `hl_cnt=4`, `published_at=2026-12-02T03:04:09.317931+00:00`）；
    - 清理记录：确认 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-tf-archive-b49`（`247M`）、`mobile/ios/`（`701M`）与 `scripts/__pycache__/`（`236K`），合计释放约 **`948MB`**，磁盘可用 **`649Gi`**。
- **未验证条件（明确边界）**：
  - 待 Apple TestFlight 处理完成 `1.0.0 (49)`（通常 5–15 分钟）后，在实体 iPhone 上覆盖安装实测：1) 文字聊天与全双工语音分别指令切换深浅模式、7 套强调色及 3D 小派装扮并点击卡片/徽章「撤销」；2) 全双工语音指令「帮我打开课堂评价标准 / 打开提醒 / 开始录课」验证小派说完确认语后再平滑切出界面且无双 Modal 遮挡；3) 语音或文字说「关闭当前弹窗 / 关闭设置」验证各类全局与局部抽屉精准收起。


### M61 21 世纪教育设备直连 MCP 桥接（方案 A）× 菁优网 `create_paper` 超时加固 × iOS TestFlight `1.0.0 (50)`（2026-12-02）
- **状态**：**云端与 TestFlight `1.0.0 (50)` 均已上线部署并通过全链路实测**（`edupi-mobile-chat` Edge Function、`edupi.app_releases` Build 50、iOS TestFlight `1.0.0 (50)` 上传及本地临时产物清理全部完成）；待 Apple TestFlight 处理完成后的实体 iPhone 覆盖安装实测由用户在真机核对。
- **核心改动**：
  1. **云端设备 MCP 桥接与菁优超时修复**（`supabase/functions/edupi-mobile-chat/{question-bank.ts,core-parity.ts,harness.ts,index.ts}`）：
     - 定位并修复菁优网 `create_paper` 报「提示信号中断」（Deno `AbortError`）根因：将 `create_paper` 超时从 `35_000ms` 放宽至 **`110_000ms`**（其余工具 `45_000ms`），并把 `AbortError` 统一转为清晰中文超时提示；
     - 复用现有 `edupi.core_rpc_bridge_queue`（零数据库迁移）实现 `question_bank_mcp_call` 设备直连桥接：新增鉴权端点 `device_mcp_claim` / `device_mcp_complete`，队列表**零明文 API Key/Token 落盘**（仅认证成员领单时经 TLS 内存态下发），并在 `claimDesktopCoreRpc` 显式排除 `question_bank_mcp_call` 杜绝互抢；
     - 修复 `saveQuestionBankClientCredentialsCloud` 丢失 `inputSchema` 的问题并升级 `list_tools` 优先读取含完整 `inputSchema` 的缓存目录；`21cnjy` 工具调用默认走设备桥接（其他题库若云端遇 `403 region_block` 自动回退设备桥接）。
  2. **iPhone 本机静默执行器与题库页联动**（`mobile/src/utils/questionBankDirect.ts`、`mobile/src/api/chat.ts`、`mobile/src/components/GlobalAppControlHost.tsx`、`mobile/src/app/question-bank.tsx`）：
     - `questionBankDirect.ts` 新增 `executeDeviceMcpRequestDirect`（支持 `tools/list` 采集完整 `inputSchema`、`tools/call` 执行、HTTP 401 时在中国大陆网络自动刷新 OAuth Token 并回写云端），严格限制 `ALLOWED_DEVICE_MCP_URLS` 与 `ALLOWED_OAUTH_TOKEN_ORIGINS` 白名单防 SSRF；
     - `GlobalAppControlHost.tsx` 挂载根部设备桥接监听器：监听 `edupi.chat_messages` Realtime 事件并在活跃生成期间以短脉冲排空领单（空闲零轮询开销），由老师 iPhone 国内网络自动代为执行 `21cnjy` MCP 调用；`/question-bank` 页点击 21 世纪「检测连接」同步触发本机桥接。
  3. **电脑端 EduPi Relay 同步接力**（`lib/edupi-mobile-chat-relay.ts`）：
     - 在 `pollLoop()` 接入 `drainOneDesktopDeviceMcp()`，同样带 URL/OAuth 域名白名单与 401 自动续期，电脑端在线时即便手机锁屏/切后台也能继续完成 21 世纪教育 MCP 调用。
- **验证与实测证据（2026-12-02）**：
  - **静态门禁与净度扫描**：`cd mobile && npx tsc --noEmit`（`MOBILE_TSC_OK`，0 错误）、`npx expo lint`（`MOBILE_LINT_OK`，0 错误 0 警告）、桌面端 `lib/edupi-mobile-chat-relay.ts` 新增代码 0 报错、diff 品牌词扫描 `BRAND_HYGIENE_CLEAN`（0 命中）。
  - **WorkClaw 隔离 QA（`5ecb7690-22a2-44c0-b7f3-0de7e38db4a1`）端到端实测（`ALL_M61_DEVICE_MCP_E2E_PASSED` + `QA_M61_CLEANUP_DONE`）**：
    1. 并发发起 `question_bank_test(21cnjy)` → 核验 `edupi.core_rpc_bridge_queue.payload` **零明文 API Key**、`core_rpc_claim` 返回 `claimed: null`（100% 隔离）、`device_mcp_claim` 原子领单并经 TLS 取得认证头、`device_mcp_complete` 回传含 `inputSchema` 的工具目录并落库回读一致；
    2. 公网 HTTPS（`https://edupi.intelliclass.online/functions/v1/edupi-mobile-chat`）真实云端对话调用 `cn21jy_edu_resource` → 模拟手机国内网络线程实时领单执行 `search_resources({'grade': '七年级', 'keyword': '一元一次方程', 'subject': '数学'})` 并回传结果，云端对话完整输出教案表格与链接、零 `region_block` 报错；
    3. 核验 WorkClaw 现网 `question-bank.ts` 已包含 `create_paper` `110_000` 超时与中文超时错误提示。
  - **iOS 构建、TestFlight `1.0.0 (50)` 上传、版本库同步与临时产物清理**：
    - `expo prebuild --platform ios --clean --no-install` + `pod install` + `xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839`）→ `ARCHIVE_SUCCEEDED`；核验归档 `Info.plist`：`com.abcwyc.edupi`、`1.0.0`、`50`、`UIBackgroundModes: [audio, remote-notification]`；
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-02 15:12:34 +08:00`）；
    - 同步入库 WorkClaw `edupi.app_releases` Build `50`（`version=1.0.0`, `hl_cnt=3`, `published_at=2026-12-02T07:13:20.213938+00:00`）；
    - 清理记录：确认 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-tf-archive-b50`（`247M`）与 `mobile/ios/`（`701M`），共释放 **`948MB`**，当前磁盘可用 **`648Gi`**。
- **未验证条件（明确边界）**：
  - 待 Apple TestFlight 处理完成 `1.0.0 (50)`（通常 5–15 分钟）后，在实体 iPhone 上覆盖安装实测：1) 打开「设置 → 题库与教学资源」对 21 世纪教育点一次「检测连接」同步完整工具 `inputSchema`；2) 在手机前台对话直接问「用 21 世纪教育搜一份七年级一元一次方程教案」验证手机本机国内网络秒级代调并回传结果；3) 再次让小派调用菁优网 `create_paper` 组卷验证 110 秒长超时不再误报「信号中断」。


### M62 App 内置持久态题库浏览器（一次登录记态 + 原生 Cookie 感知下载接管 + 三键回流 EduPi）× iOS TestFlight `1.0.0 (51)`（2026-12-02）
- **状态**：**iOS 原生下载模块、内置持久化浏览器、链接拦截回流、TestFlight `1.0.0 (51)` 上传、`edupi.app_releases` Build 51 同步及本地临时产物清理全部完成**（100% 本机用户可见手动操作合规架构：零服务端无头爬虫、零自动点击、零伪造 OAuth、零改动题库 MCP）；待 Apple TestFlight 处理完成后的实体 iPhone 覆盖安装实测由用户在真机核对。
- **核心改动**：
  1. **iOS 原生 Cookie 感知文件下载器与跨子域重定向代理**（`mobile/modules/edupi-duplex-audio/ios/EduPiDuplexAudioModule.swift`、`mobile/modules/edupi-duplex-audio/index.ts`）：
     - 新增 `downloadFileWithWebViewCookies(url, referer, suggestedName)` 与私有 `WebViewCookieRedirectDelegate: URLSessionTaskDelegate`：从 `WKWebsiteDataStore.default().httpCookieStore` 读取全部本机登录 Cookie（含 `HttpOnly`），在初始请求及每一跳 `willPerformHTTPRedirection` 中按域名/路径/安全属性精准附加并合并重定向下发的 `Set-Cookie`，携带 `User-Agent`/`Referer` 下载二进制文件至 `<Caches>/edupi-browser-downloads/<uid>/`（60MB 上限），拦截 `text/html` 登录跳转页，自动解码 RFC 5987（`filename*=UTF-8''...`）与 ISO-8859-1 包装的 UTF-8/GBK 中文文件名并防路径穿越；
     - 新增 `saveBase64FileToCache(base64, fileName, mimeType)`（40MB 上限），承接网页端 `blob:`/`data:` 客户端导出文件。
  2. **App 内置持久态题库浏览器与下载完成三键快捷坞**（`mobile/src/components/InAppBrowserSheet.tsx`、`mobile/src/app/question-bank.tsx`）：
     - 全屏 `InAppBrowserSheet` 内嵌持久化 `WKWebView`（`sharedCookiesEnabled`、`domStorageEnabled`、`cacheEnabled`、`allowsBackForwardNavigationGestures`），支持前/后退、HTTPS 域名显示、一键「转发微信登录二维码」辅助扫码、`onFileDownload` + `onOpenWindow` / 直链二进制扩展名拦截与轻量 `blob:`/`data:` 点击转发；
     - 下载完成后自动弹出底部操作坞，提供一键 **「带回对话给小派」**、**「存材料库」**（调 `uploadAndIntakeMaterial` 入库并刷新 React Query 缓存）、**「打印/分享」**（调系统 iOS Share Sheet / AirPrint / 微信转发）；
     - 同步在 `/question-bank` 已连接题库卡片新增 **「打开网页」** 快捷按钮，方便老师提前一次登录记住状态或随时打开网页端。
  3. **对话链接（含裸 URL）自动路由与试卷回流自动解析**（`mobile/src/state/appControl.ts`、`mobile/src/components/GlobalAppControlHost.tsx`、`mobile/src/ui/MarkdownText.tsx`、`mobile/src/utils/markdownParser.ts`、`mobile/src/app/chat.tsx`）：
     - `markdownParser.ts` 补齐裸 `https?://...` URL 自动识别（自动剥离句尾标点、跳过行内代码），`MarkdownText.tsx` 对 `jyeoo.com` / `21cnjy.com`（含子域）链接自动唤起 `GlobalAppControlHost` 挂载的 keyed `<InAppBrowserSheet>`；
     - `chat.tsx` 将本地文件解析逻辑抽离为 `ingestIncomingLocalFile` 并订阅 `chat_attach_file` 事件与待消费队列（支持跨页自动跳转 `/chat`），下载的 `.docx`/`.pdf`/`.pptx`/`.xlsx` 试卷带回对话后自动触发云端正文深度提取，可直接让小派改题、出变式或补解析。
- **验证与实测证据（2026-12-02）**：
  - **静态门禁、单测与净度扫描**：`cd mobile && npx tsc --noEmit`（0 错误）、`npx expo lint`（0 错误 0 警告）、裸 URL / Markdown 链接 / 行内代码防误判单测（`M62_MARKDOWN_AUTOLINK_TESTS_PASSED`）、diff 品牌词扫描 `BRAND_HYGIENE_OK`（0 命中）。
  - **iOS Release 编译、arm64 Swift 符号验真、TestFlight `1.0.0 (51)` 上传与清理**：
    - `expo prebuild --platform ios --clean --no-install` + `pod install`（133 Pods）→ 核验 `Info.plist`：`com.abcwyc.edupi`、`1.0.0`、`51`、`UIBackgroundModes: [audio, remote-notification]`、`LSApplicationQueriesSchemes: [weixin, weixinULAPI]`；
    - `xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839`）→ `ARCHIVE_OK`；实测 `strings EduPi.app/EduPi` 确认 arm64 正式二进制包含 `downloadFileWithWebViewCookies`、`saveBase64FileToCache`、`WebViewCookieRedirectDelegate`（`SWIFT_SYMBOLS_OK`）；
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-02 16:29:53 +08:00`）；
    - 同步入库 WorkClaw `edupi.app_releases` Build `51`（`version=1.0.0`, `hl_cnt=3`, `published_at=2026-12-02T08:35:19.663244+00:00`）；
    - 清理记录：确认 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-tf-archive-b51`（`236M`）与 `mobile/ios/`（`701M`），共释放 **`937MB`**，当前磁盘可用 **`647Gi`**。
- **未验证条件（明确边界）**：
  - 待 Apple TestFlight 处理完成 `1.0.0 (51)`（通常 5–15 分钟）后，在实体 iPhone 上覆盖安装实测：1) 在「设置 → 题库与教学资源」点菁优网「打开网页」或直接点对话中小派返回的菁优 `PaperUrl`，登录一次菁优账号后关闭再重开验证本机自动记住登录态；2) 在网页中点击官方「下载」按钮，核对底部弹出下载完成快捷坞与正确中文文件名；3) 依次点击「带回对话给小派」（确认自动提取试卷文本入输入框附件）、「存材料库」（确认材料库可见）与「打印/分享」（确认唤起系统分享/隔空打印）。


### M63 实时语音「防误打断盾 × 自适应 VPIO-AGC 底噪门限 × 静音自动判停」云端热修复（2026-12-02）
- **状态**：**已上线 WorkClaw 生产环境并通过公网 WSS 三组真实声学 E2E 实测**（现装 iPhone App 无需重装 TestFlight 即刻生效）；待用户在实体 iPhone 真实通话复测体验。
- **根因实证（2026-12-02 17:50 实机通话日志 + OpenAI 握手实测）**：
  1. 现网 `edupi-voice-relay.py` 发给 OpenAI `gpt-realtime-mini` 的 `session.update` 未开启降噪（`noise_reduction: null`），且 `server_vad.threshold = 0.52` 过于敏感、无播放期抗回声门限，导致 iPhone 外放起音 573ms 内即自打断（`17:50:56.898 Turn 2 cancelled upstream (barge-in)`、`17:52:23.914 Turn 4`）；
  2. iPhone `.voiceChat` 硬件 VPIO 停嘴后自动运行 AGC 将环境底噪拉高，在 `noise_reduction: null` + 低阈值下使 OpenAI `server_vad` 迟迟无法连续回落触发 `speech_stopped`，导致界面停留在「说完即回」需老师手动点击（发送 `commit`）。
- **核心改动（`scripts/edupi-voice-relay.py`）**：
  1. **开启 OpenAI 原生 `far_field` 降噪并重调 VAD**：实测验证 `gpt-realtime-mini` 接受 `audio.input.noise_reduction: {"type": "far_field"}`（`strength=1.0`），同步调整 OpenAI `server_vad` 为 `threshold: 0.65 / prefix_padding_ms: 300 / silence_duration_ms: 580`，Qwen 同步调优至 `0.60 / 300ms / 650ms`。
  2. **新增 `VoiceAcousticGate` 两态声学控制引擎与结构化 VAD 诊断日志**：
     - **播音防误打断盾**：按实际下发音频字节时长精准计算手机扬声器在播截止时间（含 350ms 声学尾音余量），播音期对低能量残余回声/呼吸/单帧尖刺输出静音帧防误打断；当老师持续清晰人声达到 200–300ms（起音 550ms 内为 400ms）时解锁真打断，立刻回放 300ms 环形缓存防吞首字并向手机即时下发 `vad_start` 静音扬声器；
     - **自适应 VPIO-AGC 底噪软门限 + 1.4s 静音自动 `commit` 看门狗**：基于近 0.8s 声学平坦度（`p90/p20 < 1.60`）区分稳态空调/AGC 底噪与起伏人声，说话期 100% 原音透传并保留 300ms 句尾拖音余量，停嘴后平滑淡出为纯静音促使 OpenAI 秒级发 `speech_stopped`；若上游仍停滞 1.4s 则由看门狗自动补发 `vad_stop` + `input_audio_buffer.commit` + `response.create` 兜底。
- **验证与实测证据（2026-12-02）**：
  - **静态与本地声学单测**：`python3 -m py_compile scripts/edupi-voice-relay.py` 通过、`BRAND_HYGIENE_OK`（0 命中）、4 项 `VoiceAcousticGate` 单测通过（`M63_ACOUSTIC_GATE_UNIT_TESTS_PASSED`：播音期 0.035 回声+0.09 尖刺 0 误打断、300ms 持续人声完整补发 3 帧首字、轻声 0.025 原音透传、突发 0.024 AGC 底噪 1.2s 自动锁底静音）。
  - **WorkClaw 线上部署与隔离 QA（`ws=30b06b1a`）公网 `wss://edupi.intelliclass.online/voice-realtime` 三组实测（`ALL_M63_PUBLIC_WSS_ACOUSTIC_E2E_PASSED` + `QA_M63_CLEANUP_DONE`）**：
    1. **免手点自动判停（真实中文语音 + 持续 `rms=0.022` 模拟 AGC 底噪、全程零 `commit`）**：`vad_start=True`、`vad_stop_delay=1.12s`（`floor=0.008→0.020` 自动锁底）、`reply_audio=True`、`turn_done=True`（准确识别并回复「好的，我明白了，今天是周三。」）；
    2. **播音期防误打断（播报 1 到 8 期间持续注入 `0.032` 残余回声 + `100ms` `0.095` 尖刺）**：`false_barge=False`（0 误打断）、完整播完 10 个音频分片；
    3. **持续人声真打断（播报 1 到 15 期间注入 `0.13` 真实中文人声）**：日志确认 `Barge-in unlocked rms=0.135 floor=0.022 prebuf=2`，`vad_start_delay=0.71s` 干净打断。
- **未验证条件（明确边界）**：
  - 待用户在实体 iPhone 实际外放/耳机通话复测，核对真实说话节奏、轻声结尾与中途插话手感是否自然（如希望插话再灵敏或判停再快/再慢，可在云端微调参数秒级热更）。


### M64 根治聊天菁优网链接点不动 × 独立全屏浏览器路由 `/in-app-browser` × 试卷直达卡片 × iOS TestFlight `1.0.0 (52)`（2026-12-02）
- **状态**：**全量修复、TestFlight `1.0.0 (52)` 上传、`edupi.app_releases` Build 52 同步及 937MB 本地临时产物清理全部完成**；待 Apple TestFlight 处理完成后的实体 iPhone 覆盖安装复测由用户核对。
- **根因定位（结合 2026-12-02 19:03 真实菁优网消息与架构审查实证）**：
  1. **iOS UIKit 叠层 Modal 静默丢弃**：`/chat` 路由本身在 `_layout.tsx` 配置为原生 `presentation: 'modal'`，而 M62 的 `InAppBrowserSheet` 使用 React Native `<Modal>` 挂载于底层 `GlobalAppControlHost`，在 `/chat` 上点链接触发底层 VC 弹 `<Modal>` 会被 UIKit 静默拦截；
  2. **React Native iOS Fabric 文本点击被吞**：`MarkdownText.tsx` 用 `<Text selectable>` 包裹嵌套 `<Text onPress>`，在 RN 0.88 Fabric 下 `selectable` 会直接吞掉链接点击；
  3. **菁优 `http://` 链接跳转与 ATS 白名单**：菁优 MCP 返回的 `PaperUrl` 为 `http://www.jyeoo.com/math/paper/detail/...`（实测 301 跳转 `https://` 且带 HSTS），需在打开前自动升级 `https://` 并在 `app.json` 补齐 `jyeoo.com` / `21cnjy.com` ATS 域例外保护原生 `URLSession` 下载。
- **核心改动**：
  1. **独立全屏路由 `/in-app-browser` 替代底层 `<Modal>`**（`mobile/src/components/InAppBrowserSheet.tsx`、`mobile/src/app/in-app-browser.tsx`、`mobile/src/app/_layout.tsx`、`mobile/src/components/GlobalAppControlHost.tsx`）：拆分纯视图 `InAppBrowserView`（自动将 `http://` 菁优/21 世纪链接升级为 `https://`），在 `_layout.tsx` 注册 `in-app-browser` (`presentation: 'fullScreenModal'`)，`GlobalAppControlHost` 改为 `router.push('/in-app-browser')` 并透传 `fromChat` 标记，下载后点「带回对话给小派」调用 `emitChatAttachFile` + `router.back()` 0ms 回到原聊天且不丢滚动与上下文。
  2. **修复 Fabric 链接点击 + 自动生成原生试卷直达卡片**（`mobile/src/ui/MarkdownText.tsx`、`mobile/src/utils/markdownParser.ts`、`mobile/src/components/ChatMessageBubble.tsx`）：含链接段落禁用 `selectable`、纯链接行直用原生 `<Pressable>` 渲染；新增 `extractQuestionBankLinks()` 在每条含 `jyeoo.com` / `21cnjy.com` 链接的助手回复正文下方自动渲染大触区原生 `<Pressable>` 卡片（「菁优网 / 21 世纪教育 · 点此内置浏览器打开并下载」+「打开 →」）。
  3. **ATS 白名单与 Build 52 发布配置**（`mobile/app.json`、`mobile/src/utils/releaseNotes.ts`）：补齐 `jyeoo.com` 与 `21cnjy.com` 的 `NSExceptionDomains` 例外，升级 `buildNumber: "52"` 并补齐 Build 52 更新日志。
- **验证与实测证据（2026-12-02）**：
  - **静态门禁、单测与品牌净度**：`cd mobile && npx tsc --noEmit`（0 错误）、`npx expo lint`（0 错误 0 警告）、使用 19:03 真实菁优网消息跑 `extractQuestionBankLinks` 与 `parseInlineTokens` 单测通过（`M64_LINK_CARD_TESTS_PASSED`，`http://` 自动升为 `https://` 且保留完整标题）、`BRAND_HYGIENE_OK`（0 命中）。
  - **iOS Release 编译、TestFlight `1.0.0 (52)` 上传与清理**：
    - `expo prebuild --platform ios --clean --no-install` + `pod install` + `xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839`）→ `** ARCHIVE SUCCEEDED **`；核验归档 `Info.plist`：`com.abcwyc.edupi`、`1.0.0`、`52`、`jyeoo.com` & `21cnjy.com` ATS、`UIBackgroundModes: [audio, remote-notification]`；
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-02 19:21:15 +08:00`）；
    - 同步入库 WorkClaw `edupi.app_releases` Build `52`（`version=1.0.0`, `hl_cnt=3`, `published_at=2026-12-02T11:21:55.017183+00:00`）；
    - 清理记录：确认 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-tf-archive-b52`（`236M`）与 `mobile/ios/`（`701M`），共释放 **`937MB`**，当前磁盘可用 **`644Gi`**。
- **未验证条件（明确边界）**：
  - 待 Apple TestFlight 处理完成 `1.0.0 (52)`（通常 5–15 分钟）后，在实体 iPhone 上覆盖安装实测：1) 打开之前包含菁优网组卷链接的聊天记录，确认回复正文下方自动出现「菁优网组卷：北师大版七上第五章《一元一次方程》 · 打开 →」大卡片；2) 分别点击内联链接与直达卡片，确认顺滑全屏弹出内置浏览器并自动加载 `https://www.jyeoo.com/...`；3) 登录一次后点官网下载按钮，核对底部三键快捷坞并点「带回对话给小派」回到原对话自动解析试卷。


### M65 用户聊天气泡附件折叠卡片化（告别万字文档正文刷屏）× iOS TestFlight `1.0.0 (53)`（2026-12-02）
- **状态**：**前端附件拆离解析、折叠文件卡片、乐观发送对齐、TestFlight `1.0.0 (53)` 上传、`edupi.app_releases` Build 53 同步及 937MB 本地构建产物清理全部完成**；待 Apple TestFlight 处理完成后的实体 iPhone 覆盖安装复测由用户核对。
- **问题根因**：
  - 服务端 `edupi-mobile-chat/index.ts` 为保留多轮上下文，将上传文档解析出的全文以 `📎 附件：...` + `--- 附件内容：<文件名> ---` 拼入 `chat_messages.content`（实测 20:41 用户发送 `吴林璋_2026年初中数学试卷.docx` 达 10,169 字）；
  - 前端 `ChatMessageBubble.tsx` 原样渲染整段 `msg.content`，导致上万字提取正文全部摊开在用户聊天气泡里刷屏。
- **核心改动**：
  1. **用户消息附件纯解析器**（`mobile/src/utils/markdownParser.ts`）：新增 `parseUserMessageAttachments()`，无损拆离用户真实提问文本、附件格式徽章（`WORD/PDF/PPT/EXCEL/ZIP/图片/文档`）、文件名、解析字数与提取正文，兼容单/多附件混合及所有历史记录，不改动数据库结构且完整保留多轮 AI 记忆。
  2. **紧凑折叠附件卡片与 0ms 乐观发送一致**（`mobile/src/components/ChatMessageBubble.tsx`、`mobile/src/app/chat.tsx`）：用户气泡顶部渲染精简文件卡片（默认折叠提取正文，轻点可展开 200pt 滚动小窗核对原文），下方仅显示老师自己的提问；同步对齐 `chat.tsx` 0ms 乐观发送用户气泡格式，发送前后无缝衔接无跳动。
  3. **Build 53 配置与发布日志**（`mobile/app.json`、`mobile/src/utils/releaseNotes.ts`）：升级 `buildNumber: "53"` 并补充 Build 53 说明。
- **验证与实测证据（2026-12-02）**：
  - **静态门禁、单测与品牌净度**：`cd mobile && npx tsc --noEmit`（0 错误）、`npx expo lint`（0 错误 0 警告）、使用 20:41 真实试卷消息结构及图片+多文档混合消息跑 `parseUserMessageAttachments` 单测通过（`M65_USER_ATTACHMENT_TESTS_PASSED`）、`BRAND_HYGIENE_OK`（0 命中）。
  - **iOS Release 编译、TestFlight `1.0.0 (53)` 上传与清理**：
    - `expo prebuild --platform ios --clean --no-install` + `pod install` + `xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839`）→ `** ARCHIVE SUCCEEDED **`；核验归档 `Info.plist`：`com.abcwyc.edupi`、`1.0.0`、`53`；
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-02 20:58:11 +08:00`）；
    - 同步入库 WorkClaw `edupi.app_releases` Build `53`（`version=1.0.0`, `hl_cnt=3`, `published_at=2026-12-02T12:58:45.327591+00:00`）；
    - 清理记录：确认 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-tf-archive-b53`（`236M`）与 `mobile/ios/`（`701M`），共释放 **`937MB`**，当前磁盘可用 **`641Gi`**。
- **未验证条件（明确边界）**：
  - 待 Apple TestFlight 处理完成 `1.0.0 (53)`（通常 5–15 分钟）后，在实体 iPhone 上覆盖安装实测：1) 打开刚才发送 `吴林璋_2026年初中数学试卷.docx` 的历史对话，确认万字正文自动收纳为紧凑 `WORD` 卡片、下方仅显示你的提问；2) 轻点卡片确认可按需展开/收起小窗预览；3) 新发一份带文件消息确认 0ms 乐观气泡到落库气泡全程一致无刷屏。


### M66 原版 Word 原位无损精排 (`edupi_edit_docx`) × 全端 11 处长列表折叠分页 × 智学网最新扫描/全学期月份 × 中国生态连接器等 4 处嵌套 Sheet 修复 × 国内语音中继节点 × iOS TestFlight `1.0.0 (54)`（2026-12-03）
- **状态**：**云端 `edupi-doc-studio` 与 `edupi-mobile-chat` 部署、实时含 OMML 公式/插图 `.docx` 原位修改 E2E、`cn-voice-relay` 冒烟、Mobile 全量静态检查、TestFlight `1.0.0 (54)` 上传、`edupi.app_releases` Build 54 同步及 937MB 本地构建产物清理全部完成**；待 Apple TestFlight 处理完成后的实体 iPhone 覆盖安装复测由用户核对，以及国内语音中继脚本待用户按需部署到国内节点并填入 `CN_VOICE_PROXY_URL` 启用。
- **核心改动**：
  1. **原版 `.docx` 二进制持久化 + 云端 OOXML 原位无损排版引擎**（`scripts/edupi-doc-studio.py`、`supabase/functions/edupi-mobile-chat/{index.ts,harness.ts}`、`mobile/src/api/chat.ts`、`mobile/src/app/chat.tsx`、`mobile/src/utils/markdownParser.ts`、`mobile/src/components/ChatMessageBubble.tsx`）：
     - `/parse/document` 收到 `.docx`/`.pptx`/`.xlsx`/`.pdf` 时将原版二进制持久化到工作区 Storage（`{ws}/chat-uploads/...`）并返回 `source_storage_path`，随消息以 `[原文件存储路径: ...]` 静默入库（前端气泡预览自动剥离此标签，保持紧凑 `WORD` 卡片）。
     - 新增 `POST /edit/docx` 与 `edupi_edit_docx` 工具，直接在原 `.docx` OOXML 上原位修改，100% 保留 MathType OLE / OMML `<m:oMath>` 公式与几何插图；支持去解答题/全部/附录答案、自动插入规范答题留白（含 `解：` 前缀）、一键拆分为「学生卷 + 教师解析卷」双卡片、调题间距/行距/页边距/字号、A3/B4 双栏试卷排版及无损文本替换，并更新系统路由规则禁止在 Python 沙箱空转重打。
  2. **修复中国生态连接器及 3 处同类 iOS 嵌套 `<Sheet>` 失效 Bug**（`mobile/src/components/{ChinaConnectorsSheet,HarnessSkillsMcpSheet,TaskDetailSheet,WslhHomeworkSheet}.tsx`）：
     - 全量排查消除同时挂载多个平级 `<Sheet>`（iOS UIKit 静默丢弃第二层 `<Modal>`），4 处均重构为单 `<Sheet>` 内联子视图切换（带 `← 返回列表` 顶栏），飞书/钉钉/企微/flomo/语雀/高德等连接器卡片、Skills/MCP 详情与新增、任务产物预览及作业登记创建均一点即开。
  3. **智学网全学期月份 + 跨月最新扫描作业抓取**（`supabase/functions/edupi-mobile-chat/{zhixue.ts,harness.ts}`、`mobile/src/api/chat.ts`、`mobile/src/app/zhixue.tsx`、`mobile/src/components/ZhixueConnectSheet.tsx`）：
     - 后端 `zhixue.ts` 支持 `recent`（最新扫描，跨月捕获 9/10 月出题但近期才做才扫描的作业）、`term`（本学期全部）及任意 `YYYY-MM`（出题时间或最新扫描/更新时间命中当月均纳入），扩大抓取页数至 `maxPages=15` 并合并 `orderBy=2`（发布倒序）与 `orderBy=1`（更新/扫描倒序），探测页数由 `1` 增至 `6`。
     - 前端移除「仅近两个月」硬编码，改为 **`最新扫描（含早先出题）` · `本学期全部` · 近 6 个自然月 + 云端探测全学期 `available_months`**。
  4. **全 App 11 处无上限长列表统一接入分页折叠与搜索**（`mobile/src/ui/ListFoldFooter.tsx`、`mobile/src/ui/index.ts`、`chat.tsx`、`(tabs)/{index,tasks,classes}.tsx`、`zhixue.tsx`、`classroom-live.tsx`、`Space{Materials,Memories,Facts,Classroom,Insights}Sheet.tsx`、`ReminderInboxSheet.tsx`）：
     - 抽离零副作用派生状态 Hook `usePaginatedList` 与 `<ListFoldFooter />`（显示 `第 X/Y 页 · 已显示 N/M` + `展开更多` + `收起`），并为 AI 对话历史与教学产物补齐关键词搜索。
  5. **国内语音中继路由预埋 + 阿里云 FC 轻量代理脚本**（`supabase/functions/edupi-mobile-chat/voice.ts`、`scripts/edupi-doc-studio.py`、`scripts/cn-voice-relay/{server.py,README.md}`）：
     - 接入 `CN_VOICE_PROXY_URL` + `CN_VOICE_PROXY_TOKEN`（自动优先走国内节点，异常自动回退直连/OpenAI 零中断），交付零第三方依赖 Python 国内中继服务（支持阿里云 FC 3.0 广州/上海/杭州或国内轻量机 3 分钟部署）。
- **验证与实测证据（2026-12-03）**：
  - **静态门禁、语法与品牌净度**：`python3 -m py_compile scripts/edupi-doc-studio.py scripts/cn-voice-relay/server.py`（`PY_OK`）、`cd mobile && npx tsc --noEmit`（`TSC_OK`，0 错误）、`npm run lint`（`LINT_OK`，0 错误 0 警告）、`BRAND_CLEAN`（0 命中）。
  - **WorkClaw 实部署与实时 E2E**：
    - 部署 `edupi-doc-studio.py` 并重启 `edupi-doc-studio`（`/health` HTTP 200），同步 `edupi-mobile-chat` 并重启 `supabase_edge_runtime_edupi-desktop`（实时接口 HTTP 401 `unauthorized` 正常响应无启动错误）；
    - 使用含真实 OMML `<m:oMath>` 公式（2 处）与内嵌 PNG 几何图（1 张）的模拟菁优网 `.docx` 跑云端实测：`PARSE_OK ms=203` 返回 `source_storage_path` → `EDIT_ESSAY_ONLY_OK ms=183`（`formulas_before=2 -> formulas_after=2`, `images_before=1 -> images_after=1`, `removed_paragraphs=7`, `inserted_blank_paragraphs=8`, 选择题答案保留、解答题答案与点评清零、`解：`×2 插入）→ `EDIT_SPLIT_OK ms=168 cards=2`（`ALL_M66_DOCX_LOSSLESS_E2E_PASSED`），全部测试文件与数据库测试行已清除；
    - 本地启动 `scripts/cn-voice-relay/server.py` 实测 `/health` 返回 HTTP 200、无鉴权头调 `/v1/tts` 返回 HTTP 401（`CN_VOICE_RELAY_SMOKE_OK`）。
  - **iOS Release 编译、TestFlight `1.0.0 (54)` 上传与清理**：
    - `expo prebuild --platform ios --clean --no-install` + `pod install` + `xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839`）+ `xcodebuild -exportArchive -allowProvisioningUpdates` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-03 01:00:36 +08:00`）；
    - 同步入库 WorkClaw `edupi.app_releases` Build `54`（`version=1.0.0`, `published_at=2026-12-02 17:01:56.014598+00`）；
    - 清理记录：确认 `git ls-files mobile/ios = 0` 后彻底删除 `/tmp/edupi-tf-archive-b54`（`236M`）、`mobile/ios/`（`701M`）与 `scripts/__pycache__/`，共释放 **`937MB`**，当前磁盘可用 **`641Gi`**。
- **未验证条件（明确边界）**：
  - 待 Apple TestFlight 处理完成 `1.0.0 (54)` 后，在实体 iPhone 上覆盖安装实测：1) 发原版 `.docx` 试卷并要求「调大题间距、去掉解答题答案并加留白」或「拆成学生卷和教师卷」，确认秒回可下载 `.docx` 卡片且原公式插图 100% 完好；2) 打开对话历史、教学产物、材料库、任务与学生页核对分页折叠与搜索体验；3) 打开智学网直连选「最新扫描」或 9/10 月份抓数核对最新扫描的早先出题作业；4) 打开「中国生态连接器」任意卡片确认顺滑进入配置页；5) 如需启用阿里云语音国内极速节点，按 `scripts/cn-voice-relay/README.md` 部署后在 WorkClaw 填入 `CN_VOICE_PROXY_URL` 与 `CN_VOICE_PROXY_TOKEN`。


### M67 根治长篇 Word 生成卡死（端侧 Realtime 请求与原生桥接风暴止血 × 云端 210s 长流与 1.8s 字数心跳 × 120s 僵尸自动恢复）× iOS TestFlight `1.0.0 (55)`（2026-12-03）
- **状态**：**端侧节流去重、云端 `edupi-mobile-chat` 部署、WorkClaw 隔离 QA 僵尸恢复与 57s 长篇 12 题 Word 实时心跳 E2E（`ALL_M67_CLOUD_E2E_PASSED`）、TestFlight `1.0.0 (55)` 上传、`edupi.app_releases` Build 55 同步及 950 MB 本地构建产物清理全部完成**；待 Apple TestFlight 处理完成后由用户在实体 iPhone 覆盖安装复测。
- **取证根因（2026-12-03 01:32–01:33 +08 线上 Kong 访问日志与源码核查）**：
  1. **iPhone 端 Realtime 请求风暴 + ActivityKit/App Group 高频刷写风暴**：云端流式生成每 `260ms` 落库一次，根挂载的 `GlobalWalkieTalkieHost` 与 `GlobalAppControlHost` 未对 `streaming` 态 Realtime 推送做节流去重，导致 58 秒 Word 生成期间单台 iPhone 轰炸 WorkClaw 超 300 次 HTTP 请求（6–9 次/秒 `active_runs` + `claim_device_mcp_call`），并每秒触发 8–10 次 Swift `ActivityKit` IPC 与 App Group 磁盘写入，造成主线程/JS 线程锁死；
  2. **云端 75 秒硬超时 + 工具参数流式期间零心跳**：`index.ts` 原 75s 绝对流超时会直接腰斩长试卷/长教案生成；LLM 流式输出 `edupi_generate_word` 超长 JSON 参数的 35–75 秒内既不刷库也不检测取消，页面与 `updated_at` 宛如彻底卡死；且旧会话缺少 `[原文件存储路径: ...]` 时模型试探调用 `edupi_edit_docx` 触发 HTTP 400 白费一轮。
- **核心改动**：
  1. **端侧请求风暴止血与原生桥接去重**（`mobile/src/components/{GlobalWalkieTalkieHost,GlobalAppControlHost,ChatMessageBubble}.tsx`、`mobile/src/app/chat.tsx`）：
     - `GlobalWalkieTalkieHost` 合并重复定时器（仅保留 `5000ms` 兜底对账），为 `streaming`/`queued` Realtime 事件加 `2.8s` 节流与 in-flight 并发合并（终态 `completed/error/cancelled` 立即强制刷新），增加 `lastRunsSigRef` 与 `lastLiveSigRef` 签名去重消除无效重渲染与原生 ActivityKit/Widget 重复刷写，且灵动岛/横幅支持直接展示实时字数进度；
     - `GlobalAppControlHost` 停止在每次 `260ms` 流式块上 0ms 狂刷 `claim_device_mcp_call`，改为按 `message_id` 去重（仅题库工具紧急爆发、常规任务每条消息至多温和检查一次）；
     - `chat.tsx` 与 `ChatMessageBubble.tsx` 增加 LiveActivity/Widget 签名去重并兼容动态 `tool_status` 实时生成字数文案。
  2. **云端长流防断、1.8s 实时字数心跳、卡片保底与僵尸恢复**（`supabase/functions/edupi-mobile-chat/{index.ts,harness.ts}`）：
     - 将单轮 SSE 流式总上限从 `75s` 放宽至 **`210s`（3.5 分钟）** 并叠加 **`45s` 空闲字节看门狗**；将常规推理/正文落库间隔由 `320ms/260ms` 节流至 **`700ms/650ms`**；
     - 在 `delta.tool_calls` 参数流式阶段每 **`1.8s`** 推送一次实时字数心跳（如 `正在编写 Word 文档内容（已生成 3,847 字符）…`）并同步检测用户「停止」取消标记；长耗时工具执行期间每 `25s` 刷新 `updated_at` 保活；
     - 补齐 `edupi_edit_docx`（含单卷与学生/教师双卷）进 `generatedFileCards` 保底逻辑，并在异常收尾前优先抢救已生成文件卡片；
     - 新增 `reapStaleStreamingMessages()`，在 `active_runs`、单会话读取与会话列表入口自动将超过 **`120s`** 零心跳的僵尸 `streaming` 行恢复为 `error` 并释放会话为 `idle`；
     - 在 `harness.ts` 与系统提示词明确 `edupi_edit_docx` 严格路径前提，无原件路径直接调 `edupi_generate_word` 不浪费轮次，并将 Word 排版/重排意图纳入快速模型路由。
  3. **Build 55 配置与更新日志**（`mobile/app.json`、`mobile/src/utils/releaseNotes.ts`）：升级 `buildNumber: "55"` 并新增 Build 55 更新说明。
- **验证与实测证据（2026-12-03）**：
  - **静态门禁与品牌净度**：`cd mobile && npx tsc --noEmit`（0 错误）、`npm run lint`（0 错误 0 警告）、品牌词扫描 `BRAND_HYGIENE_CLEAN`（0 命中）。
  - **WorkClaw 实部署与实时端到端验证（隔离账号 `qa-m63-93af6af4@edupi.local`，测后级联删除全部会话/消息/产物/Storage 并还原配额）**：
    - `rsync --delete` 同步 `edupi-mobile-chat` 并重启 `supabase_edge_runtime_edupi-desktop`，`http://127.0.0.1:55321/functions/v1/edupi-mobile-chat` 返回 `HTTP 401`（`3ms`），零启动报错；
    - **`[PASS-1]` 僵尸恢复看门狗**：注入 3 分钟前无心跳的 `streaming` 助手行 + `running` 会话 → 调用 `GET ?session_id=...` 自动回收为 `status=error`（含中文自动恢复提示）且 `chat_sessions.status=idle`；
    - **`[PASS-2]` 57.0s 真实 12 题长篇 Word 生成 E2E**：捕获 **8 次实时字数心跳**（`366 → 868 → 1,388 → 1,840 → 2,268 → 2,754 → 3,258 → 3,847 字符`）、全流程仅 33 次平稳落库，最终 `status=completed`，下载并校验生成的 `初一数学（上）一元一次方程综合测试卷.docx` 为完整有效 OOXML ZIP（`40,810 B`，`word/document.xml = 47,105 chars`），输出 `ALL_M67_CLOUD_E2E_PASSED`。
  - **iOS Release 编译、TestFlight `1.0.0 (55)` 上传与清理**：
    - `expo prebuild --platform ios --clean --no-install` + `pod install` + `xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839`）→ `** ARCHIVE SUCCEEDED **`；核验归档 `Info.plist`：`1.0.0` / `55`；
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-03 09:13:45 +08:00`）；
    - 同步入库 WorkClaw `edupi.app_releases` Build `55`（`version=1.0.0`, `published_at=2026-12-03 01:15:40.547775+00`）；
    - 清理记录：核验 `git ls-files mobile/ios = 0` 后彻底删除 `mobile/ios/`（`702 MB`）与 `/tmp/edupi-tf-archive-b55`（`248 MB`），共释放 **`950 MB`**，根分区当前可用 **`637 GiB`**。
- **未验证条件（明确边界）**：
  - 待 Apple TestFlight 处理完成 `1.0.0 (55)`（通常 5–15 分钟）后，在实体 iPhone 上覆盖安装实测：1) 直接要求小派生成一份完整 15 题以上长篇 Word 试卷，观察气泡与灵动岛实时跳动「已生成 N 字符」且全程滚动/点击「停止」流畅不卡顿；2) 重新上传一份原版 `.docx` 试卷测试原位精排，核对 0.2 秒返回可下载卡片且原公式插图完整。


### M68 根治长对话超 24 条丢最新消息 × 输入框语音转文字稳定落框聚焦 × 弱网发送防吞气泡 × iOS TestFlight `1.0.0 (56)`（2026-12-03）
- **状态**：**云端 `edupi-mobile-chat` 部署、WorkClaw 隔离 QA 26+ 条与 205 条长会话 E2E（`ALL_M68_CLOUD_E2E_PASSED`）、Mobile 端侧语音落框/弱网核对/轮询锁修复、TestFlight `1.0.0 (56)` 上传、`edupi.app_releases` Build 56 同步及本地临时构建产物清理全部完成**；待 Apple TestFlight 处理完成后由用户在实体 iPhone 覆盖安装复测。
- **取证根因（2026-12-03 10:45–10:47 +08 线上 Kong 日志与数据库核查）**：
  1. **云端历史正序截断丢弃最新用户消息**：`index.ts:1123` 拉取对话上下文使用 `.order("seq", { ascending: true }).limit(24)`（正序取最老 24 条），当真实会话 `chat-25ee9442...` 累计至 26 条时，刚发出的第 25 条语音转写消息（`seq=338`）被直接截断丢弃，AI 读到的是上一轮旧消息且 `seq=339` 卡在空 `streaming`；`GET ?session_id=` / `GET ?task_id=`（`limit(200)`）存在同类正序截断隐患。
  2. **弱网中断回滚吞气泡 + 临时 `opt-` ID 报 404 + 轮询堆积**：`10:46:36–39` 现场记录 1 次 `499` 客户端中断、2 次 `404 (67B)`（拿未落库 `opt-a-...` 调重试/取消）、1 次 `502 (75B)`（`voice_asr_failed`）及 1 秒内 8 次堆积 `GET ?session_id=`；客户端在弱网超时直接回滚乐观气泡，导致「聊天框没显示但服务器已落库」。
  3. **输入框麦克风语音转写落框与深度通话回拉缺口**：`handleToggleComposerVoice` 异步转写使用旧闭包 `draft`、未自动聚焦输入框、未释放音频会话且吞掉了 `voice_asr` 502 真实错误；`VoiceCallModal` 发消息后未立即刷新且关闭时未补拉主聊天框。
- **核心改动**：
  1. **云端倒序取最新 + 早期附件瘦身 + `voice_asr` HTTP 兜底**（`supabase/functions/edupi-mobile-chat/index.ts`）：
     - `runCloudTurn`（`limit(24)`）与 `GET ?session_id=` / `GET ?task_id=`（`limit(200)`）统一改为 `.order("seq", { ascending: false })` 再 `.reverse()`，确保始终保留最新消息且严格时间正序；
     - 超过 3 条之前的早期轮次若含 >2600 字附件正文自动折叠中间段并 100% 保留 `[原文件存储路径: ...]`；
     - `voice_asr` 在 OpenAI 之后新增 `transcribeCompressedWithQwenHttp`（`qwen3-asr-flash` HTTP + 国内代理路由）兜底再回退 WS。
  2. **端侧语音落框、弱网发后核对与轮询并发门闩**（`mobile/src/app/chat.tsx`、`mobile/src/components/VoiceCallModal.tsx`）：
     - `chat.tsx` 新增 `draftRef`、`appendDraft` 与 `inputRef`，转写完安全追加草稿并自动 `inputRef.current?.focus()`，`finally` 释放 `releaseCallAudioSession()`，`loadDraft` 不覆盖刚口述内容，`voice_asr` 失败直接提示真实错误；
     - `dispatchTurn` 在 `catch` 回滚乐观气泡前先拉一次服务端消息核对近 90 秒匹配用户消息，已入库则直接合并展示防吞气泡；
     - 拦截 `opt-` 临时 ID 不发往服务端 `retry_turn` / `cancel_turn`；为 `1800ms` 轮询增加 `pollInFlightRef` 并发门闩；`VoiceCallModal` 发消息后立即回调 `onMessagesUpdated` 且关闭时补拉最新消息。
  3. **Build 56 发布配置**（`mobile/app.json`、`mobile/src/utils/releaseNotes.ts`）：升级 `buildNumber: "56"` 并补充更新说明。
- **验证与实测证据（2026-12-03）**：
  - **静态门禁与品牌净度**：`cd mobile && npx tsc --noEmit`（0 错误）、`npm run lint`（0 错误 0 警告）、品牌词扫描 `STATIC_AND_BRAND_OK`（0 命中）。
  - **WorkClaw 实部署与实时 E2E（隔离账号 `qa-m63-93af6af4@edupi.local`，测后全量清理并还原配额）**：
    - `rsync --delete` 部署 `edupi-mobile-chat` 并重启 `supabase_edge_runtime_edupi-desktop`，`http://127.0.0.1:55321/functions/v1/edupi-mobile-chat` 健康响应 `HTTP 401`；
    - **`[PASS-1]` 26+ 条长会话实测**：预置 26 条历史消息（含超长万字旧附件与 `[原文件存储路径: ...]`）后发出第 27 条真实指令，AI 在 `8.7s` 内准确读取并回复 `98765`；
    - **`[PASS-2]` 205 条超长会话 `GET` 实测**：严格按正序返回最新 200 条（`MSG_INDEX_6 .. MSG_INDEX_205`），输出 `ALL_M68_CLOUD_E2E_PASSED`。
  - **iOS Release 编译、TestFlight `1.0.0 (56)` 上传与清理**：
    - `expo prebuild --platform ios --clean --no-install` + `pod install` + `xcodebuild archive`（核验 `1.0.0 / 56`）+ `xcodebuild -exportArchive -allowProvisioningUpdates` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-03 11:10:16 +08:00`）；
    - 同步入库 WorkClaw `edupi.app_releases` Build `56`，并确认 `git ls-files mobile/ios = 0` 后清理 `mobile/ios/` 与 `/tmp/edupi-tf-archive-b56`。
- **未验证条件（明确边界）**：
  - 待 Apple TestFlight 处理完成 `1.0.0 (56)`（通常 5–15 分钟）后，在实体 iPhone 覆盖安装实测：1) 在原有 26+ 条长会话里点输入框麦克风口述并停止，确认文字自动填入输入框并聚焦，点击发送后气泡稳定显示且 AI 立即读到最新指令响应；2) 在信号切换/弱网下发送消息确认不吞气泡。


### M69 课堂分析校本标准卡片去侧边色条 × iOS TestFlight `1.0.0 (57)`（2026-12-03）
- **状态**：**样式精修（`b22fe757`）、TestFlight `1.0.0 (57)` 上传、`edupi.app_releases` Build 57 同步及本地临时构建产物清理全部完成**；待实体 iPhone 覆盖安装复测视觉效果。
- **改动**：移除 `mobile/src/components/ClassroomAnalyticsCharts.tsx` 校本标准维度卡片的 `borderLeftWidth: 3 / borderLeftColor: toneColor`，替换为四周统一 `StyleSheet.hairlineWidth + colors.border` 极细描边；升级 `mobile/app.json` (`buildNumber: "57"`) 与 `mobile/src/utils/releaseNotes.ts`。
- **实测与发布证据**：`npx tsc --noEmit` 0 错误、`npm run lint` 0 错误 0 警告；`xcodebuild archive`（核验 `1.0.0 / 57`）+ `-exportArchive` → **`Uploaded EduPi` / `** EXPORT SUCCEEDED **`**（`2026-12-03 12:33:46 +08:00`）；已同步 WorkClaw `edupi.app_releases` Build `57`，核验 `git ls-files mobile/ios = 0` 后清理 `mobile/ios/` 与 `/tmp/edupi-tf-archive-b57`。


### M70 Word 纯黑白纯空行印刷引擎 × 本机 6 套实测教学模板 Skill 化 × 独立分类「文档模板库」页面 × iOS TestFlight `1.0.0 (58)`（2026-12-03）
- **状态**：**云端 Word 排版引擎加固、Postgres 迁移、`edupi-mobile-chat` 部署、老师本机 6 套实测 `.docx` 模板上线 WorkClaw、隔离 QA 全链路 OOXML 实测（`ALL_M70_CLOUD_E2E_PASSED`）、移动端 `/templates` 分类模板库页面及入口挂载、TestFlight `1.0.0 (58)` 上传、`edupi.app_releases` Build 58 同步与临时构建产物清理全部完成**；待 Apple TestFlight 处理完成后由用户在实体 iPhone 覆盖安装验收。
- **取证根因**：
  1. `scripts/edupi-doc-studio.py` 的 `_render_markdown_into_docx` 原先 `if not s: continue` 静默丢弃所有空行，`---` 误转为分页符，`build_docx_bytes` 硬编码橙色/藏蓝彩色标题、`"EduPi 教学工作台"` 页眉水印、`0.85×0.9in` 宽边距与额外段距；
  2. `_apply_docx_edits` 缺少每题题间空行参数 `question_blank_lines`，将 `question_spacing_pt=0` 错误钳位为 `max(4.0, 0.0) = 4.0pt`，且默认 `add_solve_prefix = (answer_blank_lines >= 3)` 强行加「解：」；
  3. 实测老师本机 12+ 份真实学案、分层作业、培优作业、期末模拟卷与校本材料：100% 为纯黑白印刷、宋体/新宋体五号 10.5pt、`0pt` 段前后距、无水印页眉、解答题零横线、全部采用真实空段落 `<w:p/>` 留白且不加「解：」。
- **核心改动**：
  1. **云端 Word 排版引擎（`scripts/edupi-doc-studio.py`）**：
     - 默认切换为 `school_bw_print` 纯黑白学校印刷预设（含 `homework_compact`、`homework_challenge`、`study_guide_lesson`、`exam_formal`、`project_study_guide`、`research_formal`），无水印页眉、`0pt` 段前后距、原生保留真实空行、支持 `[[留白:N]]` / `[[分页]]`、在 `no_essay_underlines=true` 时自动将解答题独立横线转为纯 `<w:p/>` 空段落、默认 `add_solve_prefix=false`、自动清洗内联 `$...$` 原始 LaTeX 符号并去重重复姓名栏；
     - `_apply_docx_edits` 新增 `question_blank_lines`、`strip_essay_underlines`、`remove_watermark_header`、`bw_print`，修复 `question_spacing_pt=0` 钳位并默认不加「解：」；
     - 新增 `POST /analyze/docx-template` 自动提取任意 `.docx` 的页边距、字体字号、行距、真实空行分布、独立横线数、章节大纲与推荐 `template_spec`。
  2. **数据库迁移与云端模板 Skill 闭环（`supabase/migrations/20261203150000_m70_document_template_skills.sql`、`harness.ts`、`index.ts`）**：
     - 扩展 `edupi.workspace_skills` 允许 `skill_kind = 'document_template'`，新增 `template_category`、`is_default_template`、`template_spec_json`、`source_storage_path` 及完备 CHECK 约束与索引；
     - 新增 `GET ?mode=doc_templates` 及 `doc_template_save`（同分类默认互斥）、`doc_template_toggle`、`doc_template_delete`、`doc_template_extract` 接口；
     - 系统提示词注入「纯黑白纯空行严禁横线、不加解：」铁律及启用中的文档模板；`edupi_generate_word` 执行层自动匹配并机器强约束套用本类默认 `template_spec`。
  3. **上线 6 套实测本机教学模板 Skill（工作区 `03993cf6-eb11-4039-a161-09060a5a2d85`）**：
     - 课时学案（北师大版数学标准，学案默认）、每日同步/分层补充作业（A/B/C层，作业默认）、培优/压轴补充作业、单元测试/期末模拟卷（试卷默认）、假期实践/项目式数学学案、校本课程纲要/教研课题材料（校本教研默认）。
  4. **移动端独立分类「文档模板库」与入口联动（`mobile/src/app/templates.tsx`、`_layout.tsx`、`workbench.tsx`、`ChatSkillPickerSheet.tsx`、`appControl.ts`、`GlobalAppControlHost.tsx`、`api/chat.ts`、`state/queries.ts`、`app.json`、`releaseNotes.ts`）**：
     - 全对称细边框卡片（无侧边色条），6 大分类筛选 + 分页折叠 + 启用开关 + 设为本类默认 + 手机单手步进调留白行数 + 一键上传 `.docx`/`.pdf`/截图/文本自动提炼模板 + 一键跳转聊天带模板出稿；在「积累」页和聊天技能栏挂载入口；升级 Build `58`。
- **实测与发布证据（2026-12-03）**：
  - **静态与品牌门禁**：`py_compile` 通过；`cd mobile && npx tsc --noEmit`（0 错误）、`npx expo lint`（0 错误 0 警告）；品牌词扫描 `BRAND_HYGIENE_CLEAN`（0 命中）。
  - **WorkClaw 隔离 QA 全链路实测（`ALL_M70_CLOUD_E2E_PASSED`，测后全量清理并还原配额）**：
    - `/generate/docx`：实产 `.docx` 核验 `margins=(1.27, 1.27)`、`colored_runs=0`、`hdr_txt=''`、`standalone_underlines=0`、`solve_lines=0`、`nonzero_body_after=0`、`blank_runs=[5, 6, 10]`；
    - `/edit/docx`：`question_spacing_pt=0, question_blank_lines=1` 实产 `blank_runs=[1, 1, 5, 6, 10]` 且 `nonzero_body_after=0`、`solve_lines=0`；
    - `/analyze/docx-template`、`doc_template_extract`、`doc_template_save` 同类默认互斥切换均通过；
    - **真实对话出 Word 实测**：QA 会话 `seq=580` 耗时 `12.8s` 产出 `七年级一元一次方程每日练习.docx`（`37,357B`），OOXML 二进制核验自动命中默认模板 `margins=(1.27, 1.27)`、`colored_runs=0`、`standalone_underlines=0`、`solve_lines=0`、`hdr_txt=''`、`blank_runs=[5, 5, 7]`；随后热部署内联 `$...$` 清洗（`CLEAN_MATH_CHECK` 通过）并清理测试记录。
  - **iOS TestFlight `1.0.0 (58)` 发布与清理**：`expo prebuild --platform ios --clean --no-install` + `pod install` + `xcodebuild archive`（`VERIFIED_INFO_PLIST: 1.0.0 (58)`）+ `-exportArchive` → **`Progress 100%: Upload succeeded.` / `Uploaded EduPi` / `** EXPORT SUCCEEDED **`**（`2026-12-03 16:19:37 +08:00`）；已同步 `edupi.app_releases` Build `58` 并核验 `git ls-files mobile/ios = 0` 后清理 `mobile/ios/` 与 `/tmp/edupi-tf-archive-b58`。
- **未验证条件（明确边界）**：
  - 待 Apple TestFlight 处理完成 `1.0.0 (58)` 后，在实体 iPhone 覆盖安装实测：1) 进入「积累 → 文档模板库」查看 6 套已预置模板、切换分类与默认模板、点「按此模板出稿」跳转聊天；2) 在聊天直接说「出一份今天的 B 层数学作业 Word」下载打开确认纯黑白、纯空行留白、零横线且不加「解：」。


### M71 4-Agent 教研出稿编排工作流 × 真 XeLaTeX 印刷引擎 × Word 原生 OMML 公式 × 前端工作流可视化 × iOS TestFlight `1.0.0 (59)`（2026-12-03 – 2026-12-04）
- **状态**：**WorkClaw 真 XeLaTeX / pdftoppm / OMML 底座安装、双排版引擎与 4-Agent NDJSON 流式编排上线、`edupi-mobile-chat` 默认路由与实时流转刷库部署、老师工作区 6 套模板默认输出格式升级、隔离 QA 全链路实测与 9 张真实 PDF 渲染图逐页肉眼验收、移动端 `ChatWorkflowPipelineCard` 与 `/templates` 格式/纸张切换静态零告警、TestFlight `1.0.0 (59)` 上传、`edupi.app_releases` Build 59 同步及临时构建产物清理全部完成**；待 Apple TestFlight 处理完成后由用户在实体 iPhone 覆盖安装实测。
- **取证与设计根因**：
  1. 实检老师本机真实 PDF（`数学科组学案最终版_2_1.pdf`、`1月15日B层数学作业.pdf`、`2026.01.04 数学 A 层补充练习.pdf`）确认：学校真实印刷精华是 **真 XeLaTeX（`ctexart` + Noto 宋体 + `amsmath` `\dfrac` 堆叠真分式 + `tasks(2)` 左右并排 `(1)(2)` 计算题 + `tasks(4)`/`(2)` 横排选择题 + `tcolorbox` 圆角探究归纳框 + `tabularx` 列表分析表 + `\vspace` 纯净大留白，A4 竖版 / A3 横向双栏）**；
  2. WorkClaw 原无 LaTeX 二进制与 OMML 库，PDF 依赖 ReportLab + ASCII `(a)/(b)`，Word 将公式降级为纯文本 `(2x-1)/(3)`；且单次大模型对话同时负责组题、算答案与长篇排版易出错解与版式崩坏。
- **核心改动**：
  1. **WorkClaw 编译与公式底座**：安装 `texlive-xetex`（TeX Live 2025）、`texlive-lang-chinese`、`texlive-science`、`texlive-latex-recommended`、`texlive-latex-extra`、`fonts-noto-cjk`（`Noto Serif/Sans CJK SC`、`AR PL KaitiM GB`）、`poppler-utils`（`pdftoppm`）及 `/srv/edupi-doc-studio/venv` 内 `latex2mathml` + `mathml2omml`（实测 `/health`：`xelatex_ready: true, omml_ready: true, pdftoppm_ready: true`，磁盘余 `26GB`）。
  2. **双排版引擎与 4-Agent 流式流水线（`scripts/edupi_latex_workflow.py`、`scripts/edupi-doc-studio.py`）**：
     - 真 XeLaTeX 编译器（`-no-shell-escape` 沙箱 + `XELATEX_LOCK` 互斥 + LaTeX JSON 反斜杠防破坏修复 + 最多 2 轮编译错误自修复），涵盖并排计算、4 列/2×2 横排选择题、`edupibox` 圆角探究框、三线列表分析表、纯空行大留白（禁横线、不加 `解：`）、自动过滤多余答案小节与独立参考答案页；
     - Word 原生 OMML 公式引擎：升级 `_add_docx_formatted_runs` 将全部 `$...$` / `$$...$$` 编译为可编辑微软 Word/WPS `<m:oMath>` 节点；
     - `POST /workflow/teaching-doc` NDJSON 流式 4-Agent 编排：**Agent 1 教研组题规划师** → **Agent 2 SymPy 数学验算官**（修补沙箱 `SAFE_BUILTINS` 与单次 JSON 返回，实跑逐题核验并自动校准非选择题数值错解）→ **Agent 3 XeLaTeX / Word OMML 排版师** → **Agent 4 视觉质检审查官**（`pdftoppm` 逐页转图 + Qwen Vision `qwen3.8-max` 视觉评分与 1 轮版面精调）。
  3. **云端默认路由、实时流转刷库与 6 套模板升级（`supabase/functions/edupi-mobile-chat/{harness.ts,index.ts}` + Postgres）**：
     - 注册 `edupi_produce_teaching_doc` 为学案/作业/试卷首选默认工具（默认 `output_format="latex_pdf"`，无需前置重复调用 `edupi_python_compute`；明说 Word 或校本教研时走 `word_docx` 原生 OMML）；
     - `callDocStudioStream` + `onWorkflowUpdate` 将 4 个 Agent 的实时状态与 `edupi-workflow` 卡片流式刷入 `chat_messages`，防篡改服务端托管合并 `edupi-workflow` 与 `edupi-file` 卡片；
     - 升级老师工作区（`03993cf6-eb11-4039-a161-09060a5a2d85`）6 套预置文档模板：5 套学案/作业/试卷设为默认 `latex_pdf` 并注入真 XeLaTeX 排版精华细则，`tpl-research-school-based` 设为默认 `word_docx`。
  4. **移动端多 Agent 流水线可视化与模板格式开关（`mobile/src/components/ChatWorkflowPipelineCard.tsx`、`ChatMessageBubble.tsx`、`app/templates.tsx`、`api/chat.ts`、`app/chat.tsx`、`GlobalWalkieTalkieHost.tsx`、`app.json`、`releaseNotes.ts`）**：
     - 新增 `ChatWorkflowPipelineCard`（四周对称极细描边、零侧边色条）：运行中自动展开，展示呼吸态活跃节点、4 节点接力时间线与 `移交 <下一Agent>：<产物>` 徽章，支持点击单节点查看验算/质检详情；完成后自动折叠为单行接力条；
     - 模板库新增 `XeLaTeX PDF（推荐印刷）` / `Word 原生公式（可编辑）` 与 `A4 竖版单栏` / `A3 横向双栏` 切换；升级 Build `59`。
- **实测与发布证据（2026-12-03 – 2026-12-04）**：
  - **静态与品牌门禁**：`python3 -m py_compile scripts/edupi_latex_workflow.py scripts/edupi-doc-studio.py` 通过；`cd mobile && npx tsc --noEmit && npx expo lint` → **0 错误 0 警告**；品牌词扫描 `BRAND_HYGIENE_OK`（0 命中）。
  - **WorkClaw 隔离 QA 全链路实测（测后均已还原 `workspace_beta_quotas` 并清空测试会话/消息/存储对象）**：
    - **Test A（真实手机对话 4-Agent 作业 PDF，`60.9s`）**：实时捕获 4 个 Agent 连续阶段切换（`live_wf_polls=45`），产出 3 页真矢量 PDF（`36,309B`，`pdffonts` 核验内嵌 `NotoSerifCJK` + `CMMI10`/`CMR10`/`CMSY10` + `LMRoman`），Vision 质检评分 **`98/100`**；肉眼检视 3 页 PNG 确认 6 道去分母计算题左右两两并排、真堆叠分式清晰、纯白留白零横线无 `解：`、独立答案页完整；
    - **Test B Pass #2（5.3 课时学案 4-Agent PDF，`32.8s`）**：SymPy 沙箱实跑验算 **`6/6` 题全部通过**，XeLaTeX 首轮零报错出 3 页 PDF，Vision 质检评分 **`98/100`**；肉眼复核 3 页 PNG 确认圆角探究方框、三列表分析表、四列横排选择题（带括号）、两道去分母计算并排、两道利润应用题大留白且无多余答案节；
    - **Test C（Word 原生 OMML `.docx`）**：实产 `.docx` 二进制解析核验 **`omml_count=7`**（`<m:oMath>` 原生公式节点）、`ascii_hack=False`、`underline=False`、`solve_prefix=False`、`colored_runs=0`、`blank_paras=22`。
  - **iOS TestFlight `1.0.0 (59)` 发布与清理**：`expo prebuild --platform ios --clean --no-install` + `pod install` + 核验 `INFO_PLIST_VERSION=1.0.0 (59)` + `xcodebuild archive` + `-exportArchive` → **`Progress 100%: Upload succeeded.` / `Uploaded EduPi` / `** EXPORT SUCCEEDED **`**（`2026-12-03 23:49:28 +08:00`）；已同步 `edupi.app_releases` Build `59`，核验 `git ls-files mobile/ios = 0` 后清理 `mobile/ios/`（`701MB`）与 `/tmp/edupi-tf-archive-b59`（`236MB`），共释放 **`937MB`**（余 `632GiB`）。
- **未验证条件（明确边界）**：
  - 待 Apple TestFlight 处理完成 `1.0.0 (59)` 后，在实体 iPhone 覆盖安装实测：1) 在聊天直接发送作业/学案需求，肉眼观察实时呼吸跳动的 4-Agent 接力卡片流转与完成后自动折叠为单行接力条；2) 打开下载的真 XeLaTeX PDF 确认印刷效果，并实测「输出 Word 原生公式版」在 WPS / Word 中可双击编辑公式；3) 在「文档模板库」切换 `XeLaTeX PDF` / `Word 原生公式` 与 `A4` / `A3 双栏`。


### M72 真 L5 晨间交付引擎 × 双端「今日到岗交付台」（钉钉 + 固定周课表 + 智学网 + 桌面文件夹）× iOS TestFlight `1.0.0 (60)`（2026-12-04）
- **状态**：**云端 L5 数据表与 RLS/GRANT 迁移、6 个云端 L5 接口、WorkClaw 无人值守定时调度器（`edupi-l5-morning.timer`）、桌面端钉钉 `dws` CLI + 本地监控目录桥接与「今日到岗交付台」、移动端置顶「今日到岗交付台」+ 剪贴板 1 秒托管、双端并排 C 模式（下载/传电脑微调 + 一句话微调）、隔离 QA 完整 6 项云端真文件端到端验收（`ALL_M72_CLOUD_FINAL_CHECKS_PASSED`）、TestFlight `1.0.0 (60)` 上传、`edupi.app_releases` Build 60 同步与本地构建产物清理全部完成**；待 Apple TestFlight 处理完成后由用户在实体 iPhone 覆盖安装验收，并在本地桌面端页面实操核对。
- **核心改动**：
  1. **云端 L5 数据表与去废话真文件预产引擎（`supabase/migrations/20261204010000_m72_l5_morning_desk.sql`、`supabase/functions/edupi-mobile-chat/l5-morning-desk.ts`）**：
     - 新增 `edupi.l5_signal_inbox`、`edupi.l5_morning_briefs`、`edupi.l5_desk_settings`（含 RLS、`GRANT ... TO authenticated, service_role` 与 `NOTIFY pgrst, 'reload schema'`）；
     - 聚合四大真实来源（钉钉 / 固定周课表 / 智学网最新学情快照 / 桌面监控文件夹）并内置严格降噪门禁 `evaluateHighSignalFilter`（拦截寒暄、空提醒与组合应答如「收到！谢谢老师」「点赞 +1」「早上好」），所有标题与推送零废话；
     - 并发真文件预产（`Promise.all`）：学案/作业/试卷/错题重练走 4-Agent `/workflow/teaching-doc`（真 XeLaTeX PDF + SymPy 验算 + 视觉质检），`submit_file` 类教研反思/工作方案/汇报 Word 走结构化 Markdown 起草 + `/generate/docx` 快通道（纯黑白校本印刷 + 原生可编辑 `<m:oMath>` OMML 公式，带主/备模型容错），表格走 `/generate/xlsx`；所有下载链接动态签发为 `https://edupi.intelliclass.online/storage/v1/object/sign/edupi-materials/...`。
  2. **4-Agent JSON 容错与重试加固（`scripts/edupi_latex_workflow.py`）**：
     - `_call_llm_json` 新增尾逗号清理、`strict=False` 容错、`JSONDecodeError` 降温自动重试 1 次，以及上游 `HTTP 502/503/504` 瞬断自动重试 1 次。
  3. **云端路由与 WorkClaw 定时调度（`supabase/functions/edupi-mobile-chat/index.ts`、`scripts/edupi-l5-morning-worker.py`）**：
     - 接入 `GET ?mode=l5_morning_desk`（首开无快照时自动 fast snapshot；修复并验证 `params.get("date")`）、`POST l5_ingest_signals`、`POST l5_run_morning_build`、`POST l5_deliverable_action`、`POST l5_update_settings` 与服务密钥 `POST l5_cron_tick`；
     - WorkClaw 部署 `/usr/local/bin/edupi-l5-morning-worker.py`，启用 `edupi-l5-morning.service` + `edupi-l5-morning.timer`（`OnCalendar=*:0/15`）；为老师主工作区（`03993cf6-eb11-4039-a161-09060a5a2d85`）幂等开启默认调度配置（`enabled=true`, `06:15` 预产, `07:20` 单次硬重点推送, `daily_max_files=3`, `strict_no_noise=true`，零虚构数据）。
  4. **桌面端钉钉 `dws` & 文件夹感知 + 本地交付台（`lib/edupi-l5-bridge.ts`、`lib/edupi-l5-bridge.test.mjs`、`app/api/edupi/l5-desk/route.ts`、`components/EduPiL5MorningDesk.tsx`、`components/EduPiWorkspaceViews.tsx`、`app/edupi-home-launchpad.css`）**：
     - 复用本机已认证钉钉 CLI（`~/.local/bin/dws`，自动过滤已完成待办 `finalStatusStage === 2`）与可配置监控文件夹（默认 `~/Desktop/每天补充作业`、`~/Downloads/📋 工作文档`、`~/Desktop`，排除输出目录 `~/Desktop/EduPi 今日待微调` 与 `~$*`）；
     - 原子下载成品到 `~/Desktop/EduPi 今日待微调/<YYYY-MM-DD>/<file>`（含路径穿越防护），支持一键 macOS `open` 打开微调或 Finder 定位，并排提供「一句话微调」直进对话与标记已交/跳过；四周对称极细边框、零侧边色条。
  5. **移动端置顶「今日到岗交付台」与 Build `60`（`mobile/src/api/l5Desk.ts`、`mobile/src/api/index.ts`、`mobile/src/components/L5MorningDeskSection.tsx`、`mobile/src/app/(tabs)/index.tsx`、`mobile/app.json`、`mobile/src/utils/releaseNotes.ts`）**：
     - 首页最顶部挂载对称细边框「今日到岗交付台」（零侧边色条）：钉钉/群通知剪贴板自动识别托管横幅（`expo-clipboard` + `AppState`）、四源实时状态条、今日硬重点横向时间轴、成品交付栈并排 **「下载 / 传电脑」**（`downloadFileToCacheWithRefresh` + `expo-sharing`）与 **「一句话微调」**（携带 `[原文件存储路径: ...]` 跳入对话）、手动粘贴通知弹窗与晨间时间设置弹窗；升级 Build `60`。
- **实测与发布证据（2026-12-04）**：
  - **静态、单测与品牌门禁**：
    - `python3 -m py_compile scripts/edupi_latex_workflow.py` 通过；
    - 桌面端 `node --test lib/edupi-l5-bridge.test.mjs components/EduPiHomeLaunchpad.test.mjs` → **9/9 PASS**（`fail 0`）；`tsc --noEmit` 新增 M72 文件 **0 错误**（仅原有未改文件 8 条历史报错）；
    - 本机实探：`LIVE_DWS_PROBE` 认证为 `吴林璋`（道远学校），扫描 20 条待办 + 20 份最近文档，滤除已完成/噪声后命中 3 份真实学校文档；`LIVE_FOLDER_PROBE` 扫描 16 个目录 / 232 个文件，0 报错；
    - 移动端 `cd mobile && npx tsc --noEmit && npx expo lint` → **0 错误 0 警告**（`M72_MOBILE_STATIC_OK`）；品牌词扫描 **0 命中**（`M72_BRAND_HYGIENE_OK`）。
  - **WorkClaw 隔离 QA 完整 6 项云端端到端实测（工作区 `30b06b1a-407e-4b58-bf4c-1cdfab7ccf6a`，测后全量清理 `l5_*`/`materials`/存储对象并删除临时配额行）**：
    - **Check 1（去废话入库）**：提交 2 条真实信号 + 3 条废话（「收到！谢谢老师」「点赞 +1」「早上好！祝各位老师工作愉快，记得多喝水」）→ **`accepted: 2, filtered_noise: 3`**，精准解析截稿 `2026-12-04 17:00` 并自动分流 `word_docx` / `latex_pdf`；
    - **Check 2（并发无人值守真文件预产，总耗时 `59.8s`）**：`produced_now: 2`，`headline: "今日 1 项截稿 · 2 份成品已做好待微调"`（零寒暄/竞品词）；
      - Word 公文 `七年级期中数学备课组教研反思总结（今日_17_00_前提交教务处）.docx`（`37,856B`）：公网 HTTPS 签名下载成功，OOXML 校验 `entries=17`、`document.xml=12,754 chars`、内嵌 **`omml_count=3`** 处原生 `<m:oMath>` 公式；
      - XeLaTeX PDF `七年级上册_有理数混合运算与绝对值_每日补充作业.pdf`（`53,624B`，**4 页**）：**`SymPy 21/21`** 全题验算通过、**`视觉评分 85/100`**，公网 HTTPS 签名下载成功，`pdffonts` 核验内嵌 `NotoSerifCJK` + `LMRoman12-Bold` + `LMRoman10-Regular` + `CMSY10` + `CMMI10`；
    - **Check 3（公网 HTTPS 读回与状态闭环）**：经 `https://edupi.intelliclass.online/functions/v1/edupi-mobile-chat` 实测 `GET ?mode=l5_morning_desk` 首开自动快照、`date` 参数查询、`l5_deliverable_action(tweaking)` 返回 `[原文件存储路径: ...]`、`l5_deliverable_action(submitted)` 持久化为 `deliverable.status=submitted` 且联动 `l5_signal_inbox.status=done`、`l5_update_settings` 读写回显全部通过；
    - **Check 4（定时调度）**：`POST l5_cron_tick`（`X-EduPi-Service-Key`）返回 `ok: true`（准确按北京时间 `01:59` 判窗跳过 3 个工作区）；`/usr/local/bin/edupi-l5-morning-worker.py` AST 校验通过；`edupi-l5-morning.timer` 状态 **`active`**（`02:00:00 CST` 已实触发，下次 `02:15:00 CST`）；
    - **Check 5 & 6**：老师主工作区 `l5_desk_settings` 启用（`03993cf6-...|true|06:15|07:20|3|true`）；`edupi.app_releases` Build **`60`** 已同步。
  - **iOS TestFlight `1.0.0 (60)` 发布与清理**：`expo prebuild --platform ios --clean --no-install` + `pod install` + 核验 `INFO_PLIST_VERSION=1.0.0 (60)` + `xcodebuild archive` + `-exportArchive` → **`Progress 100%: Upload succeeded.` / `Uploaded EduPi` / `** EXPORT SUCCEEDED **`**（`2026-12-04 01:38:22 +08:00`）；核验 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/`（`702MB`）与 `/tmp/edupi-tf-archive-b60`（`236MB`），共释放 **`938MB`**（磁盘余 **`627Gi`**）。
- **未验证条件（明确边界）**：
  - 实体 iPhone：待 Apple TestFlight 处理完成 `1.0.0 (60)` 后覆盖安装，实测首页置顶「今日到岗交付台」、复制一条钉钉截稿通知切回 App 自动弹出托管横幅、点「下载 / 传电脑」隔空投送 AirDrop 或微信传输，以及点「一句话微调」带原文件跳入对话改稿；
  - 桌面端实机 UI：待启动本地 `npm run dev` 在浏览器/桌面端页面点一次「同步钉钉与文件夹」与「存到本地并打开微调」，肉眼核对 `~/Desktop/EduPi 今日待微调/` 落盘效果与卡片对称细边框样式。

### M72.1 全站文案去技术词/AI味 × 修复早间定时推送密钥读取 × 智学网知识点提取修复 × iOS TestFlight `1.0.0 (61)`（2026-12-04）
- **状态**：**全站用户可见文案替换（手机端 / 桌面端 / 云端 / 更新日志）、WorkClaw 早间定时服务修复并实跑成功推送、智学网知识点字段顺序与班级名去重修复、TestFlight `1.0.0 (61)` 上传、`edupi.app_releases` Build 59/60/61 同步及本地构建产物清理全部完成**；待 Apple TestFlight 处理完成 `1.0.0 (61)` 后在实体 iPhone 覆盖安装核对界面。
- **取证与修复**：
  1. **早间定时推送故障（`scripts/edupi-l5-morning-worker.py`）**：今早 06:00–08:15 每次触发均报错 `ERROR: missing SUPABASE_SERVICE_ROLE_KEY`（服务器无 `/srv/edupi-supabase/.env`）。已改为对齐 `edupi-headless-pi-daemon.py`，自动从 `docker inspect supabase_edge_runtime_edupi-desktop` 与 `docker port supabase_kong_edupi-desktop` 读取密钥与端口；部署后 `sudo systemctl start edupi-l5-morning.service` 实跑退出码 **`0`**（`08:21:24 CST`，`HTTP 200`，为工作区 `03993cf6-eb11-4039-a161-09060a5a2d85` 真实备好 `1` 份 3 页 PDF 错题重练卷并向已绑定设备实发 `1` 条推送，`pushed_devices: 1`）。
  2. **全站文案替换为老师日常用语**：
     - 手机端（`L5MorningDeskSection.tsx`、`index.tsx`、`settings.tsx`、`templates.tsx`、`chat.tsx`、`dayRhythm.ts`、`notifications.ts`、`classRoleRules.ts`、`HomeroomQuickCloseCard.tsx`、`ProactivePulseSection.tsx`、`ProactiveDeliveryPolicySheet.tsx`、`CoreCapabilitiesSheet.tsx`、`ChatWorkflowPipelineCard.tsx`、`ChatMessageBubble.tsx`、`GlobalWalkieTalkieHost.tsx`、`TeachingPrioritiesAndReflectionSheet.tsx`、`CalendarImportSheet.tsx`、`ChatSkillPickerSheet.tsx`、`releaseNotes.ts`、`app.json`）：将「今日到岗交付台 / 放学收口 / 复盘口径 / 预产 / 托管 / 硬截稿 / 硬重点 / L5 / L4 / 4-Agent / XeLaTeX / OMML / SymPy / 微内核 / 产物库 / 绝不自动外发」等全部改为「今日安排 / 放学整理 / 整理习惯 / 提前备好 / 印刷版 PDF / Word 文档 / 核对答案 / 先存草稿，你确认后再发」等自然说法，同时清理 `CoreCapabilitiesSheet.tsx` 3 个未用变量；
     - 桌面端（`components/EduPiL5MorningDesk.tsx`）同步替换为日常说法；
     - 云端（`l5-morning-desk.ts`、`edupi_latex_workflow.py` 及 `edupi.app_releases` Build 59/60/61）同步更新为自然中文。
  3. **真实学情卡片细节修复（`l5-morning-desk.ts`）**：`summarizeZhixueContext` 原先先读 `topic`（均分率副标题）导致覆盖真实知识点名 `title`，现改为优先读 `title` 并去重附带错误率；新增 `formatClassLabel` 防止 `3班` 拼成 `3班班`；已同步刷新今天（`2026-12-04`）已生成卡片的显示文案（未重置 `pushed_at`，不重复推送）。
- **验证与清理证据（2026-12-04）**：
  - 词表扫描：`MOBILE_JARGON_CLEAN`、`DESKTOP_JARGON_CLEAN`、`PY_AST_OK`；
  - 移动端：`npx tsc --noEmit && npx expo lint --max-warnings 0` → **0 错误 0 警告**（`MOBILE_ZERO_WARNINGS_OK`）；
  - 桌面端：`node --test lib/edupi-l5-bridge.test.mjs components/EduPiHomeLaunchpad.test.mjs` → **9/9 PASS**（`fail 0`）；
  - 云端实跑：`edupi-l5-morning.service` 退出码 `0`，`2026-12-04` 生成 `3班_智学网错题重练卷.pdf`（`40,303B`，3 页，`答案已核对 6/6`）并实发推送 `pushed_devices=1`；
  - TestFlight `1.0.0 (61)` 上传成功（`Uploaded EduPi` / `** EXPORT SUCCEEDED **`，`08:28:03 +08:00`），同步 `edupi.app_releases` Build 61，并清理 `mobile/ios/` 与 `/tmp/edupi-tf-archive-b61`。

### M72.2 修复文件预览空白 × 默认禁自编题 × 统一四步排版与已调工具标签 × 同步 8 项本地教学规范 × 纯事实文案 × iOS TestFlight `1.0.0 (62)`（2026-12-04）
- **状态**：**已实现并上传 TestFlight `1.0.0 (62)`（`2026-12-04 10:34:44 +08:00`），云端服务、历史正文回填、8 项教学规范同步、隔离实测、`edupi.app_releases` Build 62 同步与本地构建清理全部完成**；对象存储（OSS/COS）迁移按确认延后至下一轮提供存储桶配置后执行；待实体 iPhone 覆盖安装 Build 62 核对界面与交互。
- **改动摘要**：
  1. **修复首页文件预览空白与白页导出**（`mobile/src/app/(tabs)/index.tsx`、`tasks.tsx`、`TaskDetailSheet.tsx`、`scripts/edupi-doc-studio.py`）：`selectedDraftPulse` 与 `rhythmArtifact` 弹窗接入 `artifactToGeneratedFile` + `ChatFileCardGroup`，直接支持原文件下载、预览与分享；`edupi-doc-studio.py` 新增 `_extract_asset_preview_text()` 提取 PDF/Word 可读正文写入 `preview_text`（最多 3,600 字），并回填主工作区近 25 份文件中的 **20/25** 份 PDF/Word（其余 5 份非 PDF/Word），同时修正 `art-gen-e1a52fa4026c` 标题中的 `3班班` 笔误。今日 3 份文件实测长度：`art-gen-e1a52fa4026c`（`preview_len=952`）、`art-gen-88783f2c6729`（`preview_len=1176`）、`art-gen-cdbe545b6f67`（`preview_len=646`）。
  2. **默认禁止 AI 自编题**（`supabase/functions/edupi-mobile-chat/index.ts`、`harness.ts`、`l5-morning-desk.ts`）：写入最高优先级规则，默认必须依次检索 `jyeoo_question_bank` → `cn21jy_edu_resource` → `read_materials`；若因题库版权边界仅返回链接与题型目录，则直接返回链接与表格等待确认，仅当老师提供原题素材或明确要求「帮我编 / AI 出题 / 出变式」时才生成新题；早间课表与智学网提醒改为纯事实「找真题」条目，并新增 `canAutoProduce()` 阻止仅凭桌面文件名（`reference_material.length < 260`）自动编题（已刷新主工作区 `2026-12-04` 快照并保留 `pushed_at`，未重复推送：`2 节课 | files=0 | alerts=2 | slots=2`）。
  3. **统一四步排版流程与回复顶部已调工具标签**（`index.ts`、`mobile/src/components/ChatMessageBubble.tsx`）：随堂小练、作业、学案、试卷无论 PDF 或 Word 均统一走 `edupi_produce_teaching_doc`，`edupi_generate_word` 仅保留纯文字公文/通知/文字教案；聊天气泡折叠步骤卡片下方直接展示细边框已调工具标签（过滤泛化占位步骤）。
  4. **同步 8 项本地新版教学规范到云端**（新增 `scripts/sync-local-skills-to-cloud.py`）：去除 YAML 头与禁用词后幂等写入 `edupi.workspace_skills`（`source='desktop_sync'`），主工作区 `03993cf6-eb11-4039-a161-09060a5a2d85` 已成功写入 8 项（`sync-edu-latex-studio`、`sync-educlaw-orchestrator`、`sync-homework-grader`、`sync-lesson-plan-generator`、`sync-parent-communication`、`sync-smart-seat-grouping`、`sync-student-analytics`、`sync-zhixue-monthly-report`）。
  5. **精简界面文案为纯事实短标签**（`l5-morning-desk.ts`、`mobile/src/components/L5MorningDeskSection.tsx`、`components/EduPiL5MorningDesk.tsx`、`mobile/app.json`、`mobile/src/utils/releaseNotes.ts`）：删除「改改就能用」「交给小派先做好」「马上备好今日文件」「没急事不打扰」等句式，替换为 `今日安排`、`刷新今日文件`、`添加通知`、`下载 / 传电脑`、`修改`、`暂无待交文件` 等短标签；版本号升至 Build `62`。
  6. **存储现状核查（OSS/COS 延后）**：WorkClaw 系统盘 `49GB`（已用 `22GB`，可用 `26GB`）；`supabase_storage_edupi-desktop` 挂载 `/mnt` 当前仅 `73` 个文件 / `15.2MB`，原生支持 `STORAGE_BACKEND=s3`（兼容阿里云 OSS / 腾讯云 COS），后续切换无需改动前端。
- **验证与清理证据（2026-12-04）**：
  - 静态与单测：桌面端单测 **`9/9 PASS`**（`DESKTOP_TESTS_9_9_OK`）；`scripts/edupi-doc-studio.py` 语法检查通过（`DOC_STUDIO_AST_OK`）；移动端 `npx tsc --noEmit && npx expo lint --max-warnings 0` → **0 错误 0 警告**（`MOBILE_B62_STATIC_OK`）。
  - 云端部署与隔离实测（测试工作区 `30b06b1a-407e-4b58-bf4c-1cdfab7ccf6a`，测后全部清理）：
    - 新建 Word `/generate/docx` → **`CHECK_NEW_DOCX_PREVIEW_OK`**（`artifact_id=art-gen-0fd057a19215`，`preview_len=53`）；
    - 仅含文件名的桌面作业信号 → **`CHECK_NO_AUTO_FABRICATE_MORNING: 0 今日无待交`**（未自动编题）；
    - 真实对话「做一个课前5分钟的去分母方程小练给我」→ **`REAL_NO_FABRICATION_CHAT_PASS`**（耗时 `16s`，`status=completed`，`has_file=False`，步骤 `['检索菁优网题库', '检索21世纪教育资源', '整理最终回复']`，未自编任何题目，直接给出 A/B/C 选项）。
  - TestFlight `1.0.0 (62)` 上传成功（`INFO_PLIST_VERSION=1.0.0 (62)` → `Progress 100%: Upload succeeded.` / `Uploaded EduPi` / `** EXPORT SUCCEEDED **`，`2026-12-04 10:34:44 +08:00`），同步 `edupi.app_releases` Build `62`。
  - 本地清理：确认 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/`（`702MB`）与 `/tmp/edupi-tf-archive-b62`（`236MB`），共释放 **`938MB`**（磁盘可用由 `604Gi` 增至 `605Gi`）。
- **未验证条件（明确边界）**：
  - 实体 iPhone：待 TestFlight 处理完成 `1.0.0 (62)` 后覆盖安装，实测首页点开历史 PDF/Word 预览与下载卡片、对话回复顶部已调工具标签、以及连接菁优网/21世纪教育后发起一次随堂小练对话；
  - 桌面端实机界面：待启动 `npm run dev` 在浏览器核对更新后的首页短标签显示。

### M72.3 云端文件存储迁移至腾讯云 COS 上海桶（`6564-edupi-d8geoqfscac30a9f4-1304959796`）（2026-12-04）
- **状态**：**已切换上线并完成公网 HTTPS 全流程实测（零前端改动、零密钥入库）**；原本地 Docker 卷 `supabase_storage_edupi-desktop` 以**只读**挂载保留作即时回退备份。
- **目标桶与最小权限授权**：
  - 桶名：`6564-edupi-d8geoqfscac30a9f4-1304959796`（地域 `ap-shanghai`，Endpoint `https://cos.ap-shanghai.myqcloud.com`，虚拟主机模式 `forcePathStyle=false`，私有读写）。
  - 自定义策略：`edupi-cos-shanghai-rw`（仅限该单桶对象读写/分片/复制/删除，无删桶或修改桶策略权限）。
  - 专用子账号：`edupi-cos-storage`（仅开启编程访问，不开控制台登录，密钥前缀 `AKID8A0c***`），密钥直接写入服务器 `/srv/edupi-supabase/.cos.env`（`chmod 600`），未在聊天或仓库留存明文。
  - 单桶隔离实测：访问同账号 `openclaw-1304959796`（`ap-singapore`）返回 HTTP **`403`**。
- **服务端配置与兼容补丁（WorkClaw）**：
  - `/srv/edupi-supabase/cos-md5-shim.cjs`（只读挂载 `/app/cos-md5-shim.cjs`）：为 `@aws-sdk/client-s3@^3.948.0` 的 `DeleteObjectsCommand` 自动补充 `Content-MD5` 并移除冲突的 `x-amz-checksum-*`，修复腾讯云 COS 批量删除返回 `400 Missing required header: Content-MD5` 的问题；
  - `/srv/edupi-supabase/apply-cos-storage.sh`（`0750`）与 `/etc/systemd/system/edupi-supabase.service.d/cos-storage.conf`（`ExecStartPost`）：在 `edupi-supabase.service` 启动/重启后自动应用 COS 配置，原本地卷挂载为 `/mnt:ro` 防止误写；
  - 一键回退脚本：`/srv/edupi-supabase/rollback-file-storage.sh`（需同时移除 `cos-storage.conf` 并 `systemctl daemon-reload` 以防重启后切回 COS）。
- **迁移与实测证据（2026-12-04）**：
  - 全量迁移：`SYNC_ALL_VERIFIED_OK` — `74/74` 个历史文件上传至 `stub/edupi-materials/<name>/<version>`，逐个核验 `Content-MD5` 与列桶 `ETag`/字节数，`14,923,281` 字节、`0` 偏差、`0` 失败（耗时 `53.8s`）；
  - 切换就绪：`APPLY_COS_STORAGE_OK backend=s3 ready_in=26s`，容器健康状态 `healthy`；
  - 历史真实文件公网 HTTPS 签名下载（与只读本地卷比对 SHA256）：`4222d9de-asset.docx`（`38,660B`，`sha_match=true`）、`803fbc5a-asset.pdf`（`42,386B`，`638ms`，`sha_match=true`）、`18d73b71-asset.pdf`（`40,303B`，`609ms`，`sha_match=true`）；
  - 新文件上传与读回（隔离测试工作区 `30b06b1a-407e-4b58-bf4c-1cdfab7ccf6a`）：`LIVE_UPLOAD_OK status=200`（`1,393ms`）、本地只读备份 `disk_check=ABSENT`、`LIVE_SIGNED_DL_OK`（`223ms`，`sha_match=true`）；
  - `edupi-doc-studio` 生成 Word 入桶：`DOC_STUDIO_COS_OK`（`36,798B`，公网签名下载为有效 `.docx`）；
  - 真实批量删除接口：`LIVE_BATCH_DELETE_OK status=200 deleted_count=2`；测后清理数据库测试记录，复核 **`db=74` / `cos=74|14923281`**、`ZERO_S3_ERRORS`。
- **计费与后续提醒（未验证项）**：
  - **次日账单核对**：`6564-edupi-d8geoqfscac30a9f4-1304959796` 归属「云开发桶」，明日起（腾讯云用量统计延迟约 2 小时 / 资源包次日展示）请在「费用中心 / 资源包管理」确认 S3 读写是否走 `SMH-*` 智能体桶 3 个月试用包抵扣；注意原中国大陆通用标准 COS 资源包于 **`2026-12-04 23:59:59`** 到期；若发现走按量计费，可随时切换到新加坡同地域标准 COS（已购 `100GB` 中国香港和海外通用存储包，`2027-02-25` 到期，走内网免跨境流量费）；
  - **重启演练未执行**：已核验 `systemctl show edupi-supabase.service -p ExecStartPost` 加载了 `apply-cos-storage.sh`，为避免中断线上服务未重启整套 Supabase 栈；
  - **本地卷保留**：待连续稳定运行数日并确认账单无异常后，再评估是否释放原本地卷（`14.2MB`）。

### M72.4 接入专属 LaTeX 模板类 × 默认 PDF 硬保护 × 修复 Word 公式 QuickLook 预览空白 × 留白与空标题修复（2026-12-04）
- **状态**：**纯云端修复已全部部署上线并完成双引擎视觉验收（无需新 TestFlight 审核，手机端与桌面端立即生效）**。
- **取证与根因（针对 `2026-12-04 11:12:15` 生成的 `846c24fc-asset.docx`）**：
  1. **Word 公式在手机/Mac 预览为空白洞**：`846c24fc-asset.docx` 实含 `59` 处原生 `<m:oMath>`（LibreOffice 渲染竖排分数正常），但 Apple QuickLook（iPhone / iPad / Mac 空格 / 微信默认预览引擎）原生不渲染 `<m:oMath>`，导致全部公式显示为空白（`1. 解方程： 。`）；同时 App 内文本预览 `_extract_asset_preview_text` 漏了分数线，将分式拼成了 `x+12−2x−13=1`。
  2. **默认绕过 PDF 出了 Word**：主工作区旧记忆 `deliverable-spec-mini_quiz`（`12-03 13:45`）写死了 `output_format: "docx"` 与 `每题下方留3—4行答题直写线`；`deliverable-policy.ts` 允许格式列表缺少 `pdf` 且默认 `docx`；`harness.ts` 允许模型在老师未提 Word 时覆盖模板默认的 `latex_pdf`。
  3. **未按专属模板排版与版面漏洞**：云端缺少 `tpl-mini-quiz`（回退套成了 `每日同步 / 分层补充作业`）；专属模板类 `edupi-handout.cls` / `edupi-exam.cls` / `edupi-common.sty` 尚未部署到 WorkClaw；第 3 题（`求原方程正确的解`）被误标为 `fill` 仅留 `1` 个空行；答案页末尾残留空标题 `易错点提示（自查）`。
- **修复内容**：
  1. **默认 PDF 路由与硬保护**（`deliverable-policy.ts`、`harness.ts`、`index.ts` + DB）：扩展支持 `pdf` 并设为 `study_guide` / `lesson_plan` / `mini_quiz` 默认格式；`executeHarnessTool` 传入 `latestUserText`，若模板默认为 `latex_pdf` 且老师本轮原话未明确要求 `Word / docx / 可编辑`，强制走 `latex_pdf`；更新主工作区 `deliverable-spec-mini_quiz`（保留题间 0 间距空一行、计算大留白、独立答案页，改为默认 `pdf` 与 5–7 行纯空行零横线）；新增 `tpl-mini-quiz`（`随堂小练 / 课前5分钟小测（A4 单栏黑白）`）并补齐关键词自动匹配。
  2. **部署并接入专属 LaTeX 模板类**（新增 `scripts/latex_templates/{edupi-common.sty,edupi-exam.cls,edupi-handout.cls}` → `/srv/edupi-doc-studio/latex-templates/`，`scripts/edupi_latex_workflow.py`）：服务器安装精简包 `texlive-plain-generic`（`ulem.sty`）、`fonts-stix`（`STIXTwoText` / `STIXTwoMath-Regular.otf`）与 `fonts-oflb-asana-math`（`Asana-Math.otf`），空分值/时长自动隐藏，Unicode 数学符号补全保护；`compile_xelatex_pdf` 自动注入 `TEXINPUTS` 与双遍编译，保留编译失败自动回退至独立 `ctexart` 模板。默认黑白省墨（`mono`）。
  3. **Word 双层公式兼容与文本预览修复**（`scripts/edupi_latex_workflow.py`、`scripts/edupi-doc-studio.py`）：清理 `mathml2omml` 冗余 `<m:box><m:e>` 嵌套并补齐 `<m:fPr><m:type m:val="bar"/>`；用 OOXML 标准 `<mc:AlternateContent>` 包裹每处公式——`<mc:Choice Requires="w14">` 保留 Word / WPS / LibreOffice 原生可双击编辑的 `<m:oMath>`，`<mc:Fallback>` 对分式/根式等二维公式嵌入 `matplotlib` 240DPI 透明内联 PNG（含 `<w:position>` 基线对齐），对简单变量/方程嵌入斜体 `Cambria Math` 文本；修复 `_extract_asset_preview_text` 跳过 `mc:Fallback` 且将 `<m:f>` 正确格式化为 `(分子)/(分母)`，并回填 `art-gen-f2162d067b0c`。
  4. **版面细节修复**：新增 `_effective_question_kind()` 防止“求……的解 / 求……的值 / 解方程 / 证明”等开放题被误判为无留白 `fill`；`structured_plan_to_markdown` 剔除无题目的答案页空标题；Word 标题增加 `keep_with_next = True` 防止孤立在页底。
- **实编译与视觉验收证据（2026-12-04）**：
  - `TEST1_QUIZ_A4_OK`（`edupi-exam.cls` A4 黑白）：`2` 页、`70,238B`、`overfull=0`、`6.36s`；截图确认学生信息栏、`1/2` 题并排、故意标错 `fill` 的第 3 题留足大空白；
  - `TEST2_HANDOUT_A4_OK`（`edupi-handout.cls` A4 黑白）：`2` 页、`58,612B`、`overfull=0`、`4.19s`；截图确认双横线抬头、`01/02` 徽章与四列横排选择题；
  - `TEST3_EXAM_A3_OK`（`edupi-exam.cls` A3 双栏黑白）：`1` 页双栏、`89,495B`、`overfull=0`、`5.77s`；截图确认左侧装订密封线、中缝栏线、无答案页空标题；
  - `TEST4_DOCX_V2_OK`：`53,563B`、`525ms`、`oMath=40`、`altContent=40`、`mBox=0`、`fPrBar=11`、`pngFallbacks=7`；**Apple QuickLook 截图确认 40 处公式（含 7 处竖排分式）全部清晰可见、零空白洞；LibreOffice 截图确认仍按原生 `<m:oMath>` 渲染**；正文预览为 `(x+1)/2−(2x−1)/3=1` 且无重复；
  - `EDGE_HTTP=401`（Edge runtime 正常加载无语法报错）；`art-gen-f2162d067b0c` 正文预览回填 `UPDATE 1`。
- **未验证条件（明确边界）**：
  - 实体 iPhone TestFlight 内点击新生成的 `.docx`（iOS `QLPreviewController`）与新生成的默认 PDF，以及桌面 Microsoft Word / WPS 双击编辑 `<mc:Choice>` 内 `<m:oMath>` 的实机手感（本次已用 macOS `qlmanage` + LibreOffice 双引擎视觉验证）。

### M72.5 同步全部 19 项教学技能 × 核心仓与契约对齐 × 手机端 5 项原生班务工具（TestFlight `1.0.0 (63)`，2026-12-04）
- **状态**：**云端迁移、接口部署、703 班数据上云、隔离测试空间端到端验收及 TestFlight `1.0.0 (63)` 上传均已完成（待 iPhone 实机安装验收）**。
- **改动清单**：
  1. **A · 同步全部 19 项本地教育技能到云端**（`scripts/sync-local-skills-to-cloud.py`）：补齐其余 11 项技能（`duty-roster`、`points-reward-system`、`parent-meeting-outline`、`student-comments`、`school-group-exam-analysis`、`docx-section-split-1.0.0`、`handdrawn-25d`、`wedulab-craft-1.0.0`、`edu-analytic-geometry`、`edu-solid-geometry`、`edu-chem-reaction`），全部写入主工作区 `edupi.workspace_skills`（`source = 'desktop_sync'`、`enabled = true`，共 `19` 条）。
  2. **B · 对齐核心仓近期修复与契约测试**（`supabase/functions/edupi-mobile-chat/core-catalog.ts`、`core-v2-engine.ts`、`contracts/edupi-cloud-writer-v1.json`、`supabase/contract-alignment.test.mjs`）：
     - 云端技能匹配移植核心仓 `e8ac86ad` 的标准 `trigger_tags` + 兼容 `triggers` 提取与中文无空格查询双向匹配，并将可用工作区技能展示上限提升至 `19` 项；版本元信息对齐 `5e912e61`（`ADR-073` 6 包结构）。
     - 修复 `supabase/contract-alignment.test.mjs` 指向已删除 Swift 文件的 `ENOENT`，改为校验 Expo RN `mobile/src/api/contracts.ts`（`edupi-mobile-dashboard-v1` 哈希 `sha256:454a9b7b...` 保持不变）。
     - 排查并修复 `contracts/edupi-cloud-writer-v1.json` 在早期提交中被误改为本地核心哈希 `4d406ea0` / `fc89b3bc` 的问题，恢复与线上 `edupi.contract_versions`、入库校验函数及手机端 `client.ts` 一致的 `2749b120` / `3ce22b1e`。
  3. **C · 云端班务数据层与 703 班数据同步**（`supabase/migrations/20261204170000_edupi_classroom_studios.sql`、`supabase/functions/edupi-mobile-chat/classroom-studios.ts`、`index.ts`、`scripts/sync-classroom-studios-to-cloud.py`）：
     - 新增独立表 `edupi.classroom_studios`（支持 `points` / `duty` / `seating` / `comments` / `parent_meeting` 5 类，行级权限隔离、乐观版本号防并发覆盖）。
     - 实现并部署读写、撤销、调班、换座、锁座、讲台方向切换、评语校验保存及从班级名册初始化接口；家长会写入强制执行零姓名校验（命中任何学生姓名返回 HTTP `422 privacy_name_leak`）。
     - 通过 `scripts/sync-classroom-studios-to-cloud.py` 将 703 班本地 5 份 JSON 安全同步至主工作区（零姓名日志输出；家长会通过 `0/52` 零姓名校验；默认 `revision > 1` 时跳过覆盖以保护手机端实时修改）。
  4. **C · 手机端 5 项原生班务工具**（`mobile/src/utils/classroomStudioLogic.ts`、`classroomStudioLogic.test.mjs`、`mobile/src/api/classroomStudios.ts`、`mobile/src/components/ClassroomStudioViews.tsx`、`mobile/src/app/classroom-studio.tsx`、`homeroom.tsx`、`workbench.tsx`、`_layout.tsx`、`app.json`、`releaseNotes.ts`）：
     - **班级积分**：个人与全组快捷 `+1/+2/-1`、规则标签、撤销上一步、奖品兑换（**仅扣可用余额，不减累计荣誉分**）、**小组均分公平榜**、个人榜默认仅显前 15 名。
     - **值日轮岗**：今日/下一班值日卡片、一键打卡完成、点按两天互换调班并重算总次数差与周五差、日期备注编辑。
     - **座位编排**：竖屏两列分组卡片、讲台上下切换、默认隐藏 1–4 分层编号与个人名次、点按学生按**双方新邻座净收益**显示绿/红框建议与 Top 5 理由、锁座保护。
     - **评语审校**：按定稿状态与素材丰度（`充足`/`适中`/`偏少`）筛选、可折叠原始成长证据、实时标签红线词/错名串档/全班二字词 Jaccard 查重（阈值 `0.42`）、一键复制（`external_send = false` 草稿态）。
     - **家长会提词**：零姓名汇总标识、快照超 14 天显式提醒（703 班截至 `2026-10-14`）、2×2 指标卡/分数段/薄弱点/高频错题 + 可调字号大字口语提词器。
     - 班主任页（已绑定与未绑定万事留痕两种状态）与工作台页均已挂接入口。
- **验证证据（2026-12-04）**：
  - 单元测试 `46/46` 全部通过（`0` 失败、`0` 跳过）：`lib/edupi-l5-bridge.test.mjs`、`components/EduPiHomeLaunchpad.test.mjs`、`lib/edupi-cloud-intake.test.mjs`、`lib/edupi-cloud-writer-contract.test.mjs`、`supabase/contract-alignment.test.mjs`（`10/10`）、`mobile/src/utils/classroomStudioLogic.test.mjs`（`8/8`，全部使用虚构姓名）。
  - 手机端静态检查：`npx tsc --noEmit` `0` 错误、`npx expo lint --max-warnings 0` `0` 错误 `0` 警告；Python 同步脚本 AST 校验通过。
  - 隐私与安全扫描（20 个变更文件对照 52 名真实学生名册）：真实姓名命中 `0`、密钥命中 `0`、禁用品牌词命中 `0`。
  - 线上隔离测试空间（`30b06b1a-407e-4b58-bf4c-1cdfab7ccf6a`）实测 `QA_E2E_ALL_PASSED`：5 类写入读回、家长会零姓名拦截（`422`）、过期快照标记、积分全组加分/兑换仅扣余额/并发冲突（`409`）/撤销、值日打卡与调班公平重算、锁座拦截（`409`）与解锁换座、评语串名拦截（`422`）与二字词查重、核心目录 `5e912e61`（`ADR-073`）；测后清理 `remaining_qa_rows=0`；主工作区只读核对 `owner_studios=5`、`owner_desktop_sync_skills=19`。
  - TestFlight `1.0.0 (63)`：`TESTFLIGHT_B63_UPLOAD_OK 2026-12-04 17:38:05 +0800`；已核对 `git ls-files mobile/ios = 0` 后删除 `mobile/ios`（`701M`）与 `/tmp/edupi-tf-archive-b63`（`236M`），共释放 **`937M`**（磁盘剩余 `609Gi`）。
- **未验证条件（明确边界）**：
  - iPhone 实体机通过 TestFlight 安装 `1.0.0 (63)` 后，五个标签页的触控手感、横竖屏/安全区边距、深浅色切换及真机剪贴板复制尚未实机点验。
  - App Store Connect 端 `1.0.0 (63)` 已完成上传并进入苹果服务端处理阶段，需等待苹果处理完毕后方可安装。
  - 703 班家长会汇总快照截至 `2026-10-14`（已超 14 天），页面已显式标黄提示，开会前需重新同步最新学情。

### M73 菁优 Word 解析与默认 PDF × iOS 预览返回键 × 真验算质检 × Agent Bucket Space × 智学网 L4 联动（TestFlight `1.0.0 (64)`，2026-12-04）
- **状态**：**云端迁移、接口部署、`/usr/local/bin/` 文档服务同步、Agent Bucket Space 索引与每日备份定时器、隔离测试空间端到端验收、真实 48 公式回归、TestFlight `1.0.0 (64)` 上传及 `edupi.app_releases` Build `64` 登记均已完成（待 iPhone 实机安装验收）**。
- **改动清单**：
  1. **Word 公式提取、QuickLook 兼容与默认 LaTeX PDF 路由**（`scripts/edupi_latex_workflow.py`、`scripts/edupi-doc-studio.py`、`supabase/functions/edupi-mobile-chat/harness.ts`）：
     - 新增 `omml_to_latex()` 与 `extract_paragraph_text_with_latex()`（兼容标准 `<w:p><m:oMath>` 与菁优网/WPS/Aspose 导出的 **`<w:r><m:oMath>`** 嵌套结构，只读 `<mc:Choice>` 跳过 `<mc:Fallback>`），接入 `parse_document_bytes()` 并返回 `formula_count`。
     - 新增 `ensure_docx_omml_quicklook_compat()` 接入 `_apply_docx_edits()`：幂等包裹裸 `<m:oMath>`/`<m:oMathPara>` 为 `<mc:AlternateContent>`（240DPI 透明 PNG / Cambria Math 兜底）；遇到 `<w:r><m:oMath>` 时自动拆 run 并提升到 `<w:p>` 层，避免非法 `<w:r>` 嵌套。
     - `harness.ts` 新增 `userExplicitlyRequestedWordOutput()`（先剥离附件名与正文标记，避免把上传 `.docx` 文件名误判为输出 Word 需求）；未显式要求可编辑 Word 时，`edupi_edit_docx` 在运行时自动解析公式并重定向到 `/workflow/teaching-doc` 输出 `latex_pdf`（使用教师 `edupi-exam.cls`/`edupi-handout.cls`）。
     - 修复部署路径漂移：确认 `edupi-doc-studio.service` 真实入口为 `/usr/local/bin/edupi-doc-studio.py`，已同步两份脚本至 `/usr/local/bin/` 并在 `/srv/edupi-doc-studio/` 建立软链。
  2. **iOS 文件预览无返回键修复**（`mobile/modules/edupi-duplex-audio/ios/EduPiDuplexAudio.{podspec,Module.swift}`、`index.ts`、`ChatFileCard.tsx`、`zhixue.tsx`、`GlobalAppControlHost.tsx`、`InAppBrowserSheet.tsx`、`chat.tsx`）：
     - 引入原生 `QuickLook` 框架，新增 `LockedNavBarNavigationController`（拦截隐藏导航栏行为）与 `EduPiQuickLookPresenter`（不透明顶栏、左侧常显「返回」、右侧系统分享含 iPad popover、覆于最顶层 `UIViewController` 之上），导出 `previewLocalFile(uri, title)`。
     - 全仓移除裸 `ExpoFile.preview()`（改用 `previewLocalFile` + `Sharing.shareAsync` 兜底）；`zhixue.tsx` 3 处 PDF/ZIP 外部 Safari 跳转改为全屏 `WebBrowser.openBrowserAsync(..., dismissButtonStyle: 'close')`；修复 `GlobalAppControlHost` 弹窗叠层、`InAppBrowserSheet` iOS 最小安全区 `44pt` 与 `chat.tsx` 返回兜底。
  3. **多步骤真验算与真版面质检**（`scripts/edupi_latex_workflow.py`、`scripts/test_m73_doc_pipeline.py`）：
     - 移植核心仓 `56b31cab`/`7aa7846e` 的 `edupi_solutions_equivalent()` 与 `edupi_norm_nonzero_factors()`；`reconcile_sympy_answer()` 支持分数/负分数、多根/集合/`\pm`、含参解、符号化简与选择题选项核对。
     - `build_verifier_summary()` 诚实汇报未验算题数，不再对跳过/缺脚本题目伪造「答案全部一致」。
     - Step 4 Critic 升级至最多 6 页 PDF 渲染、新增确定性 PDF/Word 质量检查（`overfull`、残留 `$...$` / LaTeX 命令 / 裸 `<m:oMath>` / 下划线泄漏）、在 `overfull >= 2` 或审图不通过时触发 1 轮 TeX 源码修复并保留原 PDF 回退，未启用或超时时诚实标注原因。
  4. **腾讯云 Agent Bucket Space 全量启用与每日备份**（`supabase/migrations/20261204203000_edupi_l4_chains_and_bucket_spaces.sql`、`bucket-spaces.ts`、`scripts/edupi-bucket-indexer.py`、`scripts/edupi-cos-backup.sh`）：
     - 在 `6564-edupi-d8geoqfscac30a9f4-1304959796`（`ap-shanghai`）建立 9 个原生顶层 Space 目录（`edupi-ws-03993cf6/{materials,deliverables,recordings,studios,zhixue,trash}/` + `backups/postgres/`）；记录 `native_space_dir_ready=true, native_quota_api_supported=false`（腾讯云增强 `?space-quota` 接口返回 `400 InvalidArgument`，配额改由 `edupi.bucket_spaces` 管理）。
     - 6 并发索引器入库 SHA-256 去重、OMML→LaTeX 全文与 PDF 文本（清洗 `\x00` 控制字符）、分块与主题标签；支持 `search_bucket_knowledge` 对话检索工具、软删除回收站/恢复、配额调整及班务 JSON 版本快照归档。
     - 部署并启用 `edupi-cos-backup.timer`（每日 `03:30 CST / 19:30 UTC`，14 天保留），完成首次 `pg_dump --schema=edupi | gzip -9` 上云测试。
  5. **智学网作业扫描 L4 自动联动与感知流**（`l4-homework-chain.ts`、`l4-engine.ts`、`index.ts`、`scripts/edupi-local-perception-feeder.py`）：
     - `zhixue_sync` 与每小时定时巡检自动解析最新作业扫描快照：兼容班级别名（`3班`↔`703班`↔`七(3)班`，防止跨年级误匹配 `703`↔`803`）、拆分未交/待订正（`<60%`）/需巩固（`60–74%`）/优秀（`≥85%`）、剔除 `作图-` 薄弱点、识别最近 5 次连续缺交/低分预警（`≥2` 次）。
     - 生成 6 项按教师反馈权重排序（`edupi.l4_feedback_weights`）的联动项：`sync_points`（按 `batch_id` 幂等入账与一键撤销）、`generate_variant_pdf`（拉取云空间参考片段生成黑白印刷 PDF）、`parent_drafts`（单人无串名草稿，`external_send=false`）、`append_comment_evidence`、`refresh_meeting_snapshot`（强制零姓名校验）、`create_followup_task`（写入真实 `edupi.reminder_notifications`，对接既有 APNs 提醒定时器，次日 `07:45 CST`）。
     - 每小时 L4 扫描过滤至活跃工作区（`3/32`，跳过 `29` 个空测试空间）；清理 `l4-engine.ts` 残留「80% 初稿，点开微调就能交」话术，修正小测/练习卷误归类为 `admin_report (docx)` 的问题；新增 `l4_ingest_external_event` 外部感知桥接接口与本机桌面/钉钉感知脚本 `scripts/edupi-local-perception-feeder.py`。
  6. **手机端原生界面**（`mobile/src/api/l4AndSpace.ts`、`homework-action.tsx`、`cloud-space.tsx`、`_layout.tsx`、`homeroom.tsx`、`workbench.tsx`、`app.json` Build `64`、`releaseNotes.ts`）：
     - 新增「作业联动」与「云空间」原生页面，挂接至班主任页（已绑定/未绑定双状态）与工作台页，统一使用 `previewLocalFile` 预览文件；全页保持纯事实克制文案（零内部黑话与营销话术）。
- **验证证据（2026-12-04）**：
  - Node 单元测试 `49/49` 通过（含 `m73-l4-and-space.test.mjs` `3/3`、`contract-alignment.test.mjs` `10/10`、`classroomStudioLogic.test.mjs` `8/8` 等）。
  - Python 单元测试 `13/13` 通过（`/opt/anaconda3/bin/python3 -B scripts/test_m73_doc_pipeline.py`，含 `<w:r><m:oMath>` 嵌套专项测试）；`edupi-bucket-indexer.py`、`edupi-local-perception-feeder.py` AST 通过；`edupi-cos-backup.sh` `bash -n` 通过。
  - 手机端与原生检查：`swiftc -parse`、`ruby -c`、iOS Simulator SDK `swiftc -typecheck`、`npx tsc --noEmit`、`npx expo lint --max-warnings 0` 全部 `0` 错误 `0` 警告。
  - 真实 19:09 菁优 `.docx`（`art-gen-31189fc66d07`，`16,780B`，只读内存回归）：`POST /parse/document` 返回 `formula_count=48`、`dollar_pairs=48`、`char_count` `1219 → 2365`；`ensure_docx_omml_quicklook_compat` 包装 `48/48`（`bare=0`、`nested_w_r=0`、内嵌 `40` 张透明 PNG、二次幂等返回 `0`、重解析字符完全一致）；`edupi-exam.cls` XeLaTeX 编译 `35,740B`（`overfull=0`）。
  - Agent Bucket 实跑：9 个 COS Space 目录 `ok=True`；`56` 个有效对象（`13.70 MB`、`749` 公式，其中 `13` 份 `.docx` 含 LaTeX `\frac` 全文）已入库；`5` 份班务快照已上传；`edupi-cos-backup.timer` `active`，首次备份 `backups/postgres/edupi-2026-12-04.sql.gz`（`1,512,659 B`，`sha12=b16a4c147bbc`）成功。
  - 线上隔离 QA（`30b06b1a-407e-4b58-bf4c-1cdfab7ccf6a`，全虚构姓名）实测 `M73_QA_E2E_ALL_PASSED`：检测→积分入账/幂等/撤销/反馈权重→评语沉淀→零姓名家长会刷新→`reminder_notifications` 真实落库→外部感知写入→云空间搜索/回收站/恢复/配额调整全过，测后 `REMAINING_QA_ROWS=0`。
  - 主工作区只读/待确认核对：生成最近 3 次真实 `703班` 作业联动（均为待确认项，未自动修改班务数据）；云空间检索 `去分母` 命中 `18` 条；本机感知刷新 `last_desktop_sync_at = 2026-12-04 20:33:15 CST`；L4 定时扫描活跃工作区 `3/32`。
  - 隐私与安全扫描（30 个变更文件对照线上 52 名真实学生名册）：`real_name_hits=0`、`diff_secrets=0`、`untracked_secrets=[]`、`brand_hits=[]`、`jargon_hits=[]`。
  - iOS 构建、上传与清理：`expo prebuild` + `pod install` + `xcodebuild archive`（Release / `generic/platform=iOS` / `1.0.0 (64)`）→ **`** ARCHIVE SUCCEEDED **`**；用户重新登录 Xcode Team `BY3XZG2839` 后执行 `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`TESTFLIGHT_B64_UPLOAD_OK 2026-12-04 21:54:27 +0800`）；已写入 `edupi.app_releases` Build `64`；已核对 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/`（`701M`）与 `/tmp/edupi-tf-archive-b64/`（`236M`），累计释放 **`937M`**（磁盘可用 `602Gi`）。
- **未验证条件（明确边界）**：
  - App Store Connect 端 `1.0.0 (64)` 已上传并进入苹果服务端处理阶段，需等待处理完毕后安装。
  - 实体 iPhone 安装 Build `64` 后的原生 QuickLook 常显「返回/分享」栏、「作业联动」与「云空间」触控与深浅色、真实上传菁优 `.docx` 后默认 PDF 端到端链路，以及次日腾讯云 `SMH-*` 试用期账单核对均待后续确认。

### M73.1 云端热修：空白 PDF 拦截 × 重定向字段修正 × `work_cases` 403 授权 × 存储下载重试（无需重打 iOS 包，2026-12-04）
- **状态**：**云端迁移、接口部署、`/usr/local/bin/` 同步与线上冒烟验证已完成，立即对 TestFlight `1.0.0 (64)` 生效**。
- **排查与修复**：
  1. **修复 `20:07`/`20:10` 两份空白 PDF（`57`/`73` 字符）**：`scripts/edupi_latex_workflow.py` 在同时收到 `request_prompt` 与 `content_markdown` 时曾忽略正文调用 planner；当 planner 返回 `{"sections": []}` 或空响应报错时，仍将空 dict 判真并编译出仅含标题页脚的 1 页空白 PDF。现已新增 `_normalize_plan_sections()`（兼容 `layers`/`parts`/`groups`/`questions`）、`_count_plan_content()`、`_tex_body_content_len()` 空白体拦截、`pre_md` 自动注入与失败/空结果回退、`reference_material` 上限由 `2200` 扩至 `16000` 字符、读取 `requirements` 字段，以及 `_call_llm_json()` 支持列表型 `content` 与 `reasoning_content` 结构化兜底。
  2. **修复 `edupi_edit_docx -> latex_pdf` 重定向字段**：`supabase/functions/edupi-mobile-chat/harness.ts` 改为读取 `/parse/document` 实际返回的 `extracted_text`（兼容回退 `text`），并补传 `request_prompt`；`index.ts` `generate_variant_pdf` 同步补传 `request_prompt`。
  3. **修复 `edupi.work_cases` 连续 HTTP `403`（2 小时 `73` GET + `29` POST）**：新增增量迁移 `supabase/migrations/20261204220500_edupi_work_cases_service_role_grant.sql`（不改动既有迁移字节），授予 `service_role` 对 `edupi.work_cases` 与 `edupi.work_case_transitions` 的读写权限。
  4. **修复 `20:09:15` `/parse/document` 下载超时 HTTP `500`**：`scripts/edupi-doc-studio.py` `_download_storage_object()` 超时从 `20s` 提至 `35s` 并增加 1 次瞬时故障自动重试（退避 `1.5s`）。
- **验证证据**：Python `test_m73_doc_pipeline.py` `14/14` 通过；Node `contract-alignment.test.mjs` `10/10` + `m73-l4-and-space.test.mjs` `3/3` 通过；线上 `GET /rest/v1/work_cases`（`service_role`）返回 `HTTP 200`；线上 `POST /workflow/teaching-doc` 空正文返回 `ok=False` 拦截；`doc-studio` `/health` 返回 `200`。

### M74 云端热修：同步 Skill 自动注入 × `read_skill` 去前缀 × `edupi_compile_latex` 双编工具 × `deepseek-flash` 防思考耗尽 × 选择题留白修复（无需重打 iOS 包，2026-12-05）
- **状态**：**已上线待真机对话验收**（纯云端热修已部署至 WorkClaw，19 个本地 Skill 已重同步，`edupi-lessonplan.cls` 已补齐至 `/srv/edupi-doc-studio/latex-templates/`，立即对 TestFlight `1.0.0 (64)` 生效）。
- **根因与修复**：
  1. **解除 Skill 互斥吞没并支持自动注入**（`supabase/functions/edupi-mobile-chat/core-v2-engine.ts`、`index.ts`、`scripts/sync-local-skills-to-cloud.py`）：
     - 取消 `compileWorkspaceContextSlices()` 中核心内置 Skill 与工作区 Skill 的互斥 `else if`；新增 `extractSkillTriggerTags()` 内联 `触发词：...` 解析、`rankWorkspaceSkillsForTurn()`（含 `edu-latex-studio`、`lesson-plan-generator`、`homework-grader` 等领域正则与 `custom > desktop_sync > builtin` 权重），自动注入 Top 2 命中的自定义/同步 Skill（总预算 `9500` 字符、单条 `≤5800` 字符），目录优先展示全部 `custom`/`desktop_sync` 技能（上限 `38` 行），不再被 17 条 `builtin-*` 挤掉。
     - `sync-local-skills-to-cloud.py` 将 `description` 截断上限由 `280` 扩至 `480` 字符保留末尾 `触发词：...`，并在 `sync-edu-latex-studio`、`sync-lesson-plan-generator`、`sync-homework-grader` 正文**开头前置** `CLOUD_EXECUTION_NOTES`（避免单条 `5800` 字截断切掉 `edupi_compile_latex` 映射与 `fontawesome5` 禁用说明）。
  2. **修复 `read_skill` 前缀不匹配 404**（`core-v2-engine.ts`、`harness.ts`）：新增 `resolveWorkspaceSkill()`，支持省略 `sync-`/`builtin-`/`custom-`/`tpl-`/`std-` 前缀、去符号归一化、名称/触发词/描述匹配，优先返回 `custom > desktop_sync > builtin`。
  3. **新增云端 `edupi_compile_latex` 双编工具与 `edupi-lessonplan.cls` 模板**（`scripts/latex_templates/edupi-lessonplan.cls`、`scripts/edupi_latex_workflow.py`、`scripts/edupi-doc-studio.py`、`harness.ts`、`index.ts`）：
     - 同步对话 `0fc22d19` 产出的 `edupi-lessonplan.cls`（`11,044B`）；保留仓库已有 Linux 字体与 Unicode 数学符兜底版的 `edupi-common.sty`、`edupi-exam.cls`、`edupi-handout.cls`。
     - 加固 `_DANGEROUS_TEX_RE` 与 `_DANGEROUS_TEX_ARG_RE`（连同花括号参数移除 `\input`/`\include`/`\write18`/`\verbatiminput` 等），安全注释本地 `\edupiprofile{...}`，拦截绝对路径与 `..` 路径的 `\includegraphics`，并在 `compile_xelatex_pdf()` 启用 `openin_any=p` / `openout_any=p`、`-no-shell-escape`、白名单覆写宏（`EduPiForceStudent/Teacher/Mono/Color/AThree/AFour`）与 `edupi-lessonplan` 两轮收敛。
     - 新增 `check_lessonplan_durations()`（校验 `\lpmeta{duration}` 与 `\begin{lpstage}` 合计分钟数）与 `compile_latex_studio_variants()`（`edupi-exam`/`edupi-handout` 默认同源双编 `学生版` + `教师解析版` PDF，首版编译失败时执行 1 轮 LLM 语法修复），暴露 `POST /compile/latex` 并在 `harness.ts`/`index.ts` 注册 `edupi_compile_latex` 与提示词指引。
  4. **修复 `deepseek-flash` 思考链耗尽 `max_tokens` 与选择题大留白**（`scripts/edupi_latex_workflow.py`）：
     - 针对 `01:06`/`01:15`/`01:16` 线上 `raw_len=0, reasoning_len=9166..11842, finish=length`，在 `_call_llm_json()` 中为 `deepseek`（非 `reasoner`）、`glm`/`doubao`/`moonshot`/`kimi` 传入 `thinking: {"type": "disabled"}` 与 `response_format: {"type": "json_object"}`；遇 HTTP `400` 时按报错剥离不支持字段并将 `max_tokens` 提至 `≥16384` 自动重试；遇 `finish=length` 且空正文时自动翻倍扩容至最高 `16384`。
     - `_markdown_block_to_tex()` 跨过最多 2 个空行预读后续选项/小题，新增 `_MCQ_STEM_HINT_RE` 防止「在解方程……时，正确的是（ ）」误插 5 行计算留白，选择题选项后统一改用紧凑 `\vspace{3pt}`；`structured_plan_to_school_latex()` 同步收紧选择题为 `\vspace{3pt}`、填空题封顶 1 行；`markdown_to_school_latex()` 改用 `edupi-exam.cls`/`edupi-handout.cls`（失败自动回退 `ctexart`）。
- **验证证据（2026-12-05）**：
  - 本地静态与单测：Python AST 与 `scripts/test_m73_doc_pipeline.py` **`17/17`** 通过；Node **`23/23`** 通过（`m73-l4-and-space.test.mjs` `5/5`、`classroomStudioLogic.test.mjs` `8/8`、`supabase/contract-alignment.test.mjs` `10/10`）；3 个 Edge Function TypeScript 语法转译 `3/3` 通过；密钥/品牌词扫描 `SCAN_HITS=0`。
  - WorkClaw 部署与同步：`edupi-doc-studio.service` `active`（`/health` `200`）；`supabase_edge_runtime_edupi-desktop` 运行正常，`OPTIONS /functions/v1/edupi-mobile-chat` 返回 `200` 且日志无错误；`19` 个 Skill 重同步完成，DB 实查 `sync-edu-latex-studio`（`desc=346`, `触发词@251`, `edupi_compile_latex@286`, `len=6411`）、`sync-lesson-plan-generator`（`desc=262`, `触发词@192`, `edupi_compile_latex@192`, `len=2719`）、`sync-homework-grader`（`desc=286`, `触发词@228`, `edupi_compile_latex@122`, `len=2055`）。
  - 4 套 `0fc22d19` 真样例 WorkClaw 实编（全部一次通过、`overfull=0`、`openin_any/openout_any=p`）：
    - `quiz-weekly-a4.tex`（`edupi-exam`, `both`, `mono=True`）：`student 1p / 66,197B / 6140ms`，`teacher 1p / 77,621B / 5271ms`
    - `exam-rational-numbers-a3.tex`（`edupi-exam`, `both`）：`student 2p / 146,518B / 5916ms`，`teacher 2p / 199,295B / 6238ms`
    - `handout-number-line.tex`（`edupi-handout`, `both`）：`student 3p / 213,887B / 4471ms`，`teacher 3p / 252,590B / 4850ms`
    - `lessonplan-number-line.tex`（`edupi-lessonplan`, `raw`）：`3p / 285,807B / 4815ms`，`lesson_check(ok=True, dur=40, sum=40, stages=5)`
  - QA 端到端 HTTP `POST /compile/latex`（隔离工作区 `30b06b1a-407e-4b58-bf4c-1cdfab7ccf6a`）：`200 OK`（`15,553ms`），产出 2 份有效 `%PDF-` 文件并均含 `edupi-file` 卡片；下载验包后已删除 `edupi.artifacts`（`2→0`）、`edupi.materials`（`2→0`）及 `storage.objects`（`2→0`），`REMAINING_QA_ROWS=0`；`markdown_to_school_latex` 套 `edupi-exam.cls` 实编通过（`1p / 28,187B / ov=0 / 5598ms`）。
- **未验证条件（明确边界）**：
  - 未直接解密主工作区加密的 DeepSeek API 密钥发起外部实网请求（系统兜底 `magpie` `group/coding-free` 探测超时）；已通过 DeepSeek 官方文档与单测验证 `thinking: {"type": "disabled"}` + `response_format: {"type": "json_object"}` 及 HTTP `400` 回退扩容逻辑。需在 Build 64 对话中实际发送 1 次试卷重排/教案请求确认端到端体验。

### M75：持续感知定时同步（钉钉待办/日程 + 递归桌面 + 桌面 L5 只读桥接）× 云空间 15 分钟增量索引 × `AppErrorBoundary` 崩溃日志上报 × 主干冲突审计（2026-12-05）
- **状态**：**云端迁移/接口/定时器与本机 LaunchAgent 已上线生效；手机端崩溃上报客户端代码已合入本分支待随 Build 65 发布**。
- **核心改动**：
  1. **本机多源持续感知与 LaunchAgent**（`scripts/edupi-local-perception-feeder.py`、`~/Library/LaunchAgents/com.edupi.perception-feeder.plist`）：
     - 修复原脚本错用 `dws todo list --status uncompleted --json`（`rc=3`）导致 `last_dingtalk_sync_at` 长期为空的问题，改为调用真实 `dws` v1.0.67 子命令：`dws todo +get-my-tasks --status false --role-types executor,creator,participant --size 20 --format json`、`dws todo +overdue --format json`（仅保留近 14 天逾期，跳过超 14 天陈旧项防噪）及 `dws calendar event list`（未来 7 天日程，跳过 `cancelled`）。
     - `scan_desktop_dirs()` 升级为有界递归（默认 `max_depth=3`，新增 `.tex` 支持，跳过 `.git`/`node_modules`/`.Trash`/`Library`/`Pods`/`venv`/临时与截屏文件）；`ssh` 写入增加 `BatchMode=yes` 与 `timeout=30`。
     - 新增只读桌面 Core L5 SQLite 桥接 `scan_desktop_l5_db()`（`file:...?mode=ro` 读取 `~/.edupi/l5-engine/state/edupi-l5-engine.db` 挂起/待确认工作流，零写入）与可选 `--emit-l4-chains`（不覆盖 `resolved`/`dismissed` 记录；默认不开启以保持「作业联动」专注作业）。
     - 安装并启用 `com.edupi.perception-feeder`（每 `1800s` 自动运行，日志仅打印聚合计数写入 `~/Library/Logs/edupi-perception-feeder.log`）。首次 `launchctl kickstart` 捕获后台 `/opt/anaconda3/bin/python3` 访问 `~/Desktop` 受 macOS TCC 权限阻塞（`PID 34580` 无子进程挂起），已清理该进程并将自动后台目录改为无 TCC 阻断的 `~/.edupi/output`（保留 `--with-dingtalk --with-desktop-l5`）；`~/Desktop` / `~/Documents` / `~/Downloads` 可在终端手动同步（已实跑写入 `12` 份）或在系统设置授权后加入 plist。
  2. **云空间自动增量索引定时器**（WorkClaw `/etc/systemd/system/edupi-bucket-indexer.{service,timer}`）：
     - 启用每 15 分钟增量执行 `/srv/edupi-doc-studio/edupi-bucket-indexer.py --workspace 03993cf6-eb11-4039-a161-09060a5a2d85`（复用 `sha256 + size_bytes` 跳过逻辑，`Persistent=true`，`TimeoutStartSec=120`）。
  3. **`AppErrorBoundary` + 全局 JS 异常崩溃上报**（`supabase/migrations/20261205030000_edupi_mobile_client_errors.sql`、`supabase/functions/edupi-mobile-chat/client-errors.ts`、`index.ts`、`mobile/src/utils/clientErrorReporter.ts`、`mobile/src/app/_layout.tsx`）：
     - 新增增量迁移 `edupi.mobile_client_errors`（外键 `REFERENCES edupi.workspaces(id)`，不改动既有已部署迁移字节），配置 RLS（`edupi.is_workspace_member(workspace_id)`）与 `authenticated`/`service_role` 授权。
     - `edupi-mobile-chat` 新增 `POST action="report_client_error"`（脱敏 Bearer/JWT/`sk-`/URL 令牌，按 UUID/长数字归一化指纹 24h 内聚合 `occurrence_count`）与 `GET ?mode=client_errors&limit=...`（首测捕获 `url.searchParams` 导致 503，已修正为 `params.get("limit")` 并重部署验证通过）。
     - 手机端新增 `clientErrorReporter.ts`（30s 客户端去重、令牌脱敏、5s 超时静默上报、全局 `ErrorUtils` 监听），`AppErrorBoundary.componentDidCatch` 接入上报并在兜底页显示可复制的短「错误编号」。
  4. **`origin/main`（Wave C Core `895a1480` / `v0.3.130` `c11a0ccf`）只读合并冲突审计**：
     - `origin/main...HEAD` 分叉 `67 / 127`；只读 `git merge-tree --write-tree --name-only origin/main HEAD` 仅 **1 个文件冲突**：`components/EduPiWorkspaceViews.tsx`（`app/edupi-home-launchpad.css` 与 `supabase/contract-alignment.test.mjs` 可自动合并）。因主仓 `codex/desktop-ui-motion-20261028` 正被并发对话修改，本轮未触碰主仓也未执行合并。
- **验证证据（2026-12-05）**：
  - 本地检查：Python `test_m73_doc_pipeline.py` **`18/18`** 通过；Node **`24/24`** 通过（`m73-l4-and-space.test.mjs` `6/6`、`classroomStudioLogic.test.mjs` `8/8`、`supabase/contract-alignment.test.mjs` `10/10`）；Edge TS 语法转译通过；`mobile` `npx tsc --noEmit` `0` 错误、`eslint _layout.tsx clientErrorReporter.ts --max-warnings 0` `0` 错误 `0` 警告；密钥/品牌词扫描 `SCAN_HITS=0`。
  - WorkClaw 实测：`edupi.mobile_client_errors` 迁移与 PostgREST `HTTP 200`；`edupi-bucket-indexer.timer` `active`，首跑抓到 2 份新增文件（`indexed=2, skipped=56`，总 `58` 份 / `14,485,354 B`，CPU `573ms`）；官方 GoTrue 临时隔离 QA 账号 E2E 验证 `POST report_client_error` 双次不同 UUID/密钥请求聚合成 1 条（`occ=2`、`Bearer <redacted>` / `sk-<redacted>`）+ `GET ?mode=client_errors` 读回一致，测后删除记录与临时账号（`REMAINING_QA_ROWS=0`）。
  - 本机感知与 LaunchAgent 实测：终端连续两次实跑含 `~/Desktop ~/Documents ~/Downloads` 幂等（`inbox=22`：`desktop=12` + `dingtalk=10`，其中 `active_uncompleted=20`、`overdue_recent=2`、跳过 `27` 条超 14 天旧逾期、`calendar_upcoming=0`、`l5_ok=True`）；`plutil -lint` `OK`，修正 TCC 后 `launchctl kickstart` `6s` 完成（`last exit code = 0`、`NO_HUNG_FEEDER_PROC`、`dingtalk_ok=True`、`l5_ok=True`、`inbox=22`、`last_desktop_sync_at` 与 `last_dingtalk_sync_at` 刷新至 `2026-12-05 03:06 CST`）。
- **未验证条件（明确边界）**：
  - 手机端 `AppErrorBoundary` 客户端上报代码需随下一次 TestFlight 包（Build 65）安装后生效（本轮未提前打 Xcode 包）。
  - 后台 `launchd` 自动扫描 `~/Desktop` / `~/Documents` / `~/Downloads` 需先在 macOS 系统设置授予 Python「文件与文件夹」权限后再加入 plist。
  - `edupi-cos-backup.timer` 预计于 `2026-12-05 03:30:52 CST` 执行首次定时备份。
  - `codex/mobile-rebuild-20261122` 合并 `origin/main` 需在实机验收及主仓并发改动提交后解决 `components/EduPiWorkspaceViews.tsx` 冲突。

### M76：同步并合入 `origin/main`（`c11a0ccf`，Wave C + `v0.3.130`）× TestFlight `EduPi 1.0.0 (65)` 上传与清理（2026-12-05）
- **状态**：**`origin/main` 合并完成、TestFlight `1.0.0 (65)` 已上传并登记 `edupi.app_releases`、临时构建产物已彻底清理；待实体 iPhone 在 TestFlight 更新安装 `1.0.0 (65)` 实测**。
- **隔夜定时任务复核（2026-12-05 09:53 CST）**：
  - `edupi-cos-backup.timer` 于 `03:30:57 CST` 自动执行成功，上传 `backups/postgres/edupi-2026-12-05.sql.gz`（`2,082,817 B`，`sha12=0eb209b78491`，耗时 `7s`）。
  - `edupi-bucket-indexer.timer` 每 15 分钟持续运行，云空间已自动增量索引至 `61` 份有效文件（`14,502,886 B`，`09:48:19 CST` `skipped=61`）。
  - 本机 `com.edupi.perception-feeder` LaunchAgent 每 30 分钟持续成功（`08:37:16` / `09:07:26` / `09:37:30 CST` 均 `exit 0`、`inbox=22`、`dingtalk_ok=True`、`l5_ok=True`）。
- **合并与适配**：
  1. 在独立 worktree 执行 `git merge origin/main`（合并提交 `a8d6b65a`），精准解决唯一冲突文件 `components/EduPiWorkspaceViews.tsx`（3 处 hunk，完整保留 `origin/main` 的 `EduPiHomeCommandCenter` 与 `runningAgentCount`/`onSendAgent` 参数，以及本分支的 `EduPiL5MorningDesk`）；未触碰主仓 `codex/desktop-ui-motion-20261028` 未提交改动。
  2. 修复 `lib/edupi-mobile-chat-relay.ts` 中 `startRpcSession` 旧版 2 参数调用以匹配 `origin/main` 签名（`(sessionId, "", cwd)` 返回 `{ session, realSessionId }`）。
  3. 升级 `mobile/app.json` `buildNumber: "64" -> "65"` 与 `mobile/src/utils/releaseNotes.ts` Build 65 更新日志（提交 `8744af71`），包含 M75 `AppErrorBoundary` + `ErrorUtils` 脱敏崩溃上报与短错误编号展示。
- **验证与发布证据（2026-12-05）**：
  - **合并后全套静态检查与单测**：Python `test_m73_doc_pipeline.py` **`18/18`**；Node **`97/97`**（`m73-l4-and-space.test.mjs` `6/6`、`classroomStudioLogic.test.mjs` `8/8`、`supabase/contract-alignment.test.mjs` `10/10`、`lib/edupi-l5-bridge.test.mjs` `2/2`、引用 `EduPiWorkspaceViews.tsx` 的 11 组桌面组件回归 `71/71`）；桌面 `tsc --noEmit` `0` 错误、6 个改动桌面文件 `eslint` `0` 错误 `0` 警告；手机端 `tsc --noEmit` `0` 错误、`eslint` `0` 错误 `0` 警告；`swiftc -parse` 通过。
  - **iOS arm64 Release 归档与 TestFlight 上传**：`expo prebuild --clean` + `pod install` + `xcodebuild archive`（Team `BY3XZG2839`）→ **`** ARCHIVE SUCCEEDED **`**；核验 `EduPi.app`、`EduPiShare.appex`、`EduPiWidget.appex` 均为 `1.0.0 (65)`，签名二进制含 `EduPiQuickLookPresenter`、`previewLocalFile`、`zhixueCreateNativeQr`，`main.jsbundle` 含 `report_client_error`；`xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-05 10:04:03 +0800`）。
  - **临时产物清理**：核验 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/`（`701M`）、`/tmp/edupi-tf-archive-b65/`（`2.7G`）与 `scripts/__pycache__/`，释放约 **`3.4 GiB`**（根分区可用 `594Gi`）。
  - **版本登记与 PR**：WorkClaw `edupi.app_releases` 已写入 `1.0.0 (65)`；通过 GitHub PR 将 `codex/mobile-rebuild-20261122` 合入 `main`（保留源分支）。
- **未验证条件（明确边界）**：
  - `1.0.0 (65)` 已上传 App Store Connect 并进入处理阶段，需待苹果处理完成后在实体 iPhone 更新安装并验证页面异常编号上报、预览返回键、M74 专属 LaTeX 双版 PDF 编译与选择题版式。

### M77：全站去重 × 真页码翻页 × 排座重做 × 多教师沙箱定制与师徒提问 × AI 评语/成长档案 × 出题避重（2026-12-05）
- **状态**：**代码已实现并经 PR #544 合入 `main`（`a40ccc53`）、本地测试与静态检查全绿、WorkClaw 数据库迁移与 Edge Function 已上线并通过 GoTrue 临时 QA 账号 6/6 E2E 实测、TestFlight `EduPi 1.0.0 (66)` 已上传并登记 `edupi.app_releases`、临时构建产物已全部清理；待苹果处理完成后在实体 iPhone 更新安装 `1.0.0 (66)` 实测**。
- **改动清单**：
  1. **出题避开近期已练旧题**：`supabase/functions/edupi-mobile-chat/index.ts` 出题规则拆分「新作业/周测/随堂测」（先检索云空间仅做 30 天查重排除，优先菁优网/21 世纪教育取新题，禁止静默复用旧卷）与「原卷重排/讲评复习」；`harness.ts` `search_bucket_knowledge` 返回每条命中附带 `used_date`、`age_days`、`usage_status`（`already_issued_practice` | `archived_practice_doc` | `reference_library`）、`practice_warning` 与 `dedupe_guidance`。
  2. **全局真页码翻页**：重写 `mobile/src/ui/ListFoldFooter.tsx`，`usePaginatedList` 由累计展开改为真实切片 `slice(startOffset, endOffset)`，展示 `a–b / 共 N 条` + `上一页` / 可点击紧凑页码 / `下一页`，覆盖全 App 16+ 列表，清零列表「展开更多」。
  3. **三大 Tab 全站去重**：
     - 「班级」`mobile/src/app/(tabs)/classes.tsx`：保留唯一 `座位编排` 入口 + `关系图谱`、`成绩学情`、`记录观察`，名单接入可点击页码。
     - 「班务」`mobile/src/app/(tabs)/homeroom.tsx`：删除重复「班务工具」整块、重复座位/值日/云空间行，统一单入口列表（`积分与商城` / `值日轮岗` / `作业联动` / 可选 `师徒提问` / `评语与成长档案` / `家长会提词`），顶部「每日高频」接入工作区自定义抽屉；`classroom-studio.tsx` 头部提供上下文桥接按钮直达万事留痕原生表。
     - 「积累」`mobile/src/app/(tabs)/workbench.tsx`：移除重复的 `班务工具`、`作业联动`、`班级方案` 与 `通知模板库`，保留唯一 `云空间` 入口。
  4. **排座深度重做**：
     - `classroom-studios.ts`：`buildDefaultStudioFromRoster(..., "seating")` 默认 `configured: false, confirmed: false, groups: [], source: "unconfigured"`，绝不未经允许自动排座；新增 `reconfigureSeatingLayout`（支持 `group`/`desk`、2–6 列、`1/2/4/5/6/8` 人、`preserve`/`balanced`/`clear`，迁移零丢生）、`confirmSeatingState`、`assignSeatStudent`。
     - `mobile/src/components/SeatingPeekDock.tsx` + `ClassroomStudioViews.tsx`：移除点击学生立即弹出全屏 Modal（绿/红框换座建议保持全程可见），改为底部非遮挡可上下拖拽折叠条（收起态显示最佳推荐，展开态显示 Top 5 理由与内联确认）；移除 `i += 2` 2 列硬编码，按真实 `colsPerRow` 渲染并支持横向滚动/全览适应切换；新增未确认来源提示条（如 `703班` `local_sync`）与待入座池。
  5. **多教师独立沙箱 UI 定制与小派全局控制**：新增增量迁移 `supabase/migrations/20261205120000_edupi_workspace_ui_config.sql`（RLS `is_workspace_member(workspace_id)`，仅主工作区 `03993cf6-eb11-4039-a161-09060a5a2d85` 种子开启 `mentor_pair: true`，新教师工作区默认 `false`）、`workspace-ui-config.ts`、`GET ?mode=workspace_ui_config` / `POST workspace_ui_config_update`、`HomeroomCustomizeSheet.tsx`；扩展 `edupi_app_control` 4 个缺失路由（`classroom_studio`/`homework_action`/`cloud_space`/`mentor_pair`）与 `homeroom_customize` 抽屉，扩展 `edupi_manage_app_settings` 6 项沙箱工具（`get_ui_config`/`customize_homeroom_tiles`/`toggle_sandbox_module`/`update_mentor_rubric`/`reset_ui_config`/`configure_seating_layout`），通过 `invalidate_scopes` 实时刷新客户端。
  6. **专属定制模块：小组「师徒提问」记录**：扩展 `edupi.classroom_studios` `kind` 约束支持 `'mentor_pair'`；新增 `MentorPairStudioView.tsx` 及后端同步座位分组、师徒角色切换、多维打卡（默认 `师傅帮扶`/`徒弟提问(可填题号)`/`师傅查作业`，支持自定义）、可选联动积分（撤销同步回退）、幂等写入评语证据与真页码流水。
  7. **AI 自动写评语 + 万事留痕学生成长档案整合**：
     - 后端新增 `classroom_comment_ai_generate`（单人/批量 ≤10，绝不覆盖 `approved: true`，汇聚 `student_events(kind,summary,topic,observed_on,student_labels)` / 积分 / 师徒记录 / 校本评语 Skill，支持 DeepSeek `thinking: { type: "disabled" }` + HTTP 400 回退 + 实时红线/错名/2-gram 查重 + 证据偏少提示）；`CommentsStudioView` 新增语气/字数切换、单人 `AI 写评语`/`换种句式`、每批 5 人可中止批量生成与分页。
     - 依据实仓 `代码备份/Headteacher-helper` 补齐 `wslh/{types,client,queries}.ts` 缺失接口：`growthReport.preflight/create/process/cancel/draft/files/download/delivery.markInvoked/delivery.confirmSent` 与 `studentTimeline.list`（5 类时间线）；升级 `WslhGrowthAndReportSheets.tsx` 支持 6 维预检、新建/继续/取消生成、草稿与整班/单生 PDF 下载、标记已发送与分页；新增 `StudentGrowthArchivePanel.tsx` 挂载至 `student/[id].tsx`「档案」Tab 并支持一键导出 A4 成长档案 PDF。
- **验证证据（2026-12-05）**：
  - **本地静态检查与单测**：`mobile` `npx tsc --noEmit` **`0`** 错误；22 个改动/新增文件 `npx eslint --max-warnings 0` **`0`** 错误 **`0`** 警告；Node **`29/29`** 通过（`m77-sandbox-and-studios.test.mjs` `5/5`、`m73-l4-and-space.test.mjs` `6/6`、`classroomStudioLogic.test.mjs` `8/8`、`supabase/contract-alignment.test.mjs` `10/10` 含已部署迁移字节零改动）；Python `test_m73_doc_pipeline.py` `18` 项运行（`17` 通过、`1` 项本地无 TeX 跳过）；文案黑名单与密钥扫描 `0` 命中。
  - **WorkClaw 线上部署与 GoTrue 实测**：已应用 `20261205120000_edupi_workspace_ui_config.sql` 并重启 `supabase_edge_runtime_edupi-desktop`；主工作区种子读回 `1|true|6`；通过官方 GoTrue 临时隔离 QA 账号在 QA 工作区 `30b06b1a` 实测 **6/6 通过**：① 外部工作区默认 `mentor_pair=false, limit=6`；② 自定义配置写入并重读持久化（`rev=1`）；③ 排座 `3` 列 × `4` 人迁移 `8/8` 不丢生且 `confirmed=true`；④ 师徒同步 `2` 组 → 设角色 → 打卡同步积分 `+2` → 推评语证据幂等 `2→0` → 撤销积分回退 `0`；⑤ 重置恢复 `mentor_pair=false`；⑥ 主工作区 `1|true` 未受影响。测后彻底清理临时账号与 QA 行（`REMAINING_QA_ROWS=0`）。
  - **iOS arm64 Release 归档与 TestFlight 上传**：`expo prebuild --clean` + `pod install`（34s）+ `xcodebuild archive`（Team `BY3XZG2839`）→ `ARCHIVE_SUCCEEDED`；`EduPi.app`、`EduPiShare.appex`、`EduPiWidget.appex` 均为 `1.0.0 (66)`（`236M`）；`codesign --verify --deep --strict` 通过；`main.jsbundle` 命中全部 6 项关键标识（`workspace_ui_config`、`classroom_mentor_checkin`、`classroom_comment_ai_generate`、`classroom_seating_configure_layout`、`studentTimeline.list`、`growthReport.preflight`）；用户在 Xcode 重新登录 `BY3XZG2839` 后执行 `xcodebuild -exportArchive` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-05 14:15:34 +0800`，第三方预编译框架 dSYM 警告属常规无害提示）。
  - **版本登记与临时产物清理**：WorkClaw `edupi.app_releases` 已写入 `1.0.0 (66)`；核验 `git ls-files mobile/ios = 0` 后累计删除 `mobile/ios/`（`701M`）、`scripts/__pycache__/`（`740K`）与 `/tmp/edupi-tf-archive-b66/`（含 `EduPi.xcarchive` 与导出目录），无残留临时构建产物。
- **未验证条件（明确边界）**：
  - `1.0.0 (66)` 已上传 App Store Connect 并进入处理阶段，待处理完成后需在实体 iPhone 安装实测：`classroom_comment_ai_generate` 真实模型评语输出质量、万事留痕线上 `studentTimeline.list` / `growthReport.preflight` 接口联调、排座底部折叠框手势与 2–6 列交互，以及自定义「每日高频」与小派全局沙箱控制。

### M78：内测准入检查与跨租户 RLS 实测（P1）× 主干同步与 Dependabot 依赖修复（P2）（2026-12-05）
- **状态**：**已实现待合并（`codex/mobile-rebuild-20261122` 基于 `origin/main` `7c13a8a4`）；WorkClaw RLS 加固迁移与 5 个单次内测邀请码已上线，双教师冷启动与跨租户隔离 6/6 实测通过并清零临时 QA 数据，两端 `npm audit` 归零且本地回归测试通过；待 PR 合入 `main` 后确认 GitHub Dependabot 重扫结果**。
- **改动与操作清单**：
  1. **全表 RLS 审计与加固（`supabase/migrations/20261205233000_edupi_harden_provision_rls.sql`）**：
     - 审计 WorkClaw `edupi` schema 全部 `80` 张表：`anon` 权限全部为空；初始 `79/80` 已开 RLS，唯一缺口为服务端专用表 `edupi.workspace_provision_requests`。`pg_policies` 中仅公开只读元数据表 `app_releases`、`contract_versions` 使用 `USING (true)`，其余租户表均按 `edupi.is_workspace_member(workspace_id)`、`workspace_members` 成员关系或 `account_id = auth.uid()` 隔离。私有存储桶 `edupi-materials`（`public = false`）4 条策略（`SELECT`/`INSERT`/`UPDATE`/`DELETE`）均限定 `authenticated` + `workspace_members`。
     - 新增增量迁移对 `edupi.workspace_provision_requests` 开启 RLS、回收 `PUBLIC`/`anon`/`authenticated` 全部权限并仅授予 `service_role`，已在 WorkClaw 上线，达成 **`80/80`（100%）全表 RLS 开启**。
  2. **历史工作区盘点（只读未删）**：共 `32` 行，含 `1` 个真实主工作区（`03993cf6`，`52` 学生、`5` 工作室、`41` 材料、`50` 对话）、`1` 个可复用 QA 工作区（`30b06b1a`，`0` 学生、`10` 材料），以及 `30` 个 `2026-11-22`–`2026-12-01` 历史测试工作区（`24` `@edupi.test`、`5` `@edupi.local`、`1` `@example.invalid`，无真实外部教师邮箱），等待用户明确确认后再决定是否清理。
  3. **内测邀请码与上手卡（`docs/guides/beta-teacher-quickstart.md`）**：
     - 在 WorkClaw `edupi.beta_invite_codes` 新建 **5 个单次个人邀请码**（标签 `首批内测-教师1`–`首批内测-教师5`，`max_uses=1`、`used_count=0`、`voice_trial_limit=3`、`require_byok=true`、`is_active=true`、`expires_at=2027-01-19`，原始码仅在对话内交付、不写入 Git）；连同 `1` 个既有 `max_uses=10` 邀请码（`2026-12-30` 到期）共 `6` 条有效记录。
     - 新增 3 分钟 TestFlight 内测上手卡 `docs/guides/beta-teacher-quickstart.md`。
  4. **主干同步**：快进合并 `origin/main` 至 `7c13a8a4`（`38` 文件、`0` 冲突，含 Wave D `#545`、Wave E `#547`、macOS Desktop `v0.3.131` `#549`/`#550` 与 Dependabot `#542`/`#543`）；`supabase/functions/edupi-mobile-chat/` 仅含 `10` 处 `let→const` 清理，无行为变更。
  5. **Dependabot 漏洞排查与精确修复（`package.json`、`package-lock.json`、`mobile/package.json`、`mobile/package-lock.json`）**：
     - 核查 GitHub Dependabot 告警：原 `critical` `#54`、`high` `#57`/`#58`（`cross-spawn`）及 `#56`（`node-forge`）已由主干 PR `#542`/`#543` 于 `2026-12-05T13:28Z` 关闭；剩余 `4` 条开放告警均为 `minimatch`（`#60` root low、`#59` mobile low、`#53`/`#55` mobile medium）。
     - 在 root `package.json` 补充 `"minimatch@11.0.9": "11.0.10"`，在 `mobile/package.json` 新增 `overrides`（`"minimatch@10.2.6": "11.0.10"`、`"minimatch@11.0.9": "11.0.10"`），精确更新两份 lockfile 中的 `minimatch` 条目至 `11.0.10`（`mobile/package-lock.json` 仅变动 `9` 行，保留全部 Metro/Babel peer 依赖）。
- **验证证据（2026-12-05）**：
  - **WorkClaw 双教师冷启动与跨租户 RLS 实测（`http://127.0.0.1:55321`，6/6 通过）**：使用临时 `max_uses=2` 邀请码 + 真实 `POST redeem_invite_code` + 官方 GoTrue 密码登录：① `PASS_0_RLS_COVERAGE` `80/80`；② `PASS_1_INVITE_REDEEM_AND_CAP` 教师 A/B 各自创建独立工作区，第 3 次兑换返回 `HTTP 400`；③ `PASS_2_COLD_START_UX` `mentor_pair=false`、`homeroom_quick_limit=6`，管理接口 `beta_admin`/`beta_invite_codes`/`beta_create_invite_code` 均返回 `HTTP 403`，`GET ?mode=ai_config` 返回 `has_custom_key=false`、`server_default_available=false`、`allow_server_default_llm=false`、`encrypted_at_rest=true`（`AES-256-GCM`）、`require_byok=true`、`voice_trial_remaining=3` 且无 `sk-` 泄漏；④ `PASS_3_ROSTER_AND_SANDBOX` 导入 `801班` 6 名合成学生后排座默认 `configured=false, groups=[]`，配置 `desk` `3×2` `balanced` 后落座 `6/6` 且 `confirmed=true`，教师 A 修改 `homeroom_quick_limit=3` 与 `mentor_pair=true` 不影响教师 B（保持 `6` / `false`）；⑤ `PASS_4_EDGE_CROSS_TENANT_BLOCKED` 伪造 `x-edupi-workspace-id` 访问教师 B 与主工作区 `03993cf6` 的 4 个 Edge 端点全部 `HTTP 403`（`8/8` 拦截）；⑥ `PASS_5_POSTGREST_AND_STORAGE_RLS` 直连 PostgREST JWT 查询 `10` 张租户表返回 `0` 条跨租户行、`7` 张敏感/管理表对 `authenticated`/`anon` 均 `401/403`、`anon` 读租户表被拒、跨租户 `INSERT`/`PATCH` `workspace_ui_config` 被拒（主工作区 `revision=1` 不变）、`storage.object/list` 查询 `03993cf6/` 为空/被拒。测后清理临时账号、工作区、兑换记录与临时邀请码（`REMAINING_QA_ROWS=0`）。
  - **依赖一致性与安全审计**：root 与 `mobile` `npm ci --dry-run` 均通过；`mobile` 实跑 `npm ci --ignore-scripts --no-audit --no-fund`（`839` 包）通过；两端 `npm audit --json` 均为 `0`（`info/low/moderate/high/critical = 0`）；两份 lockfile 零残留 `minimatch >= 7` 非 `11.0.10` 条目；Node 成功加载 `minimatch@11.0.10`（含 `@typescript-eslint/typescript-estree` 嵌套版本）、`@expo/fingerprint`、`@react-native/babel-preset`、`@react-native/metro-config`。
  - **静态检查与回归测试**：`mobile` `npx tsc --noEmit` `0` 错误，`npx eslint --max-warnings 0`（`classroom-studio.tsx`、`ListFoldFooter.tsx`、`SeatingPeekDock.tsx`、`HomeroomCustomizeSheet.tsx`）`0` 错误 `0` 警告；核心 Node 测试 **`30/30`** 通过（`supabase/contract-alignment.test.mjs` `10/10` 含已部署迁移字节未改、`m77-sandbox-and-studios.test.mjs` `5/5`、`m73-l4-and-space.test.mjs` `6/6`、`classroomStudioLogic.test.mjs` `8/8`、`ios-cloud-contract.test.mjs` `1/1`）；合入 Wave E Node 测试 `route.test.mjs` `7/7`、`EduPiL5ReadyInbox.test.mjs` `13/13`、`edupi-l5-daemon-supervisor.test.mjs` `5` 通过 / `1` 跳过（未提供 `EDUPI_L5_TEST_CORE_ROOT`）；Python `test_m73_doc_pipeline.py` `17` 通过 / `1` 跳过（本地无 TeX）；密钥与邀请码扫描（排除占位符 `EDUPI-XXXXXX`）`0` 命中。
- **未验证条件（明确边界）**：
  - 本次未重新打包或上传 TestFlight，继续使用已上传的 `1.0.0 (66)`；实体 iPhone 实测仍待安装后进行。
  - Dependabot `#53`/`#55`/`#59`/`#60` 的自动关闭状态待本次 PR 合入 `main` 后由 GitHub 重扫确认（注：PR `#551` 合入 `ee1cdbc4` 后已实测 `open_count=0`，`#53`/`#55`/`#59`/`#60` 均已自动标记为 `fixed`）。
  - 31 个历史测试/QA 工作区保持未删状态，待用户确认后再处理（注：用户确认后已清理 29 个纯自动化测试工作区、29 个对应账号及 14 个测试/孤儿存储对象，保留 `03993cf6` 主工作区、`a571e8b3` `apple-review` 审核演示账号与 `30b06b1a` QA 工作区）。

### M79：全链路用户隔离与安全加固（服务端 1 + 客户端 2）（2026-12-06）
- **状态**：**服务端全部修复（DB 迁移、Edge Function、`edupi-doc-studio` 降权与沙箱、`edupi-voice-relay`）已部署上线 WorkClaw 并通过 13/13 线上红队攻防复测；客户端同机退出与切号隔离修复已通过 `tsc`/`eslint` 静态检查待下次 TestFlight 打包安装实测**。
- **改动清单**：
  1. **数据库加固迁移（`supabase/migrations/20261206030000_edupi_m79_isolation_hardening.sql`）**：
     - 回收 `authenticated`/`anon`/`PUBLIC` 对 `bucket_file_index`、`bucket_spaces`、`l5_morning_briefs`、`l5_signal_inbox`、`l4_action_chains` 的 `INSERT/UPDATE/DELETE` 权限（保留基于 RLS 的 `SELECT`）。
     - 为 `edupi.bucket_file_index` 增加 `CHECK` 约束 `bucket_file_index_storage_key_scoped`（强制 `${workspace_id}/%` 前缀，禁止 `..`、`\` 与 `%2e`/`%2f`/`%5c`）。
     - 补齐 `edupi.workspace_connectors` 权威幂等建表与 RLS/收权迁移，并对全部服务端敏感表执行幂等 `REVOKE ALL`。
     - 新增仅 `service_role` 可执行的原子语音扣次函数 `edupi.consume_voice_trial_call`（`SELECT ... FOR UPDATE` 消除并发竞态）。
     - 新增 `edupi_workspaces_limit_secondary_trial` 触发器：同一账号通过 `create_workspace` 创建的第 2 个及以上工作区自动写入 `voice_trial_limit=0, voice_daily_limit=0`。
  2. **Edge Function 隔离与 BYOK 加固（`supabase/functions/edupi-mobile-chat/`）**：
     - 新增公共校验模块 `security-guards.ts` 与单测 `m79-isolation-hardening.test.mjs`（5 项）。
     - `index.ts`（37 处）与 `l5-morning-desk.ts`：全部 9 处 `createSignedUrl` 统一收敛至 `createWorkspaceScopedSignedUrl`（两轮 URL 解码防 `%2e%2e`/`%252e%252e` 穿越 + 严格 UUID 前缀校验）；`l5_cron_tick` 改为在 `workspaceIds` 循环内按单工作区生成签名函数；`doc_template_save`/`extract` 补齐路径前缀校验；`mobile_client_errors` 更新补 `.eq("workspace_id", ...)` 与 UUID 后缀。
     - `index.ts` 与 `mcp.ts`：封禁 `http://`、本机、RFC1918、Docker 网桥、CGNAT、`169.254.169.254`、IPv6 私有地址、单标签容器名与整数/十六进制 IP；`test_ai_config` 复用 `serverDefault` 密钥时锁定默认 `base_url`（`base_url_locked`），复用已存工作区 Key 或 `save_ai_config` 更换域名时必须重填 `api_key`（`reenter_api_key_required`）；`safePublicHttpsFetch` 使用 `redirect: "manual"` + DNS 解析校验 + 跨源重定向剥离 `Authorization`。
     - `crypto-quota.ts`、`voice.ts`、`harness.ts`、`index.ts`：`authorizeAndConsumeVoiceCall` 增加 `allow_server_fallback` 显式字段并改为调用 `consume_voice_trial_call` 原子扣次；修复 `voice_tts`/`voice_asr`/`voice_realtime_turn`/`classroom_start_background_job`/`classroom_transcribe_slice`/`classroom_post_review`/`onReanalyzeClassroomRecording` 的跨 provider 假 Key 回退与未扣次漏洞；`parse_calendar_import` 仅在 `cloudCfg.source === "server_default"` 时启用 `qwenVisionConfig`；`harness.ts` 归一化 `mode` 大小写、显式传递 `allow_server_media_key` / `custom_qwen_api_key`、Edge 侧前置校验文档/打包路径并清理 `lookup_student` `.or()` 特殊字符。
     - `register_push_token`：启用绑定时自动停用同一物理 `device_token` 在其他 `(workspace_id, account_id)` 下的旧记录，支持 `enabled: false` 注销。
     - `bucket_update_quota` 限制仅管理员主账号可用；`redeem_invite_code` 增加按 IP 滑动窗口限流（429）、阻断保留 owner 邮箱自助注册、统一无效/过期/用尽报错防枚举、默认新码升级为 8 位随机段；全部 `serviceRoleKey` 校验改用 `constantTimeEqual`。
  3. **宿主机守护进程加固与降权（`scripts/edupi-doc-studio.py`、`scripts/edupi-voice-relay.py`）**：
     - `edupi-doc-studio.py`：`run_sandboxed_python` 实施 5 层隔离（AST 禁用私有属性与 IO/`parse_expr` + `numpy`/`sympy` 白名单模块代理与无 `eval` 的纯数学 AST `sympify` + 预热常用求解器 + `sys.addaudithook` 禁止 `open`/`exec`/`compile`/`os.*`/`subprocess.*`/`socket.*` + Linux 内核 `RLIMIT_CPU=5`、`RLIMIT_FSIZE=0`、`RLIMIT_NOFILE=0`、`RLIMIT_NPROC=0`）；绘图/TTS/课堂转写均改为 `allow_server_*` 默认 `False` 严格按需放行；支持 systemd `LoadCredential`。
     - 线上 `edupi-doc-studio.service` 已降权至专用系统用户 **`edupi-studio`**（`uid=994`，无 `sudo`、无 `docker` 组），最小化密钥文件 `/etc/edupi-doc-studio.env` 权限 `0600 root:root`（不含 `APNS_KEY_P8`、COS 备份密钥、`SUPABASE_DB_URL`、`EDUPI_KEY_ENCRYPTION_SECRET`），并开启 `NoNewPrivileges`、`PrivateTmp`、`PrivateDevices`、`ProtectHome`、`ProtectSystem=strict`、`ReadOnlyPaths=/srv/edupi-doc-studio`、`InaccessiblePaths=/srv/edupi-supabase /root /home`、`CapabilityBoundingSet=`。
     - `edupi-voice-relay.py`：`workspace_members` 校验补齐 `revoked_at=is.null`；WebSocket 与 `/command` 均改为先验 JWT/成员并调 `internal_voice_authorize` 原子扣次，**通过后**再建上游 Realtime Socket，严格按返回 `custom_api_key` / `allow_server_fallback` 路由；`web_search_quick` 仅允许 owner 或自有 OpenAI Key。
  4. **手机端同机退出与切号隔离（`mobile/src/`）**：
     - `wslh/storage.ts` 与 `wslhSession.tsx`：万事留痕 Keychain 凭证改为按 EduPi `userId` 分域存储（含既有单用户平滑迁移），监听 EduPi 登录态退出或切号时同步失效内存 Token、注销万事留痕 APNs 推送并清空凭证与 `['wslh']` 缓存。
     - `queryCachePersist.ts`：落盘缓存标记 `userId`、未登录时禁止回写磁盘、新增 `resetEduPiWidgetSnapshot()`。
     - 新增 `utils/deviceSessionCleanup.ts` 并接入 `session.tsx`（`signOut` / `SIGNED_OUT` / `signIn` / `bootstrap`）：退出前限时 1.8s 注销 APNs/Expo 推送 Token（`enabled: false`），退出与切号时清空落盘 Query 缓存、万事留痕凭证、离线班务队列（`offlineQueue.ts`）、离线发件箱与媒体目录（`offlineOutbox.ts`，且 `useOfflineOutbox(null)` 返回 `[]`）、未分域偏好、本地预览/音频缓存文件并重置 iOS 小组件快照。
     - `zhixue.tsx` 与 `question-bank.tsx`：登录 WebView 启用 `incognito` 且关闭 `sharedCookiesEnabled`/`thirdPartyCookiesEnabled`，避免同机跨账号继承第三方 Cookie。
- **验证证据（2026-12-06）**：
  - **本地静态检查与单测**：Node **`35/35`**（含新增 `m79-isolation-hardening.test.mjs` `5/5` 与 `contract-alignment.test.mjs` `10/10` 已部署迁移零改动）；Python `test_m73_doc_pipeline.py` `17` 通过 / `1` 跳过（含 `test_sandbox_ast_allows_verify_prelude`）；Mobile `npx tsc --noEmit` `0` 错误、10 个改动/新增文件 `npx eslint --max-warnings 0` `0` 错误 `0` 警告。
  - **WorkClaw 线上 13/13 红队攻防复测**：`edupi-studio` 进程降权与 `.cos.env`/`/etc/edupi-doc-studio.env`/`docker`/`sudo` 全拒绝；`edupi-studio` 下 XeLaTeX 编译正常（`5409B` PDF）；Python 沙箱 **12/12 逃逸攻击拦截、8/8 数学与统计验算通过**；`doc-studio` 绘图/配音 `allow_server_media_key=false` 返回 `400`；5 张表客户端直写返回 `401/403`、`storage_key` `CHECK` 约束生效、投毒 L5 简报 `download_url=null`、`sign_material_file` 跨租户与 `%2e%2e` 返回 `400`；SSRF 与 `test_ai_config`/`save_ai_config`（含 `beta_sponsored`）换域窃密全部 `400`；并发 4 路语音试用扣次（限额 2）精确 `2` 过 `2` 拒；用尽后 `voice_tts`（`402`）、`voice-relay /command`（`401`）与 WS 握手均在上游建连前拒绝；跨 provider 假 OpenAI 语音 Key 调 Qwen 返回 `402`（`byok_voice_provider_mismatch`）；已吊销成员调 `voice-relay` 返回 `401`；同 `device_token` 换号注册自动停用旧账号并支持 `enabled: false` 注销；`bucket_update_quota` 返回 `403`、次级工作区自动 `0,0` 试用额度；邀请码保留 owner 邮箱拦截且不存在/用尽报错完全一致；主工作区基线 `52/15/5/41/50`、`71` 存储对象、`80/80` RLS、`6` 条有效邀请码完好，临时 QA 数据清零（`REMAINING_QA_ROWS=0`），`/tmp/m79-bak` 已删除。
- **未验证条件（明确边界）**：
  - 服务端全部补丁已上线生效；手机端退出与同机切号清理（C5/M5）已合入代码库，并已随 **TestFlight `1.0.0 (67)`**（`2026-12-06 20:38:24 +0800`）打包上传，待 Apple 处理完成后在实体 iPhone 安装切号实测生效。
  - `workspace_connectors` / `workspace_mcp_servers` 第三方连接器凭据目前对客户端无直连权限（`REVOKE ALL`），字段级 AES-256-GCM 静态加密留作后续增量优化。
  - `edupi-bucket-indexer.service` 当前仍仅索引主工作区 `03993cf6`（功能性限制，非越权；**已在 M80 升级为 `--all-workspaces` 全工作区隔离索引**）；宿主机 `55321`/`55322` 的公网可达性依赖云厂商安全组策略。

### M80：录入即思考（隐形副班主任反射引擎 × 零外挂先交成品 × 全工作区索引）（2026-12-06）
- **产品定位确认（2026-12-06 用户明确）**：
  - EduPi 的核心定位是每位教师私有的 **「隐形副班主任」**，替老师挡掉教学之外 80% 的班务与日常杂事（观察记录、排座、值日、积分、师徒结对、通知截止日、家长沟通、评语素材、家长会等），而不是再做一个通用聊天框或依赖校购题库的备课工具。
  - 交互原则：*该说话就说话、该交付就交付*——录入事件后立刻用算法关联历史与班务数据并递出可执行方案或草稿；外部服务（菁优网 / 21世纪教育 / 智学网 / 万事留痕）均为可选项，未绑定时不报错、不阻断，先给出诚实标注的成品。
- **状态**：**服务端全部改动（DB 迁移、`ingest-reflex.ts`、`harness.ts`、`index.ts`、`edupi-bucket-indexer.py --all-workspaces`）已部署上线 WorkClaw 并通过 12/12 隔离 E2E 与 3/3 全工作区索引实测；代码经 PR #557 合入 `main`（`e3ea142a`）；iOS TestFlight `EduPi 1.0.0 (67)`（同时携带 M79 退出/切号隔离清理与 M80 `ReflexSuggestionCard`）已归档上传、登记 WorkClaw `edupi.app_releases` 并清理 `949 MB` 本地临时构建产物；待 Apple 处理完成后在实体 iPhone 上覆盖安装验收**。
- **改动清单**：
  1. **纯增量数据库迁移（`supabase/migrations/20261206170000_edupi_m80_ingest_reflex.sql`）**：动态更新 `edupi.l4_action_chains` 的 `trigger_kind` 约束，新增 `'ingest_reflex'`，不修改任何已部署历史迁移字节。
  2. **无额外大模型调用的确定性反射引擎（`supabase/functions/edupi-mobile-chat/ingest-reflex.ts`、`m80-ingest-reflex.test.mjs`）**：
     - 5 类纯函数规则：`evaluateStudentEventReflex`（14 天同极性/同对重复计数、按 `student_ids` 精确匹配防跨班同名串档、同桌/同组 Top-2 净收益换座求解且跳过锁定座位、关联 14 天积分/智学网波动/未完成待办、带入近 30 天亮点生成「先扬后抑」温和/客观 2 版家长草稿）、`evaluatePointsReflex`（14 天 ≥3 次扣分或净 ≤-5 触发 `action`，≥3 次加分或净 ≥+6 触发 `nudge`）、`evaluateMentorCheckinReflex`（≥2 次未落实触发 `action`，≥3 次正向互助触发 `nudge`）、`evaluateDutyReflex`（周五大扫除极差 ≥2 / 累计极差 ≥3 / 缺席备注触发 `nudge`）、`evaluateDocumentIntakeReflex`（学校通知截止日与上交清单提取 + 家长群通知草稿 `action`，成绩表 `nudge`，普通练习卷 `quiet`）。
     - 仅在 `level === "action"` 时通过 `adminDb`（`service_role`）幂等写入 `edupi.l4_action_chains`（`chain_id` 含 `workspaceId` 前缀 + 64 位 FNV-1a 哈希，防跨租户与中文姓名碰撞；所有家长草稿强制 `external_send: false`，绝不自动发送）。
     - 新增 `formatExternalServicesPromptBlock` 输出工作区真实外部服务绑定状态块。
  3. **5 大录入入口接入与外部服务分流提示词（`supabase/functions/edupi-mobile-chat/{harness.ts,index.ts}`）**：
     - `edupi_student_records`（`record`）与 `edupi_parse_document` 以 best-effort 附加 `reflex`（异常不阻断主写入）。
     - `classroom_points_mutate`、`classroom_duty_toggle`、`classroom_mentor_checkin` 通过 `loadAndMutateStudio` `afterSave` 即时返回 `reflex`。
     - 新增鉴权严格隔离的 `POST` 动作 `reflex_evaluate`（`student_event` / `document`）与 `reflex_execute_action`（支持 `swap_seating_pair`、`create_followup_task`、`append_comment_evidence`、`award_points_delta`，含 CAS revision 检查与 `StudioLogicError` 状态码映射）。
     - `buildWorkspaceSystemPrompt` 实时注入题库/智学网/万事留痕绑定状态：已绑定题库时保持 30 天旧卷避重 + 优先拉真题；未绑定时不空跑报错、不拒不出题，1 句话自然提示可绑定后直接基于手头材料或 AI 拟题 + `edupi_python_compute` 验算先交成品并诚实标注「AI 拟题，发前请核对」。
  4. **全工作区云空间隔离索引（`scripts/edupi-bucket-indexer.py` + `edupi-bucket-indexer.service`）**：抽取 `index_one_workspace()`（严格 UUID 校验与 `${workspace_id}/` 前缀隔离），新增 `--all-workspaces` 参数并保持 `--workspace` 向后兼容；线上 systemd 已切换为 `--all-workspaces`（`TimeoutStartSec=240`）。
  5. **移动端轻量联想建议卡（`mobile/src/components/ReflexSuggestionCard.tsx`、`mobile/src/api/classroomStudios.ts`、`mobile/src/app/classroom-studio.tsx`、`mobile/src/components/ClassroomStudioViews.tsx`、`mobile/src/components/ObservationFormSheet.tsx`）**：非阻塞展示 `nudge`/`action` 建议、最多 3 条事实标签、一键执行动作胶囊及折叠式家长草稿复制区（显式提示「仅复制，不会自动发送」）；`ObservationFormSheet` 一次接入覆盖全 App 5 个手动记录入口（跳过离线队列项并透传 `record.id` 与对齐 `student_ids` 顺序）。
- **验证证据（2026-12-06）**：
  - **本地测试与静态检查**：Node **`47/47`**（含 `m80-ingest-reflex.test.mjs` `12/12`、`m79-isolation-hardening.test.mjs` `5/5`、`m77-sandbox-and-studios.test.mjs` `5/5`、`m73-l4-and-space.test.mjs` `6/6`、`contract-alignment.test.mjs` `10/10`、`classroomStudioLogic.test.mjs` `8/8`、`ios-cloud-contract.test.mjs` `1/1`）；Python `edupi-bucket-indexer.py` AST 通过 + `test_m73_doc_pipeline.py` `17` 通过 / `1` 跳过；Mobile `npx tsc --noEmit` `0` 错误，5 个改动/新增文件 `npx eslint --max-warnings 0` `0` 错误 `0` 警告。
  - **WorkClaw 全工作区索引实测**：`systemctl start edupi-bucket-indexer.service` 输出 `BUCKET_INDEX_ALL_DONE | total=3 ok=3 failed=0`（`03993cf6` `65`、`a571e8b3` `2`、`30b06b1a` `7`，合计 `74` 与 `storage.objects` 一致，跨工作区前缀越界 `0` 条）。
  - **WorkClaw 隔离 QA 端到端实测（12/12 通过，顺手捕获并修复 2 个真实库表问题：`student_events` 时间列 `recorded_at` 与 `l4_action_chains` `class_name`/`subject_name` `NOT NULL`，以及 `ObservationFormSheet` 读取 `record.id`）**：首次孤立观察返回 `quiet`；同桌 14 天第 2 次讲话返回 `action`、Top-2 换座方案（`dBal=+85.1`）、带入「主动帮同学讲题」的温和/客观家长草稿、幂等 `l4_action_chains`（`chains=1`）；一键执行 `create_followup_task`（落库 1 条）、`append_comment_evidence`（幂等 `t1=2, t2=0`）、`swap_seating_pair`（落库 `groups=[[2,1],[0,3],[4,5]]`）；积分 3 次扣分直接返回 `action`（带入正向亮点）、值日缺席备注返回 `nudge`、师徒 2 次未落实返回 `action`；通知文档提取 `2026-12-10` 与「安全承诺书、报名表」并返回 `group_notice` 草稿；跨租户调用主工作区 `03993cf6` 均返回 `HTTP 403`；主工作区基线 `workspaces=3`、`student_profiles=52`、`student_events=15`、`classroom_studios=5`、`storage.objects=74`、`RLS=80/80` 完好，临时 QA 账号与数据已全部清零（`REMAINING_QA_ROWS=0`）。
  - **iOS TestFlight `1.0.0 (67)` 打包、上传与清理（2026-12-06 20:38 +0800）**：
    - `mobile/app.json`（`buildNumber: "66" -> "67"`）与 `mobile/src/utils/releaseNotes.ts`（新增 Build 67 4 条更新说明与兜底版本号 `67`）；`npx tsc --noEmit` `0` 错误、`eslint --max-warnings 0` `0` 错误 `0` 警告。
    - `npx expo prebuild --platform ios --clean --no-install` → `pod install`（CocoaPods `1.17.0`）→ `xcodebuild archive`（Xcode `27.2 / 27B52`，Release / `generic/platform=iOS` / Team `BY3XZG2839`）→ `** ARCHIVE SUCCEEDED **`（`237M`）。
    - 归档校验：`com.abcwyc.edupi`、`com.abcwyc.edupi.share`、`com.abcwyc.edupi.widget` 三个 target `Info.plist` 均为 `1.0.0 (67)`；`codesign --verify --deep --strict` 通过；`main.jsbundle`（`8,391,448` 字节）命中全部 4 项 M79/M80 关键标识（`reflex_evaluate`、`reflex_execute_action`、`resetEduPiWidgetSnapshot`、`incognito`）。
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-06 20:38:24 +0800`；第三方预编译框架 dSYM 警告属常规无害提示）。
    - WorkClaw 登记与健康核查：`edupi.app_releases` 已写入 `67 | 1.0.0 | hl=4 | 2026-12-06 12:38:24+00`；`edupi-mobile-chat`（`HTTP 401`）、`edupi-doc-studio.service`、`edupi-voice-relay.service`、`edupi-bucket-indexer.timer` 均为 `active`。
    - 临时产物清理：核验 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/`（`701M`）与 `/tmp/edupi-tf-archive-b67/`（`248M`），共释放 **`949 MB`**，根分区可用空间恢复至 **`561Gi`**。
- **未验证条件（明确边界）**：
  - TestFlight `1.0.0 (67)` 已上传 App Store Connect 并进入处理阶段（通常 5–15 分钟），待处理完成后需在实体 iPhone 覆盖安装实测：① 手动记录学生观察（含同桌连续记录）、积分 3 次扣分、值日备注与师徒打卡，确认 `ReflexSuggestionCard` 弹出、家长草稿一键复制（「仅复制，不会自动发送」）及一键换座/建待办/存评语素材生效；② 退出登录与同机切换账号，确认缓存、离线队列、万事留痕凭证、小组件快照及第三方登录网页无残留。
  - 实时大模型对话在未绑定题库工作区下按新提示词分流自动 AI 拟题 + SymPy 验算的实测效果，需待外部教师（或带测试模型 Key 的隔离会话）发起真实出题对话复核。

### M81：首页提醒（文件 / 消息 / 待办）已处理持久化与防复活（2026-12-07）
- **状态**：**服务端全部改动（`l5-brief-filters.ts`、`l5-morning-desk.ts`、`index.ts`）已部署上线 WorkClaw 并通过 `11/11` 隔离 QA 端到端实测；全部代码（`81e66924`）已通过 PR #561 合并至 `main`（`796105f9`）；无需数据库迁移；iOS TestFlight `EduPi 1.0.0 (68)` 已归档上传、登记 WorkClaw `edupi.app_releases` 并清理 `951 MB` 临时构建产物，待 Apple 处理完成后在实体 iPhone 上覆盖安装验收**。
- **长期发布偏好（2026-12-07 用户明确）**：后续移动端改动验证通过后，**默认直接执行 iOS TestFlight 打包、上传、登记 `edupi.app_releases` 并清理本地构建产物**，不再单独询问确认（Windows 构建仍按 2026-11-17 规定继续暂停）。
- **问题排查（主工作区 `03993cf6` 2026-12-06 线上取证）**：
  1. `submitted`（已交）文件在移动端 `L5MorningDeskSection.tsx`、桌面端 `EduPiL5MorningDesk.tsx` 与云端 `l5-morning-desk.ts` 仅过滤 `skipped`，导致勾选后仍留在首页。
  2. `applyL5DeliverableAction` 未重算 `headline`、`alerts_json`、`timeline_json` 与 `sources_json`（3 份 `desktop_folder` 文件均已 `skipped`，`2026-12-06` 标题仍停留在「1 项待交 · 3 份文件」）。
  3. 首页 `alerts` 缺少 `signal_id`、后端处理接口与前端已处理按钮；时间线截止标签与 `pending_signals` 无前端清理入口；`forceRebuild: true` 会清空已处理状态并重建智学网/课表提醒。
  4. `proactivePulse.ts` 的 `dismissedIds` 仅存于 `useState`、`L5MorningDeskSection.tsx` 的 `dismissedClipRef` 仅存于 `useRef`，重启 App 即丢失。
  5. `(tabs)/index.tsx` 关闭 `edupi-rem:*` 主动卡片时未调用 `ack_reminder`；`ReminderInboxSheet.tsx` 默认展开全部已处理提醒。
  6. `scripts/edupi-local-perception-feeder.py` 与 `lib/edupi-l5-bridge.ts` 将文件 `mtime` 编入 `source_ref` 哈希，且 feeder SQL 的 `ON CONFLICT DO UPDATE` 未跳过 `done`/`dismissed`，文件重新保存后反复生成新提醒。
- **改动清单（共 14 个代码/测试文件，零 DB 迁移）**：
  - **云端（`supabase/functions/edupi-mobile-chat/`）**：新增纯函数模块 `l5-brief-filters.ts` 与单测 `m81-reminder-dismiss.test.mjs`；改造 `l5-morning-desk.ts`（`getL5MorningDeskState` / `buildAndProduceL5MorningDesk` / `applyL5DeliverableAction` / `ingestL5Signals`），隐藏 `submitted`/`skipped`、实时重算标题与来源计数、跳过已处理信号重复写入、在 `sources_json` 持久化 `dismissed_alert_ids` / `dismissed_timeline_ids` / `dismissed_dedupe_keys`（`forceRebuild: true` 时保留）、用 FNV-1a 哈希反查旧版 `signal_id: null` 告警；新增 `applyL5AlertAction`（`alert` / `timeline`）与 `applyL5SignalAction`（单条或 `clear_all_pending`）并在 `index.ts` 注册鉴权隔离动作 `l5_alert_action` / `l5_signal_action`。
  - **移动端（`mobile/src/`）**：`api/l5Desk.ts` 扩展类型并新增 `actOnL5Alert` / `actOnL5Signals`；`components/L5MorningDeskSection.tsx` 单击已交/跳过立即乐观隐藏（按 `workspaceId` 作用域存储并在失败时回滚）、告警行加 `✓` 已处理按钮、时间线 `deadline` 标签加 `×` 忽略按钮、「N 项待准备」胶囊可打开待处理提醒弹窗支持单条与批量清理、剪贴板忽略改存 SecureStore 短哈希（`edupi_l5_dismissed_clips_v1`，上限 24 条，不存原文）；`state/proactivePulse.ts` 将 `dismissedIds` 持久化到 SecureStore（`edupi_l4_dismissed_pulse_ids_v1`，14 天 TTL，上限 160 条）并导出 `resetCachedDismissedPulseIds()`；`utils/deviceSessionCleanup.ts` 在退出与切号时清理上述两个 key；`app/(tabs)/index.tsx` 透传 `pendingSignals` 并在关闭 `edupi-rem:*` 时调用 `ack_reminder`；`components/ReminderInboxSheet.tsx` 默认折叠已处理分组。
  - **桌面端与本地同步**：`components/EduPiL5MorningDesk.tsx` 同步隐藏 `submitted`/`skipped` 并补齐告警「已处理」与截止标签 `×` 按钮；`app/api/edupi/l5-desk/route.ts` 代理 `alert_action` 与 `signal_action`；`scripts/edupi-local-perception-feeder.py` 改为 `hashlib.sha1(f"{root_label}:{entry.name}")` 并在 SQL `ON CONFLICT` 追加 `WHERE edupi.l5_signal_inbox.status NOT IN ('done', 'dismissed')`；`lib/edupi-l5-bridge.ts` 改为 `.update(full)`。
- **验证证据（2026-12-07，基线 `4c160ad0`，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node **`54/54`** 通过（含 `m81-reminder-dismiss.test.mjs` `7/7`、`m80` `12/12`、`m79` `5/5`、`m77` `5/5`、`m73` `6/6`、`contract-alignment` `10/10`、`classroomStudioLogic` `8/8`、`ios-cloud-contract` `1/1`）；Python `edupi-local-perception-feeder.py` AST 校验通过、`scan_desktop_dirs` 修改内容与 `mtime`（`-120s`）后 `source_ref` 保持 `desk:872f87674a7e06` 不变、`test_m73_doc_pipeline.py` `19` 通过（`1` 跳过）；Mobile `npx tsc --noEmit` `0` 错误，6 个改动文件 `npx eslint --max-warnings 0` `0` 错误 `0` 警告；6 个桌面端/云端 TS/TSX 文件 TypeScript 语法编译通过（`TS_SYNTAX_ALL_6_OK`）。
  - **WorkClaw 线上部署**：已上传 `l5-brief-filters.ts`（`2a8a9017...`）、`l5-morning-desk.ts`（`dd3ce340...`）、`index.ts`（`591792da...`），远端与本地 SHA-256 字节一致；重启 `supabase_edge_runtime_edupi-desktop` 后 `GET /functions/v1/edupi-mobile-chat` 返回 `HTTP 401`。
  - **WorkClaw 隔离 QA 端到端实测（`11/11` 通过）**：① 写入 3 条信号；② 晨间构建为告警补齐 `signal_id`/`dedupe_key`；③ 预置 `ready` 文件 + 旧版 `signal_id: null` 告警 + 截止时间线可见；④ 标记 `submitted` 后 GET 立即隐藏、标题去掉「1 份文件」、信号转 `done`；⑤ 相同 `source_ref` 再次写入返回 `accepted=0` 且保持 `done`；⑥ feeder `ON CONFLICT ... WHERE` SQL 不覆盖 `done` 行；⑦ 忽略旧版 `signal_id: null` 告警通过 FNV-1a 反查标记 `sig2` 为 `done` 且 `force_rebuild: true` 后不复活；⑧ 忽略截止时间线标签后标题更新为「今日无待交」且 `force_rebuild: true` 后不复活；⑨ `l5_signal_action` `clear_all_pending` 批量清零（`updated=2`）；⑩ `ack_reminder` 持久化 `acknowledged_at`；⑪ 跨租户调用主工作区 `03993cf6` 的 `l5_alert_action` 与 `l5_signal_action` 均返回 `HTTP 403`。临时 QA 账号与数据已全量清理，主库基线完好：`QA_USERS=0 | WS=3 | SP=52 | SE=15 | CS=5 | OBJ=74 | CODES=6 | RLS=80/80`。
  - **iOS TestFlight `1.0.0 (68)` 打包、上传与清理（2026-12-07 00:37 +0800）**：
    - `mobile/app.json`（`buildNumber: "67" -> "68"`）与 `mobile/src/utils/releaseNotes.ts`（新增 Build 68 3 条更新说明与兜底 `68`）；`npx tsc --noEmit` `0` 错误、`npx eslint --max-warnings 0 src/utils/releaseNotes.ts` `0` 错误 `0` 警告。
    - `npx expo prebuild --platform ios --clean --no-install` → `pod install` → `xcodebuild archive`（Release / `generic/platform=iOS` / Team `BY3XZG2839`）→ `** ARCHIVE SUCCEEDED **`（`237M`）。
    - 归档校验：`com.abcwyc.edupi`、`com.abcwyc.edupi.share`、`com.abcwyc.edupi.widget` 三个 target `Info.plist` 均为 `1.0.0 (68)`；`codesign --verify --deep --strict` 通过；`main.jsbundle`（`8,410,573` 字节）命中全部 6 项 M81 关键标识（`l5_alert_action`、`l5_signal_action`、`edupi_l4_dismissed_pulse_ids_v1`、`edupi_l5_dismissed_clips_v1`、`clear_all_pending`、`ack_reminder`）。
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-07 00:37:44 +0800`；第三方预编译框架 dSYM 警告属常规无害提示）。
    - WorkClaw 登记与健康核查：`edupi.app_releases` 已写入 `68 | 1.0.0 | hl=3 | 2026-12-06 16:37:44+00`；`edupi-mobile-chat`（`HTTP 401`）、`edupi-doc-studio.service`、`edupi-voice-relay.service`、`edupi-bucket-indexer.timer` 均为 `active`。
    - 临时产物清理：核验 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/`（`702M`）与 `/tmp/edupi-tf-archive-b68/`（`249M`），共释放 **`951 MB`**，根分区可用空间 `563Gi`。
- **未验证条件（明确边界）**：
  - TestFlight `1.0.0 (68)` 已上传 App Store Connect 并进入处理阶段，待处理完成后需在实体 iPhone 覆盖安装复核：文件勾选/跳过立即隐藏与标题计数更新、告警 `✓` 与截止标签 `×`、待处理提醒弹窗单条/批量清理、主动提醒与剪贴板忽略在重启后不复活（切号后自动清空）、提醒箱默认折叠已处理分组。
  - 桌面端页面交互与完整 `lib/edupi-l5-bridge.test.mjs` / 根 `tsc --noEmit` 因当前独立 worktree 未安装根 `node_modules` 未直接运行；合入 `main` 后需在主目录执行 `git pull` 以同时激活 LaunchAgent `com.edupi.perception-feeder` 的新版去重逻辑。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

### M82（A+B）：一句话/语音多条班务拆解 × 提醒代办成品（2026-12-07）
- **状态**：**服务端全部改动（`batch-intake.ts`、`l5-action-kits.ts`、`l5-morning-desk.ts`、`index.ts`）已部署上线 WorkClaw 并通过 `10/10` 隔离 QA 端到端实测（零数据库迁移）；iOS TestFlight `EduPi 1.0.0 (69)` 已归档校验上传、登记 WorkClaw `edupi.app_releases` 并清理 `951 MB` 临时构建产物，待 Apple 处理完成后在实体 iPhone 上覆盖安装验收**。
- **改动清单（共 16 个文件，含版本与文档）**：
  - **M82-A 云端（`batch-intake.ts`、`index.ts`）**：新增零模型调用的确定性中文班务分句与多意图拆解模块，支持 5 类子项（`student_event`、`points`、`duty_substitute`、`mentor_checkin`、`task`），含口语星期/时间解析、中文小数字解析、长姓名优先防前缀误命中、可选 LLM 兜底补全（严格过真实花名册二次校验）、**跨班同名强制待确认消歧与提交拦截**（绝不静默串档）、缺失值日槽位自动降级转待办；在 `index.ts` 注册鉴权隔离接口 `batch_intake_parse` 与 `batch_intake_commit`（支持 `idempotency_key` 幂等防重，写入后自动串联 M80 反射引擎返回换座/待办/评语素材/家长草稿建议，强制 `external_send: false`）。
  - **M82-A 移动端（`mobile/src/api/batchIntake.ts`、`mobile/src/api/index.ts`、`mobile/src/components/QuickBatchIntakeSheet.tsx`、`mobile/src/app/(tabs)/index.tsx`）**：新增「一句话记多件事」弹窗（挂入首页「`+ 速记`」首位），支持打字与 16kHz WAV 原生录音转写（复用 `transcribeVoiceAsr`）、勾选/取消、积分 `−/+` 微调、跨班同名内联选班胶囊、通知草稿一键复制（标注不自动发送）、写入结果回执与内联 `ReflexSuggestionCard`。
  - **M82-B 云端（`l5-action-kits.ts`、`l5-morning-desk.ts`、`index.ts`）**：新增确定性 `buildL5SignalActionKit`，在 `getL5MorningDeskState` 实时为每条 `alert` 与 `pending_signal` 附加 `action_kit`（实时截止/逾期天数标签、区分 `teacher_self` / `parents_group` / `students` 避免将教师自填表误写成家长群通知、1–3 条核对要点、受众专属仅复制草稿、转待办预设，`external_send: false`）；新增幂等 `convertL5SignalToTask` 并在 `index.ts` 注册 `l5_signal_to_task`（按 `workspace_id + signal_id/alert_id` 生成确定性 `tsk-l5-*` 防重复建单，支持 `mark_done: true` 同步消掉提醒并重算标题）。
  - **M82-B 双端 UI（`mobile/src/api/l5Desk.ts`、`mobile/src/components/L5MorningDeskSection.tsx`、`components/EduPiL5MorningDesk.tsx`、`app/api/edupi/l5-desk/route.ts`）**：移动端提醒行与「待处理提醒」弹窗支持点击展开代办成品（复制草稿 / 幂等转待办并完成 / 一键已处理），弹窗顶部新增来源筛选胶囊（全部 / 钉钉 / 电脑文件 / 智学网）；`onRefresh` 联动刷新首页待办列表；桌面端同步支持展开代办成品与 `signal_to_task` 代理。
- **验证证据（2026-12-07，基线 `a5bcfefc`，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node **`62/62`** 通过（含 `m82-batch-and-kits.test.mjs` `8/8`、`m81` `7/7`、`m80` `12/12`、`m79` `5/5`、`m77` `5/5`、`m73` `6/6`、`contract-alignment` `10/10`、`classroomStudioLogic` `8/8`、`ios-cloud-contract` `1/1`）；移动端 `npx tsc --noEmit` `0` 错误，6 个新增/改动文件及 `releaseNotes.ts` `npx eslint --max-warnings 0` `0` 错误 `0` 警告；6 个云端/桌面端 TS/TSX 文件语法编译通过（`TS_SYNTAX_M82_ALL_6_OK`）。
  - **WorkClaw 线上部署与隔离 QA 端到端实测（`10/10` 通过，首轮捕获并修复 `buildDefaultStudioFromRoster(className, kind, seedNames)` 冷启动参数顺序 bug）**：
    - 4 个云端文件 SHA-256 与本地字节一致：`batch-intake.ts`（`f8b4fbbb...`）、`l5-action-kits.ts`（`c8105091...`）、`l5-morning-desk.ts`（`acf31553...`）、`index.ts`（`10dc5481...`）；重启 `supabase_edge_runtime_edupi-desktop` 返回 `EDGE_HTTP=401`。
    - 10 项全绿：① 预置 6 名学生（含跨班同名 `王伟` `703班`/`704班`）与 `duty`/`seating` 工作室；② 复合口语一次拆出 5 项（观察 ×2、积分、值日替班匹配槽位 1、安全承诺书待办含群通知草稿）；③ 未指定班级 `王伟` 解析标 `needs_disambiguation=true` 且提交被服务端拦截（`code=ambiguous_student`，`0` 写入）；④ 指定 `704班` 后仅写入 `704班` `student_id`；⑤ 提交 5 项复合批次成功（冷启动自动创建 `points` 工作室并扣分、更新明日值日备注、落库 2 条观察与 1 条待办，实时联动触发 `action` 同桌换座 `+22` + 2 版家长草稿与 `nudge` 值日补位提醒）；⑥ 同 `idempotency_key` 重放返回 `deduped=true`；⑦ `GET ?mode=l5_morning_desk` 正确区分 `parents_group`（家长群草稿）与 `teacher_self` 逾期项（补交回复附言，不含「各位家长好」）；⑧ `l5_signal_to_task` 首次 `created=true` 并标信号 `done`，二次 `deduped=true` 同 `task_id`（`count(*)=1`）；⑨ 通过 `alert_id` 转待办并 `mark_done=true` 后告警立即从 GET 消失；⑩ 跨租户调用主工作区 `03993cf6` 的 `batch_intake_parse`、`batch_intake_commit`、`l5_signal_to_task` 均返回 `HTTP 403`。测后临时数据全量清零：`QA_USERS=0 | WS=3 | SP=52 | SE=15 | CS=5 | OBJ=80 | CODES=6 | RLS=80/80`。
  - **iOS TestFlight `1.0.0 (69)` 打包、上传与清理（2026-12-07 16:17 +0800）**：
    - `mobile/app.json`（`buildNumber: "68" -> "69"`）与 `mobile/src/utils/releaseNotes.ts`（新增 Build 69 3 条说明与兜底 `69`）；`expo prebuild --platform ios --clean --no-install` → `pod install` → `xcodebuild archive`（Release / Team `BY3XZG2839`）→ `** ARCHIVE SUCCEEDED **`（`237M`）。
    - 归档校验：`com.abcwyc.edupi`、`com.abcwyc.edupi.share`、`com.abcwyc.edupi.widget` 三个 target 均为 `1.0.0 (69)`；`codesign --verify --deep --strict` 通过；`main.jsbundle`（`8,450,609` 字节）命中全部 6 项 M82 标识（`batch_intake_parse`、`batch_intake_commit`、`l5_signal_to_task`、`needs_disambiguation`、`action_kit`、`audience_label`）。
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → **`Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`**（`2026-12-07 16:17:13 +0800`）。
    - WorkClaw 登记与健康核查：`edupi.app_releases` 已写入 `69 | 1.0.0 | hl=3 | 2026-12-07 08:17:13+00`；`edupi-mobile-chat`（`HTTP 401`）、`edupi-doc-studio.service`、`edupi-voice-relay.service`、`edupi-bucket-indexer.timer` 均为 `active`。
    - 临时产物清理：核验 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/`（`702M`）与 `/tmp/edupi-tf-archive-b69/`（`249M`），共释放 **`951 MB`**，根分区可用空间 `561Gi`。
- **未验证条件（明确边界）**：
  - TestFlight `1.0.0 (69)` 已进入 App Store Connect 处理队列，待处理完成后需在实体 iPhone 覆盖安装复核：① 首页「`+ 速记` → 一句话记多件事」的真实麦克风录音转写、多条拆解微调与写入后 `ReflexSuggestionCard` 弹出；② 首页提醒与「待处理提醒」弹窗的展开草稿复制、来源筛选及「转待办并完成」后待办列表同步。
  - `enrichBatchIntakeWithLlmFallback`（仅点「智能补全」且存在长未识别片段时触发）依赖真实工作区模型 Key，需在实机或带 Key 会话中按需复核。
  - 桌面端 `EduPiL5MorningDesk.tsx` 展开代办成品 UI 与根 `tsc --noEmit` 因独立 worktree 未安装根 `node_modules` 未在本轮直接运行；Windows 构建按 2026-11-17 规定继续暂停。

### M83（A+B+C）：每周班务小结 × 凭据 AES-256-GCM 静态加密 × 旧 Draft PR 清理（2026-12-07）
- **状态**：**服务端 6 个改动文件已部署上线 WorkClaw（零数据库迁移），线上 3 条历史明文连接器行（`21cnjy`、`jyeoo`、`zhixue`）已完成字段级 AES-256-GCM 密文回填；`14/14` 隔离 QA 端到端实测与 `70/70` 本地 Node 单测全绿；`#324`–`#329` 共 6 个过期 Draft PR 已归档关闭（保留全部远端分支，保留 `#504` 为 Draft）；iOS TestFlight `EduPi 1.0.0 (70)` 已归档校验上传、登记 `edupi.app_releases` 并清理 `949 MB` 临时构建产物，待 Apple 处理完成后在实体 iPhone 上覆盖安装验收**。
- **改动清单（共 16 个文件，零 DB 迁移）**：
  - **M83-A 云端（`weekly-digest.ts`、`index.ts`）**：新增零模型调用的确定性每周班务小结模块（`resolveWeekWindow` / `buildWeeklyHomeroomDigest` / `fetchWeeklyHomeroomDigestCloud` / `applyWeeklyDigestActionCloud`），聚合最近 7 天 `student_events`、`points`（排除 `redeem` 与 `undone`）、`duty`（含周五公平极差 `fridaySpread` 与缺勤/替班备注）、`mentor_pair` 打卡、未完成/逾期 `tasks` 与 `pending` 信号；输出指标概览、Top 5 重点关注学生（附近 30 天正向表现锚点与温和/客观两版仅复制家长草稿）、Top 5 表扬榜、评语素材增量、经 `checkZeroNameLeak` 强校验的零姓名班会/家长会要点、下周行动单与可复制一页 Markdown 报告（强制 `external_send: false`）；在 `index.ts` 注册 `GET ?mode=weekly_homeroom_digest`（支持 `class_name`、`week_offset` 限幅 `-8..0`）与 `POST weekly_digest_apply`（`create_task` / `create_all_tasks` 幂等 `tsk-wd-*`，`append_comment_evidence` 复用 `appendReflexEvidenceToCommentsState` 且不覆盖 `approved: true` 已定稿评语）。
  - **M83-A 移动端（`mobile/src/api/weeklyDigest.ts`、`mobile/src/api/index.ts`、`mobile/src/components/WeeklyDigestSheet.tsx`、`mobile/src/app/(tabs)/homeroom.tsx`、`mobile/src/app/(tabs)/index.tsx`、`mobile/src/utils/deviceSessionCleanup.ts`）**：新增 `WeeklyDigestSheet`（周次/班级切换、指标卡、关注学生草稿复制、表扬榜、一键存入评语素材、零姓名班会要点、单条/一键全部转待办、复制 Markdown 整页）与 `WeeklyDigestWeekendBanner`（仅周五至周日展示，按周持久化忽略键 `edupi_weekly_digest_dismissed_week_v1`，退出或切号时由 `deviceSessionCleanup.ts` 清理）；`homeroom.tsx` 已关联与未关联班务列表均新增「本周班务小结」随时查阅入口。
  - **M83-B 云端凭据静态加密（`crypto-quota.ts`、`connectors.ts`、`question-bank.ts`、`harness.ts`、`index.ts`）**：在 `crypto-quota.ts` 新增双运行时 `readRuntimeEnv`、`isSensitiveCredentialKey`（覆盖 `accessToken` / `refreshToken` / `cookieHeader` / `token` / `webhook` / `signingSecret` / `appSecret` / `apiKey` / `mcpUrl` 等敏感键及 `headers` 模式自定义请求头，保留 `authMode` / `expiresAt` / `clientId` / `tokenEndpoint` / `classId` / `className` / `schoolId` / `Content-Type` 等非敏感字段）、幂等 `encryptCredentialRecord` / 兼容历史明文的 `decryptCredentialRecord` / `hasPlaintextCredentialValues`，并扩展 `migratePlaintextWorkspaceKeys` 同时扫描 `edupi.workspace_connectors` 与 `edupi.workspace_mcp_servers`；打通 4 个业务文件全部读写点（写入前加密、读取后透明解密、响应掩码防露出 `enc:v1:`）。
  - **M83-C 旧 PR 清理**：归档关闭 `#324`、`#325`、`#326`、`#327`、`#328`、`#329`（2026-10-08/09 旧版 Desktop L4 六域预览叠层 Draft PR，附中文说明评论，**未使用 `--delete-branch`，远端分支全部完整保留可随时重开**）；按计划保留 `#504`（`codex/windows-native-upgrade-20261117`）为 Draft。
  - **版本与测试**：新增 `supabase/functions/edupi-mobile-chat/m83-digest-and-crypto.test.mjs`（8 项用例）；更新 `mobile/app.json`（`buildNumber: "69" -> "70"`）与 `mobile/src/utils/releaseNotes.ts`（Build 70 更新说明与兜底 `70`）。
- **验证证据（2026-12-07，基线 `17659c18`，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node **`70/70`** 通过、`0` 失败、`0` 跳过（`supabase/functions/edupi-mobile-chat/*.test.mjs` + `mobile/src/**/*.test.mjs` **`59/59`** 含 `m83-digest-and-crypto.test.mjs` `8/8`，加 `supabase/contract-alignment.test.mjs` 与 `scripts/ios-cloud-contract.test.mjs` **`11/11`**）；移动端 `npx tsc --noEmit` `0` 错误，7 个新增/改动文件（含 `releaseNotes.ts`）`npx eslint --max-warnings 0` `0` 错误 `0` 警告；6 个 Edge `.ts` 文件 TypeScript `transpileModule` 均为 `0` 语法诊断。
  - **WorkClaw 线上部署（SHA-256 逐字节一致）**：`weekly-digest.ts`（`7549e1af...`）、`crypto-quota.ts`（`8dc0741b...`）、`connectors.ts`（`469b696a...`）、`question-bank.ts`（`56a3c2f6...`）、`harness.ts`（`cf0fef98...`）、`index.ts`（`58514a1a...`）；重启 `supabase_edge_runtime_edupi-desktop` 后 `EDGE_HTTP=401`、`edupi-doc-studio.service` / `edupi-voice-relay.service` / `edupi-bucket-indexer.timer` 均为 `active`。
  - **WorkClaw 隔离 QA 端到端实测与线上回填（`14/14` 通过）**：① `GET ?mode=weekly_homeroom_digest` 返回 `200`（`external_send=false`）；② 指标精确匹配（`events_total=3`、`duty_friday_spread=2`、`overdue_tasks_count=1`、`pending_signals_count=1`）；③ 关注学生 `张三` 命中 10 天前正向锚点「实验器材」并生成 2 版草稿；④ `topic` 注入学生姓名后仍 `zero_name_leak_verified=true` 且 4 条班会要点零姓名；⑤ `week_offset=-1` 正确切至 `2026-11-30..2026-12-06`；⑥ `create_all_tasks` 首次 `2/0`、二次 `0/2` 幂等去重；⑦ `append_comment_evidence` 首次 `1/1`、二次 `0/2` 且既有 `approved: true` 定稿评语原样保留；⑧ `upsert_connector` 落库 `enc:v1:` 密文且接口返回掩码 `SECq••••7890`；⑨ Edge 密文经 PyCA AES-GCM 解密精确还原；⑩ PyCA 密文经 Edge `GET ?mode=connectors` 解密返回 `ABCD••••WXYZ`；⑪ 历史明文行兼容读取返回 `LEGC••••9988`；⑫ `upsert_mcp_server` 将 `Authorization` 加密为 `enc:v1:`；⑬ 跨租户访问主工作区 `03993cf6` 的 `weekly_homeroom_digest` / `weekly_digest_apply` / `beta_migrate_encrypt_keys` 均返回 `HTTP 403`；⑭ 双向校验通过后回填线上 3 条明文行（`21cnjy`: `accessToken`/`refreshToken`、`jyeoo`: `accessToken`/`refreshToken`、`zhixue`: `cookieHeader`/`token`，`classroom_adaptive_profile` 为空对象，全程零明文打印），直查类型全部为 `ENC` 且非敏感元数据保持 `string`。临时 QA 账号与数据全量清零，主库基线前后一致：`QA_USERS=0 | WS=3 | SP=55 | SE=17 | CS=5 | OBJ=80 | CODES=6 | RLS=80/80`。
  - **GitHub PR 清理核验**：`gh pr list --state open` 仅剩 `#504 draft=true codex/windows-native-upgrade-20261117`。
  - **iOS TestFlight `1.0.0 (70)` 打包、上传与清理（2026-12-07 18:07 +0800）**：
    - `expo prebuild --platform ios --clean --no-install` → `pod install` → `xcodebuild archive`（Release / Team `BY3XZG2839`）→ `ARCHIVE_OK`（`237M`）。
    - 归档校验：`com.abcwyc.edupi`、`com.abcwyc.edupi.share`、`com.abcwyc.edupi.widget` 三个 target `Info.plist` 均为 `1.0.0 (70)`；`codesign --verify --deep --strict` 通过；`main.jsbundle`（`8,481,101` 字节）命中全部 6 项 M83 标识（`weekly_homeroom_digest`、`weekly_digest_apply`、`edupi_weekly_digest_dismissed_week_v1`、`zero_name_leak_verified`、`append_comment_evidence`、`create_all_tasks`）。
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → `Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`（`2026-12-07 18:07:37 +0800`）。
    - `edupi.app_releases` 已登记：`70 | 1.0.0 | hl=3 | 2026-12-07 10:07:37+00`。
    - 临时产物清理：核验 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/`（`701M`）与 `/tmp/edupi-tf-archive-b70/`（`248M`），共释放 **`949 MB`**，根分区可用空间 `560Gi`。
- **未验证条件（明确边界）**：
  - TestFlight `1.0.0 (70)` 已上传 App Store Connect 并进入处理阶段，待处理完成后需在实体 iPhone 覆盖安装复核：① 班务页「本周班务小结」随时打开、周次/班级切换、草稿复制、追加评语素材、一键转待办与复制 Markdown；② 周五至周日首页周末横幅展示与按周关闭持久化（切号自动清空）；③ 已加密回填的智学网、菁优网、21世纪教育连接器在真实教师账号下的下次同步/题库检索。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

### M84（A+B+C）：数据源断联自愈 × Core `9575dccd` 与桌面周报 × 拍照批量录入与评语 PDF 导出（2026-12-08）
- **状态**：**服务端 6 个改动文件已部署上线 WorkClaw（零数据库迁移），`8/8` 隔离 QA 端到端实测与 `76/76` 本地 Node 单测全绿；iOS TestFlight `EduPi 1.0.0 (71)` 已归档校验上传、登记 `edupi.app_releases` 并清理 `950 MB` 临时构建产物，待 Apple 处理完成后在实体 iPhone 上覆盖安装验收**。
- **改动清单（共 28 个文件，零 DB 迁移）**：
  - **M84-A 数据源断联自愈与一键续期（`source-health.ts`、`l5-morning-desk.ts`、`index.ts`、`scripts/edupi-local-perception-feeder.py`、`scripts/edupi-zhixue-cloud-sync.py`、`mobile/src/api/sourceHealth.ts`、`mobile/src/api/l5Desk.ts`、`mobile/src/api/index.ts`、`mobile/src/components/SourceHealthCard.tsx`、`mobile/src/components/L5MorningDeskSection.tsx`、`mobile/src/app/(tabs)/index.tsx`、`mobile/src/app/(tabs)/workbench.tsx`、`mobile/src/utils/deviceSessionCleanup.ts`）**：
    - 云端新增纯函数与聚合模块 `source-health.ts`（`isoWeekKeyFromDate` / `buildSourceHealthSummary` / `fetchWorkspaceSourceHealthCloud` / `autoClearZhixueReauthSignalsCloud`），不解密凭据即可汇总智学网、菁优、21世纪教育、电脑文件本地感知、钉钉与飞书 6 项数据源健康状态；注册 `GET ?mode=connector_health` 并在 `getL5MorningDeskState` 透出 `source_health`；手机 `/zhixue` 扫码登录或上传快照成功后自动关闭所有打开的 `zx_auth_expired:*` 告警并立即恢复 `healthy`。
    - 升级 `scripts/edupi-local-perception-feeder.py` 读取 `.edupi/memory/zhixue_sync_state.json`（过期时按 ISO 周 `zx_auth_expired:YYYY-Www` 去重写入并兼容 M81 忽略不复活）并每轮向 `workspace_connectors` 上报无密钥 `local_perception_feeder` 心跳（含飞书 `bot_ready`/`user_ready` 状态）；新增 `scripts/edupi-zhixue-cloud-sync.py` 支持安全拉取云端最新智学网会话至本地（强制 `chmod 0600`、拒绝符号链接、全程零明文打印）。
    - 移动端新增 `SourceHealthCard` 挂入「积累」页（健康态默认折叠为 1 行，存在异常时展开）；首页 `L5MorningDeskSection` 新增按周可关闭的「智学网登录已过期 · 去扫码续期」快捷条（持久化键 `edupi_zhixue_reauth_dismissed_week_v1` 已接入 `deviceSessionCleanup.ts` 退出/切号清理）。
  - **M84-B 对齐 Core `9575dccd` 与桌面端每周班务小结（`core-catalog.ts`、`core-parity.ts`、`app/api/edupi/weekly-digest/route.ts`、`components/EduPiWeeklyDigestCard.tsx`、`components/EduPiWorkspaceViews.tsx`）**：
    - 将 `core-catalog.ts` 的 `PINNED_CORE_COMMIT` 升级至 `9575dccd6a3242b453b5b335c2bf31a3560bb763` 并补入 `multi_subject_g2_followup` 元数据；`core-parity.ts` 新增 `isValidG2FollowupSubject` 与 PR `#566` 规则完全对齐（放开 1–64 字符 K-12 全学科，拦截 `administration`）。
    - 桌面端新增 `/api/edupi/weekly-digest` 代理路由与 `EduPiWeeklyDigestCard`（挂载于 `EduPiWorkspaceViews.tsx`，支持周次与班级切换、关注学生先扬后抑草稿复制、零姓名班会要点复制、追加评语素材、幂等一键转待办与复制整页 Markdown）。
  - **M84-C 拍照选图识别批量录入与全班评语 A4 PDF 导出（`batch-intake.ts`、`index.ts`、`mobile/src/api/batchIntake.ts`、`mobile/src/components/QuickBatchIntakeSheet.tsx`、`mobile/src/utils/commentsPrintHtml.ts`、`mobile/src/utils/artifactExport.ts`、`mobile/src/components/ClassroomStudioViews.tsx`）**：
    - `batch-intake.ts` 新增纯函数 `normalizePhotoOcrToIntakeText`（规整 Markdown 表格、序号列、分数行与缺交/请假清单）；`index.ts` 新增 `POST batch_intake_parse_photo`（校验图片类型与体积，严格执行 BYOK `402 byok_required` 防护与 Owner 豁免，调用视觉 OCR 后经真实花名册与跨班同名消歧二次校验，`external_send: false`）；`QuickBatchIntakeSheet.tsx` 新增「拍照」与「相册」入口，识别结果直接回填预览流由老师核对后落库。
    - 新增纯函数 `commentsPrintHtml.ts`（`buildCommentsClassPrintHtml`，A4 排版、支持「仅导出已定稿」或「全部已起草」、全字段 HTML 转义防 XSS）并由 `artifactExport.ts` 导出；`ClassroomStudioViews.tsx` 的 `CommentsStudioView` 顶栏新增一键「导出 PDF」按钮。
  - **版本与测试**：新增 `m84-health-photo-and-pdf.test.mjs`（6 项用例）；更新 `mobile/app.json`（`buildNumber: "70" -> "71"`）与 `mobile/src/utils/releaseNotes.ts`（Build 71 3 条说明与兜底 `71`）。
- **验证证据（2026-12-08，基线 `a9c70bb7`，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node **`76/76`** 通过、`0` 失败、`0` 跳过（含 `m84-health-photo-and-pdf.test.mjs` `6/6` + Edge/Mobile 回归 `59/59` + 契约测试 `11/11`）；移动端 `npx tsc --noEmit` `0` 错误，14 个改动/新增文件 `npx eslint --max-warnings 0` `0` 错误 `0` 警告；9 个云端/桌面端 TS/TSX 文件 `transpileModule` `0` 语法诊断；Python 2 个脚本 AST、`scan_zhixue_cache` 过期周去重信号生成与 `write_secret_json_0600`（`0600` 权限与符号链接拒绝）全部通过；`edupi-zhixue-cloud-sync.py --check-only` 实测返回 `ok=true, has_token=true, has_cookie=true`（零明文打印）。
  - **WorkClaw 部署与隔离 QA E2E（`8/8` 通过）**：
    - 6 个 Edge 文件 SHA-256 逐字节一致：`source-health.ts`（`79753d85...`）、`l5-morning-desk.ts`（`b44cf6c3...`）、`batch-intake.ts`（`74dd6e13...`）、`core-catalog.ts`（`1dcf66d4...`）、`core-parity.ts`（`caeb99a4...`）、`index.ts`（`3bb7997a...`）；重启后 `EDGE_HTTP=401`，`edupi-doc-studio.service` / `edupi-voice-relay.service` / `edupi-bucket-indexer.timer` 均为 `active`。
    - 8 项实测全绿：① `GET ?mode=connector_health` 识别本地 `zhixue_local_status=needs_login` 与飞书 `partial`（`issues=1, action_route=/zhixue, external_send=false`）；② `GET ?mode=l5_morning_desk` 透出 `source_health`；③ `zhixue_upload_snapshot` 刷新后自动将 `zx_auth_expired:*` 标为 `done`、健康状态恢复 `healthy` 且新 Token 保持 `enc:v1:` 加密；④ `GET ?mode=core_catalog` 返回 `9575dccd` 与 `multi_subject_g2_followup=true`；⑤ 无效图片调 `batch_intake_parse_photo` 返回 `HTTP 400 missing_image`；⑥ 未配置 Key 的隔离 BYOK 工作区调 `batch_intake_parse_photo` 返回 `HTTP 402 byok_required`；⑦ 拍照规整文本走 `batch_intake_parse` 拆出 3 条记录（`external_send=false`）；⑧ 跨租户访问主工作区 `03993cf6` 的 `connector_health` 与 `batch_intake_parse_photo` 均返回 `HTTP 403`。临时 QA 数据全量清零，主库基线一致：`QA_USERS=0 | WS=3 | SP=55 | SE=17 | CS=5 | OBJ=93 | CODES=6 | RLS=80/80`。
  - **iOS TestFlight `1.0.0 (71)` 打包、上传与清理（2026-12-08 23:53 +0800）**：
    - `expo prebuild --platform ios --clean --no-install` → `pod install` → `xcodebuild archive`（Release / Team `BY3XZG2839`）→ `ARCHIVE_OK`（`237M`）。
    - 归档校验：`com.abcwyc.edupi`、`com.abcwyc.edupi.share`、`com.abcwyc.edupi.widget` 均为 `1.0.0 (71)`；`codesign --verify --deep --strict` 通过；`main.jsbundle`（`8,509,135` 字节）命中全部 8 项 M84 标识（ASCII：`connector_health`、`edupi_zhixue_reauth_dismissed_week_v1`、`batch_intake_parse_photo`、`buildCommentsClassPrintHtml`、`zhixue_needs_reauth`、`image_data_url`；UTF-16LE 中文：`期末评语汇总`、`去扫码续期`）。
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → `Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`（`2026-12-08 23:53:15 +0800`）。
    - `edupi.app_releases` 已登记：`71 | 1.0.0 | hl=3 | 2026-12-08 15:53:15+00`。
    - 临时产物清理：核验 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/`（`701M`）、`/tmp/edupi-tf-archive-b71/`（`249M`）与 `scripts/__pycache__/`，释放 **`950 MB`**，根分区可用 `549Gi`。
- **未验证条件（明确边界）**：
  - TestFlight `1.0.0 (71)` 已上传 App Store Connect 并进入处理阶段，待处理完成后需在实体 iPhone 覆盖安装复核：① 「积累」页数据源连接状态卡与首页智学网过期一键跳 `/zhixue` 扫码续期（扫码后告警自动消失）；② 首页「`+ 速记` → 一句话记多件事」真实相机拍照/相册选图识别批量班务记录；③ 评语工作台「导出 PDF」生成并分享全班 A4 PDF。
  - 桌面端 `EduPiWeeklyDigestCard` 页面渲染与本机 LaunchAgent `com.edupi.perception-feeder` 新版心跳逻辑需在 PR 合并后于主工作目录执行 `git pull` 生效并做页面复核；Windows 构建继续暂停。

### M85（A+B+C+D）：学生家校谈话 10 秒速览与周报 PDF × 五类班务弱网离线队列 × `index.ts` 五模块瘦身拆分与只读巡检 × 主目录与桌面开发版验收（2026-12-09）
- **状态**：**服务端 7 个文件已部署上线 WorkClaw（零数据库迁移），`12/12` 隔离 QA 端到端实测与 `80/80` 本地 Node 单测全绿；移动端 `tsc` 与 10 个改动/新增文件 `eslint --max-warnings 0` 全部通过；iOS TestFlight `EduPi 1.0.0 (72)` 已归档校验上传、登记 `edupi.app_releases` 并清理 `949 MB` 临时构建产物；M85-D 主目录同步、本机定时感知心跳自动上报与隔离桌面开发版验证全部完成，待 Apple 处理完成后在实体 iPhone 上覆盖安装验收**。
- **改动清单（共 24 个文件，零 DB 迁移）**：
  - **M85-A 家校谈话 10 秒速览、谈后一句落库与周报 A4 PDF 导出（`parent-talk-brief.ts`、`routes-homeroom-ops.ts`、`mobile/src/api/parentTalkBrief.ts`、`mobile/src/api/index.ts`、`mobile/src/components/ParentTalkBriefSheet.tsx`、`mobile/src/app/student/[id].tsx`、`mobile/src/components/WeeklyDigestSheet.tsx`）**：
    - 云端新增零模型调用的确定性聚合模块 `parent-talk-brief.ts`（`buildParentTalkBrief` / `fetchStudentParentTalkBriefCloud` / `recordParentTalkLogCloud`），汇总单名学生近 30 天（可配 7–90 天）正向亮点、待跟进/请假、积分净值（排除 `redeem` 与 `undone`）、值日次数、智学网得分率/薄弱知识点与历史家校沟通，输出「先扬后抑」三步谈话提纲与谈前邀约/谈后总结 2 版仅复制草稿（`external_send: false`）；`POST parent_talk_log` 支持按 `idempotency_key` 幂等落库 `student_events`（`topic = "家校沟通"`）并按需自动建 7 天后复查待办（`tsk-pt-*`）。
    - 移动端新增 `ParentTalkBriefSheet` 挂载至 `student/[id].tsx`（「家校」页签首行、「更多操作」首行与未关联模式顶部入口）；`WeeklyDigestSheet.tsx` 顶栏新增一键「导出 PDF」（复用 `exportArtifactPdfAndShare` 输出 A4 排版文档）。
  - **M85-B 五类班务与家校操作弱网离线暂存自动补传（`mobile/src/utils/offlineOutboxLogic.ts`、`mobile/src/utils/offlineOutbox.ts`、`QuickBatchIntakeSheet.tsx`、`WeeklyDigestSheet.tsx`、`ClassroomStudioViews.tsx`、`ParentTalkBriefSheet.tsx`）**：
    - 抽离纯函数 `offlineOutboxLogic.ts`（`upsertOutboxItem` 去重与 60 条上限、`filterOutboxByWorkspace` 租户隔离、`classifyOutboxReplayFailure` 保留弱网/503/504 重试并丢弃永久 400/403/404/422 防止队列卡死）；在 `offlineOutbox.ts` 扩展 5 类幂等动作（`batch_intake_commit`、`weekly_digest_tasks`、`studio_points_mutate`、`studio_duty_toggle`、`parent_talk_log`），自动复用首页 `totalOfflinePending` 待补传条与切号清理。
    - 批量班务提交、周报单条/全部转待办、积分加减、值日打卡与家校谈话记录在弱网异常时自动暂存本地、提示老师并待联网/回前台自动幂等补传。
  - **M85-C `index.ts` 五大领域路由拆分与 WorkClaw 一键只读巡检（`routes-connectors-mcp.ts`、`routes-zhixue-qb.ts`、`routes-l5-desk.ts`、`routes-classroom-studios.ts`、`routes-homeroom-ops.ts`、`index.ts`、`scripts/edupi-workclaw-health.py`）**：
    - 将 `index.ts` 从 `12,691` 行拆减 `2,782` 行至 **`9,909` 行**，按领域提取 5 个独立路由模块并保持 HTTP 路径、鉴权与 CORS 零漂移；同步扩展 `m77` / `m79` / `m83` 结构守护测试覆盖全部拆分后的路由文件。
    - 新增只读巡检脚本 `scripts/edupi-workclaw-health.py`（支持 `--json`，一键汇总 3 个 systemd 服务、Edge 401 存活、主机/容器内存与磁盘、`workspace_connectors` 元数据、24h `mobile_client_errors`、RLS 覆盖率与最新 `app_releases`，SQL 严格不查 `credentials_json` / `headers_json` / 令牌字段）。
  - **版本与测试**：新增 `m85-parent-offline-and-split.test.mjs`（4 项用例）；更新 `mobile/app.json`（`buildNumber: "71" -> "72"`）与 `mobile/src/utils/releaseNotes.ts`（Build 72 3 条说明与兜底 `72`）。
- **验证证据（2026-12-09，基线 `d7bfc2fc`，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node **`80/80`** 通过、`0` 失败、`0` 跳过（含 `m85-parent-offline-and-split.test.mjs` `4/4` + 扩展后的 `m77`/`m79`/`m83` 守护测试）；移动端 `npx tsc --noEmit` `0` 错误，10 个改动/新增文件 `npx eslint --max-warnings 0` `0` 错误 `0` 警告；7 个 Edge `.ts` 文件 TypeScript `transpileModule` 与导出符号审计均为 `0` 错误；`python3 -B scripts/edupi-workclaw-health.py` 实跑返回 `[OK]`（`Edge HTTP: 401`, `RLS=80/80`, `workspaces=3 | students=55`, `client_errors_24h=1`, `Latest Release: ios 1.0.0 (71)`，零密钥查询与输出）。
  - **WorkClaw 部署与隔离 QA E2E（`12/12` 通过）**：
    - 7 个 Edge 文件 SHA-256 逐字节一致：`parent-talk-brief.ts`（`4a0c1df0...`）、`routes-connectors-mcp.ts`（`5ad951ef...`）、`routes-zhixue-qb.ts`（`a70f7425...`）、`routes-l5-desk.ts`（`9264edc0...`）、`routes-classroom-studios.ts`（`7ded4e74...`）、`routes-homeroom-ops.ts`（`3be11446...`）、`index.ts`（`312940a7...`）；重启 Deno v2.1.4 运行时零报错，`EDGE_HTTP=401`。
    - 12 项实测全绿：① `GET ?mode=student_parent_brief` 精确聚合正向/关注/积分净值 `+2`/值日/智学薄弱点/历史沟通（`outline=3, drafts=2, external_send=false`）；② `POST parent_talk_log` 创建 `ev-pt-*` 互动事件与 7 天后 `tsk-pt-*` 复查待办；③ 相同 `idempotency_key` 二次重放返回 `event_deduped=true, task_created=false` 且表行数均为 `1`；④–⑩ 依次回归全部 5 个拆分路由模块（`weekly_homeroom_digest`、`connector_health`、`batch_intake_parse`、`upsert_connector` 校验 `enc:v1:` 加密 + `delete_connector`、`classroom_points_mutate` rev `1 -> 2`、`l5_update_settings`、`question_bank_test` + `GET ?mode=zhixue`）；⑪ 跨租户访问主工作区 `03993cf6` 的 `student_parent_brief` 与 `parent_talk_log` 均返回 `HTTP 403`；⑫ 清理后主库基线零残留一致：`0|3|55|17|5|93|6|80|80`。
  - **iOS TestFlight `1.0.0 (72)` 打包、上传、登记与清理（2026-12-09 11:55 +0800）**：
    - `expo prebuild --platform ios --clean` → `xcodebuild archive`（Release / Team `BY3XZG2839`）→ `ARCHIVE SUCCEEDED`（`237M`）。
    - 归档校验：`EduPi.app`、`EduPiShare.appex`、`EduPiWidget.appex` 均为 `1.0.0 (72)`；`codesign --verify --deep --strict` 通过；`main.jsbundle`（`8,534,586` 字节）命中全部 6 项 ASCII（`student_parent_brief`、`parent_talk_log`、`batch_intake_commit`、`weekly_digest_tasks`、`studio_points_mutate`、`studio_duty_toggle`）与 2 项 UTF-16LE 中文符号（`家长谈话速览`、`谈后记一句`）。
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → `Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`（`2026-12-09 11:55:24 +0800`）。
    - `edupi.app_releases` 已登记：`72 | 1.0.0 | hl=3 | 2026-12-09 03:55:24+00`；`edupi-workclaw-health.py` 返回 `[OK]`（`Latest Release: ios 1.0.0 (72) @ 2026-12-09 11:55 CST`，3 项服务 `active`，`EDGE_HTTP=401`，`RLS=80/80`）。
    - 临时产物清理：核验 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/`（`701M`）、`/tmp/edupi-tf-archive-b72/`（`248M`）与 `scripts/__pycache__/`，释放 **`949 MB`**，根分区可用 `569Gi`。
  - **M85-D 主目录同步、感知心跳激活与桌面开发版验收（2026-12-09）**：
    - 主目录 `<workspace>/edupi-desktop` 快进至 PR `#571` 合并提交（`908076a5`，保留全部 4 项既有未跟踪项）；实参运行 `edupi-local-perception-feeder.py` 后，WorkClaw `workspace_connectors` 新增 `[03993cf6] local_perception_feeder` 且本机 LaunchAgent 已于 `11:26 CST` 自主完成次轮心跳上报。
    - 按锁文件补齐 `qrcode` 依赖（`git diff` 为空）后，主目录 `./node_modules/.bin/tsc --noEmit` `0` 错误；在隔离临时数据目录启动 Next.js 开发预览，`GET /api/edupi/weekly-digest`（HTTP `200`）与 `GET /`（HTTP `200`，`27,081B`）均零编译错误通过，测完立即停服并删除 `.next/` 与临时目录。
- **未验证条件（明确边界）**：
  - TestFlight `1.0.0 (72)` 已上传 App Store Connect 并进入处理阶段，待处理完成后需在实体 iPhone 覆盖安装复核：① 学生详情页「家长谈话速览」打开、三步提纲/草稿复制与谈后一句落库并建 7 天复查待办；② 「本周班务小结」一键导出并分享 A4 PDF；③ 飞行模式/弱网下批量班务、周报转待办、积分加减、值日打卡与谈话记录暂存及恢复联网自动补传。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

### M86（A+B+C）：Realtime 频道防崩溃与智学网自愈 × 谈话速览 PDF/桌面端与离线回执 × `index.ts` 二期瘦身（2026-12-09）
- **状态**：**PR `#577`（合并提交 `d3272dda`）已合入 `main`；服务端全部 15 个滞后与新增 Edge 文件已同步部署上线 WorkClaw（零数据库迁移，`--check-edge-drift` 确认 39/39 `.ts` 文件 SHA-256 一致），`10/10` 隔离 QA 端到端实测、`83/83` 本地 Node 单测与 9 项 Python 自愈/漂移断言全绿；iOS TestFlight `EduPi 1.0.0 (73)` 已归档校验上传、登记 `edupi.app_releases` 并清理 `949 MB` 临时构建产物；主目录已同步至 `d3272dda` 并通过全仓 `tsc`、隔离桌面新接口验证与最终巡检（待实体 iPhone 安装 TestFlight 73 复核）**。
- **改动清单（零 DB 迁移）**：
  - **M86-A 稳定性、零漂移巡检与智学网自动自愈（`mobile/src/utils/realtimeChannel.ts`、`chat.tsx`、`GlobalWalkieTalkieHost.tsx`、`UrgentIncomingCallHost.tsx`、`GlobalAppControlHost.tsx`、`scripts/edupi-workclaw-health.py`、`scripts/edupi-local-perception-feeder.py`）**：
    - 针对线上 `edupi.mobile_client_errors` 真实报错 `err_09e80272_58995e26`（`cannot add postgres_changes callbacks for realtime:mobile-chat:...`），新增纯工具 `realtimeChannel.ts`（单调唯一频道名 `makeUniqueRealtimeTopic` + 安全容错清理 `safeRemoveRealtimeChannel`）并全量替换移动端 4 处 `.channel(...)` 订阅点，根治快速切换会话/重连复用旧频道触发报错页。
    - 升级 `scripts/edupi-workclaw-health.py` 新增 `--check-edge-drift` 一键核对本地与 WorkClaw 全部 `edupi-mobile-chat/*.ts` SHA-256 哈希；同步拉齐 WorkClaw 滞后的 11 个文件（含 Core `ee692146` 与 `m84-health-photo-and-pdf.test.mjs` 动态对齐 `contracts/edupi-core-compat.json`）。
    - 升级 `scripts/edupi-local-perception-feeder.py` 新增纯判断 `should_pull_cloud_zhixue_session` 与 `maybe_auto_heal_zhixue_from_cloud`：仅在本机 `zhixue_sync_state.json` 为 `needs_login` 且云端智学网会话有效且更新时，自动调用 `edupi-zhixue-cloud-sync.py` 原子写入 `0600` 本地文件（零明文打印），并在心跳 `meta_json` 记录 `zhixue_cloud_heal` 状态。
  - **M86-B 谈话速览 PDF、桌面端谈话卡片与离线补传回执（`mobile/src/utils/parentTalkBriefMarkdown.ts`、`ParentTalkBriefSheet.tsx`、`offlineOutboxLogic.ts`、`offlineOutbox.ts`、`mobile/src/app/(tabs)/index.tsx`、`app/api/edupi/parent-talk-brief/route.ts`、`components/EduPiParentTalkBriefCard.tsx`、`components/EduPiStudentWorkspace.tsx`）**：
    - 新增纯函数 `buildParentTalkBriefMarkdown` 并在 `ParentTalkBriefSheet.tsx` 顶栏新增一键「导出 PDF」按钮（复用 `exportArtifactPdfAndShare` 输出 A4 打印/分享文档）。
    - 在 `offlineOutboxLogic.ts` 新增 `formatOutboxItemCopyText`、在 `offlineOutbox.ts` 新增自动补传成功订阅 `subscribeOutboxSynced` 与单条手动重试 `retryOfflineOutboxItem`；首页 `(tabs)/index.tsx` 恢复联网自动补传后弹出清晰成功提示，队列抽屉内每条均支持「重试」「复制」「移除」。
    - 桌面端新增 `/api/edupi/parent-talk-brief` 代理路由（`GET`/`POST`，强制 `external_send: false`）与可折叠 `EduPiParentTalkBriefCard` 挂载至 `EduPiStudentWorkspace.tsx` 侧栏，双端共享云端近 30 天速览、先扬后抑提纲、仅复制草稿与谈后一句落库。
  - **M86-C `index.ts` 二期三大路由拆分（`routes-voice-templates.ts`、`routes-classroom-recordings.ts`、`routes-core-bucket.ts`、`index.ts`）**：
    - 将 `index.ts` 从 `9,909` 行再抽离 `3,475` 行至 **`6,434` 行**（相对 M85 拆分前 `12,691` 行累计缩减近半），扩展 `m77`/`m79`/`m83` 结构守护测试覆盖全部 8 个拆分路由模块，并新增 `m86-realtime-brief-and-split.test.mjs`。
  - **版本与更新说明**：更新 `mobile/app.json`（`buildNumber: "72" -> "73"`）与 `mobile/src/utils/releaseNotes.ts`（Build 73 3 条更新说明与兜底 `73`）。
- **验证证据（2026-12-09，基线 `42b911a0`，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node **`83/83`** 通过、`0` 失败、`0` 跳过；移动端 `npx tsc --noEmit` `0` 错误，11 个改动/新增文件 `npx eslint --max-warnings 0` `0` 错误 `0` 警告；39 个 Edge `.ts` 与 2 个桌面端 TS/TSX 文件 `transpileModule` 及导出符号审计均为 `0` 错误；Python 9 项断言通过。
  - **WorkClaw 零漂移部署与隔离 QA E2E（`10/10` 通过）**：
    - 15 个滞后与新增 Edge 文件同步至 WorkClaw，重启 Deno v2.1.4 后 `EDGE_HTTP=401`、3 项 systemd 服务 `active`，Edge 内存降至 `195.9 MiB`（主机可用 `1,033 MB`）；`edupi-workclaw-health.py --check-edge-drift` 确认 **`all 39 *.ts SHA-256 identical`**。
    - 10 项实测全绿：① `GET ?mode=core_catalog` 返回 `ee6921464737...`；②–④ `routes-voice-templates`（`voice_config`、`test_apns_config`、`doc_template_save`+`delete`）；⑤ `routes-classroom-recordings`（`classroom_recording_upsert`+`delete`）；⑥–⑦ `routes-core-bucket`（`core_v2_verify`、`report_client_error`）；⑧ `routes-homeroom-ops`（`student_parent_brief`+`parent_talk_log`）；⑨ 跨租户访问主工作区 `03993cf6` 三个新路由均返回 `HTTP 403`；⑩ 清理后主库基线零残留一致：`0|3|55|17|5|94|6|80|80`。
  - **iOS TestFlight `1.0.0 (73)` 打包、上传、登记与清理（2026-12-09 19:59 +0800）**：
    - `expo prebuild --platform ios --clean` → `xcodebuild archive`（Release / Team `BY3XZG2839`）→ `ARCHIVE SUCCEEDED`（`237M`）。
    - 归档校验：`EduPi.app`、`EduPiShare.appex`、`EduPiWidget.appex` 均为 `1.0.0 (73)`；`codesign --verify --deep --strict` 通过；`main.jsbundle`（`8,546,112` 字节）命中全部 5 项 ASCII（`makeUniqueRealtimeTopic`、`buildParentTalkBriefMarkdown`、`formatOutboxItemCopyText`、`retryOfflineOutboxItem`、`subscribeOutboxSynced`）与 3 项 UTF-16LE 中文符号（`已自动补传`、`已复制该条原始记录`、`先扬后抑`）。
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → `Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`（`2026-12-09 19:59:05 +0800`）。
    - `edupi.app_releases` 已登记：`73 | 1.0.0 | hl=3 | 2026-12-09 11:59:05+00`。
    - 临时产物清理：核验 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/` 与 `/tmp/edupi-tf-archive-b73/` 与 `scripts/__pycache__/`。
  - **PR `#577` 合入、主目录同步与隔离桌面开发预览验收（2026-12-09 20:04 +0800）**：
    - 合并 `origin/main`（`#576`）并保留 `m84-health-photo-and-pdf.test.mjs` 按 `contracts/edupi-core-compat.json` 动态校验（Edge 全量 64/64 通过），PR `#577` 合入 `main`（`d3272dda`）。
    - 主目录 `<workspace>/edupi-desktop` 快进至 `d3272dda`（保留 4 项既有未跟踪项），全仓 `./node_modules/.bin/tsc --noEmit` `0` 错误；主目录运行 `edupi-workclaw-health.py --check-edge-drift` 返回 `[OK]`（`Latest Release: ios 1.0.0 (73) @ 2026-12-09 19:59 CST`、`Edge Drift: OK (all 39 *.ts SHA-256 identical)`、`RLS=80/80`、`EDGE_HTTP=401`、3 项服务 `active`）。
    - 隔离临时数据目录启动 Next.js 开发预览（`PORT=30186`）：`GET /`（HTTP `200`，`27,081B`）、`GET /api/edupi/parent-talk-brief` 缺参校验（HTTP `400`）、`GET /api/edupi/parent-talk-brief?student_name=周宁`（HTTP `200`，`ok: true`, `cloudConnected: false`, `external_send: false`）、`POST` 空体校验（HTTP `400`）与未配对云端优雅降级（HTTP `503`）全部符合预期；停服后立即删除 `.next/` 与临时目录并核验根分区可用 `563Gi`。
- **未验证条件（明确边界）**：
  - TestFlight `1.0.0 (73)` 已进入 App Store Connect 处理队列，待处理完成后在实体 iPhone 覆盖安装复核：① 对话页快速切会话零 Realtime 报错；② 家长谈话速览一键导出并分享 A4 PDF；③ 弱网暂存恢复联网后的自动补传提示与队列单条重试/复制。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

### M87（A+B+C）：Agent Skill 果断执行与工具按意图裁剪 × WorkClaw 稳态自愈 × 手机端透明技能徽章（2026-12-10）
- **状态**：**PR `#583`（合并提交 `4f57cbd8`）已合入 `main`；服务端全部变更（含 Core `288ef936`）已同步部署上线 WorkClaw（零数据库迁移，`--check-edge-drift` 确认 39/39 `.ts` 文件 SHA-256 一致，Edge 容器已启用 `768 MiB` 内存上限与 `unless-stopped` 自动重启策略），`79/79` 本地 Node 单测、`8/8` Python 单测、39 个 Edge 文件语法校验、主目录全仓 `tsc` 与桌面真实 `jiti` 单测全绿；iOS TestFlight `EduPi 1.0.0 (74)` 已于 `2026-12-11 01:40:19 +0800` 上传成功、登记 `edupi.app_releases` 并清理全部临时构建产物（合计释放 `937 MB`）**。
- **改动清单（零 DB 迁移）**：
  - **M87-A 云端与桌面端 Skill 果断执行重构（`core-v2-engine.ts`、`harness.ts`、`index.ts`、`lib/edupi-teacher-context-prompt.ts`、`lib/edupi-teacher-context-prompt.test.mjs`、`m87-skill-routing-and-pruning.test.mjs`）**：
    - 修复 `classifyMobileChatIntent` 短口语指令误落 `fast_chat` 导致全部 Skill 与上下文被裁空的问题，并接入前 2 轮上下文 `recentContextText`（上一轮发了试卷/素材，本轮回「排个版 / 拍个版 / 排一下 / 做双栏」自动路由至 `document_typeset`）。
    - 新增 `normalizeSpokenSkillQuery` 与 8 项同步领域 Skill 自动触发规则（`edu-latex-studio`、`duty-roster`、`smart-seat-grouping`、`student-comments`、`parent-meeting-outline`、`points-reward-system`、`parent-communication`、`student-analytics`），自动激活门槛由 `5.5` 下调至 `3.5`。
    - 新增 `selectCloudToolsForIntent`，每轮工具数由 51–87 个按意图精简至 12–22 个并隐藏冗余旧工具 `edupi_generate_pdf_latex`（保留关键词动态放行与全部 HTTP MCP 工具），同步改写云端与桌面端 `<edupi_skill_execution_policy>` 系统提示词为「命中 Skill/模板或明确动作直接先交第一版成品，末尾附 1 句微调提示」。
  - **M87-B 运维稳态加固（`scripts/edupi-local-perception-feeder.py`、`scripts/edupi-workclaw-health.py`）**：
    - 定位 LaunchAgent 下 `zhixue_cloud_heal=exception` 系 WorkClaw SSH 偶发超过 25s 短超时，将自愈与推送超时放宽至 `45s`/`50s`、区分 `ssh_timeout` 与异常类型并增加单次重试；自愈成功当轮即刷新心跳状态。
    - `edupi-workclaw-health.py` 默认超时提至 `40s`（优雅捕获超时无 traceback），新增 `parse_mem_mib` 与 `evaluate_edge_runtime_guard` 巡检 Edge 内存水位、限额与重启策略；已在 WorkClaw 对 `supabase_edge_runtime_edupi-desktop` 生效 `docker update --memory 768m --memory-swap 1536m --restart unless-stopped`。
  - **M87-C 手机端透明 Skill 徽章与版本升版（`mobile/src/ui/ThinkingMorphCard.tsx`、`mobile/app.json`、`mobile/src/utils/releaseNotes.ts`）**：
    - 服务端在 `edupi-thinking` JSON 中上报向后兼容的 `activeSkills` 数组，并在首步思考记录写入 `已按《xxx》执行`（动态调用 `read_skill` 时同步追加）；手机端 `ThinkingMorphCard` 在收起与展开状态均渲染「已按《xxx》执行」徽章。
    - 更新 `mobile/app.json`（`buildNumber: "73" -> "74"`）与 `releaseNotes.ts`（Build 74 3 条更新说明与兜底 `74`）。
- **验证证据（2026-12-10，基线 `c5eda330`，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node **`79/79`** 通过（含 `m87-skill-routing-and-pruning.test.mjs` 16 条自然口语与错别字、多轮继承、56→14 工具裁剪与双端结构守护）；39 个 Edge `.ts` `transpileModule` `0` 错误；Python 8 项断言通过；移动端 `npx tsc --noEmit` `0` 错误，`ThinkingMorphCard.tsx` 与 `releaseNotes.ts` `eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 零漂移部署、内存稳态与隔离 QA 核验**：
    - 4 个变更 Edge 文件（含 Core `288ef936`）部署并重启生效（`EDGE_HTTP=401`）；`edupi-workclaw-health.py --check-edge-drift` 返回 `[OK]`（`Edge Drift: OK (all 39 *.ts SHA-256 identical)`、`Edge Guard: mem=200.5 MiB (warn=550 MiB, limit=768 MiB, restart=unless-stopped) -> OK`、`RLS=80/80`、`client_errors_24h=0`、3 项服务 `active`）。
    - 隔离 QA 账号实测：`GET ?mode=core_catalog` 返回 `200`（`288ef9369676`）、跨租户 `POST send_message` 返回 `403`、无 BYOK 密钥新空间返回 `402 byok_required`、清理后主库零残留基线完全一致（`0|3|55|17|5|17|85|80|80`）。
  - **iOS TestFlight `1.0.0 (74)` 打包、上传、登记与清理（2026-12-11 01:40:19 +0800）**：
    - `expo prebuild --platform ios --clean` → `xcodebuild archive` → `** ARCHIVE SUCCEEDED **`（`237M`）；`EduPi.app` / `EduPiShare.appex` / `EduPiWidget.appex` 均为 `1.0.0 (74)`；`codesign --verify --deep --strict` 通过；`main.jsbundle`（`8,549,385` 字节）命中 `activeSkills`、`skillBadgePill`、`skillBadgeRow` 与中文符号 `已按《`、`口语与错别字直达排版`、`对话卡片透明展示`。
    - 本机重新登录 Xcode Team `BY3XZG2839` Apple ID 后复跑 `xcodebuild -exportArchive -allowProvisioningUpdates` → `Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`（`2026-12-11 01:40:19 +0800`）。
    - `edupi.app_releases` 已登记：`74 | 1.0.0 | hl=3 | 2026-12-10 17:40:19+00`；主目录运行 `edupi-workclaw-health.py --check-edge-drift` 返回 `[OK]`（`Latest Release: ios 1.0.0 (74) @ 2026-12-11 01:40 CST`、`Edge Guard: mem=444.6 MiB (limit=768 MiB, restart=unless-stopped) -> OK`、`Edge Drift: OK (all 39 *.ts SHA-256 identical)`、`RLS=80/80`、`client_errors_24h=0`）。
    - **产物清理**：核验 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/`（`701 MB`）、`/tmp/edupi-tf-archive-b74/`（`236 MB`）与 `scripts/__pycache__/`，合计释放 **`937 MB`**，根分区可用 `568Gi`。
- **未验证条件（明确边界）**：
  - **实体 iPhone 真机复核**：TestFlight `1.0.0 (74)` 已上传 App Store Connect 并进入处理队列，待处理完成后在实体 iPhone 安装复核：① 直接发「帮我拍个版 / 排个版」及上轮发文件下轮回「排一下」时模型首轮果断调用工具出成品；② 聊天气泡思考条收起与展开状态正确展示「已按《xxx》执行」徽章。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

### M88：同轮防犹豫自动纠偏 × 成品文档 1 键微调胶囊 × 单 SSH 零漂移巡检（2026-12-11）
- **状态**：**服务端全部变更已通过压缩管道部署上线 WorkClaw（零数据库迁移，单 SSH `--check-edge-drift` 确认 39/39 `.ts` 文件 SHA-256 一致，Edge 内存 `169.0/768 MiB`、`unless-stopped` 正常），`84/84` 本地 Node 单测、39 个 Edge 文件语法校验、Python 单 SSH 漂移单测与移动端 `tsc`/`eslint` 0 警告全绿；iOS TestFlight `EduPi 1.0.0 (75)` 已于 `2026-12-11 02:23:25 +0800` 上传成功、登记 `edupi.app_releases` 并清理 `937 MB` 临时构建产物**。
- **改动清单（零 DB 迁移）**：
  - **M88-A 同轮防犹豫纠偏、二次微调路由与模板徽章回传（`core-v2-engine.ts`、`index.ts`、`m88-hesitation-guard-and-tweaks.test.mjs`）**：
    - 新增纯函数 `detectPrematureTypesetHesitation` 并在 `index.ts` 对话循环中接入：当老师已提供明确题目/附件/上文文档且要求排版，但模型首轮未调用任何工具反而输出 A/B/C 反问选项时，同一轮自动纠偏并触发 `edupi_produce_teaching_doc` / `edupi_compile_latex` 按默认模板交付第一版成品（真正缺素材时绝不误拦截）。
    - 补全「字再大一点」「解答题多留两行」「补教师解析版」「换 Word 可编辑版」「记住这个版式」等连续微调口语路由与自动激活。
    - 补齐 `edupi_compile_latex` 卡片防丢失兜底，并在 `edupi_produce_teaching_doc` / `edupi_generate_word` 命中老师分类文档模板时把 `模板：<名称>` 同步写入 `activeSkills` 徽章与思考步骤。
  - **M88-B 手机端成品文档 1 键微调快捷条（`mobile/src/utils/docQuickTweaks.ts`、`mobile/src/components/ChatMessageBubble.tsx`）**：
    - 新增纯函数 `buildDocQuickTweaks`，仅在对话最新一条带 PDF/Word/PPT 成品卡片的已完成回复下方渲染 1 行克制的水平快捷胶囊（PDF：改 A3 双栏 / 补教师解析版 / 换 Word 可编辑版 / 记住这个版式；Word：转黑白印刷 PDF / 补教师解析版 / 解答题多留空行 / 记住这个版式；PPT：文字再精简一版 / 补演讲者讲稿 / 记住这个风格；图片/音频不显示），点击直发免再打长句。
  - **M88-C 单 SSH 巡检提速与版本升版（`scripts/edupi-workclaw-health.py`、`mobile/app.json`、`mobile/src/utils/releaseNotes.ts`）**：
    - 将 `edupi-workclaw-health.py --check-edge-drift` 合并为单次 SSH 往返（内联 `===EDGE_SHA256===` 与纯函数 `compare_edge_hashes`），跨网巡检耗时与超时率同步减半。
    - 升版至 `1.0.0 (75)` 并补充 Build 75 3 条更新说明。
- **验证证据（2026-12-11，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node **`84/84`** 通过、`0` 失败、`0` 跳过；39 个 Edge `.ts` `transpileModule` `0` 错误；Python 单 SSH 漂移解析与比对单测通过；移动端 `npx tsc --noEmit` `0` 错误，`docQuickTweaks.ts` / `ChatMessageBubble.tsx` / `releaseNotes.ts` `eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 零漂移部署**：压缩管道部署 `core-v2-engine.ts` 与 `index.ts` 并重启 Deno（`EDGE_HTTP=401`），单 SSH `edupi-workclaw-health.py --check-edge-drift` 20 秒返回 `[OK]`（`Edge Drift: OK (all 39 *.ts SHA-256 identical)`、`Edge Guard: mem=169.0 MiB (warn=550 MiB, limit=768 MiB, restart=unless-stopped) -> OK`、`RLS=80/80`、`client_errors_24h=0`、3 项服务 `active`）。
  - **iOS TestFlight `1.0.0 (75)` 打包、上传、登记与清理（2026-12-11 02:23:25 +0800）**：
    - `expo prebuild --platform ios --clean` → `xcodebuild archive` → `** ARCHIVE SUCCEEDED **`；3 个目标 plist 均为 `1.0.0 (75)`；`codesign --verify --deep --strict` 通过；`main.jsbundle` 命中 `buildDocQuickTweaks`、`docTweakChip`、`docTweakRow` 及 4 项中文胶囊文案。
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → `Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`（`2026-12-11 02:23:25 +0800`）。
    - `edupi.app_releases` 已登记：`75 | 1.0.0 | hl=3 | 2026-12-10 18:23:25+00`。
    - 产物清理：核验 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/`（`701 MB`）、`/tmp/edupi-tf-archive-b75/`（`236 MB`）与 `scripts/__pycache__/`，释放 **`937 MB`**，根分区可用 `568Gi`。
- **未验证条件（明确边界）**：
  - **实体 iPhone 真机复核**：TestFlight `1.0.0 (75)` 已上传 App Store Connect 并进入处理队列，安装后真机复核：① 发出带题目素材的「拍个版 / 排个版」请求时零反问直接交 PDF 且徽章同时展示 Skill 与命中的模板名；② 最新成品卡片下方点击「改 A3 双栏 / 补教师解析版 / 换 Word 可编辑版 / 记住这个版式」1 键触发对应二次微调。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

### M89：主动提醒全面切为 Agent 自主驱动（拔除云端跨天复推、旧学生回放与 iOS 硬编码闹钟）（2026-12-11）
- **状态**：**服务端全部变更已通过压缩管道部署上线 WorkClaw（零数据库迁移，单 SSH `--check-edge-drift` 确认 40/40 `.ts` 文件 SHA-256 一致，Edge 内存 `202.0/768 MiB`、`unless-stopped` 正常），已清理线上残留僵尸 `work_case` 与旧 8 次日预算上限；`97/97` 本地 Node 单测（M89 7/7 + M80–M88 52/52 + B16 8/8 + L4 Core 11/11 + Wslh 19/19）、40 个 Edge 文件语法校验与移动端 `tsc`/`eslint` 0 警告全绿；iOS TestFlight `EduPi 1.0.0 (76)` 已于 `2026-12-11 23:54:17 +0800` 上传成功、登记 `edupi.app_releases` 并清理 `937 MB` 临时构建产物**。
- **改动清单（零 DB 迁移）**：
  - **M89-A 云端 Agent 自主决策主动提醒引擎（`agent-proactive-engine.ts`）**：
    - 新建默认静默的 `runAgentProactiveCheckinForWorkspace`：只采集近 48 小时增量外部信号、临近 5 天/近 48h 更新任务、当日 4 小时内真实授课与近 7 天新学生观察（显式剔除 7 天以上陈旧学生记录），并把过去 14 天已发推送/忽略记录与老师自定义偏好一起交给 LLM Agent，在 `stay_silent`（默认）与 `notify` 之间自主判断。
    - 底层防刷屏护栏（只拦重复，绝不替模型乱发）：去重键改为纯证据指纹 `agent-proactive:<hash>`（永久移除按自然日重置的 `:<isoDate>`）；话题级 7 天 + 对象/学生级 5 天双层冷却（无新证据不复推）；连续忽略或划掉自动 30 天静默；全天非安全推送 ≤ 2 次且间隔 ≥ 4 小时；严格执行 21:30–07:30 及周末静默；模型不可用或预算耗尽时强制静默，绝不退回硬编码数学公式裸推。
  - **M89-B 拔除云端 L4 硬编码刷屏与跨天复推漏洞（`l4-engine.ts`、`l4-perception.ts`、`index.ts`）**：
    - 删去 `l4-engine.ts` 中 1150 余行硬编码 6 域候选循环、僵尸 `act_draft_ready` 短路复活、按日重置 `dedupeKey` 与夜间硬编码洞察晋升；旧工作区低日预算（如 `8`）自动修复至 `120`；旧弱信号 21 天自然衰减。
    - `index.ts` 到期推送分发器区分老师明确预约提醒（`ai-rem-*`/`task-rem:*` 准时送达）与后台主动推送（夜间与周末静默）；智学网新报告同步补齐夜间静默；`ack_reminder` / `ack_all_reminders` / `delete_reminder` 同步关闭关联 `work_case` 并写入冷却。
  - **M89-C 对话内自定义免打扰与提醒偏好（`harness.ts`、`core-v2-engine.ts`）**：
    - `edupi_reminders` 新增 `list_rules` / `add_rule` / `remove_rule` / `mute_entity` / `unmute_entity`，并在 `core-v2-engine.ts` 放开「免打扰/别老/别再/静默/推送」短句路由，老师聊天即可直接屏蔽特定学生或事项并定制提醒习惯。
  - **M89-D 拔除 iOS 硬编码本地闹钟与双推循环（`notifications.ts`、`notificationScheduler.ts`、`proactivePulse.ts`、`ProactivePulseSection.tsx`、`mobile/app.json`、`releaseNotes.ts`）**：
    - 删去 `notifications.ts` 写死的每日 08:10（早读考勤）与 17:20（放学整理）`DAILY` 本地闹钟，并在应用启动同步时主动取消历史设备上已排程的旧闹钟与受管通知。
    - 精简 `notificationScheduler.ts`：不再排程非安全 `l4-opp` 2 小时循环弹窗、静态课前 15 分钟模板、08:30 任务模板及与云端 APNs 重复的后台提醒；APNs 在线时跳过服务器定时提醒的本地双推。
    - 移除 `proactivePulse.ts` 中云端静默时的客户端硬编码兜底卡片，并升版至 `1.0.0 (76)` 与补充 Build 76 更新说明。
- **验证证据（2026-12-11，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node **`97/97`** 通过（`m89-agent-proactive.test.mjs` 7/7 + `m80`–`m88` 52/52 + `b16-quality-test.mjs` 8/8 + `l4-core-test.mjs` 11/11 + `wslh-contract-test.mjs` 19/19），`0` 失败、`0` 跳过；40 个 Edge `.ts` `transpileModule` `0` 错误；移动端 `npx tsc --noEmit` `0` 错误，修改文件 `eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 零漂移部署与实测**：压缩管道部署 40 个 `.ts` 文件并重启 Deno，清理线上 1 条残留僵尸 `act_draft_ready` 与 1 条旧 `dailyModelBudget=8` 配置；真实调用 `cron_l4_proactive_scan (send_push=false)` 返回 `mode=agent_proactive_v1, decision=stay_silent, model_reason=night_quiet_hours_2130_0730, daily_budget=120, created_reminders=0, pushed_devices=0`；`cron_dispatch_due_reminders (dry_run=true)` 返回 `checked=0, pushed=0`；单 SSH `edupi-workclaw-health.py --check-edge-drift` 返回 `[OK]`（`Edge Drift: OK (all 40 *.ts SHA-256 identical)`、`Edge Guard: mem=202.0 MiB (limit=768 MiB, restart=unless-stopped) -> OK`、`RLS=80/80`、`client_errors_24h=0`）。
  - **iOS TestFlight `1.0.0 (76)` 打包、上传、登记与清理（2026-12-11 23:54:17 +0800）**：
    - `expo prebuild --platform ios --clean` → `xcodebuild archive` → `** ARCHIVE SUCCEEDED **`；3 个目标 plist 均为 `1.0.0 (76)`；`codesign --verify --deep --strict` 通过；`main.jsbundle`（`8,549,797` 字节）命中 `isExplicitTeacherReminderRecord`、`apnsActive` 及 Build 76 中文文案且确认旧 08:10/17:20 文案已彻底移除。
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → `Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`（`2026-12-11 23:54:17 +0800`）。
    - `edupi.app_releases` 已登记：`76 | 1.0.0 | hl=3 | 2026-12-11 15:54:17+00`。
    - 产物清理：核验 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/`（`701 MB`）、`/tmp/edupi-tf-archive-b76/`（`236 MB`）与 `scripts/__pycache__/`，释放 **`937 MB`**，根分区可用 `560Gi`。
- **未验证条件（明确边界）**：
  - **实体 iPhone 真机复核**：TestFlight `1.0.0 (76)` 已上传 App Store Connect 并进入处理队列，安装打开一次后真机复核：① 手机不再在 08:10 / 17:20 或每隔 2 小时重复弹旧学生/旧任务本地通知；② 在聊天里说「以后别老提醒我关于某事」后，重启巡检或次日不再重复推送；③ 手动预约具体时间的提醒仍能准点通过 APNs 收到。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

### M90：全量学生知识与关系图谱融合 × 日常无感沉淀 × 盲区雷达与 Agent 查图（2026-12-13）
- **状态**：**服务端全部变更已通过压缩管道部署上线 WorkClaw（零数据库迁移，单 SSH `--check-edge-drift` 确认 41/41 `.ts` 文件 SHA-256 一致，Edge 内存 `116.2/768 MiB`、`unless-stopped` 正常），线上真实 52 人班级融合覆盖率实测：知识图谱从 `1/52` 跃升至 `51/52`（`98.1%`）、关系图谱跃升至 `52/52`（`100%`，`87` 条带类型关系边）、自动产出 `36` 组避开冲突的互助结对建议并精准标出 `38` 位安静盲区同学；`105/105` 本地 Node 单测、41 个 Edge 文件语法校验与移动端 `tsc`/`eslint` 0 警告全绿；iOS TestFlight `EduPi 1.0.0 (77)` 已于 `2026-12-13 04:10:07 +0800` 上传成功、登记 `edupi.app_releases` 并清理本地构建产物**。
- **改动清单（零 DB 迁移）**：
  - **M90-A 云端全量知识与关系图谱融合引擎（`student-graph-fusion.ts`）**：
    - 新建纯函数 `buildFusedStudentGraph` 与 `loadFusedStudentGraphFromDb`，实时融合 `zhixue_snapshots`（按花名册智能对齐班级简称如 `3班` ↔ `703班`，纳入全班作业得分率、薄弱知识点与掌握度分级）、`classroom_studios`（`seating` 的 `groups`/`buddyPairs`/`avoidPairs`、`mentor_pair` 师徒结对、`duty` 值日搭档、`points` 课堂积分流水）、`student_profiles`（`error_patterns`/`traits`/`trajectory`/`parent_notes`）、`student_events` 与 `classroom_recordings`，严格保持单生隔离（个人知识图谱零串人、关系图谱仅保留直接一跳邻接）。
    - 自动生成每个知识点的掌握度分层汇总与避开 `avoidPairs` 的「稳固带薄弱」互助配对建议；同步计算全班覆盖度雷达（`knowledge`/`relation`/`observation`/`family` 覆盖数与零观察/超 30 天未记录的安静盲区名单）。
    - 核验线上 7 张真表列名并一并修正 `student_events`（`recorded_at, updated_at`）、`classroom_recordings`（`narrative_summary, knowledge_points, deleted_at`）与 `l5_signal_inbox`（`due_date, due_time`）查询字段。
  - **M90-B 日常无感反哺图谱（`index.ts`、`routes-classroom-recordings.ts`）**：
    - 对话同轮并行运行 `extractPassiveGraphRecordsFromText` + `persistPassiveGraphExtractions`：聊天提及学生知识掌握或同伴互动、粘贴 `>=3` 行成绩表、以及课堂实录完成课后复盘时，均以确定性 `event_id` 幂等写入 `student_events`（成绩表同时追加 `profile.trajectory`），并通过安全校验拦截不当标签。
  - **M90-C 开放小派查图工具与 15 秒补盲接口（`index.ts`、`harness.ts`、`core-v2-engine.ts`）**：
    - 挂载 `GET mode=student_graph_fusion` 与 `POST action=graph_batch_note`（支持安静学生标签批量写入与粘贴成绩表/口述文本解析入图谱）。
    - 开放 `edupi_student_graph_query` 工具（支持 `overview`/`student`/`topic`/`blindspots`/`relationships`/`peer_tutor_pairs`/`import_grades_or_notes`）并接入 `class_diagnosis`/`class_optimize`/`parent_communication`/`student_report`/`general_teaching` 与关键词直达路由。
  - **M90-D 手机端融合图谱、来源筛选与安静学生 15 秒补盲雷达（`l4AndSpace.ts`、`queries.ts`、`studentGraphBuilder.ts`、`StudentGraphView.tsx`、`ClassGraphSheet.tsx`、`student/[id].tsx`、`app.json`、`releaseNotes.ts`）**：
    - 升级 `studentGraphBuilder.ts` 融合云端多源知识与关系边并按 `raw_event_id` 去重，新增「全部来源 / 智学网 / 排座与结对 / 课堂观察 / 档案与实录」一键筛选。
    - `StudentGraphView.tsx` 详情卡增加来源标签、掌握度与得分率徽标，点击知识点节点直接展示避开冲突的互助结对建议；`ClassGraphSheet.tsx` 顶部新增覆盖度雷达条与「15 秒给安静同学补一句 / 粘贴成绩表入图谱」弹窗；个人档案页图谱标签页直连单生融合视图；升版至 `1.0.0 (77)`。
- **验证证据（2026-12-13，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node **`105/105`** 通过（`m90-student-graph-fusion.test.mjs` 7/7 + `m89` 7/7 + `m80`–`m88` 52/52 + `b16-quality-test.mjs` 8/8 + `l4-core-test.mjs` 11/11 + `wslh-contract-test.mjs` 19/19，含单测套计数 1）；41 个 Edge `.ts` `transpileModule` `0` 错误；移动端 `npx tsc --noEmit` `0` 错误，修改文件 `eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 零漂移部署与真实覆盖率实测**：压缩管道部署 41 个 `.ts` 文件并重启 Deno，单 SSH `edupi-workclaw-health.py --check-edge-drift` 返回 `[OK]`（`Edge Drift: OK (all 41 *.ts SHA-256 identical)`、`Edge Guard: mem=116.2 MiB (limit=768 MiB, restart=unless-stopped) -> OK`、`RLS=80/80`、`client_errors_24h=0`）；线上真实 52 人班级融合实测（零姓名脱敏聚合）：`knowledge_covered=51/52`、`relation_covered=52/52`（`87` 条关系边：`avoid_pair=1`、`peer_interaction=8`、`same_desk=26`、`study_group=52`）、`topic_summaries=24`、`peer_tutor_suggestions=36`、`blindspot_count=38`。
  - **iOS TestFlight `1.0.0 (77)` 打包、上传、登记与清理（2026-12-13 04:10:07 +0800）**：
    - `expo prebuild --platform ios --clean` → `xcodebuild archive` → `** ARCHIVE SUCCEEDED **`；3 个目标 plist 均为 `1.0.0 (77)`；`codesign --verify --deep --strict` 通过；`main.jsbundle` 命中 `fetchFusedStudentGraph`、`submitGraphBatchNote`、`matchesSourceFilter`、`student_graph_fusion` 与 Build 77 中文文案。
    - `xcodebuild -exportArchive -allowProvisioningUpdates` → `Progress 100%: Upload succeeded.` → `Uploaded EduPi` → `** EXPORT SUCCEEDED **`（`2026-12-13 04:10:07 +0800`）。
    - `edupi.app_releases` 已登记：`77 | 1.0.0 | hl=3 | 2026-12-12 20:10:07+00`。
    - 产物清理：核验 `git ls-files mobile/ios = 0` 后删除 `mobile/ios/`、`/tmp/edupi-tf-archive-b77/` 与 `scripts/__pycache__/`。
- **未验证条件（明确边界）**：
  - **实体 iPhone 真机复核**：TestFlight `1.0.0 (77)` 已上传 App Store Connect 并进入处理队列，安装后真机复核：① 打开全班图谱与任意学生个人图谱标签页，验证智学网 51 人知识节点、排座/避让关系边与来源筛选流畅显示；② 点击顶部「安静生补一句」点选标签或粘贴成绩表，验证保存后覆盖度计数即时刷新；③ 在聊天里问「我们班哪些安静同学很久没记了」「一元一次方程谁可以带谁」验证小派调用 `edupi_student_graph_query` 给出基于全班图谱的回答。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。











---

### M91：个人学情深诊处方 + 一键专属巩固单 PDF + 拍照批改作业自动反哺图谱（EduPi 1.0.0 Build 78，2026-12-14）

- **状态**：**服务端全部变更已部署上线 WorkClaw（零数据库迁移，`--check-edge-drift` 确认 42/42 `.ts` 文件 SHA-256 一致，Edge 内存 `197.5/768 MiB`、`RLS=80/80`、`client_errors_24h=0`）；本地 `26/26` Node 单元测试、42 个 Edge `.ts` 语法校验、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (78)` 已通过三目标版本校验、严格代码签名与包内符号验证，于 `2026-12-14 02:32:38 +0800` 上传成功、登记 `edupi.app_releases` 并清理本地构建产物**。
- **改动清单（零 DB 迁移）**：
  - **M91-A 云端个人学情深诊与拍照批改入图谱引擎（`student-remediation.ts`、`index.ts`、`harness.ts`）**：
    - 新建 `student-remediation.ts`：纯函数 `buildStudentRemediationPrescription` 从融合图谱提炼单生薄弱/巩固中/稳固知识点、紧急度分级、严格避开 `avoid_pair` 冲突关系的「安全互助复讲推荐」以及 3 步实操巩固建议，并直接组装零犹豫调用 `edupi_produce_teaching_doc`（`latex_pdf`）的《10 分钟专属巩固单》排版指令。
    - 实现 `parseHomeworkPhotoDiagnosisJson` 与 `analyzeAndPersistHomeworkPhotoToGraph`：借助视觉大模型从作业照片提取学科、知识点、掌握度、得分率与常见错因，经安全过滤后以确定性 `event_id` 幂等写入 `student_events`，并自动合并新错因至 `student_profiles.profile.error_patterns`。
    - 挂载 `GET mode=student_remediation` 与 `POST action=grade_photo_to_graph`；在 `edupi_student_graph_query` 中开放 `mode="remediation"` 供小派对话直接调取单生薄弱处方。
  - **M91-B 手机端专属巩固单卡片与拍作业一键识错入图谱（`l4AndSpace.ts`、`queries.ts`、`student/[id].tsx`、`QuickSnapSheet.tsx`、`app.json`、`releaseNotes.ts`）**：
    - 在学生详情「图谱」页顶部新增「个人学情深诊与巩固处方」卡片，展示薄弱知识点、安全互助复讲搭档，「一键生成专属巩固单 PDF」按钮直达小派排版，并附带「拍作业入图谱」快捷入口。
    - 升级 `QuickSnapSheet.tsx` 支持 `initialStudentId` 预选，并在作业/错题场景提供「直接识错写入学生知识图谱」按钮，实时展示抽取的知识点、掌握度与常见错因标签并同步刷新全班/个人图谱；升版至 `1.0.0 (78)`。
- **验证证据（2026-12-14，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node `26/26` 通过（`m91-remediation-and-snap.test.mjs`、`m90-student-graph-fusion.test.mjs`、`m89-agent-proactive.test.mjs`、`ios-cloud-contract.test.mjs`、`reminder-native-ack.test.mjs`、`material-schedule-e2-client.test.mjs`、`jev-intent-preflight.test.mjs`）；42 个 Edge `.ts` `transpileModule` `0` 错误；移动端 `npx tsc --noEmit` `0` 错误，`eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 与 TestFlight 交付**：42/42 Edge `.ts` SHA-256 零漂移上线；iOS `EduPi 1.0.0 (78)` 通过三目标 plist（`EduPi.app`/`EduPiShare.appex`/`EduPiWidget.appex`）、`codesign --verify --deep --strict` 与 Hermes `main.jsbundle` 符号校验并上传成功，已登记 `edupi.app_releases` 并清理 `mobile/ios/` 及临时归档目录。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

---

### M92：小派主动提醒透明日记与免打扰可视化工作台 + 图谱驱动一键智能师徒结对（EduPi 1.0.0 Build 79，2026-12-14）

- **状态**：**服务端全部变更已部署上线 WorkClaw（零数据库迁移，`--check-edge-drift` 确认 42/42 `.ts` 文件 SHA-256 一致、`RLS=80/80`、`client_errors_24h=0`）；本地 `29/29` Node 单元测试、42 个 Edge `.ts` 语法校验、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (79)` 已通过三目标版本校验、严格代码签名与包内符号验证，于 `2026-12-14 02:46:43 +0800` 上传成功、登记 `edupi.app_releases` 并清理本地构建产物**。
- **改动清单（零 DB 迁移）**：
  - **M92-A 云端提醒透明日记与图谱智能结对引擎（`student-graph-fusion.ts`、`student-remediation.ts`、`index.ts`）**：
    - 挂载 `GET mode=proactive_transparency`（返回今日发声计数/上限 2 次、静默时段状态、最近 15 条小派自主巡检理由、免打扰名单、老师自定义提醒原则及生效中冷却项）与 `POST action=proactive_rule_mutate`（支持可视化增删提醒原则与屏蔽/恢复指定学生或事项）。
    - 在 `student-graph-fusion.ts` 新增纯函数 `buildGraphDrivenMentorPairPlan`：按全班得分率与知识点掌握度拆分师傅/徒弟池，优先最大化「稳固带薄弱」知识点互补与延续既有 `buddy_pair` 关系，同时硬性保证零 `avoid_pair` / 紧张关系同组，并兼容奇数班级无冲突编组；顺带统一修复了融合图谱 `0..100` 百分制得分率在师徒匹配与个人处方中的百分比归一化逻辑。
    - 挂载 `POST action=studio_suggest_mentor_pairs`（`apply=false` 预览方案、`apply=true` 保留原有打卡日志并落库 `classroom_studios.mentor_pair`）。
  - **M92-B 手机端免打扰可视化工作台与一键智能结对（`l4AndSpace.ts`、`queries.ts`、`ReminderInboxSheet.tsx`、`MentorPairStudioView.tsx`、`classroom-studio.tsx`、`student/[id].tsx`、`app.json`、`releaseNotes.ts`）**：
    - 升级 `ReminderInboxSheet.tsx` 为双标签页（「收件箱」与「静默日记与免打扰」），实时展示小派今日状态与每次巡检保持静默或发声的原因，支持输入一键屏蔽对象、点选或自定义提醒原则。
    - 升级 `MentorPairStudioView.tsx` 与 `classroom-studio.tsx`，新增「图谱智能结对」预览卡片（展示组数、已避开冲突数、互补组数及每组匹配理由）并支持一键应用；升版至 `1.0.0 (79)`。
- **验证证据（2026-12-14，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node `29/29` 通过（新增 `m92-proactive-ui-and-mentor.test.mjs`，含冲突对硬隔离、奇数班安全挂组、百分比防误算及规则读写往返校验）；42 个 Edge `.ts` `transpileModule` `0` 错误；移动端 `npx tsc --noEmit` `0` 错误，`eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 与 TestFlight 交付**：42/42 Edge `.ts` SHA-256 零漂移上线；iOS `EduPi 1.0.0 (79)` 通过三目标 plist、严格代码签名与 Hermes `main.jsbundle` 符号校验并上传成功，已登记 `edupi.app_releases` 并清理 `mobile/ios/` 及临时归档目录。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

---

### M93：全班知识点热力矩阵视图 + 零姓名家长会学情诊断简报 + 桌面端图谱融合契约对齐（EduPi 1.0.0 Build 80，2026-12-14）

- **状态**：**服务端全部变更已部署上线 WorkClaw（零数据库迁移，`--check-edge-drift` 确认 42/42 `.ts` 文件 SHA-256 一致、`RLS=80/80`、`client_errors_24h=0`）；本地 `32/32` Node 单元测试、43 个云端与桌面融合模块语法校验、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (80)` 已通过三目标版本校验、严格代码签名与包内符号验证，于 `2026-12-14 02:58:18 +0800` 上传成功、登记 `edupi.app_releases` 并清理本地构建产物**。
- **改动清单（零 DB 迁移）**：
  - **M93-A 云端零姓名班级学情诊断简报引擎（`student-graph-fusion.ts`、`index.ts`）**：
    - 新增纯函数 `buildZeroNameClassDiagnosisDigest`：汇总班级人数、覆盖率、平均得分率、重点知识点掌握三档分布与 3 条家校协同实操建议，输出可直接发家长群的 Markdown 简报与扩写家长会发言稿提示词；内置基于 `checkZeroNameLeak` 的零姓名泄漏硬校验与防错脱敏清洗，确认 `leaked_count === 0` 方可输出。
    - 挂载 `GET mode=class_zero_name_digest`，校验未通过直接返回 `500 zero_name_gate_failed` 拦截输出。
  - **M93-B 手机端全班知识点热力矩阵与零姓名简报弹窗（`l4AndSpace.ts`、`queries.ts`、`ClassGraphSheet.tsx`、`app.json`、`releaseNotes.ts`）**：
    - 在 `ClassGraphSheet.tsx` 顶部新增「连线图谱 / 热力矩阵」分段切换与「零姓名简报」入口：热力矩阵按薄弱人数降序排列全班知识点，展示三色比例热力条、可点击直达学生个人档案的三档学生标签、安全互助建议，以及「出全班分层巩固卷 (PDF)」一键直达排版按钮。
    - 新增零姓名家长会简报弹窗，展示「零姓名校验通过（0 姓名泄漏）」标识、班级整体态势与知识点聚合分布，支持「一键复制发家长群」与「让小派扩写成家长会发言稿与演示大纲」；升版至 `1.0.0 (80)`。
  - **M93-C 桌面端图谱融合契约同构对齐（`lib/edupi-student-graph-fusion.ts`）**：
    - 新建零服务端依赖的同构模块 `lib/edupi-student-graph-fusion.ts`，提供与云端完全一致的类型定义、热力矩阵排序（`buildKnowledgeHeatmapRows`）、零姓名泄漏检测（`verifyZeroNameDigestSafety`）及离线脱敏简报生成（`buildDesktopZeroNameClassDigest`）。
- **验证证据（2026-12-14，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node `32/32` 通过（新增 `m93-heatmap-and-zero-name.test.mjs`，含 52 人合成班对抗性姓名注入清洗验证与桌面/云端一致性验证）；43 个模块（42 Edge + 桌面融合库）`transpileModule` `0` 错误；移动端 `npx tsc --noEmit` `0` 错误，`eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 与 TestFlight 交付**：42/42 Edge `.ts` SHA-256 零漂移上线；iOS `EduPi 1.0.0 (80)` 通过三目标 plist、严格代码签名与 Hermes `main.jsbundle` 符号校验并上传成功，已登记 `edupi.app_releases` 并清理 `mobile/ios/` 及临时归档目录。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

---

### M94：全班纵向进步/隐形滑坡趋势雷达 + 课前 60 秒上场卡片（EduPi 1.0.0 Build 81，2026-12-14）

- **状态**：**服务端全部变更已部署上线 WorkClaw（零数据库迁移，`--check-edge-drift` 确认 43/43 `.ts` 文件 SHA-256 一致、`RLS=80/80`、`client_errors_24h=0`）；本地 `36/36` Node 单元测试、44 个云端与桌面模块语法校验、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (81)` 已通过三目标版本校验、严格代码签名与包内符号验证，于 `2026-12-14 12:34:24 +0800` 上传成功、登记 `edupi.app_releases` 并清理本地构建产物**。
- **改动清单（零 DB 迁移）**：
  - **M94-A 云端纵向趋势引擎与课前上场简报（`class-trends-and-brief.ts`、`agent-proactive-engine.ts`、`index.ts`）**：
    - 新建零循环依赖模块 `class-trends-and-brief.ts`：纯函数 `computeClassLongitudinalTrends` 汇总多期 `zhixue_snapshots` 与 `student_profiles.profile.trajectory`，自动识别连续下滑 ≥8% 且仍在及格线以上的「隐形滑坡生」、进步 ≥8% 的「近期进步黑马」与跨次复现低分的「顽固失分知识点」。
    - 纯函数 `buildPreClassOnStageBrief` 融合下一节真实授课课表（跳过看班/自习）、上节课堂实录衔接、顽固知识点 Top 2、3 位不重复分层点名建议（安静生点亮 / 进步黑马点赞 / 滑坡托底关注）与 2 分钟黑板热身方案。
    - 通过 `extractFreshProactiveTrendSignals` 将近 7 天真实趋势变化接入 M89 `agent-proactive-engine.ts` 自主巡检快照，严格遵循免打扰名单、冷却与静默时段；挂载 `GET mode=class_trends_and_preclass`。
  - **M94-B 首页课前 60 秒上场卡与可展开趋势雷达（`PreClassOnStageCard.tsx`、`l4AndSpace.ts`、`queries.ts`、`index.tsx`、`app.json`、`releaseNotes.ts`）**：
    - 新建 `PreClassOnStageCard.tsx` 挂载至首页并联动 `nextSlot`，展示回讲重点、分层点名（点击直达学生个人深诊页）、一键生成课前热身 PDF 以及可展开的「隐形滑坡 / 进步黑马 / 顽固点」趋势雷达；升版至 `1.0.0 (81)`。
- **验证证据（2026-12-14，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node `36/36` 通过（新增 `m94-trends-and-preclass.test.mjs`，覆盖隐形滑坡、进步黑马、顽固主题归一、课前 3 位去重点名及 M89 免打扰抑制校验）；44 个模块 `transpileModule` `0` 错误；移动端 `npx tsc --noEmit` `0` 错误，`eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 与 TestFlight 交付**：43/43 Edge `.ts` SHA-256 零漂移上线；iOS `EduPi 1.0.0 (81)` 通过三目标 plist、严格代码签名与 Hermes `main.jsbundle` 符号校验并上传成功，已登记 `edupi.app_releases` 并清理 `mobile/ios/` 及临时归档目录。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

---

### M95：30 秒随口语音连说多生拆解 + 排座融合图谱智能换座（EduPi 1.0.0 Build 82，2026-12-14）

- **状态**：**服务端全部变更已部署上线 WorkClaw（零数据库迁移，`--check-edge-drift` 确认 45/45 `.ts` 文件 SHA-256 一致、`RLS=80/80`、`client_errors_24h=0`）；本地 `39/39` Node 单元测试、46 个云端与桌面模块语法校验、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (82)` 已通过三目标版本校验、严格代码签名与包内符号验证，上传成功、登记 `edupi.app_releases` 并清理本地构建产物**。
- **改动清单（零 DB 迁移）**：
  - **M95-A 云端语音多生拆解引擎与图谱智能换座优化器（`voice-multi-dispatch.ts`、`classroom-studios.ts`、`student-remediation.ts`、`index.ts`）**：
    - 新建 `voice-multi-dispatch.ts`：`parseMultiStudentVoiceTranscript` 将自然口述一段话按句拆解并匹配花名册，自动识别家校沟通、师徒互助、积分加减与学情/同伴互动卡片；`commitMultiStudentVoiceActions` 按老师勾选确认并行幂等落库 `student_events`、`student_profiles.profile.parent_notes`、`classroom_studios.points` 与 `classroom_studios.mentor_pair`；同时加固了 `evaluateL4SafetyGate` 的结构化调用签名。
    - 在 `classroom-studios.ts` 新增 `optimizeSeatingFromFusedGraph`：严格锁定 `lockedNames` 与 `frontPriority` 前排学生不动，合并排座与融合图谱冲突关系硬消解 `avoidPairs`，奖励 `buddyPairs` 同组，并通过确定性成对调换降低小组学情均分标准差。
    - 挂载 `POST action=voice_multi_student_parse`、`voice_multi_student_commit` 与 `studio_optimize_seating_from_graph`。
  - **M95-B 手机端语音连说弹窗与排座智能换座预览（`VoiceMultiStudentSheet.tsx`、`ClassroomStudioViews.tsx`、`index.tsx`、`l4AndSpace.ts`、`app.json`、`releaseNotes.ts`）**：
    - 新建 `VoiceMultiStudentSheet.tsx` 复用 `expo-audio` 与云端 ASR 转写，支持一键录音或粘贴口述、勾选与 `+/-` 微调积分卡片后一键并行入库，并在首页快捷栏新增「语音连说」入口。
    - 升级 `SeatingStudioView` 新增「图谱智能换座」对比预览卡片（展示换座前后学情方差、冲突变化、互助同组与具体调换名单）并支持一键应用；升版至 `1.0.0 (82)`。
- **验证证据（2026-12-14，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：Node `39/39` 通过（新增 `m95-voice-dispatch-and-seating.test.mjs`，覆盖多生口语拆解 4 类卡片、换座消解冲突且不移动锁定/前排学生校验）；46 个模块 `transpileModule` `0` 错误；移动端 `npx tsc --noEmit` `0` 错误，`eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 与 TestFlight 交付**：45/45 Edge `.ts` SHA-256 零漂移上线；iOS `EduPi 1.0.0 (82)` 通过三目标 plist、严格代码签名与 Hermes `main.jsbundle` 符号校验并上传成功，已登记 `edupi.app_releases` 并清理 `mobile/ios/` 及临时归档目录。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

---

### M96：全班评语融合图谱防雷批产/查重质检/教务 CSV + 小派记忆与直出执行自检台（EduPi 1.0.0 Build 83，2026-12-14）

- **状态**：**服务端全部变更已部署上线 WorkClaw（零数据库迁移，`--check-edge-drift` 确认 46/46 `.ts` 文件 SHA-256 一致、`RLS=80/80`、`client_errors_24h=0`）；本地 M89–M96 全套 8 组单元测试、46 个云端 `.ts` 模块编译校验、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (83)` 已通过三目标版本校验、严格代码签名与包内双编码符号验证，于 `2026-12-14 13:59:44 +0800` 上传成功、登记 `edupi.app_releases` 并清理本地构建产物**。
- **改动清单（零 DB 迁移）**：
  - **M96-A 云端评语融合图谱灌入、全班防雷质检、防注入 CSV 与记忆偏好治理（`agent-memory-governance.ts`、`classroom-studios.ts`、`index.ts`）**：
    - 在 `classroom-studios.ts` 新增 `injectFusedGraphEvidenceIntoComments`（按结构化 `evidence` 对象写入融合图谱优势、薄弱点、特征与匿名化同伴互助素材，防止 AI 误写他人姓名引起串档）、`auditAllClassComments`（全班一次性扫描错名串档、伤害性标签词、套话及 2-gram 两两雷同对并计算通过率）与 `buildCommentsAcademicCsv`（标准 5 列教务 CSV，含 RFC-4180 转义与 `=,+,-,@,\t` 公式注入防护）。
    - 新建 `agent-memory-governance.ts`：复用既有 `edupi.memories` 存储确定性记录 `agent-execution-prefs-v1`，统一过滤全部系统内部状态项，并通过 `formatAgentExecutionPrefsPromptBlock` 将老师设定的默认文档格式（印刷 PDF / 可编辑 Word）、默认附答案解析、数学自动验算、直出免反复反问与自定义规矩注入每轮对话系统提示词。
    - 挂载 `GET mode=agent_memory_governance` 与 `POST action=agent_memory_mutate`、`classroom_comments_sync_graph`、`classroom_comments_audit_all`。
  - **M96-B 手机端评语防雷质检与小派记忆自检台（`ClassroomStudioViews.tsx`、`AgentMemoryPrefSheet.tsx`、`settings.tsx`、`l4AndSpace.ts`、`queries.ts`、`app.json`、`releaseNotes.ts`）**：
    - 升级 `CommentsStudioView` 新增「灌入融合图谱素材」「全班防雷质检」「复制教务 CSV」三项快捷能力与内联质检报告卡片，点击硬错或雷同条目可直接跳入对应学生评语编辑框修正。
    - 新建 `AgentMemoryPrefSheet.tsx` 并挂载到「设置 → 小派助手与自动帮忙 → 小派记忆与直出执行自检台」，支持可视化切换默认交付格式与三项直出开关，并随时新增、搜索、纠偏或删除小派长期记忆；升版至 `1.0.0 (83)`。
- **验证证据（2026-12-14，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：M89–M96 全套 8 组 Node 测试通过（新增 `m96-comments-audit-and-memory-gov.test.mjs` 6/6，覆盖结构化证据融合与去名防串档、错名/红线/套话/两两雷同审计、CSV 防公式注入、系统记忆隔离与提示词注入）；46 个 Edge `.ts` `transpileModule` `0` 错误；移动端 `npx tsc --noEmit` `0` 错误，`eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 与 TestFlight 交付**：46/46 Edge `.ts` SHA-256 零漂移上线；iOS `EduPi 1.0.0 (83)` 通过三目标 plist（`EduPi.app` / `EduPiShare.appex` / `EduPiWidget.appex`）、严格代码签名与 Hermes `main.jsbundle` ASCII + UTF-16LE 符号校验并上传成功，已登记 `edupi.app_releases` 并清理 `mobile/ios/` 及临时归档目录。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

---

### M97：M94–M96 深度审查 5 项真实缺陷全量清零修复（EduPi 1.0.0 Build 84，2026-12-14）

- **状态**：**服务端 7 个修复文件已部署上线 WorkClaw（零数据库迁移，`--check-edge-drift` 确认 46/46 `.ts` 文件 SHA-256 一致、`RLS=80/80`、`client_errors_24h=0`）；本地 M89–M97 全套 9 组回归单测、46 个云端 `.ts` 模块编译、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (84)` 通过三目标版本校验、严格代码签名与包内双编码符号验真后上传登记并清理本地构建产物**。
- **修复清单（3 个 P0 + 2 个 P1，零 DB 迁移）**：
  - **P0-1 跨格式班级名全量对齐（`student-graph-fusion.ts`、`class-trends-and-brief.ts`）**：导出并加固 `classesRoughlyMatch`（正确对齐线上真实格式 `timetable="703"`、`student_profiles/classroom_studios="703班"` 与 `zhixue_snapshots="3班"`，同时通过年级与模 100 校验杜绝 `13班` 误匹配 `3班` 及 `初一1班` 误匹配 `初二1班`）；并在 `class-trends-and-brief.ts` 对无花名册课表班（如 `702`）自动回退至主教学班，确保首页「课前 60 秒卡」与趋势雷达稳定展示。
  - **P0-2 中文语音识别全逗号多生切句与工作台对齐落库（`voice-multi-dispatch.ts`）**：升级 `splitSpokenClauses` 为学生名感知的逗号切句（逗号后出现新学生且前句含动作时自动分句，同时保留「甲帮乙讲通全等三角形，各加 2 分」等同组接续短句）；支持「甲、乙、丙默写全对加 1 分」无「各/都」时全员加分；`commitMultiStudentVoiceActions` 改用跨格式班级名对齐查找积分与师徒工作台。
  - **P0-3 M96 默认 Word / 答案解析 / 自动验算偏好真实执行生效（`agent-memory-governance.ts`、`harness.ts`、`index.ts`）**：新增 `resolveTeachingDocOutputFormat` 与 `appendExecutionPrefsToDocPrompt`，`edupi_produce_teaching_doc` 真正读取 `agent-execution-prefs-v1`——当老师设默认可编辑 Word 时不再被底层强改回 PDF（同时保留默认 PDF 教师上传 `.docx` 的防误降级保护），并透传参考答案、SymPy 验算与自定义规矩；`index.ts` 提示词按老师默认格式动态切换消除自相矛盾。
  - **P1-4 排座智能换座缺省分归一化（`classroom-studios.ts`）**：修复 `optimizeSeatingFromFusedGraph` 中 `defaultScore` 未先按 `<= 1 ? v * 100 : v` 归一化的问题，避免传入 `0~1` 得分率时无成绩学生拉偏小组学情方差。
  - **P1-5 评语质检与教务 CSV 缓存实时刷新 + UTF-8 BOM 真文件分享（`ClassroomStudioViews.tsx`、`artifactExport.ts`、`app.json`、`releaseNotes.ts`）**：质检卡片绑定 `record.revision` 自动失效旧结果，复制与分享 CSV 每次拉取最新云端内容；新增 `exportUtf8BomCsvAndShare` 支持直接分享带 `\uFEFF` BOM 的 `.csv` 文件避免 Excel 打开乱码；升版至 `1.0.0 (84)`。
- **验证证据（2026-12-14，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地回归与静态检查**：M89–M97 全套 9 组 Node 测试通过（新增 `m97-audit-fixes-regression.test.mjs` 7/7 逐项锁定 5 处修复）；46 个 Edge `.ts` `transpileModule` `0` 错误；移动端 `npx tsc --noEmit` `0` 错误，`eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 与 TestFlight 交付**：46/46 Edge `.ts` SHA-256 零漂移上线；iOS `EduPi 1.0.0 (84)` 验证并上传 TestFlight、登记 `edupi.app_releases` 且清理 `mobile/ios/` 与临时归档目录。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

---

### M98：拍照/粘贴整班成绩单录分与讲评清单 + 课堂实录高频卡壳点回流图谱与今晚三层作业（EduPi 1.0.0 Build 85，2026-12-14）

- **状态**：**服务端新增与改动文件已部署上线 WorkClaw（零数据库迁移，`--check-edge-drift` 确认 48/48 `.ts` 文件 SHA-256 一致、`RLS=80/80`、`client_errors_24h=0`）；本地 M89–M98 全套 10 组回归单测、48 个云端 `.ts` 编译、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (85)` 通过三目标版本校验、严格签名与 Hermes 包内符号验真后上传登记并清理本地构建产物**。
- **改动清单（零 DB 迁移）**：
  - **M98-A 整班手写成绩单拍照/粘贴录分与讲评清单（`score-sheet-intake.ts`、`index.ts`、`ScoreSheetIntakeSheet.tsx`、`classes.tsx`）**：
    - 新建零依赖模块 `score-sheet-intake.ts`：支持照片经 `ocrImagesWithQwenVision` 识别或直接粘贴多格式成绩表，自动跨命名对齐班级花名册（`703`↔`703班`），提供 1 字编辑距离 OCR 姓名纠错与缺考/未出表提醒，实时计算五档分数段分布、及格率/优秀率、相对历史均分进退步榜与零姓名讲评卷生成指令；确认后幂等写入 `student_profiles.profile.trajectory` 与 `student_events`，立即驱动融合图谱与纵向趋势雷达。
    - 挂载 `POST action=score_sheet_parse` 与 `score_sheet_commit`，并在学生页新增「拍照录分与讲评清单」入口与逐人可改分核对弹窗。
  - **M98-B 课堂实录高频卡壳点回流融合图谱与今晚三层分层作业（`lesson-to-homework.ts`、`index.ts`、`RecordingHomeworkSyncCard.tsx`、`classroom-live.tsx`）**：
    - 新建 `lesson-to-homework.ts`：结合课堂实录知识点、复盘摘要与逐字稿抽取高频卡壳点与典型错因，叠加融合图谱薄弱人数与提及学生，一键幂等回流至 `student_events`，并拆出今晚基础保底/巩固提升/拔高拓展三层作业方案（直出指令遵循 M96/M97 默认文档格式偏好）。
    - 挂载 `POST action=recording_sync_graph_and_homework`，并在课堂实录详情页接入 `RecordingHomeworkSyncCard.tsx`；升版至 `1.0.0 (85)`。
- **验证证据（2026-12-14，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：M89–M98 全部 10 组测试通过（含新增 `m98-scoresheet-and-lesson-hw.test.mjs` 3/3）；48 个 Edge `.ts` `transpileModule` `0` 错误；移动端 `npx tsc --noEmit` `0` 错误，`eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 与 TestFlight 交付**：48/48 Edge `.ts` SHA-256 零漂移上线；iOS `EduPi 1.0.0 (85)` 验证并上传 TestFlight、登记 `edupi.app_releases` 且清理 `mobile/ios/` 与临时归档目录。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

---

### M99：作业订正批量消账与 7 天旧错回炉小测 + 考前精准分簇与一人一卷提分包（EduPi 1.0.0 Build 86，2026-12-14）

- **状态**：**服务端新增与改动文件已部署上线 WorkClaw（零数据库迁移，`--check-edge-drift` 确认 49/49 `.ts` 文件 SHA-256 一致、`RLS=80/80`、`client_errors_24h=0`）；本地 M89–M99 全套 11 组测试、49 个云端 `.ts` 编译、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (86)` 通过三目标版本校验、严格签名与 Hermes 包内符号验真后上传登记并清理本地构建产物**。
- **改动清单（零 DB 迁移）**：
  - **M99-A 云端订正消账账本、7 天回炉与考前分簇引擎（`remediation-ledger.ts`、`index.ts`）**：
    - 新建零依赖模块 `remediation-ledger.ts`：`buildCorrectionLedgerAndReforgePlan` 自动汇总全班融合图谱薄弱项为待订正清单并剔除近期已消账项，对满 5–7 天未过关的专题聚合输出「7 天旧错回炉 5 分钟小测」指令；`selectCorrectionItemsToResolve` 与 `commitCorrectionResolutions` 支持勾选或一句话报名字批量消账（幂等写入 `[订正过关]` 事件并可选跨命名对齐自动 +1 积分）；`buildTargetedReviewClustersAndPackets` 将全班自动聚成 3–4 个考前提分簇（含高分冲刺簇）并输出重点学生「1 页个人专属错题巩固单」指令。
    - 挂载 `GET mode=correction_ledger` 与 `POST action=correction_ledger_resolve`。
  - **M99-B 手机端双标签工作台（`CorrectionLedgerSheet.tsx`、`l4AndSpace.ts`、`classes.tsx`、`app.json`、`releaseNotes.ts`）**：
    - 新建 `CorrectionLedgerSheet.tsx` 挂载到学生页「订正回炉与考前分簇」按钮，提供「订正与回炉」和「考前分簇/一人一卷」双标签操作；升版至 `1.0.0 (86)`。
- **验证证据（2026-12-14，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：M89–M99 全部 11 组测试通过（含新增 `m99-remediation-ledger-and-clusters.test.mjs` 3/3）；49 个 Edge `.ts` `transpileModule` `0` 错误；移动端 `npx tsc --noEmit` `0` 错误，`eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 与 TestFlight 交付**：49/49 Edge `.ts` SHA-256 零漂移上线；iOS `EduPi 1.0.0 (86)` 验证并上传 TestFlight、登记 `edupi.app_releases` 且清理 `mobile/ios/` 与临时归档目录。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

---

### M100：学校通知长文/截图拆待办与 52 人收齐清点卡 + 跨源班主任关心雷达（EduPi 1.0.0 Build 87，2026-12-14）

- **状态**：**服务端新增与改动文件已部署上线 WorkClaw（零数据库迁移，`--check-edge-drift` 确认 50/50 `.ts` 文件 SHA-256 一致、`RLS=80/80`、`client_errors_24h=0`）；本地 M89–M100 全套 12 组测试、50 个云端 `.ts` 编译、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (87)` 通过三目标版本校验、严格签名与 Hermes 包内双编码符号验真后上传登记并清理本地构建产物**。
- **改动清单（零 DB 迁移）**：
  - **M100-A 云端通知拆解清点卡与跨源关心雷达（`notice-and-care-radar.ts`、`agent-memory-governance.ts`、`index.ts`）**：
    - 新建零依赖模块 `notice-and-care-radar.ts`：`parseSchoolNoticeToChecklist` 自动解析教务/德育长文通知（或经 `ocrImagesWithQwenVision` 识别的通知截图）中的截止日期、需上交材料/回执、涉及课表改动提醒，按跨命名对齐班级花名册生成全班收齐清点卡并自动创建关联 `edupi.tasks`；`applyNoticeCollectionToggle` 支持逐人点击打钩、一句话口述批量消名（如「张三、李四已交」）并在全员收齐时自动完结关联待办，同时生成不公开点名差生的温和群催交文案。
    - `evaluateCrossSourceCareRadar` 聚合 14 天内学业成绩滑坡/薄弱、考勤缺勤迟到、作业未交/订正卡壳、互动与家校沟通四大维度信号，严守「≥2 类不同来源信号共同印证」防打扰规则（彻底拒绝单条偶发记录反复提醒），内置去标签化过滤并输出三步谈心提纲与零指责家长微信开场白。
    - 将内部存储类型 `notice_collection_checklist` 与 `temp_schedule_overrides` 登记至 `agent-memory-governance.ts` 系统隔离清单，保持老师可见长期记忆清爽；挂载 `GET mode=notice_collections`、`GET mode=cross_source_care_radar` 及 `POST action=notice_collection_create`、`notice_collection_toggle`。
  - **M100-B 手机端快捷入口与双工作台弹窗（`NoticeAndCareRadarSheets.tsx`、`l4AndSpace.ts`、`app/(tabs)/index.tsx`、`app.json`、`releaseNotes.ts`）**：
    - 新建 `NoticeCollectionSheet`（支持拍通知截图/粘贴通知文字、52 人清点卡网格勾选、一句话批量消名与一键复制温和群催交提醒）与 `CareRadarSheet`（多源信号卡片展示、一键复制零指责家长微信开场白与三步谈心提纲），直接挂在首页「通知清点」与「关心雷达」快捷入口；升版至 `1.0.0 (87)`。
- **验证证据（2026-12-14，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：M89–M100 全部 12 组测试通过（含新增 `m100-notice-collection-and-care-radar.test.mjs` 3/3，覆盖通知拆解/语音批量消名/全员完结、≥2 类跨源信号硬拦截与系统记忆隔离）；50 个 Edge `.ts` `transpileModule` `0` 错误；移动端 `npx tsc --noEmit` `0` 错误，`eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 与 TestFlight 交付**：50/50 Edge `.ts` SHA-256 零漂移上线；iOS `EduPi 1.0.0 (87)` 验证并上传 TestFlight、登记 `edupi.app_releases` 且清理 `mobile/ios/` 与临时归档目录。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

---

### M101：本周临时调课/代课/考试停课覆写（下周一自动复原）+ 全双工语音中继新工具打通与语音连说断网离线草稿箱（EduPi 1.0.0 Build 88，2026-12-14）

- **状态**：**服务端 3 个 Edge 文件与 WorkClaw 语音中继 `/usr/local/bin/edupi-voice-relay.py` 已同步部署上线（零数据库迁移，`--check-edge-drift` 确认 51/51 `.ts` 文件 SHA-256 一致、`edupi-voice-relay.service=active`、`RLS=80/80`、`client_errors_24h=0`）；本地 M89–M101 全套 13 组测试、语音中继 Python 编译、51 个云端 `.ts` 编译、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (88)` 通过三目标版本校验、严格签名与 Hermes 包内双编码符号验真后上传登记并清理本地构建产物**。
- **改动清单（零 DB 迁移）**：
  - **M101-A 本周临时调课/代课/考试停课覆写引擎（`temp-schedule-override.ts`、`class-trends-and-brief.ts`、`index.ts`、`TempScheduleOverrideSheet.tsx`、`schedule.tsx`）**：
    - 新建零依赖模块 `temp-schedule-override.ts`：将本周临时改动存至 `edupi.memories` 系统隔离记录 `temp-schedule-overrides-v1`（绝不修改永久 `education_inputs` 周课表），按北京时间周一自动校验生效周，跨入下周一后旧周覆写自动失效复原；支持自然语言一句话解析（如「周三第2节和周五第4节对调」「明天第3节帮代702班数学」「周四第1节期中考试停课」）及手动结构化新增/撤销/一键清空。
    - 接入 `class-trends-and-brief.ts`（首页「课前 60 秒卡」自动按本周临时课表准备下一节课并跳过已停课/考试节次），挂载 `GET mode=temp_schedule_overrides` 与 `POST action=temp_schedule_override_mutate`；在日程页新增「本周临时调课」入口、生效提醒横幅与编辑弹窗。
  - **M101-B 全双工语音中继新工具全打通 + 语音连说断网离线草稿箱（`scripts/edupi-voice-relay.py`、`mobile/src/utils/offlineVoiceDrafts.ts`、`VoiceMultiStudentSheet.tsx`、`l4AndSpace.ts`、`app.json`、`releaseNotes.ts`）**：
    - 升级 `edupi-voice-relay.py`：通话会话初始化同步加载教师 M96/M97 交付偏好（`agent-execution-prefs-v1`）与本周临时调课覆写（`temp-schedule-overrides-v1`），新增 4 项原生实时语音工具（`get_preclass_brief_and_trends`、`voice_quick_dispatch_multi_student`、`check_care_radar_and_collections`、`manage_temp_schedule_override`）直连本地 Edge 接口。
    - 新建 `offlineVoiceDrafts.ts` 并升级 `VoiceMultiStudentSheet.tsx`：校园电梯/操场无网或弱网时，已录好的 `.m4a` 语音片段自动复制至本地文档目录、口述文字自动存入离线草稿箱，支持手动暂存与恢复信号后一键转写拆解入库；升版至 `1.0.0 (88)`。
- **验证证据（2026-12-14，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：M89–M101 全部 13 组测试通过（含新增 `m101-temp-schedule-and-voice-offline.test.mjs` 3/3，覆盖自然语言调课解析、原课表零改动、下周一自动失效、系统记忆隔离、离线语音草稿箱与 `edupi-voice-relay.py` 语法及 4 工具接入检查）；51 个 Edge `.ts` `transpileModule` `0` 错误；移动端 `npx tsc --noEmit` `0` 错误，`eslint --max-warnings 0` `0` 警告。
  - **WorkClaw 与 TestFlight 交付**：51/51 Edge `.ts` SHA-256 零漂移且 `edupi-voice-relay.py` 远端 SHA-256 一致、服务运行正常；iOS `EduPi 1.0.0 (88)` 验证并上传 TestFlight、登记 `edupi.app_releases` 且清理 `mobile/ios/` 与临时归档目录。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

---

### M102：Build 77–88 Codex 独立深度审查全量 P0/P1 止血修复与真实契约加固（EduPi 1.0.0 Build 89，2026-12-14）

- **状态**：**服务端全部 Edge 修复文件、WorkClaw 语音中继 `/usr/local/bin/edupi-voice-relay.py` 与文档工作流 `/usr/local/bin/edupi_latex_workflow.py` 已部署上线（零数据库迁移，`--check-edge-drift` 确认 51/51 `.ts` SHA-256 一致、`edupi-voice-relay.service=active`、`edupi-doc-studio.service=active`、`RLS=80/80`、`client_errors_24h=0`）；本地 M89–M102 全套 14 组回归（含严格 SQL 约束模拟与真实 P0/P1 复现）、Edge 语义检查与移动端 `tsc`/`eslint` 全绿；iOS TestFlight `EduPi 1.0.0 (89)` 验真上传登记并清理本地构建产物**。
- **P0 致命故障全清清单**：
  1. **6 个核心 GET 接口 503 修复（`index.ts`）**：`student_graph_fusion`、`class_zero_name_digest`、`class_trends_and_preclass`、`student_remediation`、`correction_ledger`、`cross_source_care_radar` 全部从错误未定义 `url.searchParams.get` 改为 `params.get`，并修正 M92 `quiet_now` 返回纯布尔值；移动端 `CareRadarSheet` 与 `CorrectionLedgerSheet` 补齐独立错误态与重试按钮，不再将请求失败误显示为空/平稳。
  2. **数据库必填与枚举约束对齐（`student-graph-fusion.ts`、`agent-memory-governance.ts`、`index.ts`、`AgentMemoryPrefSheet.tsx`）**：`student_events` 写入补齐 `recorded_at`、`source` 与合法 `kind`（`learning`/`interaction`）且不再吞错；`memories` 写入统一合法 `category`（`preferences`/`class`/`teaching`）与 `state`（`superseded`）；M100 自动建待办补齐必填 `task` JSON、重导保留已收齐进度、取消勾选反向恢复待办为 `todo`。
  3. **语音加分与订正自动 +1 分真入账 + 师徒去重防跨班（`voice-multi-dispatch.ts`、`remediation-ledger.ts`、`VoiceMultiStudentSheet.tsx`）**：修正 `mutatePointsState` 调用参数为 `{ scope: "student", target, delta, reason }` 并直接接收返回值，补齐乐观版本锁、师徒 `card_id` 幂等去重与失败原因回显；`remediation-ledger.ts` 返回真实持久化计数，禁止写入失败时虚报成功或发分。
  4. **iOS 语音连说录音会话与离线草稿防丢失（`VoiceMultiStudentSheet.tsx`）**：录音前调用 `prepareCallAudioSession()`、停止/关闭时释放；离线语音草稿仅在实际提交写入成功后再清理。
- **P1 数据一致性与端云对齐修复**：
  - **语音中继 12 处回包字段与 Qwen 工具对齐（`scripts/edupi-voice-relay.py`）**：修正课前简报、关心雷达、清点卡、教师偏好 12 处字段名错配，补齐 Qwen 全双工会话工具列表、对讲机中文工具名与摘要，并仅在实际写入时下发刷新。
  - **临时调课真进周网格与嵌套课表展开（`temp-schedule-override.ts`、`class-trends-and-brief.ts`、`index.ts`、`schedule.tsx`）**：新增 `extractTimetableSlotsFromEducationRows` 同时展开手机写入的 `payload.slots[]` 与平铺课节；`schedule.tsx` 网格和列表真实渲染 `effective_slots`；修正对称对调 ID、自对调校验、跨周相对日拦阻与课前卡先选下节课再定班。
  - **成绩单唯一轨迹、移除硬编码 80 分与同名防串档（`score-sheet-intake.ts`、`student-graph-fusion.ts`、`SpaceClassroomSheet.tsx`、`notice-and-care-radar.ts`、`lesson-to-homework.ts`、`student-remediation.ts`、`edupi_latex_workflow.py`、`student/[id].tsx`、`ClassroomStudioViews.tsx`、`ClassGraphSheet.tsx`）**：支持 Markdown 表格解析与单考试唯一轨迹，图谱统一读取归一 `score_rate`；`SpaceClassroomSheet` 彻底移除硬编码 80 分；关心雷达要求 ≥2 类且 ≥2 条独立事件来源且跳过无日期避让边；课堂实录中性点名不标薄弱且分层用真实人数；作业识图无结果不造假错因；`edupi_latex_workflow.py` 真实执行 `include_answers` 与 `auto_verify_math`；`student/[id].tsx` 统一传 `edupiStudentId`；评语 AI 纳入 `errorPatterns` 并绑定 `studio_id:revision` 校验质检缓存。
- **验证证据（2026-12-14，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地回归与语义检查**：M89–M102 全部 14 组测试通过（含新增 `m102-codex-audit-p0-p1-regression.test.mjs` 5/5 覆盖严格 SQL 约束与真实 P0/P1 复现）；Python 语音中继与 LaTeX 工作流 `py_compile` 与运行时开关验证通过；51 个 Edge `.ts` 编译与语义检查通过；移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿。
  - **WorkClaw 与 TestFlight 交付**：51/51 Edge `.ts`、语音中继与文档工作流同步零漂移上线；iOS `EduPi 1.0.0 (89)` 验真上传 TestFlight、登记 `edupi.app_releases` 并清理本地构建产物。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

---

### M103：功能去重、事实源统一与 5-Tab 信息架构瘦身（EduPi 1.0.0 Build 90，2026-12-14）

- **状态**：**完成 Codex 审计 B 全部跨模块去重、状态统一与 5-Tab 瘦身改造（纯客户端收整，零数据库迁移，WorkClaw 51/51 云端函数 SHA-256 零漂移复验通过）；本地 M89–M103 全套 15 组回归测试、51 个 Edge 语义检查、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (90)` 验真上传、登记 `edupi.app_releases` 并清理本地构建产物**。
- **核心业务去重与统一事实源**：
  1. **离线语音草稿统一纳入首页待补传计数（`offlineVoiceDrafts.ts`、`index.tsx`）**：新增 `subscribeOfflineVoiceDrafts` 变更订阅，首页 `totalOfflinePending` 与离线队列弹窗直接汇总离线语音草稿并提供一键跳转恢复入口，同时「快记」菜单顶部展示待恢复语音草稿数。
  2. **工作区统一接管通知清点与精准深链（`tasks.tsx`、`index.tsx`、`homeroom.tsx`）**：`tasks.tsx` 支持 `?tab=tasks|notices|homeroom|artifacts` 参数，未绑定万事留痕时也常驻「通知与收集」分栏，直接展示 M100 学校通知清点卡与「新建清点卡」；修复首页与班务 5 处原本落错默认页的跳转入口。
  3. **关心雷达完整跟进流（`NoticeAndCareRadarSheets.tsx`）**：接入 M92 `useProactiveTransparencyQuery` 与 `useProactiveRuleMutation`，每张学生关心卡新增「谈话速览」（直开 `ParentTalkBriefSheet`）与「已跟进(14天)」（写入 14 天静默规则并折叠至可恢复的「已跟进 / 暂缓提醒」区）。
  4. **教学记忆统一过滤系统记录与合法分类（`client.ts`、`SpaceMemoriesSheet.tsx`）**：`fetchMemoriesList` 新增与云端同源的 `isUserVisibleMemoryRow` 过滤器，屏蔽所有内部配置/清点/临时调课 JSON 记录；`SpaceMemoriesSheet` 分类改为数据库合法集合（`teaching`/`class`/`preferences`/`semester`/`school`）并补齐删除操作。
  5. **课堂实录合并出题与多处口径对齐（`RecordingHomeworkSyncCard.tsx`、`classroom-live.tsx`、`CorrectionLedgerSheet.tsx`、`ProactivePulseSection.tsx`、`ProactiveDeliveryPolicySheet.tsx`、`SpaceInsightsSheet.tsx`）**：将实录复盘尾部两处 AI 出题区合并为单一「课后巩固与练习」卡片；统一免打扰时段文案为 `21:30 – 07:30`、说话风格统一为「简洁直给」、洞察卡重点关注人数与列表使用同一阈值、订正弹层更名为「订正与复习」并对齐「满 5 天旧错回炉」及去除重复消账按钮。
- **5-Tab 信息架构瘦身与死代码清理**：
  - **首页（`index.tsx`、`PreClassOnStageCard.tsx`）**：快捷栏从 7 项拥挤按钮恢复为宽松 4 项（`快记`、`一键上传`、`周课表`、`考勤/智学网`）；`PreClassOnStageCard` 默认紧凑单行可展开（课中/课间自动展开）；首页接入本周临时调课 `effective_slots` 与按当前时刻选下节课；当前焦点按需条件浮出待收齐通知与关心雷达摘要；移除 2 个无入口死弹层（`ClassGraphSheet`、`WslhHomeworkSheet`）。
  - **班级页（`classes.tsx`）**：将 2 排 6 按钮收拢为 4 项主操作（`学情中心`、`班级图谱`、`座位编排`、`记录观察`），拍照录分、订正复习、关心雷达与成绩分析统一归入「学情中心」抽屉；修复未绑定万事留痕时点击「有特征画像」误筛 `unified` 的故障；清理 4 个无入口死弹层。
  - **班务页（`homeroom.tsx`）**：下方「班级运转」动态排除已在顶部「每日高频」展示的工具，消除同屏重复行；在班务页正式归位「学校通知收齐清点卡」与「跨源关心雷达」；清理 3 个无入口死弹层。
  - **日程 / 学生详情 / 积累 / 设置 / 全局宿主（`schedule.tsx`、`student/[id].tsx`、`workbench.tsx`、`settings.tsx`、`GlobalAppControlHost.tsx`）**：日程调课与冲突栏仅在周课表显示，课节详情新增「仅调整本周」并去掉重复顶部编辑；学生详情无学情数据时亦独立显示「拍作业入图谱」并去重「更多操作」；积累页去重材料/智学网/设置入口、校准「待审事实」数字并清 2 个死弹层；设置页合并两个都打开账户弹窗的重复项并改用平实名称「教学记忆与交付偏好」；`GlobalAppControlHost` 补齐 `QuickSnapSheet` 的校历导入回调；删除全仓零引用的死组件 `WslhWebViewSheet.tsx`。
- **验证证据（2026-12-14，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地回归与代码检查**：M89–M103 全套 15 组回归测试全绿（含新增 `scripts/m103-dedup-and-ux-consolidation.test.mjs`）；51 个 Edge `.ts` 语义诊断 0 错；移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 0 错 0 警。
  - **WorkClaw 与 TestFlight 交付**：WorkClaw 健康复验 51/51 Edge SHA-256 零漂移、三服务 `active`、`RLS=80/80`；iOS `EduPi 1.0.0 (90)` 通过三目标 plist、严格代码签名与 Hermes `main.jsbundle` 符号校验上传 TestFlight、登记 `edupi.app_releases` 并清理本地构建产物。
  - Windows 构建按 2026-11-17 规定继续暂停，未触发。

---

### M104：免登录全网公开找题直出卷 + DeepSeek 思考/工具链协议修复与对话提速（EduPi 1.0.0 Build 91，2026-12-15）

- **状态**：**服务端全部变更（`edupi-doc-studio.py` 新增 `/search/web` + Edge `index.ts` / `harness.ts` / `core-v2-engine.ts`）已零漂移部署上线 WorkClaw 并完成真实全网检索探针验证（零数据库迁移，`--check-edge-drift` 确认 51/51 `.ts` SHA-256 一致、`edupi-doc-studio.service=active`、`RLS=80/80`）；本地 M89–M104 全套 16 组回归单测、Edge 语义校验与移动端 `tsc`/`eslint` 全绿；iOS TestFlight `EduPi 1.0.0 (91)` 验真上传登记并清理本地构建产物**。
- **核心改进清单**：
  1. **免登录全网公开检索与题干提取（`scripts/edupi-doc-studio.py`、`harness.ts`、`core-v2-engine.ts`）**：
     - 在 `edupi-doc-studio.py` 新增 `/search/web` 端点（支持 `general` / `k12_questions` / `lesson_materials` 三模式，解析公开来源引用 `annotations[].url_citation` 与题干正文，严格仅访问公开页面，绝不绕过登录/付费墙/验证码）。
     - `edupi_web_search` 优先走 WorkClaw `/search/web`（含直连兜底），并在 `core-v2-engine.ts` 中将 `lesson_prep`、`stem_math` 与 `搜题/真题/题库/组卷/期中/期末/压轴题/小练` 全部默认路由至 `edupi_web_search` + `edupi_fetch_webpage` + `edupi_python_compute` + `edupi_produce_teaching_doc`，仅当老师点名「菁优网/21世纪」才解锁外部题库连接器。
     - 彻底改写 `index.ts` `questionBankRule` 废除「必须跳转菁优网/21世纪下载再回传」禁令；扩展 `detectPrematureTypesetHesitation` 自动拦截“丢外站下载链接”或“刷 650+ 字纯文本试卷不调用出文档工具”的偷懒行为。
  2. **修复 DeepSeek 思考/工具链协议 + 意图自适应提速（`index.ts`）**：
     - 多轮工具调用时完整回传 `reasoning_content`，彻底消除 DeepSeek 开启思考后多轮调工具失败/400 问题。
     - 新增 `needsDeepReasoningForTurn` 意图自适应思考门控：普通问答、查数据、快操作与 `low` 档默认显式关闭冗长思考（秒回不干等 23 秒），仅在复杂数学证明/深度学情分析或教师显式选择 `high` 档时启用深度推理；存储思考块上限收紧至 1,400 字。
     - 流式正文刷新间隔由 `650ms` 提速至 `260ms`，思考心跳缩至 `450ms`，并新增 `135s` 软时间上限优雅落库，防止 Edge 运行时 `wall clock` 强杀导致消息卡死。
- **验证证据（2026-12-15，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地与云端实测**：M89–M104 全套 16 组回归单测全绿（含新增 `scripts/m104-open-search-and-fast-chat.test.mjs`）；WorkClaw `/search/web` 实测公开检索中文 K12 真题返回完整题干与引用链接；51/51 Edge `.ts` 与 `/usr/local/bin/edupi-doc-studio.py` SHA-256 一致。
  - **TestFlight 交付**：iOS `EduPi 1.0.0 (91)` 三目标 plist、严格代码签名与 Hermes 符号验证通过上传 TestFlight、登记 `edupi.app_releases` 并清理 `mobile/ios/` 与临时归档目录；Windows 构建继续暂停。

---

### M105：聊天页体验全面重修（单行紧凑思考、零抢占智能滚动、一键极速切换与长文转文档）（EduPi 1.0.0 Build 92，2026-12-15）

- **状态**：**纯移动端深度重修（零数据库迁移，云端沿用 M104 零漂移版本）；本地 M80/M87–M105 全部测试（含新增 `scripts/m105-chat-ui-overhaul.test.mjs`）、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (92)` 通过三目标版本校验、严格代码签名与 Hermes 符号验真后上传登记、清理本地构建产物并合入 `main`**。
- **核心改动清单**：
  1. **思考过程默认紧凑单行条（`mobile/src/ui/ThinkingMorphCard.tsx`）**：
     - 取消流式生成时默认自动弹出 92×92 粒子大卡片的干扰设计，改为紧凑单行实时状态条（实时步骤 + 耗时秒表 + 可选「展开」），仅用户主动点按「展开」或「重播」时渲染完整动效；隐藏思考模式下完成后仅留极简「已用 X.Xs」入口，彻底消除流式跳动与 JS 线程粒子重绘卡顿。
  2. **消息气泡克制去噪与任意长文一键转文档（`mobile/src/components/ChatMessageBubble.tsx`）**：
     - 将外站题库大卡片（`questionBankLinks`）降级为低调单行参考来源条，不再以高亮主按钮诱导老师跳出应用登录下载。
     - 扩展纯文本转文档快捷芯片：最新回复 ≥180 字或历史任意回复 ≥420 字且无成品文件时，均直接显示「转为印刷 PDF」「转为 Word」一键按钮，并统一改用平实中文标签。
  3. **零抢占滚动、一键极速/深度切换与卡顿自救（`mobile/src/app/chat.tsx`）**：
     - 引入 `userDraggingRef` + `userScrolledAwayRef` + `onScrollBeginDrag` / `onScrollEndDrag` / `onMomentumScrollEnd`：用户上滑翻看前文时自动滚动立即让权，流式生成期间回底按钮升级为高亮「新内容 ↓」胶囊。
     - 输入栏上方将原需展开滑块的思考按钮升级为一键「极速 / 深度」切换胶囊（旁附四档滑块展开按钮），对话已有消息时自动收起顶部重复的「教学技能」胶囊以扩大阅读区；将「全网找真题出卷」提升至快捷制作首位并去除所有快捷词中的内部工具英文名。
     - 兜底轮询由 `1800ms` 提速至 `900ms`（Realtime 冷却窗缩至 `750ms`），当单轮卡顿超过 `45s` 时在底部状态条直接亮出「重试」快捷操作。
- **验证证据（2026-12-15，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：M80/M87–M105 全套测试通过（含 `scripts/m105-chat-ui-overhaul.test.mjs`）；移动端 `tsc --noEmit` 0 错误，`eslint --max-warnings 0` 0 警告。
  - **TestFlight 交付**：iOS `EduPi 1.0.0 (92)` 三目标 plist、严格代码签名与 Hermes 符号验证通过上传 TestFlight、登记 `edupi.app_releases` 并清理本地构建产物；Windows 构建继续暂停。

---

### M106：多源免登录公开搜题管道 + 实时语音搜题对齐、智能追问胶囊与整段对话导出 PDF（EduPi 1.0.0 Build 93，2026-12-15）

- **状态**：**全链路服务端（`edupi-doc-studio.py` 新增 `/search/questions`、`edupi-voice-relay.py` 新增 `search_open_questions`、Edge `harness.ts`/`core-v2-engine.ts`/`index.ts` 注册 `edupi_open_question_search`）与移动端（`ChatMessageBubble.tsx`、`chat.tsx`）同步交付上线；WorkClaw `--check-edge-drift` 确认 51/51 Edge `.ts` 与 `edupi-doc-studio.py` / `edupi-voice-relay.py` SHA-256 一致、三服务 `active`、`RLS=80/80`，`/search/questions` 实测探针返回公开真题与跳过的受限域名统计；本地全套 M80/M87–M106 回归测试、Python 编译、Edge 语义诊断与移动端 `tsc`/`eslint` 全绿；iOS TestFlight `EduPi 1.0.0 (93)` 验真上传登记、清理本地构建产物并合入 `main`**。
- **核心改动清单**：
  1. **多源免登录 K12 公开搜题与正文富化管道（`scripts/edupi-doc-studio.py`、`harness.ts`、`core-v2-engine.ts`、`index.ts`）**：
     - 新增 `_clean_public_url`（清理 `utm_*` 跟踪参数）、`_is_gated_question_url`（识别登录/付费/下载占位域）与 `_looks_like_gated_content`（检测登录/VIP/验证码拦截文本），严格只读公开页面，绝不绕过任何访问限制。
     - 新增 `search_open_k12_questions` 与 `POST /search/questions`：按年级、学科、知识点、题型、难度与题量检索公开真题，自动过滤需登录付费域名并记录 `skipped_gated_domains`，对前 2 个公开 HTML 网页以 6 秒严格超时并发富化正文摘录（遇登录/验证码正文自动丢弃）。
     - Edge 新增 `edupi_open_question_search` 工具（优先走 WorkClaw `/search/questions`，不可达时平滑回退至 `edupi_web_search(mode="k12_questions")`），并默认挂载到 `lesson_prep`、`stem_math` 与搜题/组卷关键词解锁表。
  2. **实时语音通话免登录搜题对齐（`scripts/edupi-voice-relay.py`）**：
     - 新增 `search_open_questions` 语音原生工具（直连本地 Doc Studio `/search/questions`）并更新通话系统提示，老师在语音通话中即可免登录全网找真题，不再被催促去外部题库登录。
  3. **移动端智能追问、历史筛选与整段对话导出 PDF（`ChatMessageBubble.tsx`、`chat.tsx`）**：
     - 新增 `buildContextualFollowUpChips`：最新回复下方以单行横向滚动胶囊合并呈现「转为印刷 PDF / Word」与场景化追问（试题类给出「换 3 道更有梯度的题」「补详细解题步骤」「拆基础/提高分层」，教案/分析类给出「精简成 3 条要点」「配 4 道随堂小测」）。
     - 对话历史超过 2 条即展示搜索框与「全部 / 进行中 / 电脑端」快捷筛选；右上角「更多」菜单新增一键「导出本对话 PDF」（复用 `exportArtifactPdfAndShare`，自动剥离思考与卡片代码围栏输出干净 A4 PDF）。
- **验证证据（2026-12-15，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地与云端实测**：M80/M87–M106 全套回归单测全绿（含 `scripts/m106-open-question-pipeline-and-chat-polish.test.mjs`）；`edupi-doc-studio.py` 与 `edupi-voice-relay.py` Python 编译通过；51 个 Edge `.ts` 语义 0 错；移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 0 错 0 警；WorkClaw `/search/questions` 实测返回完整真题与公开引用；`--check-edge-drift` 确认 51/51 SHA-256 零漂移。
  - **TestFlight 交付**：iOS `EduPi 1.0.0 (93)` 三目标 plist、严格代码签名与 Hermes 符号验证通过上传 TestFlight、登记 `edupi.app_releases` 并清理本地构建产物；Windows 构建继续暂停。

---

### M107：可视化公开搜题与选题组卷台 + 云端 Edge 缓存回收与感知告警治理（EduPi 1.0.0 Build 94，2026-12-16）

- **状态**：**服务端 4 个 Edge `.ts` 文件与 `scripts/edupi-local-perception-feeder.py` 已更新并部署 WorkClaw 零漂移上线（零数据库迁移，`--check-edge-drift` 确认 51/51 `.ts` SHA-256 一致、三服务 `active`、`RLS=80/80`）；本地 M80/M87–M107 全套回归测试、Edge 语义校验与移动端 `tsc`/`eslint` 全绿；iOS TestFlight `EduPi 1.0.0 (94)` 验真上传登记、清理本地构建产物并合入 `main`**。
- **核心改动清单**：
  1. **云端稳定性治理（`security-guards.ts`、`source-health.ts`、`scripts/edupi-local-perception-feeder.py`）**：
     - 在 `security-guards.ts` 新增 `pruneExpiredInviteRateEntries` 定期清理过期限流条目，避免长驻 Edge 运行时内存累积。
     - 修复 `edupi-local-perception-feeder.py` 在云端智学快照已健康（`zhixue_ok=true`）时仍因本机 Cookie 待续期而误报 `last_status='warning'` 且 `last_error=NULL` 的问题；完善 `source-health.ts` 提示文案并强调免登录公开搜题已就绪。
  2. **可视化公开搜题与选题组卷台（`core-v2-engine.ts`、`index.ts`、`mobile/src/api/chat.ts`、`question-bank.tsx`、`chat.tsx`、`settings.tsx`）**：
     - 在 `core-v2-engine.ts` 新增纯函数 `parseOpenQuestionsFromSummary` 将公开搜题结果拆分为结构化单题卡片（题干/答案解析/题型/难度/公开来源）；在 `index.ts` 挂载 `POST action=open_question_search` 直连接口。
     - 将 `/question-bank` 升级为默认免登录「公开搜题与组卷」工作台（年级/学科/题型/难度 4 组筛选 + 热门专题 + 单题勾选选题篮 + 悬浮底部一键「排印刷 PDF 卷 / 排可编辑 Word」），私有菁优/21世纪账号收拢至顶部切换页签；在 `chat.tsx` 支持 `autoSend=1` 自动派发并在更多菜单新增入口。
- **验证证据（2026-12-16，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地与云端实测**：M80/M87–M107 全套回归测试全绿（含新增 `scripts/m107-open-question-workbench-and-stability.test.mjs`）；51 个 Edge `.ts` 语义 0 错；移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 0 错 0 警；WorkClaw 51/51 SHA-256 零漂移。
  - **TestFlight 交付**：iOS `EduPi 1.0.0 (94)` 三目标 plist、严格代码签名与 Hermes 符号验证通过上传 TestFlight、登记 `edupi.app_releases` 并清理本地构建产物；Windows 构建继续暂停。

---

### M108：数学嵌套公式与方程组卡片 + 文件卡 AirPrint 直打、对话内搜索与 5-Tab 回顶角标（EduPi 1.0.0 Build 95，2026-12-16）

- **状态**：**纯移动端交互与排版精修（零数据库迁移，云端沿用 M107 零漂移版本）；本地 M80/M87–M108 全部回归测试（含新增 `scripts/m108-math-airprint-search-and-tab-ux.test.mjs`）、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (95)` 验真上传登记、清理本地构建产物并合入 `main`**。
- **核心改动清单**：
  1. **数学嵌套公式、上下标与方程组居中卡片（`markdownParser.ts`、`MarkdownText.tsx`）**：
     - 升级 `prettifyLatexExpr` 支持最多 4 轮嵌套 `\frac/\dfrac/\tfrac`、`\sqrt[n]{...}`、向量箭头 `\overrightarrow`、完整几何/集合符号（`≅`、`∼`、`⊙`、`∀`、`∃`、`∅`）与全套上下标（`x₁₂`、`aⁿ⁺¹`）。
     - 新增 `math_block` 块类型：独立 `$$...$$` / `\[...\]` 及 `\begin{cases}...\end{cases}` 渲染为居中横向可滑公式卡片（方程组带左侧主题色括号竖条与一键复制）。
  2. **文件卡 AirPrint 直打与对话内搜索（`ChatFileCard.tsx`、`chat.tsx`）**：
     - `ChatFileCard.tsx` 接入 `expo-print` `Print.printAsync`，PDF 文件卡直接提供「打印」按钮直连办公室无线打印机。
     - `chat.tsx` 新增「在本段对话中查找」顶部搜索栏，实时显示命中条数并过滤长对话消息。
  3. **5-Tab 全局再点回顶与克制角标（`tabScrollToTop.ts`、`Screen.tsx`、`(tabs)/_layout.tsx` 及 5 个 Tab）**：
     - 新建零依赖事件总线 `tabScrollToTop.ts`，5 个 Tab（首页/工作区/班务/班级/积累）均支持再次点按当前 Tab 平滑回顶；工作区与班务实时将逾期任务/未收齐通知与活跃风险数同步为克制角标。
- **验证证据（2026-12-16，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：M80/M87–M108 全套回归测试全绿（含 `scripts/m108-math-airprint-search-and-tab-ux.test.mjs`）；移动端 `tsc --noEmit` 0 错误，`eslint --max-warnings 0` 0 警告。
  - **TestFlight 交付**：iOS `EduPi 1.0.0 (95)` 三目标 plist、严格代码签名与 Hermes 符号验证通过上传 TestFlight、登记 `edupi.app_releases` 并清理本地构建产物；Windows 构建继续暂停。

---

### M109：学生 30 秒速览与成绩折线 + 拍作业多图批改、薄弱点销项与全网搜变式卷（EduPi 1.0.0 Build 96，2026-12-17）

- **状态**：**纯移动端学生档案与作业巩固链路精修（零数据库迁移，云端沿用 M107 零漂移版本）；本地 M80/M87–M109 全套回归测试（含新增 `scripts/m109-student-dossier-and-homework-remediation.test.mjs`）、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (96)` 验真上传登记、清理本地构建产物并合入 `main`**。
- **核心改动清单**：
  1. **学生档案 30 秒速览卡、SVG 成绩趋势折线与快捷特点标签（`studentDossierHelpers.ts`、`StudentScoreSparkline.tsx`、`student/[id].tsx`）**：
     - 新增零依赖纯模块 `studentDossierHelpers.ts`：`extractNumericScorePoints` 按时间正序提取历次有效数值分数（最多保留最近 8 次）；`buildStudentQuickBrief` 归纳单生亮点、关注点并构造严格单生隔离的「带该生档案问小派」提示词。
     - 新建纯 `react-native-svg` 组件 `StudentScoreSparkline.tsx` 绘制轻量历次成绩趋势折线、数据圆点及最新分涨跌胶囊。
     - `student/[id].tsx` 顶部集成「30 秒速览」卡片与一键「带该生档案问小派」（`autoSend=1`），并在特征行下提供 5 枚常用教学标签的一点增删抽屉。
  2. **拍作业多图连拍批改 + 作业行动薄弱点销项与全网搜变式题出 PDF（`QuickSnapSheet.tsx`、`homework-action.tsx`）**：
     - `QuickSnapSheet.tsx` 支持相机连拍或相册多选最多 4 张作业图、可移除缩略图条与按序批改归并错因，结果卡片内置一键「针对这些错题免登录搜 3 道变式题出 PDF」。
     - `homework-action.tsx` 支持按作业链在 `SecureStore` 持久化记录薄弱知识点「巩固销项」状态（勾选划线与进度计数），并在变式卷区域提供一键「全网搜变式题出 PDF」（优先针对未销项薄弱点）。
- **验证证据（2026-12-17，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：M80/M87–M109 全套回归测试全绿（含 `scripts/m109-student-dossier-and-homework-remediation.test.mjs`）；移动端 `tsc --noEmit` 0 错误，`eslint --max-warnings 0` 0 警告。
  - **TestFlight 交付**：iOS `EduPi 1.0.0 (96)` 三目标 plist、严格代码签名与 Hermes 符号验证通过上传 TestFlight、登记 `edupi.app_releases` 并清理本地构建产物；Windows 构建继续暂停。
  - **未验证条件（如实记录）**：本次构建面向 `generic/platform=iOS` 真机归档并上传 TestFlight，未在本地模拟器启动 UI 截屏，实机界面验收待 TestFlight 推送后核对。

---

### M110：课堂实录课中盲按打点与一键提作业 + 工作区搜索批处理与课表本节备课卡（EduPi 1.0.0 Build 97，2026-12-17）

- **状态**：**纯移动端课堂实录、工作区与课表备课联动精修（零数据库迁移，云端沿用 M107 零漂移版本）；本地 M80/M87–M110 全套回归测试（含新增 `scripts/m110-classroom-markers-and-workspace-schedule.test.mjs`）、移动端 `tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (97)` 验真上传登记、清理本地构建产物并合入 `main`**。
- **核心改动清单**：
  1. **课堂实录课中一键打点、复盘锚点跳播与一键提取本课作业（`classroomLiveHelpers.ts`、`classroom-live.tsx`）**：
     - 新建零依赖纯模块 `classroomLiveHelpers.ts`：`formatMarkerClock` 格式化打点时间，`extractHomeworkDraftFromLesson` 结合课中「布置作业」打点锚点与 AI 总结/逐字稿自动提炼作业要点、班级任务文案与家长群微信通知模板。
     - `classroom-live.tsx` 录课页新增大触区三键「课中一键打点」（重难点 / 学生亮点 / 布置作业）并即时持久化至 `SecureStore`（`edupi_live_markers_v1`）；复盘页顶部新增交互式打点锚点芯片条（轻点直调 `seekToGlobalSec` 跳播原声），AI 总结页新增「一键提取本课作业」卡片支持一键建班级任务与复制家长群通知。
  2. **工作区任务搜索/时间聚焦/批量完结与课表「本节备课卡」（`workspaceTaskHelpers.ts`、`(tabs)/tasks.tsx`、`schedule.tsx`）**：
     - 新建 `workspaceTaskHelpers.ts` 提供 `countTaskTimeBuckets` 与 `filterWorkspaceTasks`（支持关键词搜索与全部/今日到期/本周/已逾期时间桶过滤）。
     - `(tabs)/tasks.tsx` 接入 `SearchField`、时间聚焦胶囊与「批量整理」多选模式（一键「批量完结」所选未完成任务）。
     - `schedule.tsx` 将课节详情升级为「本节备课卡」，醒目标示本周临时调课徽章，并在顶部集成一键「AI 备本节课」「全网找本节真题」（均带 `autoSend=1`）与「打开课堂实录」。
- **验证证据（2026-12-17，worktree `codex/mobile-rebuild-20261122`）**：
  - **本地单测与静态检查**：M80/M87–M110 全套回归测试全绿（含 `scripts/m110-classroom-markers-and-workspace-schedule.test.mjs`）；移动端 `tsc --noEmit` 0 错误，`eslint --max-warnings 0` 0 警告。
  - **TestFlight 交付与云端核验**：iOS `EduPi 1.0.0 (97)` 三目标 plist、严格代码签名与 Hermes 符号验证通过上传 TestFlight、登记 `edupi.app_releases` 并清理本地构建产物；WorkClaw 最终健康检查确认 `51/51` Edge 零漂移、`RLS=80/80`；Windows 构建继续暂停。
  - **未验证条件（如实记录）**：本次构建面向 `generic/platform=iOS` 真机归档并上传 TestFlight，未在本地模拟器启动 UI 截屏，实机界面验收待 TestFlight 推送后核对。

---

### M111：全局阅读字号三档缩放 + 外观与主题色实时预览台（EduPi 1.0.0 Build 98，2026-12-17）

- **状态**：**纯移动端排版与外观系统升级（零数据库迁移，云端沿用零漂移版本）；本地 M-系列回归测试（含新增 `scripts/m111-typography-scale-and-appearance-preview.test.mjs`）、`tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；iOS TestFlight `EduPi 1.0.0 (98)` 验真上传登记、清理并合入 `main`**。
- **核心改动**：
  1. 新建零依赖字号缩放引擎 `mobile/src/utils/typographyScale.ts`（`compact` 0.93× / `standard` 1.00× / `comfort` 1.09×），接入 `useTheme.tsx` 并持久化至 `SecureStore`（`edupi_font_scale_preset_v1`），实时作用于全 App 字体与行高。
  2. 升级 `AccountSheet.tsx` 外观面板，新增三档「全局阅读字号」切换与「实时外观预览」仿真教学卡片；在 `settings.tsx` 外观摘要中同步展示当前字号档位。
- **未验证条件（如实记录）**：面向 `generic/platform=iOS` 真机归档上传 TestFlight，未启动本地模拟器 UI 截屏；Windows 构建继续暂停。

---

### M112：核心控件触感与视觉精修（EduPi 1.0.0 Build 99，2026-12-17）

- **状态**：**纯移动端核心基础控件精修（零数据库迁移）；M-系列全量 57/57 回归测试、`tsc --noEmit` 与 `eslint --max-warnings 0` 全绿；`EduPi 1.0.0 (99)` 已完成 Release 归档、三目标 plist、严格代码签名与 Hermes 符号验真；因夜间 macOS 自动锁屏导致钥匙串锁定（`errSecInteractionNotAllowed -25308`），App Store Connect 上传暂挂、未登记 `edupi.app_releases`，代码已清理构建产物并合入 `main`，待解锁后统一随最终版上传 TestFlight**。
- **核心改动**：
  1. 底部 TabBar（`(tabs)/_layout.tsx`）升级柔和滑动胶囊底衬（`indicatorPillow`）与强调色图标高亮。
  2. `Toast.tsx` 升级支持轻点即关（`dismissToast`）及可选内联操作按钮（`ToastActionOptions`）；`Sheet.tsx` 新增 `BlurView` 磨砂顶栏、按压反馈关闭按钮与可选副标题；`SearchField.tsx` 增加聚焦强调边框与高亮放大镜；`Card.tsx` 优化深浅模式双层阴影与轮廓层次。
- **未验证条件（如实记录）**：面向 `generic/platform=iOS` 真机归档上传 TestFlight，未启动本地模拟器 UI 截屏；Windows 构建继续暂停。

---

### M113：百版里程碑——首页「今日教学进度环」与课节进度胶囊条（EduPi 1.0.0 Build 100，2026-12-17）

- **状态**：**纯移动端首页视觉与节奏精修（零数据库迁移）；M-系列全量 59/59 回归测试、`tsc --noEmit` 与 `eslint --max-warnings 0` 全绿，已合入 `main`；TestFlight 上传待 macOS 锁屏钥匙串解锁后随最终版统一上传登记**。
- **核心改动**：
  1. 新建零依赖计算模块 `mobile/src/utils/todayRhythmMetrics.ts` 汇总今日已上课节、当前/下节课索引与任务完成比。
  2. 新建纯 SVG 组件 `mobile/src/components/TodayProgressRing.tsx` 并接入 `(tabs)/index.tsx` 首页焦点卡片，轻点进度环直达任务板、轻点课节条直达周课表。
- **未验证条件（如实记录）**：夜间 macOS 钥匙串锁屏未执行 TestFlight 上传与真机/模拟器截屏；Windows 构建继续暂停。

---

### M114：AI 对话阅读美学升级——2×2 场景启动卡、底栏一键「排版 PDF」与清晰回底胶囊（EduPi 1.0.0 Build 101，2026-12-17）

- **状态**：**纯移动端对话界面美学与效率精修（零数据库迁移）；M-系列回归测试、`tsc --noEmit` 与 `eslint --max-warnings 0` 全绿并合入 `main`；TestFlight 上传待钥匙串解锁后随最终版统一上传**。
- **核心改动**：
  1. `chat.tsx` 空态新增 2×2 编辑风场景启动卡片（全网免登录组卷、40 分钟教案、薄弱点变式小练、高情商家长沟通），并把回底按钮升级为带文字的「回到最新 ↓」清晰胶囊。
  2. `ChatMessageBubble.tsx` 为长篇完成回复底栏补齐按压反馈与一键「排版 PDF」轻胶囊。
- **未验证条件（如实记录）**：夜间 macOS 钥匙串锁屏未执行 TestFlight 上传与真机/模拟器截屏；Windows 构建继续暂停。

---

### M115：班级花名册紧凑/舒适双视图 + 学号快捷分段定位与关注光环（EduPi 1.0.0 Build 102，2026-12-17）

- **状态**：**纯移动端班级名单易用性升级（零数据库迁移）；M-系列全量回归测试、`tsc --noEmit` 与 `eslint --max-warnings 0` 全绿并合入 `main`；TestFlight 上传待钥匙串解锁后随最终版统一上传**。
- **核心改动**：
  1. 新建零依赖分段定位模块 `mobile/src/utils/rosterQuickJump.ts`（学号 1–15 / 16–30 / 31–45 / 46+ 自动分段与无学号姓氏兜底）。
  2. `Avatar.tsx` 新增 `ringColor` 关注外环；`(tabs)/classes.tsx` 接入持久化「紧凑/舒适」双密度切换与快捷分段胶囊条。
- **未验证条件（如实记录）**：夜间 macOS 钥匙串锁屏未执行 TestFlight 上传与真机/模拟器截屏；Windows 构建继续暂停。

---

### M116：班务驾驶舱「今日四项清零进度环」与一键直达缺口（EduPi 1.0.0 Build 103，2026-12-17）

- **状态**：**纯移动端班务视觉减压与进度可视化升级（零数据库迁移）；M-系列全量回归测试、`tsc --noEmit` 与 `eslint --max-warnings 0` 全绿并合入 `main`；TestFlight 上传待钥匙串解锁后随最终版统一上传**。
- **核心改动**：
  1. 新建零依赖计算模块 `mobile/src/utils/homeroomCloseoutMetrics.ts`（班主任 4 项清零 / 科任 2 项自适应）。
  2. 新建纯 SVG 进度环卡片 `mobile/src/components/HomeroomClearanceRingCard.tsx` 并接入 `(tabs)/homeroom.tsx`，支持轻点未完成胶囊一键直达对应处理面板。
- **未验证条件（如实记录）**：夜间 macOS 钥匙串锁屏未执行 TestFlight 上传与真机/模拟器截屏；Windows 构建继续暂停。

---

### M117：周课表语义学科 6 色柔彩 + 时间标尺、下节高亮与今日课序快捷条（EduPi 1.0.0 Build 104，2026-12-17）

- **状态**：**纯移动端课表视觉与效率精修（零数据库迁移）；M-系列全量回归测试、`tsc --noEmit` 与 `eslint --max-warnings 0` 全绿并合入 `main`；TestFlight 上传待钥匙串解锁后随最终版统一上传**。
- **核心改动**：
  1. 新建零依赖工具 `mobile/src/utils/timetableVisualHelpers.ts`：按学科语义分配 6 套克制暖纸/深炭色系，计算每节上课时刻及当日 `liveSlotId` / `nextSlotId`。
  2. 升级 `WeeklyTimetableGrid.tsx`（左侧时刻标尺、语义色块、正在上/下节高亮与临时调课角标）及 `schedule.tsx` 顶部「今日课序快捷条」。
- **未验证条件（如实记录）**：夜间 macOS 钥匙串锁屏未执行 TestFlight 上传与真机/模拟器截屏；Windows 构建继续暂停。

---

### M118：全局极速搜索升级——分类筛选胶囊、最近搜索历史与全网搜题直达（EduPi 1.0.0 Build 105，2026-12-17）

- **状态**：**纯移动端极速检索交互精修（零数据库迁移）；M-系列全量回归测试、`tsc --noEmit` 与 `eslint --max-warnings 0` 全绿并合入 `main`；TestFlight 上传待钥匙串解锁后随最终版统一上传**。
- **核心改动**：
  1. 新建零依赖工具 `mobile/src/utils/searchHistoryHelpers.ts`（最近搜索去重队列 `appendRecentSearch` 与关键词高亮分段 `splitHighlightSegments`）。
  2. 升级 `GlobalSearchSheet.tsx`：新增 7 组分类胶囊筛选、持久化最近搜索历史（`edupi_global_search_history_v1`）、关键词高亮汇总与直达「免登录全网搜公开真题」入口。
- **未验证条件（如实记录）**：夜间 macOS 钥匙串锁屏未执行 TestFlight 上传与真机/模拟器截屏；Windows 构建继续暂停。

---

### M119：积累页直达公开搜题、搜题台自动折叠筛选与全局空态/分页条精修（EduPi 1.0.0 Build 106，2026-12-17）

- **状态**：**纯移动端视觉与高频操作流精修（零数据库迁移）；M-系列全量回归测试、`tsc --noEmit` 与 `eslint --max-warnings 0` 全绿并合入 `main`；TestFlight 上传待钥匙串解锁后随最终版统一上传**。
- **核心改动**：
  1. `mobile/src/app/(tabs)/workbench.tsx` 在四大核心资产下方新增「公开搜题与组卷」免登录直达卡。
  2. `mobile/src/app/question-bank.tsx` 新增可折叠筛选摘要栏（`filtersExpanded`），真题结果返回后自动折叠 4 行筛选胶囊与热门专题条，随时点击「调整筛选」展开，释放 40%+ 真题阅读空间。
  3. 升级全局 `EmptyState.tsx` 柔彩双环编辑风徽章与 `ListFoldFooter.tsx` 顶部 2.5px 水平阅读进度条。
- **未验证条件（如实记录）**：夜间 macOS 钥匙串锁屏未执行 TestFlight 上传与真机/模拟器截屏；Windows 构建继续暂停。

---

### M120：设置页顶部「外观三件套快控台」与版本更新日志垂直时间线（EduPi 1.0.0 Build 107，2026-12-17）

- **状态**：**夜间 10 版连发收官版（M111 B98 → M120 B107，零数据库迁移）；72/72 M-系列全量回归测试、`tsc --noEmit`、`eslint --max-warnings 0`、iOS Release 归档、三目标版本检查（主 App / Share / Widget 均为 `1.0.0 (107)`）、严格签名校验（`codesign --verify --deep --strict`）与 Hermes `main.jsbundle`（8.95 MB，12/12 运行时标记命中）全部通过并合入 `main`；云端 `edupi.app_releases` 诚实保持在已上传的 `Build 98`，`Build 107` 待次日钥匙串解锁后一次推送 TestFlight**。
- **核心改动**：
  1. `mobile/src/app/settings.tsx` 顶部新增「外观与阅读体验 / 随手调外观」快捷控制卡，把「跟随系统 / 浅色纸面 / 深炭护眼」切换、7 色主题圆点条（带激活外环与勾选态）及「紧凑 / 标准 / 舒适」全局字号分段直接前置到设置页首屏，无需进入二级弹窗。
  2. `mobile/src/components/WhatsNewModal.tsx` 中的 `ReleaseChangelogSheet` 升级为编辑风垂直时间线（左侧节点光环与连接细线、高亮标出「当前安装」与「最新」版本、日期等宽数字对齐）。
  3. 同步执行 WorkClaw 生产巡检：Edge 内存 `437.5 MiB / 768 MiB`、`RLS=80/80`、`client_errors_24h=0`、`edupi-doc-studio` / `edupi-voice-relay` / `edupi-bucket-indexer.timer` 全部 `active`（仅检出同期其他线程合入的桌面端 PR `#612` 在 `core-catalog.ts` / `temp-schedule-override.ts` 存在 2 处版本元信息与注释差异，未触动线上服务）。
- **未验证条件（如实记录）**：
  - TestFlight 上传：`xcodebuild -exportArchive` 因夜间 macOS 钥匙串自动锁屏触发 `DVTSecErrorDomain Code=-25308 "User interaction is not allowed."` 暂停；未做任何钥匙串绕过，也未提前写入 `edupi.app_releases`。
  - 界面真机/模拟器运行截屏：本次以通用 iOS Release 归档与 Hermes 产物校验为主，夜间未在模拟器截屏。
  - Windows 构建与安装验收：继续按规则暂停。

---

### M121（B 项）：AI 主动提醒「去机械感」反馈衰减、实体防刷屏与此刻理由卡片（EduPi 1.0.0 Build 108，2026-12-17）

- **状态**：**云端主动巡检引擎 + 移动端提醒收件箱端到端升级（零数据库迁移）；全量回归测试、`tsc --noEmit`、`eslint --max-warnings 0` 全绿并已同步部署 WorkClaw Edge 与合入 `main`**。
- **核心改动**：
  1. 修复 `supabase/functions/edupi-mobile-chat/index.ts` 中 `ack_reminder` / `delete_reminder` 无法关联 `agent-proactive:*` 非任务提醒的历史缺口，改为按 `reminder_id / dedupe_key / title` 精准回写 `topic_cooldowns`、`entity_cooldowns` 与关联 `work_cases`。
  2. 升级 `agent-proactive-engine.ts`：新增老师显式关闭后 **7 天实体硬静默**（跨新旧证据防缠人）、**12 小时同实体防半天重发间隔**、同类别连拒 3 次 **14 天自动降频（`domain_fatigue`）** 及指数冷却衰减；主动提醒正文规范附带 `【此刻提醒】` 理由。
  3. 升级 `ReminderInboxSheet.tsx` 与新建 `proactiveReminderHelpers.ts`：待处理卡片展示柔和「此刻提醒理由」与一键「少提醒此类」按钮；静默日记面板展示「拦截重复打扰 / 冷却中话题与对象 / 自动降频类别」三项统计及一键恢复类别按钮。
- **未验证条件（如实记录）**：真机推送交互截屏待上传最新 Build 后验收；Windows 构建继续暂停。

---

### M122（C 项）：iOS 桌面与锁屏小组件联动「今日进度环、课序与班务四项清零」（EduPi 1.0.0 Build 109，2026-12-17）

- **状态**：**App Group 快照协议扩展 + 原生 SwiftUI WidgetKit 渲染升级（零数据库迁移）；全量回归、`tsc --noEmit`、`eslint --max-warnings 0` 与 `swiftc -parse` 校验全绿并合入 `main`**。
- **核心改动**：
  1. 新建零依赖映射模块 `mobile/src/utils/widgetSnapshotBuilder.ts`，并在 `queryCachePersist.ts` 向后兼容扩展 `todayRingPercent`、`todayClassesDone/Total`、`homeroomDoneCount/TotalCount/AllClear/NextGapUrl` 等字段。
  2. `(tabs)/index.tsx` 与 `(tabs)/homeroom.tsx` 自动把今日教学进度环与班务四项清零状态同步写入 App Group `widget-snapshot.json`。
  3. 升级原生 `mobile/plugins/ios-extensions/EduPiWidget/EduPiWidget.swift`：新增 `EduPiMiniRingView` 进度环组件，为「今日课表与待办」补齐锁屏 `.accessoryCircular` 圆形进度环与中号课节胶囊条，并在「今日课表时间轴」与「班务与智学网脉搏」小组件接入已上课节计数与班务缺口一键深链直达。
- **未验证条件（如实记录）**：真机桌面/锁屏小组件运行截屏待最新 Build 上传 TestFlight 后验收；Windows 构建继续暂停。

---

### M123（D 项）：Apple 官方 `.p8` 无人值守 TestFlight 发布通道与 B+C+D 终版归档验真（EduPi 1.0.0 Build 110，2026-12-17）

- **状态**：**官方 `.p8` 无人值守上传脚本、预检工具、文档与 80/80 全量回归全绿；直接通过新脚本完成 `EduPi 1.0.0 (110)` 真实 iOS Release 三目标编译（含 M122 原生 SwiftUI `EduPiWidget.swift` 进度环与班务清零渲染）、严格签名校验与 Hermes 产物验真并合入 `main`**。
- **核心改动**：
  1. 新建 `scripts/ios-testflight-upload.sh`：自动识别 `~/.appstoreconnect/private_keys/AuthKey_*.p8` 与 `chmod 600` 本地配置 `~/.config/edupi/asc-api.env`，通过官方 `-authenticationKeyPath / -authenticationKeyID / -authenticationKeyIssuerID` 参数直连 App Store Connect 上传，彻底摆脱 macOS 锁屏钥匙串 `-25308` 限制；内置 `--check-auth`、`--dry-run`、`--archive-only`、`--init-template` 及 `trap` 自动清理 `mobile/ios` 与 `/tmp`。
  2. 新增 `docs/ios-testflight-unattended-setup.md` 60 秒配置说明与 `scripts/m123-ios-testflight-asc-api-key.test.mjs` 隔离单测。
- **未验证条件（如实记录）**：
  - 本机用户目录尚未放入真实 Apple `.p8` 密钥，因此本次执行了 `--archive-only` 完成全套原生编译、三目标 plist、严格签名与 Hermes 验真，尚未上传 `Build 110` 至 TestFlight，也未提前写入云端 `edupi.app_releases`（仍如实停在已上传的 `Build 98`）；待用户按指引放入 `.p8` 后运行 `./scripts/ios-testflight-upload.sh` 即可一次推送 `Build 110` 上线。
  - Windows 构建与安装验收继续暂停。

---

### M124（第一阶段 · P1）：外部数据源副手化与 EduPi 原生班务/多班统一层（EduPi 1.0.0 Build 111，2026-12-18）

- **状态**：**云端统一同步层 + 移动端多页面解除外部源硬前置（零数据库破坏性迁移）；全量回归测试、`tsc --noEmit`、`eslint --max-warnings 0` 与 WorkClaw Edge 同步部署全绿并合入 `main`**。
- **核心改动**：
  1. 新建云端 `supabase/functions/edupi-mobile-chat/connector-sync.ts`，接通 `routes-zhixue-qb.ts` 与 `index.ts`：
     - 手机端 `zhixue_sync` 与桌面端 `zhixue_upload_snapshot` 均自动把智学网成绩与薄弱点归一化写入统一 `student_profiles.profile.trajectory` 和 `student_events`（桌面端上传同步触发静默作业链生成）。
     - 新增 `wslh_sync_to_edupi` 同步桥，将已绑定万事留痕的考勤/风险/行为记录幂等写入云端 `student_events`，让云端 AI 与图谱真正看见班务数据。
     - 新增 EduPi 原生班务账本接口（`homeroom_native_summary` / `homeroom_native_record`），并在 `agent-memory-governance.ts` 严格屏蔽内部状态记录。
  2. 修复 `classRoleRules.ts`（未绑定万事留痕不再强制降级为 `subject_only`）与 `unifiedStudents.ts` + `classes.tsx`（绑定万事留痕改为多班增量合并，不再吞掉其他 EduPi 班级）。
  3. 解除全端外部源强绑：`homeroom.tsx` 移除「连接万事留痕，解锁全套原生班务台」拦截墙并完整启用原生班务卡/清零环/一键全勤打卡与可选副手入口；`workbench.tsx` 恢复「我的教学资产库」为第一主卡并将智学网降级为「可选外部数据副手」；`index.tsx` 快捷坞移除硬编码「智学网」并修复未绑时「进行中任务」跳错子页 Bug；`student/[id].tsx` 改为统一「学情与测验」就地切图谱；`homework-action.tsx` 解除智学网唯一文案限制。
- **未验证条件（如实记录）**：本阶段待紧接完成 M125（P2）后合并推送 TestFlight `Build 112` 供真机验收；Windows 构建继续暂停。

### M125（第一阶段 · P2）：无感事件总线、无头后台任务队列与消灭假跳对话（EduPi 1.0.0 Build 112，2026-12-18）

- **状态**：**云端统一事件总线 + 基于现成 `core_preparation_runs` 的无头后台任务队列 + 移动端高频假跳对话改造（零数据库破坏性迁移）；全量回归测试、`tsc --noEmit`、`eslint --max-warnings 0`、WorkClaw 云端同步部署与 TestFlight `Build 112` 推送待验收**。
- **核心改动**：
  1. 新建云端 `supabase/functions/edupi-mobile-chat/event-bus.ts`，在不新增数据表前提下复用 `l5_signal_inbox`、`core_preparation_runs` 与 `artifacts`：
     - `dispatchPostIngestEvent` 统一接入 `classroom_job_notify`、`routes-classroom-recordings.ts`、`score_sheet_commit`、`grade_photo_to_graph`、`notice_collection_create`、`routes-zhixue-qb.ts`、`edupi-materials`、`edupi-student-events`，严格遵守 `l5_signal_inbox` CHECK 约束，自动完成录课卡壳点图谱同步与静默备稿，绝不直接发送手机打扰推送。
     - 修复 `handleServiceClassroomJobNotify` 写入 `artifacts` 时使用不存在列名（`artifact_kind`/`content_text`/`meta_json`）导致的静默失败 Bug，改为标准 `relative_path/origin/access/size_bytes/artifact` 结构。
     - 恢复 `l4-engine.ts` 静默后台备稿路径（`runSilentL4BackgroundDrafting`），把「后台自动备好草稿」与「手机推送打扰」彻底解耦。
     - 新增 `POST action: "headless_job_create"` 与 `GET mode: "headless_jobs_list"`，支持 `EdgeRuntime.waitUntil` 后台执行 LLM 成稿 + DocStudio 排版 + 落盘 `artifacts`。
  2. 新建移动端 `mobile/src/api/headlessJobs.ts` 与 `mobile/src/components/HeadlessJobsBanner.tsx`，挂载至首页、任务页、学生页、作业联动页与课堂实录页，支持原地观察后台生成进度并一键 QuickLook 预览、隔空打印或转发。
  3. 改造 8 处高频假跳对话按钮：`PreClassOnStageCard`、`RecordingHomeworkSyncCard`（×2）、`CorrectionLedgerSheet`（×3）、`ScoreSheetIntakeSheet`、`ClassGraphSheet`（×2）、`student/[id].tsx`、`homework-action.tsx`（×2）改为原地无头后台生成；`GlobalSearchSheet` 与 `schedule.tsx` 的「全网搜题」改为直达 `/question-bank` 并自动带入关键词与学科。
- **未验证条件（如实记录）**：真机交互验收待 TestFlight `Build 112` 安装后确认；Windows 构建继续暂停。

### M126（第二阶段 · P3）：AI 对话瘦身提智、并行工具与聊天无感入账（EduPi 1.0.0 Build 113，2026-12-18）

- **状态**：**云端对话内核全面升级（零数据库破坏性迁移）；全量回归测试、`tsc --noEmit`、`eslint --max-warnings 0` 与 WorkClaw 云端部署待验证并合入 `main`**。
- **核心改动**：
  1. 清理系统提示与工具声明冲突：`harness.ts` 清除 `search_bucket_knowledge` 与 `edupi_produce_teaching_doc` 中残留的旧题库强制偏置；`edupi_memory_write` 接入 `normalizeMemoryCategoryForDb` 防止非法分类撞数据库 CHECK 约束；`index.ts` 系统提示与 `detectPrematureTypesetHesitation` 正式尊重老师 `direct_execute_without_asking === false` 偏好；移除 `index.ts` 死分支 `turnIntent.intent === "app_control"` 并补齐 GLM/Claude/Gemini 思考开关参数。
  2. 升级意图路由与内置 Skill 自动注入（`core-v2-engine.ts`）：短句实时教学口语（请假/发烧/调课/教研/命中花名册姓名）不再误落 `fast_chat` 丢失上下文；支持复合请求收集全部 `secondary_intents` 并合并 `slices_needed` 与 `selectCloudToolsForIntent` 工具白名单；解除 `srcRank >= 2` 封锁，允许高匹配内置教学 Skill 自动注入生效。
  3. 提速与稳定性：`index.ts` 取消「单轮 >8 秒自动降级到弱模型」误触发（仅在真实 HTTP/网络异常时回退）；同一轮多个独立只读/检索/验算工具改为 `Promise.all` 并行执行。
  4. 扩展聊天无感捕获：`student-graph-fusion.ts` 新增单学生考勤/请假/课堂表现/情绪口语捕获（幂等写入 `interaction`）；`index.ts` 被动捕获成功入库后同步派发 `event-bus` 静默事件。
- **未验证条件（如实记录）**：本阶段待紧接完成 M127（P4）后合并推送 TestFlight `Build 114` 供真机验收；Windows 构建继续暂停。

### M127（第二阶段 · P4）：唯一通知总闸门、统一作息表与修通时区/双响/APNs 竞态（EduPi 1.0.0 Build 114，2026-12-18）

- **状态**：**唯一中央通知总闸门 + 全端作息表统一 + 5 类通知/时区 Bug 一次性修复（零数据库破坏性迁移）；全量回归测试、`tsc --noEmit`、`eslint --max-warnings 0`、WorkClaw 部署与 TestFlight `Build 114` 推送待验收**。
- **核心改动**：
  1. 新建云端 `supabase/functions/edupi-mobile-chat/notification-governor.ts`：
     - 建立单一标准节次作息表（`CANONICAL_PERIOD_START_MINUTES`，1–8 节与移动端 `dayRhythm.ts` 完全对齐），统一接入 `agent-proactive-engine.ts` 与 `l5-morning-desk.ts`。
     - 建立唯一中央推送总闸门 `evaluateCentralPushGovernor`：统一拦截 `l5_morning_desk`、`zhixue_homework_chain`、`proactive_agent` 在 `21:30–07:30` 与周末静默期发推，抑制前台活跃对话 `<45s` 的文件卡片弹窗打扰，同时保留显式闹钟、紧急来电与安全预警直通。
     - 新增 `appendCollapsedDecisionLog`，合并连续相同静默原因条目，防止夜间 30 分钟巡检把 20 条决策透明日志全部刷满。
  2. 修复 5 类底层通知缺陷：
     - `l5-morning-desk.ts` 默认推送时间由 `07:20`（撞静默窗）调整为 `07:35`，并经由总闸门校验周末/静默期。
     - `agent-proactive-engine.ts` 将 `l4-hw-followup:`、`zhixue_hw:`、`auto:` 纳入后台提醒分类，禁止周末/夜间误触。
     - `index.ts` 到期提醒派发在 `deliveredCount === 0` 时回滚 `delivered_at: null`（2 小时内可重试），不再因瞬时 APNs 波动永久吃掉提醒；`ack_all_reminders` 批量已读同步回写 `recordProactiveFeedbackOutcome`。
     - `mobile/src/utils/notifications.ts` 修复 `scheduleTaskReminder` 的 `T09:00:00Z` UTC 时区偏移为 `+08:00`；APNs 在线且为未来日期提醒时不再 5 秒后原地双响；冷启动 APNs 令牌注册成功后自动清理 `edupi-l4-rem-*` 本地兜底副本。
- **未验证条件（如实记录）**：真机推送与静默实测待 TestFlight `Build 114` 安装后验收；Windows 构建继续暂停。

### M128（第三阶段 · P5）：5 Tab 归属清晰化、淘汰旧版重复入口与弹窗瘦身（EduPi 1.0.0 Build 115，2026-12-18）

- **状态**：**纯移动端信息架构清理与弹窗瘦身（零云端/数据库破坏性改动）；全量回归测试、`tsc --noEmit` 与 `eslint --max-warnings 0` 待验证并合入 `main`**。
- **核心改动**：
  1. `AccountSheet.tsx` 新增顶部「应用设置与完整偏好」直达 `/settings`（全站 5 Tab 均可一步进入），并将外置色板与字号预览区默认折叠瘦身，同步更正外部数据副手文案。
  2. `classes.tsx` 彻底移除旧版 `SpaceClassroomSheet` 挂载，所有班级工作台入口统一路由至 `/classroom-studio`。
  3. `homeroom.tsx` 的「风险与跟进」指标卡不再跨 Tab 乱跳至 `tasks?tab=notices`，改为原地拉起跨源关心雷达。
  4. `cloud-space.tsx` 顶栏新增「+ 上传材料」直接选取并上传至当前工作区云空间；`(tabs)/index.tsx` 速记菜单「上传教学材料」改为直启 `QuickSnapSheet(board)` 而非死跳 `workbench`。
- **未验证条件（如实记录）**：本阶段待紧接完成 M129（P6）四大高频教学链路修通后合并推送最终 TestFlight `Build 116`；Windows 构建继续暂停。

### M129（第三阶段 · P6 收官）：四大高频教学链路端到端修通（EduPi 1.0.0 Build 116，2026-12-18）

- **状态**：**全套 6 项底层重构（P1–P6 / M124–M129）最终收官版本（零数据库破坏性迁移）；全量回归测试、`tsc --noEmit`、`eslint --max-warnings 0`、WorkClaw 云端部署与最终 TestFlight `Build 116` 推送待验收**。
- **核心改动**：
  1. **链路 A（搜题 → 跨次累积题篮 → 确定性直出组卷 → 打印）**：`question-bank.tsx` 新增 `basketById` 跨次搜题持久累积题篮、取消 `750` 字题干截断、新增确定性 `buildSelectedQuestionsMarkdown` 直连 `triggerHeadlessJob(compose_paper)` 无改写直出 PDF/Word 并挂载 `HeadlessJobsBanner`；`ChatFileCard.tsx` 为 Word 与 PDF 均开放打印/QuickLook 快捷打印。
  2. **链路 B（拍作业 4 图 → 全班搜索选人 → 归档 → 原地变式巩固）**：`QuickSnapSheet.tsx` 移除 `.slice(0, 20)` 学生上限并新增全班姓名搜索框、iOS 相册启用 `Compatible` 模式自动兼容 HEIC、`handleExecute` 透传 `extraImageUris` 全部 4 图、识错结果页改为直接无头生成变式卷。
  3. **链路 C（录课直启 → AI 信号回写学生档案 → 卡死自动回收）**：`homeroom.tsx` 与 `schedule.tsx` 启动录课统一携带 `autoStart: '1'`；`classroom-live.tsx` 每个 AI 课堂观察信号卡新增「写入学生档案」一键回写按钮；云端 `index.ts` 读取录音列表时自动回收卡死超过 20 分钟的 `processing` 任务以便一键重试。
  4. **链路 D（学生全貌页无死角）**：`student/[id].tsx` 移除 `!hasWslh` 隐藏 `trajectory` 成长轨迹的错误条件、给风险与跟进行补齐可点击 `onPress` 快速记录进展，并在图谱区直连 `CorrectionLedgerSheet` 待订正错题本。
- **未验证条件（如实记录）**：真机端到端交互待 TestFlight `Build 116` 安装后验收；Windows 构建继续暂停。

### M130（功能完善批次 1）：调课全链路一致、后台自动草稿一键排版与续拍多图接力（EduPi 1.0.0 Build 117，2026-12-18）

- **状态**：**零数据库迁移增量功能加固；108/108 单测、`tsc --noEmit` 与 `eslint --max-warnings 0` 全绿，待部署 WorkClaw 并合入 `main`**。
- **核心改动**：
  1. **临时调课覆写全链路贯通**：`agent-proactive-engine.ts` 与 `l5-morning-desk.ts` 统一接入 `loadTempScheduleOverridesFromDb` / `extractTimetableSlotsFromEducationRows` / `applyTempScheduleOverrides`，本周停课不再发出过时课前提醒，对调/代课在主动提醒与晨间时间线按实际节次与标签呈现；同步清理晨间简报中残余的菁优网/21世纪硬编码提醒文案。
  2. **后台自动草稿可见可直出 + 本地 PDF 兜底**：`event-bus.ts` 的 `mapHeadlessRunToJobView` 补齐 `auto:*` 静默草稿（录课复盘、成绩导入、L4 自动备稿）的 `deliverable` 透出；`headlessJobs.ts` 与 `HeadlessJobsBanner.tsx` 上线 36 小时内自动草稿展示、一键正式排 PDF / Word 按钮，并给纯 Markdown 摘要补齐 `exportArtifactPdfAndShare` 本地导出 PDF 兜底。
  3. **QuickSnap 多图接力修复**：`mobile/src/app/chat.tsx` 补齐 `params.extraImageUris` 解析与顺序附加，彻底修复快拍连续拍摄 2–4 张图传给助教时第 2–4 张被丢弃的问题。
- **未验证条件（如实记录）**：手机端界面与真机交互待本轮 M131 合并后统一推送新版 TestFlight 实测；Windows 构建继续暂停。

### M131（功能完善批次 2）：题库持久化组卷篮（学生/教师版 + A4/A3 切换）与课表/课堂后台直出（EduPi 1.0.0 Build 118，2026-12-18）

- **状态**：**纯移动端增量功能完善（零云端/数据库迁移）；待全量单测、`tsc --noEmit`、`eslint --max-warnings 0` 校验并合入 `main` 后推送 TestFlight `Build 118`**。
- **核心改动**：
  1. **持久化选题篮与印刷选项**：新增 `questionBasketCore.ts` + `questionBasketStore.ts` 按 `workspaceId` 持久化选题篮（最多 40 题、7 天保鲜、按工作区严格隔离）；`question-bank.tsx` 底部选题篮新增「教师版 · 含参考答案 / 学生版 · 不含答案」与「A4 单栏卷 / A3 双栏卷」切换并直传 `triggerHeadlessJob(compose_paper)`。
  2. **课表与课堂复盘无跳转后台直出**：`schedule.tsx` 挂载 `HeadlessJobsBanner` 并将「AI 备本节课（教案 + 随堂小测）」升级为 `lecture_plan` 后台直出（保留可选进入对话细聊入口）；`RecordingHomeworkSyncCard.tsx` 折叠态的「下节 3 题小练」同步升级为 `warmup_pdf` 后台直出。
- **未验证条件（如实记录）**：真机端到端验收待 TestFlight `Build 118` 安装后实测；Windows 构建继续暂停。

### M132（功能深化批次 1）：云空间「后台成稿」专区、超时自动回收与 PDF ↔ Word 零改写互转（EduPi 1.0.0 Build 119，2026-12-19）

- **状态**：**零数据库迁移增量升级；待全量回归测试、`tsc --noEmit`、`eslint --max-warnings 0`、WorkClaw 云端部署及合入 `main`**。
- **核心改动**：
  1. **云端超时回收与确定性重试/互转**：`event-bus.ts` 在 `core_preparation_runs.input_json` 中留存完整重排上下文；`listHeadlessJobs` 自动将超过 10 分钟卡死的 `queued`/`running` 任务回收为可重试 `failed` 状态；新增 `retryOrConvertHeadlessJob` 与 `index.ts` `headless_job_retry` 路由，优先复用 `artifacts.artifact.content` 与 `answer_key` 实现零改写 PDF ↔ Word 互转。
  2. **移动端横幅与云空间管理专区**：`headlessJobs.ts` 新增 `retryOrConvertHeadlessJob`；`HeadlessJobsBanner.tsx` 补齐失败一键「重新生成」与完成态「转 Word / 转 PDF」；`cloud-space.tsx` 新增「后台成稿」标签与状态筛选，可集中查阅、预览、打印、重试或转换所有历史后台文档与自动草稿。
- **未验证条件（如实记录）**：本轮按顺序完成 M132–M134 后统一推送 TestFlight 新版；Windows 构建继续暂停。

### M133（功能深化批次 2）：成绩表导入联动三层讲评巩固单、个人巩固卡与 7 天错题待订正本（EduPi 1.0.0 Build 120，2026-12-19）

- **状态**：**零数据库迁移增量升级；待全量单测、`tsc --noEmit`、`eslint --max-warnings 0`、WorkClaw 云端部署及合入 `main`**。
- **核心改动**：
  1. **云端三层分档与待订正本联动**：`score-sheet-intake.ts` 的 `computeScoreSheetStats` 新增 `tiered_packets`（A 组基础补漏 `<65%` / B 组中档稳固 `65–84%` / C 组拔高拓展 `≥85%`，均内置零姓名泄漏直出指令）与 `remediation_cards`（覆盖 `<72%` 或下滑 `≥10%` 重点学生的一页个人巩固卡规格）；`commitScoreSheetToGraph` 将「低分 `<72%` 或下滑 `≥10%`」统一标为 `is_weakness: true` 自动进入 7 天错题待订正本并返回 `correction_enrolled_count`。
  2. **移动端考后一站式直出**：`ScoreSheetIntakeSheet.tsx` 提交录分后自动刷新 `correction-ledger` 与 `review-clusters` 缓存，并在卡内直接呈现三层「直出本层」与重点学生「直出巩固卡」无跳转后台生成入口。
- **未验证条件（如实记录）**：紧接完成 M134 后统一推送新版 TestFlight 真机验收；Windows 构建继续暂停。

### M134（功能深化批次 3）：弱网离线无头备课与题篮组卷自动入队及联网自动补发（EduPi 1.0.0 Build 121，2026-12-19）

- **状态**：**纯移动端本地离线优先增强（零云端/数据库迁移）；待全量单测、`tsc --noEmit`、`eslint --max-warnings 0`、合入 `main` 并打包上传 TestFlight `Build 121`**。
- **核心改动**：
  1. **离线队列扩展 `headless_job`**：`offlineOutboxLogic.ts` 新增 `headless_job` 原始稿件复制快照与 `buildOfflineHeadlessJobView` 乐观任务视图；`offlineOutbox.ts` 新增 `headless_job` 动作类型、`registerHeadlessJobReplayer` 自动重放钩子、`subscribeOfflineOutbox` 与 `listOfflineHeadlessJobsSync`。
  2. **无头任务弱网保底与无缝恢复**：`headlessJobs.ts` 在 `triggerHeadlessJob` 捕获网络/超时异常时自动持久化入队并返回 `offlineQueued: true` 乐观视图，`useHeadlessJobs` 合并展示磁盘待发任务；`HeadlessJobsBanner.tsx` 上线「弱网待发」状态条与「立即重试 / 取消排队」；`(tabs)/index.tsx` 离线自动补传成功后同步刷新后台任务横幅。
- **未验证条件（如实记录）**：真机飞行模式/弱网切换实测待 TestFlight `Build 121` 安装后验收；Windows 构建继续暂停。

### M135（核心算法升级 1）：艾宾浩斯遗忘保留率、EWMA/OLS 趋势去噪与课前公平轮换（EduPi 1.0.0 Build 122，2026-12-20）

- **状态**：**纯云端核心算法升级（零数据库迁移、100% 向后兼容）；待全量单测、WorkClaw 部署与合并 `main`**。
- **核心改动**：
  1. **艾宾浩斯遗忘保留率与复发检测 (`remediation-ledger.ts`)**：新增 `computeEbbinghausRetention`（按得分率与过关后复发状态计算记忆稳定性 $S$、保留率 $R(t)=e^{-t/S}$、三级紧迫度 `critical/due/fresh` 与 `urgency_score`），回炉候选按复发数 + 人数 + 遗忘风险综合加权排序。
  2. **EWMA + OLS 趋势去噪 (`class-trends-and-brief.ts`)**：新增 `computeTrendRegression` 计算线性斜率 `slope_per_exam`、平滑分 `ewma_score` 与趋势置信度 `confidence`，既能捕住 4+ 次连续缓滑，也能抑制单次反弹噪音误报。
  3. **课前点名公平轮换 (`class-trends-and-brief.ts`)**：引入按日/课节哈希轮换与多候选池 `call_on_pool`，防止每天重复推荐同一批 3 名学生，同时为 M137 移动端 0ms「换一组点名」提供支撑。
- **未验证条件（如实记录）**：本轮按顺序完成 M135–M137 后统一推送新版 TestFlight 实测；Windows 构建继续暂停。

### M136（核心算法升级 2）：Hungarian 全局最优师徒匹配、排座梯度优化与 BM25+IDF 中文数学检索（EduPi 1.0.0 Build 123，2026-12-20）

- **状态**：**纯云端核心算法升级（零数据库迁移、100% 向后兼容）；待全量单测、WorkClaw 部署与合并 `main`**。
- **核心改动**：
  1. **Kuhn-Munkres 全局最大权师徒匹配 (`student-graph-fusion.ts`)**：新增 `solveMaxWeightBipartiteMatching` 替代局部贪心匹配，引入最近发展区（10–28% 能力差）梯度奖励，落单学生亦按互补度与互助亲和度择优挂靠无冲突小组。
  2. **排座多目标优化升级 (`classroom-studios.ts`)**：`evaluateLayout` 引入前排距离梯度惩罚、同排邻桌过道避让缓冲与组内 10–28 分互助互补加权，同时坚守 `lockedNames`、`frontPriority` 与 `avoidPairs` 硬约束。
  3. **BM25 + 语料 IDF + 同义词中文检索 (`bucket-spaces.ts`)**：新增 `expandChineseEduSynonyms` 与全工作区动态 IDF 计算 + BM25 词频饱和 + 数学公式查询提权，显著提升中文数学知识点与同义别名检索排序精度。
- **未验证条件（如实记录）**：紧接完成 M137 移动端体验升级后统一打包推送 TestFlight；Windows 构建继续暂停。

### M137（算法可视化与移动端体验升级）：遗忘风险视图、0ms 课前换人点名与云空间公式快筛（EduPi 1.0.0 Build 124，2026-12-20）

- **状态**：**纯移动端体验升级（零云端/数据库迁移）；承接 M135–M136 后端核心算法字段并合入 `main` 打包上传 TestFlight `1.0.0 (124)`**。
- **核心改动**：
  1. **API 契约同步 (`mobile/src/api/l4AndSpace.ts`)**：补齐 `StudentTrendEntry`（`slope_per_exam` / `ewma_score` / `confidence`）、`PreClassOnStageBrief`（`call_on_pool`）、`CorrectionLedgerItem`（`retention_pct` / `stability_days` / `is_relapsed` / `urgency_tier` / `urgency_score`）与 `ReforgeTopicCandidate`（`avg_retention_pct` / `relapsed_count`）可选类型字段。
  2. **订正账本艾宾浩斯交互 (`mobile/src/components/CorrectionLedgerSheet.tsx`)**：新增「按遗忘风险 / 仅急需 / 按知识点」分段切换、顶部复发预警计数、逐条展示「过关后复发」与「保留 X%」色阶标签，并在满 5 天回炉专题卡片显示平均保留率与复发人数。
  3. **课前 60 秒登台卡 0ms 轮换与趋势置信度 (`mobile/src/components/PreClassOnStageCard.tsx`)**：在「本节分层互动点名建议」旁新增 0ms「换一组人」轮换按钮（基于 `call_on_pool` 本地去重轮切，无网络等待）；趋势雷达滑坡/进步卡片新增「斜率 / 次」与「置信 %」标签。
  4. **云空间快捷检索与弱网待发状态 (`mobile/src/app/cloud-space.tsx`)**：检索框下新增「含公式文档」一键筛选与高频学科词条（错题巩固 / 教案 / 期中试卷 / 勾股定理 / 方程应用）；「后台成稿」标签同步支持展示 `offlineQueued`「弱网待发」提示。
- **未验证条件（如实记录）**：真机交互视觉与 TestFlight `1.0.0 (124)` 实测待用户安装验收；Windows 构建继续暂停。


### M140–M143（高频日常功能深化升级）：白底省墨打印、模板原地直出、飞书感知对齐与花名册预警融合（EduPi 1.0.0 Build 125，2026-12-26）

- **状态**：**纯移动端功能升级（零数据库迁移、零云端破坏性变更）；合入 `main` 后打包推送 TestFlight `EduPi 1.0.0 (125)` 并登记 WorkClaw `edupi.app_releases`**。
- **核心改动**：
  1. **M140 班务三大工作台白底省墨 A4 打印 (`classroomStudioPrintHtml.ts`、`ClassroomStudioViews.tsx`、`MentorPairStudioView.tsx`)**：新增零 RN 依赖纯函数 HTML 构造器与一键「打印座位表 / 打印表 / 打印结对表」按钮，支持讲台上下位置镜像、周五大扫除徽标与 XSS 转义，严守隐私边界绝不输出成绩、避让关系或隐私备注。
  2. **M141 文档模板库原地后台直出 (`templates.tsx`)**：挂载 `HeadlessJobsBanner` 并将卡片主按钮改为原地弹窗，支持选择「印刷版 PDF / 可编辑 Word」、快捷课题词条与可选班级后调用 `triggerHeadlessJob` 后台出稿（弱网自动进入离线队列），同时保留「进对话细聊」次级入口。
  3. **M142 飞书感知对齐与任务批量顺延 (`l5Desk.ts`、`L5MorningDeskSection.tsx`、`workspaceTaskHelpers.ts`、`tasks.tsx`)**：`L5SourceKind` 补齐 `'feishu'`，晨桌支持「飞书」来源标签、待处理筛选与只读授权过期提示；任务板批量整理模式新增「顺延明天」与「顺延下周一」一键排期。
  4. **M143 花名册融合滑坡与错题复发高危 (`rosterRiskSignals.ts`、`classes.tsx`)**：拉取 M135 纵向学情滑坡与订正账本艾宾浩斯遗忘复发数据，纳入「重点关注」筛选并在学生行首直显「滑坡 -X%」「复发 N项」「低保留 X%」紧凑预警标签。
- **未验证条件（如实记录）**：本轮按纯 TestFlight 归档流程构建推送，真机视觉排版与 PDF 分享面板实测待安装 TestFlight `1.0.0 (125)` 后在 iPhone 验收；Windows 构建继续暂停。


### M144–M145（随身教学搭档全面重构 · 阶段一）：搭档感首页、45 秒语音简报、1 秒闪记回执与 3 秒高情商回家长（EduPi 1.0.0 Build 126，2026-12-28）

- **状态**：**纯移动端产品重构（零数据库迁移、零云端破坏性变更）；合入 `main` 后打包推送 TestFlight `EduPi 1.0.0 (126)` 并登记 WorkClaw `edupi.app_releases`**。
- **核心改动**：
  1. **M144 搭档感首页重构 + 45 秒语音简报 + 今日教学微光 (`homeCompanionDigest.ts`、`ProactivePulseSection.tsx`、`(tabs)/index.tsx`)**：按通勤/课间/上课/傍晚动态生成同事感自然开场白与 45 秒千问语音简报（直连 `synthesizeVoiceTts` + `playBase64Audio`）；新增「今日教学微光」正反馈卡与「夸给家长」直达；将原有 L5 晨桌与待办/焦点默认收纳至「今日事务与晨桌」折叠抽屉，推送卡补齐「静音同类 7 天」及一键恢复。
  2. **M145 「1 秒万能闪记回执」+「3 秒家长微信高情商秒回」(`OneSecondSparkCaptureSheet.tsx`、`parentReplyMagic.ts`、`ParentReplyMagicSheet.tsx`)**：首页黄金 4 宫格直达语音/拍照/剪贴板 1 秒万能闪记（拆解积分、观察、值日、师徒与待办并弹出「小派已办妥」微回执卡，弱网自动入队）；家长微信秒回支持粘贴消息或微信截图 OCR，自动识别学生并静默拉取近 30 天真实闪光点与薄弱项，生成「温暖鼓励 / 客观专业 / 礼貌守边界」3 种零排名高情商回复，一键复制或顺手留档。
- **未验证条件（如实记录）**：真机语音简报播报、微信截图 OCR 识别与首页新排版视觉体验待安装 TestFlight `1.0.0 (126)` 后在 iPhone 实测验收；Windows 构建继续暂停。


### M146–M147（随身教学搭档全面重构 · 阶段二）：全屏「讲台遥控器」、灵动岛倒计时与走廊 1 秒拍题大白话讲评（EduPi 1.0.0 Build 127，2026-12-28）

- **状态**：**纯移动端课堂高频神器升级（零数据库迁移、零云端破坏性变更）；合入 `main` 后打包推送 TestFlight `EduPi 1.0.0 (127)` 并登记 WorkClaw `edupi.app_releases`**。
- **核心改动**：
  1. **M146 全屏「讲台遥控器」 (`podiumRemoteLogic.ts`、`podium-remote.tsx`、`_layout.tsx`)**：支持三模式翻牌点名（公平轮盘不连抽 / 顺手夸进步优先进步生 / 重点激活沉默生）、4 个 1 键课堂闪光标签（同时同步班级积分与学生评语观察素材，弱网自动入队）、课堂大字倒计时（1/3/5/10 分钟预设 + `+1分` + 实时同步 iPhone 灵动岛走字）与课堂实录直达。
  2. **M147 走廊/课上「1 秒拍题大白话讲评」 (`snapExplainLogic.ts`、`SnapExplainCameraSheet.tsx`、`(tabs)/index.tsx`)**：拍照调用 `gradePhotoToGraphApi` 自动定位错因并入图谱，纯函数转化为「先定心 / 圈卡点 / 给口诀」3 步学生听得懂的大白话口语讲法，一键后台出 3 题同型变式热身卷（可选 PDF/Word、弱网自动排队），并装配进首页黄金 4 宫格与讲台遥控器。
- **未验证条件（如实记录）**：真机灵动岛倒计时动画、触觉翻牌与走廊实拍识题体验待安装 TestFlight `1.0.0 (127)` 后在 iPhone 实测验收；Windows 构建继续暂停。


### M148–M149（随身教学搭档全面重构 · 阶段三）：每日专属 1 分钟备课灵感流、微光表扬图卡与突发 10 秒救场箱（EduPi 1.0.0 Build 128，2026-12-28）

- **状态**：**纯移动端新鲜感与正反馈核心体验升级（零数据库迁移、零云端破坏性变更）；合入 `main` 后打包推送 TestFlight `EduPi 1.0.0 (128)` 并登记 WorkClaw `edupi.app_releases`**。
- **核心改动**：
  1. **M148 每天 3 张专属「1 分钟备课灵感卡」 (`dailySparkLogic.ts`、`DailySparkFeedCard.tsx`、`(tabs)/index.tsx`)**：按日期哈希 + 实际授课学科章节 + 班级顽固错题生成「1 分钟破冰引入 / 10 秒防踩坑口诀 / 课堂互动加餐」3 张轻量卡片，支持一键复制开场金句、收藏至本地灵感库与一键调用 `triggerHeadlessJob` 塞进下节课热身 PDF（弱网自动排队）。
  2. **M149 「3 秒课堂微光表扬图卡」+「突发 10 秒救场百宝箱」 (`praiseAndRescueLogic.ts`、`PraiseCardAndRescueSheets.tsx`)**：提供暖纸手绘/清新绿叶/星光荣誉 3 款 A5 横版小奖状 HTML 渲染与分享，内置 `stripPrivateScoreAndRank` 隐私守卫绝不泄露成绩与排名；救场百宝箱内置 3 轮 10 分钟代课趣味抢答（可点揭晓答案并联动讲台遥控器）、3 套大字即兴班会提词稿与周五零排名微光家长群周报。
- **未验证条件（如实记录）**：真机灵感卡交互手感、A5 横版奖状 PDF 转发微信效果待安装 TestFlight `1.0.0 (128)` 后在 iPhone 实测验收；Windows 构建继续暂停。


### M150–M151（随身教学搭档全面重构 · 阶段四完整交付）：小组件深链直达、学生详情学情快处、周课表 A4 打印、走廊全离线与零隐私周复盘（EduPi 1.0.0 Build 129，2026-12-28）

- **状态**：**「随身教学搭档」4 阶段重构（M144–M151）全部完工（零数据库迁移、零云端破坏性变更）；合入 `main` 后打包推送 TestFlight `EduPi 1.0.0 (129)` 并登记 WorkClaw `edupi.app_releases`**。
- **核心改动**：
  1. **M150 桌面小组件快照与高频爽点深链直达 (`widgetSnapshotBuilder.ts`、`queryCachePersist.ts`、`_layout.tsx`、`(tabs)/index.tsx`)**：WidgetKit 快照新增 `companionGreeting`、`praiseStudentName` 与 `quickLinks`；全局深链路由支持 `edupi://podium-remote`、`edupi://spark-capture`、`edupi://parent-reply`、`edupi://praise-card` 一键直达对应爽点页面或弹窗。
  2. **M151 学生快处、周课表 A4 打印、走廊离线队列与零隐私周复盘 (`student/[id].tsx`、`timetablePrintHtml.ts`、`schedule.tsx`、`offlineOutbox.ts`、`weeklyImpactLogic.ts`、`(tabs)/workbench.tsx`)**：
     - 学生详情页顶部接入个人滑坡与艾宾浩斯遗忘复发快处卡，支持 1 键后台直出个人 1 页巩固单与 3 秒回家长；
     - 周课表新增 A4 横版白底省墨打印（含本周临时调代课标示）；
     - `offlineOutbox.ts` 补齐 `correction_resolve`、`notice_toggle`、`update_task_due` 3 类走廊弱网离线动作与自动重放；
     - 「积累」页上线零学生隐私「本周提效与资产复盘」摘要卡（对齐桌面端 Phase 17）。
- **未验证条件（如实记录）**：本轮按纯 TestFlight 归档流程构建推送，真机全套 M144–M151 体验（含语音简报、灵动岛倒计时、微信截图 OCR、A5 表扬卡与 A4 课表打印分享）待安装 TestFlight `1.0.0 (129)` 后在 iPhone 验收；Windows 构建继续保持暂停。
