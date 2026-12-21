# EduPi 手机端 Build 126「100% 原创零人物课堂文具 & 函数波浪」波普场景替换验收记录

- **日期**：2026-12-21
- **目标工作区**：`/Users/iguppp/.openclaw/workspace/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile`（分支 `codex/mobile-rebuild-20261122`，版本 `1.0.0`，升号 **Build 126**）
- **版权与合规排查结论**：
  - 彻底删除 Build 125 小派对话空态页中与参考图存在人物/构图重合风险的 3 张旧素材（`pi-rocket-corner.png`、`pi-painter-corner.png`、`pi-wave-footer.png`）；
  - 全量替换为 **100% 独立原创、零人物、零角色撞脸** 的 EduPi 专属校园文具与数学波浪波普静物插画，从根源消除任何侵权与 App Store 审核隐患；
  - 完整保留 6 款原创纯 `π` 灵动徽章家族与电光紫默认主题，未修改主仓库 `/Users/iguppp/.openclaw/workspace/edupi-desktop`，仅使用隔离模拟教学数据渲染验收。

---

## 一、替换清单与资产质量核验

| 位置 | 已删除旧素材 | 新增 100% 原创零人物静物素材 | 规格与画面内容 |
| --- | --- | --- | --- |
| 小派对话左上角 | ~~`pi-rocket-corner.png`~~ | `pi-stage-origami.png` | `626×558`（359 KB），电光紫折纸星舰 + 黄色三角尺 + 珊瑚圆规 + 淡紫小土星与虚线轨线 |
| 小派对话右上角 | ~~`pi-painter-corner.png`~~ | `pi-stage-chalk.png` | `542×621`（280 KB），淡紫 `A+` 星星便签 + 珊瑚批改笔 + 纯色电光紫/薄荷绿交叉粉笔 + 电光紫小 `π` |
| 小派对话底部通栏 | ~~`pi-wave-footer.png`~~ | `pi-stage-wave.png` | `1180×309`（375 KB），电光紫与薄荷绿交错函数正弦波浪 + 翻开课本 + 黄色量角器 + 笔筒文具 + 起飞纸飞机 + 小 `π` |

- **代码改动**：[PiPlanetDecor.tsx](../../mobile/src/components/PiPlanetDecor.tsx) 更新 `PI_PLANET_ASSETS` 引用及精准画幅比例（`558/626`、`621/542`、`1180/309`）；[app.json](../../mobile/app.json) 与 [releaseNotes.ts](../../mobile/src/utils/releaseNotes.ts) 升号至 **Build 126**。

---

## 二、实际运行渲染截图与深浅棋盘格抠图质检（隔离测试数据，393×852 @2×）

### 场景 1：小派对话全新原创静物主屏 / 首页焦点卡 + 糖果叠卡 / 班务清零 + 6 款纯 `π` 家族 + 彩色脉冲图
- **测试场景**：基于隔离模拟教学数据，使用 `esbuild` + `react-native-web` 挂载真实 `mobile/src/` 组件，在 iPhone 16 Pro (`393×852`) 视口下以 2× 视网膜分辨率采集（`0` console/pageerror），重点验收小派对话屏顶角与底部波浪的构图、边距与零人物原创视觉统一性。

![Build 126 真实 React Native 代码 3 屏渲染实拍（393×852 @2x）](./assets/2026-12-21-pi-planet-b126/pi-planet-b126-real-render.png)

### 场景 2：3 张原创静物贴片深浅双色棋盘格无白边与交叉粉笔修纯质检
- **测试场景**：将 `pi-stage-origami.png`、`pi-stage-chalk.png`、`pi-stage-wave.png` 分别叠加在浅薰衣草与深炭黑双色棋盘格上，核验三角尺中空、量角器中空、正弦波交错镂空与交叉粉笔修色边缘均无白边锯齿。

![3 张原创课堂静物贴片深浅双色棋盘格抠图质检图](./assets/2026-12-21-pi-planet-b126/orig-stage-cutout-qa.png)

---

## 三、全量自动化验证与 TestFlight 发版回执

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| TypeScript 全量静态检查 | `npx tsc --noEmit` | **通过（exit 0）** |
| ESLint（改动文件） | `npx eslint src/components/PiPlanetDecor.tsx src/utils/releaseNotes.ts src/app/chat.tsx` | **通过（0 errors, 0 warnings）** |
| 手机端核心质量与契约单测 | `b16-quality-test.mjs` (8/8) / `l4-core-test.mjs` (11/11) / `wslh-contract-test.mjs` (19/19) / `classroomStudioLogic.test.mjs` (8/8) | **全部通过（46/46）** |
| iOS Release 归档 + 三目标验真 + TestFlight 上传 | `./scripts/ios-testflight-upload.sh` | **已通过并上传成功（`TESTFLIGHT_UPLOAD_SUCCEEDED=1.0.0 (126)`，耗时 6m25s；`EduPi.app` / `EduPiShare.appex` / `EduPiWidget.appex` 均校验为 `1.0.0 (126)`，`CODESIGN_OK`，`HERMES_BUNDLE_VERIFIED bytes=9090775 tokens=8/8`）** |
