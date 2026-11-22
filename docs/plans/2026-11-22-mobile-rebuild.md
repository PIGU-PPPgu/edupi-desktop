# EduPi 手机端（iOS）重写账本

日期：2026-11-22  
分支：`codex/mobile-rebuild-20261122`（基于 `origin/main` `2795b464`）  
工作树：`/Users/iguppp/.openclaw/workspace/edupi-desktop-worktrees/mobile-rebuild-20261122`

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
| M0 | 工作区与账本初始化 | 验收通过 | 独立工作树、账本与技能说明已就位 | 未合并 |
| M1 | `mobile/` Expo 工程骨架与本地 iOS 构建 | 未实现 | — | — |
| M2 | 设计系统与 4-Tab 信息架构（`src/theme/`、`src/ui/`） | 未实现 | — | — |
| M3 | Supabase Auth、SecureStore、契约校验与只读数据层（今天 + 班级/档案） | 未实现 | — | — |
| CP-A | 检查点 A 截图与设计方向确认 | 未实现 | 依赖 M1–M3 | 待用户确认 |
| M4 | 全模块业务功能对齐与云端 Edge Function 补齐 | 未实现 | 检查点 A 后细化 | — |
| M5 | AI 对话转发（桌面 Runtime 队列 + Realtime 流） | 未实现 | 检查点 A 后细化 | — |
| M6 | 云端 Headless Runtime | 未实现 | 需确认模型密钥与成本 | — |
| M7 | 推送通知与提醒续聊 | 未实现 | — | — |
| M8 | 删除旧 `ios/` 与更新文档 | 未实现 | 待新版对齐后执行 | — |
| M9 | TestFlight 打包、上传与真机验收 | 未实现 | — | — |

---

## 四、逐项验收证据

### M0：工作区与账本初始化
- **代码版本**：基于 `origin/main` `2795b464`，提交本账本
- **运行环境**：macOS / git worktree `/Users/iguppp/.openclaw/workspace/edupi-desktop-worktrees/mobile-rebuild-20261122`
- **操作或命令**：`git -C /Users/iguppp/.openclaw/workspace/edupi-desktop worktree add ...`、`read_file` 读取 `ego-browser/SKILL.md`、写入 `docs/plans/2026-11-22-mobile-rebuild.md`
- **预期结果**：工作树位于 `codex/mobile-rebuild-20261122`，主工作树 `/Users/iguppp/.openclaw/workspace/edupi-desktop` 保持未改，账本完整记录 M0–M9 与用户 5 项决策
- **实际结果**：worktree 创建成功，分支 `codex/mobile-rebuild-20261122` 已检出，账本已创建，`ego-browser` 技能说明已读取
- **证据位置**：`docs/plans/2026-11-22-mobile-rebuild.md`
- **未验证条件**：待后续提交后保持持续更新

### M1–M9
- 尚未开始，待对应阶段执行后按固定字段补充证据。
