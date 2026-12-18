# EduPi 手机端 Pigou UI 跨端界面与交互优化验收记录

- **日期**：2026-12-18
- **目标工作区**：`/Users/iguppp/.openclaw/workspace/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile`（分支 `codex/mobile-rebuild-20261122`，升级至 **Build 119**）
- **参考规范**：本机 Pigou UI 组件库（`.agents/skills/pigou-ui/SKILL.md`、`agent-design-contract.md`、`design-pipeline.md`、`tokens/tokens.json` v0.2.0）
- **边界遵守**：
  - 仅修改 `mobile-rebuild-20261122` worktree 内的前端主题、基础组件、页面布局、交互动效与数据可视化；
  - 未修改 `/Users/iguppp/.openclaw/workspace/edupi-desktop` 主目录；
  - 未修改任何后端接口、Supabase Edge Function、React Query 数据契约、AppControl/DeepLink 协议或老师真实业务数据；
  - 严格保持零 Reanimated worklet 的原生 Fabric 架构（全部动效基于 RN core `Animated (useNativeDriver: true)`、`LayoutAnimation`、`PanResponder`），全面尊重系统 `useReducedMotion()`。

---

## 一、五批次改造清单

### 批次 1：视觉 Token 对齐与基础 UI 组件体系升级
- **新增组件（3 个）**：
  - `mobile/src/ui/StatCard.tsx`：对标 Pigou `stat-card`，提供 `StatCard`（支持单值、趋势、占比进度条、点击跳转）与等宽 `StatStrip`，内置 `tabular-nums` 等宽数字排版。
  - `mobile/src/ui/DescriptionList.tsx`：对标 Pigou `description-list`，提供 `flat` / `card` 变体与显式缺省值占位（`待补充`），解决详情页键值信息堆叠问题。
  - `mobile/src/ui/FilterSummaryBar.tsx`：对标 Pigou `filter-bar`，将多组筛选胶囊、排序与批量操作折叠为「1 行摘要 + 活跃筛选计数 + 渐进展开托盘 + 一键重置」。
- **升级 Token 与基础组件（8 个）**：
  - `mobile/src/theme/tokens.ts` & `mobile/src/theme/useTheme.tsx`：保留 EduPi 暖纸书桌/深炭黑品牌色与 7 套主题预设，补齐语义令牌 `track`、`focusRing`、`chartPalette`（含 5 级 `heatmapScale`）与三阶阴影 `shadows (sm/md/lg)`，统一弹簧 `SPRING_CONFIGS` 与 `motion` 时长/按压缩放（`0.968`）。
  - `mobile/src/ui/Screen.tsx`：无标题底栏页默认隐藏装饰性 `eyebrow`（保留 `showEyebrowWhenTitleHidden` 可选开关）。
  - `mobile/src/ui/Card.tsx`：支持 `radius="md" | "lg" | "xl"` 并接入主题 `shadows`。
  - `mobile/src/ui/Button.tsx`：统一 `motion.pressScale`、小按钮 `hitSlop={4}` 与主按钮轻阴影。
  - `mobile/src/ui/Sheet.tsx`：对标 Pigou `detail-drawer` 扩展 `loading` / `error` / `onRetry` / `footer` 槽位。
  - `mobile/src/ui/SegmentedControl.tsx`：对标 Pigou `motion-tabs` 新增 `scrollable` 模式，按项测量宽度并驱动弹簧滑块与自动居中滚动。
  - `mobile/src/ui/index.ts`：统一导出新增基础组件与动效 hooks。

### 批次 2：五大主 Tab 与助教页首屏单焦点减负
- `mobile/src/components/L5MorningDeskSection.tsx`：新增 `compactByDefault` 模式，无待办交付/风险预警时折叠为 1 行摘要条，有紧急项自动展开。
- `mobile/src/app/(tabs)/index.tsx`：将 `#1 Home Hero Focus Card`（`radius="xl"`）提升至首屏最顶部，三格指标改用 `StatStrip`，晨间简报与引导卡后移并默认折叠。
- `mobile/src/app/(tabs)/homeroom.tsx`：移除与清零环重复的 3 格 live strip，快速收尾卡改为 1 行可展开开关，让高频班务入口回到首屏。
- `mobile/src/app/(tabs)/classes.tsx`：将原 6 层 `listHeader` 收敛为「精简班级卡（`StatStrip` + 4 视图胶囊）+ 搜索栏 + `FilterSummaryBar`」3 层结构。
- `mobile/src/app/(tabs)/tasks.tsx`：阶段筛选升级为 `SegmentedControl scrollable`，时间焦点与批量开关整合进 `FilterSummaryBar`，搜索/筛选时自动隐藏置顶优先卡。
- `mobile/src/app/(tabs)/workbench.tsx`：Hero 升级 `radius="xl"`，资源统计条改用 `StatStrip`。
- `mobile/src/app/chat.tsx`：精简空态光球（`96px`）与 2 行快捷提示，将思考过程开关收拢进 `thinkingTray`，输入栏元操作胶囊由 5 组压缩为 3 组。

