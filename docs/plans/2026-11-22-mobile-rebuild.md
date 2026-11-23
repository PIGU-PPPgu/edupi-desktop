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
| M0 | 工作区与账本初始化 | 验收通过 | 独立工作树、账本与技能说明已就位（`eae99405`） | 未合并 |
| M1 | `mobile/` Expo 工程骨架与本地 iOS 构建 | 已实现待验收 | SDK 58 + Prebuild + CocoaPods 1.17.0 + `expo run:ios` 通过，待 CP-A 确认 | 未合并 |
| M2 | 设计系统与 4-Tab 信息架构（`src/theme/`、`src/ui/`） | 已实现待验收 | 亮/暗主题、Liquid Glass `NativeTabs`、大标题与 UI 组件完成，待用户看图确认 | 未合并 |
| M3 | Supabase Auth、SecureStore、契约校验与只读数据层（今天 + 班级/档案） | 已实现待验收 | 隔离账号登录、冷启动会话保持、契约校验与只读展示跑通；真实 `pigou` 待验 | 未合并 |
| CP-A | 检查点 A 截图与设计方向确认 | 已实现待验收 | 已生成 7 张亮/暗模拟器截图待用户确认 | 待用户确认 |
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

### M2：设计系统与 4-Tab 信息架构（检查点 A v3：方案 A Hermes 曜石鎏金 × 羊皮古纸双皮肤定稿）
- **代码版本**：`05702372`、`5cf33c70`、`31038226`、`79297e67`
- **运行环境**：iPhone 17 Pro 模拟器（iOS 26.5，曜石黑金 `obsidian` 与羊皮古纸 `parchment` 双皮肤实机验证）
- **操作或命令**：
  - 用户从 4 套风格概念册（`style-concepts.md`）中正式选定 **方案 A · Hermes 曜石鎏金 × 像素 `π` 猫头鹰** 及 **内置双皮肤引擎（默认曜石黑金，一键切换羊皮古纸 / 跟随系统）**。
  - 实装 `ThemeSkinProvider`（`SecureStore` 持久化 + `Appearance.setColorScheme` 联动 iOS 原生 Liquid Glass Tab 栏与键盘明暗）；重绘 1024×1024 曜石鎏金像素猫头鹰应用图标（`icon.png`/`splash-icon.png`）；构建 20×19 逐像素矩阵活体 `PiMascot.tsx`（独立左右振翅、自然眨眼、账号眼球追踪、密码收翼捂眼/单翼偷瞄、出错 `X X` 抖动、点击翼振跳跃 + 金青像素礼花 `SparkleBurst`）；8 种复古像素 Petdex 学生徽章头像 `Avatar.tsx`；古铜四角战术括号卡片与周期性金属流光 `GildedShimmer.tsx`；等宽补零机械滚轮数字 `RollingNumber.tsx`（`01`/`03`/`01`）；顶栏与工作台/账户内置 `/skin` 皮肤切换入口。
  - 重新执行 `ENTERPRISE_REPOSITORY=https://maven.aliyun.com/repository/central npx expo prebuild -p ios --clean`、`pod install`、签名版模拟器编译安装（已清理 `/tmp/edupi-sim-build`）、`npx tsc --noEmit && npx expo lint` 与 7 张双皮肤全页面实机截图校验。
- **预期结果**：静态检查 0 错误 0 警告；曜石黑金与羊皮古纸双皮肤及 iOS 原生底部 Liquid Glass Tab 栏同步切换无异常；像素猫头鹰、等宽滚轮数字、金属括号卡片和像素徽章头像渲染锐利。
- **实际结果**：`tsc --noEmit` 与 `expo lint` 均退出码 0；7 张实机截图（今天曜石黑金、今天羊皮古纸、班级像素徽章、学生档案、工作台 + `/skin`、对话指挥台、登录页）全部按预期清晰渲染，无运行时报错。
- **证据位置**：`mobile/src/theme/{tokens.ts,useTheme.tsx}`、`mobile/src/ui/{PiMascot.tsx,Avatar.tsx,GildedShimmer.tsx,RollingNumber.tsx,SparkleBurst.tsx,Card.tsx,Button.tsx,SegmentedControl.tsx,GroupedList.tsx,Screen.tsx}`、`mobile/assets/images/icon.png`、artifact 截图 `cp-hermes-today-obsidian.png`、`cp-hermes-today-parchment.png`、`cp-hermes-classes-obsidian.png`、`cp-hermes-student-obsidian.png`、`cp-hermes-workbench-obsidian.png`、`cp-hermes-chat-obsidian.png`、`cp-hermes-login-obsidian.png`
- **未验证条件**：待用户在检查点 A v3 最终确认这版 Hermes 实机效果；若确认通过则立刻进入 M4 全模块真实读写、M5–M6 AI 对话与 M7–M9 TestFlight 交付。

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
  - Artifact 截图目录 `/Users/iguppp/.gemini/antigravity/brain/ad9f09e7-7617-449e-9f6c-17fc13e216df/`：`cp-a-login-light.png`、`cp-a-today-light.png`、`cp-a-today-dark.png`、`cp-a-classes-light.png`、`cp-a-student-light.png`、`cp-a-student-dark.png`、`cp-a-workbench-light.png`
- **未验证条件**：真实 `pigou` 账号数据（52 名学生、7 条任务、28 条校历、6 条课表）待检查点 A 交回后由用户登录验证；物理真机、TestFlight、全部写操作、AI 对话与推送通知均待后续阶段实现与验收。

### M4–M9
- 尚未开始，待检查点 A 确认后展开执行并补充证据。