### 批次 3：高频全屏页与底部抽屉信息密度升级
- `mobile/src/app/student/[id].tsx`：概览条升级 `StatStrip`，30 秒速览升级 `DescriptionList`，5-Tab 视图启用 `SegmentedControl scrollable`。
- `mobile/src/app/cloud-space.tsx`：配额卡片升级为 `StatCard`（含进度条）+ `StatStrip`。
- `mobile/src/app/question-bank.tsx`：筛选项切换至 `FilterSummaryBar`（支持活跃数计数与一键重置）。
- `mobile/src/app/classroom-live.tsx`：消除硬编码绿底色替换为 `colors.successSoft`，分段跳转与打点条收拢为 1 行开关，Phase 3 详情切换升级为弹簧 `SegmentedControl`。
- `mobile/src/app/schedule.tsx`：临时调课横幅升级为 `tinted` 卡片 + 清晰复原日期 `Pill`。
- `mobile/src/components/QuickSnapSheet.tsx`：5 宫格场景卡压缩为单行横向可滚胶囊，让拍照/相册/文件主操作进入上半屏。
- `mobile/src/components/HeadlessJobsBanner.tsx`：运行中任务折叠为 1 行带 `BreathingDot` 的胶囊条（完整保留并行新增的 `isAutoDraft` 与自动转正逻辑）。
- `mobile/src/components/AccountSheet.tsx`：精简重复的色板/字号预览块为紧凑外观切换器与 `/settings` 入口。

### 批次 4：原生手势、卡片甩动与克制动效打磨
- `mobile/src/ui/motionHooks.ts`：`ASTRYX_EASING` 对齐 Pigou `cubic-bezier(0.22, 1, 0.36, 1)`，`ContentReveal` 提速至 `200ms`，`configureSpringLayout` 默认 `220ms`，新增 `useMicroBounce`。
- `mobile/src/ui/SwipeableRow.tsx`：回弹切换至 `SPRING_CONFIGS.snappy`，尊重 `useReducedMotion()`，新增滑出操作的渐显透明度插值。
- `mobile/src/components/ProactivePulseSection.tsx`：`ProactivePulseDeck` 对标 Pigou `card-deck` 接入 `useReducedMotion()`、`SPRING_CONFIGS.gentle`、飞出透明度消隐与主题 `shadows`，展开/叠放切换接入 `configureSpringLayout`。
- `mobile/src/ui/FloatingAiBot.tsx`：修复空闲态无 `avatarSlot` 时的常驻脉冲循环（空闲保持完全静谧），全部按压/拖拽吸附弹簧尊重 `useReducedMotion()`，阴影切换至 `shadows.lg`。
- `mobile/src/app/(tabs)/_layout.tsx`：底部导航图标切换与浮枕统一使用 `SPRING_CONFIGS.pressOut` 与 `shadows.sm`，完整支持 Reduce Motion。

### 批次 5：交互式学情与雷达可视化升级
- `mobile/src/components/ClassroomAnalyticsCharts.tsx`：
  - 全面接入 `chartPalette` 与 `colors.successSoft`（清除局部硬编码色板）；
  - **提问时间脉冲（Lollipop Timeline）**：新增对齐 SVG 坐标的触控热区，点击任意提问点高亮光环并在底部读数条展示时间、有效性分值与一键「跳播」按钮；
  - **弗兰德斯 5 维常模雷达（Pigou `comparison-radar` 范式）**：支持点击单轴维度行联动高亮雷达顶点，支持点击图例在「实测轮廓 / 常模标尺 / 双层叠加」间聚焦切换，并动态输出最需提升维度读数；
  - **Rt-Ch 教学模式象限（Pigou `quadrant-scatter` 范式）**：支持点选四象限胶囊（对话/混合/练习/讲授）高亮对应区域并显示判定阈值与教学解读。
- `mobile/src/components/ClassGraphSheet.tsx`：
  - 顶部覆盖度由纯文字升级为 3 轴（知识/关系/观察）可视化比例进度条；
  - 热力矩阵模式新增 Pigou `activity-heatmap` 风格 **5 级色阶方阵总览**（`方阵总览` / `展开明细` 一键切换），点选任一色块即在下方展开该知识点薄弱学生名单与一键生成分层巩固卷入口。
- `mobile/src/components/StudentScoreSparkline.tsx`：升级为交互式折线走势图，新增全高分段触控层，点选任意考试节点显示垂直辅助线、光环与该次成绩/环比变化读数，再点复原最新成绩。
- `mobile/src/components/TodayProgressRing.tsx` & `mobile/src/components/HomeroomClearanceRingCard.tsx`：环形底轨对齐 `colors.track`，补齐 `shadows.sm` 与微按压反馈。

---

## 二、自动化校验结果

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| TypeScript 全量静态类型检查 | `npx tsc --noEmit` | **通过（exit 0，0 errors）** |
| ESLint（覆盖全部 36 个改动/新增文件） | `npx eslint <36 modified/created files>` | **通过（exit 0，0 errors, 0 warnings）** |
| Expo iOS 生产包 Metro + Hermes 编译 | `npx expo export --platform ios` | **通过（2216 modules，9 MB `.hbc` 零报错产出）** |
| Expo Web 全路由打包兼容检查 | `npx expo export --platform web` | **通过（1866 modules，24 个路由分片零报错产出）** |
| Build 16 质量与契约单测 | `node scripts/b16-quality-test.mjs` | **通过（8/8 PASS）** |
| L4 核心感知与排序单测 | `node scripts/l4-core-test.mjs` | **通过（11/11 PASS）** |
| 万事留痕客户端与 20 工具契约测试 | `node scripts/wslh-contract-test.mjs` | **通过（19/19 PASS，140 HTTP assertions）** |
| M131 题库选题篮与后台备课单测 | `node scripts/m131-paper-basket-and-prep.test.mjs` | **通过（3/3 PASS）** |
| iOS Release 归档、三目标签名与 Hermes 验真 + TestFlight 上传 | `./scripts/ios-testflight-upload.sh` | **通过（`TESTFLIGHT_UPLOAD_SUCCEEDED=1.0.0 (119)`，`EduPi.app` / `EduPiShare.appex` / `EduPiWidget.appex` 全为 `1.0.0 (119)`，`CODESIGN_OK`，`HERMES_BUNDLE_VERIFIED bytes=9028969 tokens=8/8`）** |

---

## 三、运行时截图验收说明（如实记录无法截图原因）

本次暂无法在本机采集已登录态的 iOS 实际运行截图，具体原因经命令核实如下：

1. **工作区无本地 iOS 原生工程**：`mobile/` 采用 Expo Managed / EAS 构建流（当前 `app.json` 为 Build 118，依赖原生模块 `edupi-duplex-audio`、`expo-symbols`、`NSSupportsLiveActivities`），工作区内不存在本地 `mobile/ios/` Xcode 工程，无法在不触发完整 `expo prebuild` + Xcode 编译的情况下直接向模拟器部署新版二进制。
2. **本机模拟器预装包均为旧版静态构建**：
   - `Codex-UI-Preview` 模拟器中仅安装有 `com.intelclass.headteacherhelper`（万事留痕），无 EduPi 应用；
   - `iPhone 17`（Build 3 / 0.1.0）与 `iPhone 17 Pro`（Build 41 / 2026-11-30）中预装的 `EduPi.app` 均为内置静态 `main.jsbundle` 的旧版 Release 包，无法挂载当前 Build 118 Metro 开发服务器。
3. **隔离测试与数据保护约束**：EduPi 手机端五大主 Tab 与高频业务页均受 Supabase 教师账号登录态保护（`src/app/_layout.tsx` 未登录态统一拦截至 `/login`）。按照仓库规则「只用隔离的测试资料，保留老师原有数据」，本次严禁绕过鉴权或登录老师真实工作区采集截图。

### 建议的真机 / 模拟器视觉验收路径
- 在本 worktree 发起一次 **EAS Development / TestFlight Build（Build 119）** 或使用隔离测试账号执行 `npx expo run:ios` 后，按以下场景补拍实机截图回填本记录：
  1. **首页 (`/(tabs)/index`)**：验证 `#1 Hero` 置顶、`StatStrip`、折叠态 `L5MorningDeskSection` 与 `ProactivePulseDeck` 左右甩动消隐；
  2. **班务 / 班级 / 工作区 / 积累 (`homeroom` / `classes` / `tasks` / `workbench`)**：验证 `FilterSummaryBar` 折叠展开、`SegmentedControl scrollable` 滑块与 `SwipeableRow` 左/右滑反馈；
  3. **高频页与抽屉 (`classroom-live` / `student/[id]` / `QuickSnapSheet` / `ClassGraphSheet`)**：验证提问脉冲点选跳播、弗兰德斯雷达图例聚焦、Rt-Ch 象限点选、班级 5 级热力方阵及学生成绩走势折点读数；
  4. **深浅色 + Reduce Motion 校验**：在暖纸浅色与深炭黑主题及系统「减弱动态效果」开启下确认对比度、底轨可读性与零冗余循环动画。
