# EduPi 手机端 Build 127「π 星球」深色夜空双模式全量开放 & 老用户无感默认迁移验收记录

- **日期**：2026-12-22
- **目标工作区**：`/Users/iguppp/.openclaw/workspace/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile`（分支 `codex/mobile-rebuild-20261122`，版本 `1.0.0`，升号 **Build 127**）
- **修复背景与根因**：
  1. Build 125–126 在 9 个页面/组件中将 `π` 贴片、小派原创场景插画与糖果叠卡限制在 `isPiPlanet && !isDark`，导致夜间或系统深色模式下整套新 UI 元素全部隐藏；
  2. 旧版本地 `SecureStore` 键 `edupi_accent_preset_v1` 若曾保存过旧默认值 `"default"`，升级后初始化会把新的默认 `'pi_planet'` 覆盖回旧版「暖纸经典」。

---

## 一、核心修复与体验升级

1. **全量解锁深色夜空模式（昼夜一致呈现）**：
   - 全面移除 `index.tsx`、`homeroom.tsx`、`tasks.tsx`、`classes.tsx`、`workbench.tsx`、`chat.tsx`、`ProactivePulseSection.tsx`、`HomeroomClearanceRingCard.tsx`、`ClassroomAnalyticsCharts.tsx` 共 9 处 `&& !isDark` 限制；
   - 在 [tokens.ts](../../mobile/src/theme/tokens.ts) 中将深色模式 `pi_planet` 强调色与主按钮调优为高对比电光紫 `#8B5CF6` 配白字（`accentContrast: '#FFFFFF'`），并在 [PiPlanetDecor.tsx](../../mobile/src/components/PiPlanetDecor.tsx) 新增深紫夜空叠卡色板 `PI_PLANET_DECK_LAYERS_DARK`（`#272044` / `#322940`）与深色脉冲图荧光色盘。
2. **老用户默认皮肤一次性无感升级**：
   - 在 [useTheme.tsx](../../mobile/src/theme/useTheme.tsx) 新增一次性迁移标记 `edupi_pi_planet_default_migrated_v1`：首次启动 Build 127 时，若旧缓存为空或为历史默认值 `'default'`，自动升级切换为 `'pi_planet'` 并落盘；之后用户在设置页若手动切回「暖纸经典（`default`）」仍会被永久记住，不再重复覆盖。

---

## 二、深色夜空模式实际运行渲染实拍（隔离测试数据，393×852 @2×）

- **测试场景**：使用完全隔离的模拟教学数据，在深色模式（`appearancePreference: 'dark'` + `accentPreset: 'pi_planet'`）下挂载真实 `mobile/src/` 主题与组件，通过 Playwright 在 iPhone 16 Pro (`393×852`) 视口下以 2× 视网膜分辨率采集（`0` pageerror），验证 3 张原创零人物课堂静物贴片、6 款纯 `π` 徽章、深紫夜空糖果叠卡、电光紫主按钮与荧光脉冲图在暗靛夜空画布 `#121420` 上均无白边且对比度清晰。

![Build 127 深色夜空模式 3 屏真实 RN 代码渲染实拍（393×852 @2x）](./assets/2026-12-22-pi-planet-b127/pi-planet-b127-dark-render.png)

> 浅色模式实拍对照见 [Build 126 浅色实拍图](./assets/2026-12-21-pi-planet-b126/pi-planet-b126-real-render.png)。

---

## 三、全量自动化验证与 TestFlight 发版回执

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| TypeScript 全量静态检查 | `npx tsc --noEmit` | **通过（exit 0）** |
| ESLint（13 个改动核心文件） | `npx eslint ...` | **通过（0 errors, 0 warnings）** |
| 手机端核心质量与契约单测 | `b16` (8/8) / `l4-core` (11/11) / `wslh-contract` (19/19) / `classroomStudioLogic` (8/8) | **全部通过（46/46）** |
| iOS Release 归档 + 三目标验真 + TestFlight 上传 | `./scripts/ios-testflight-upload.sh` | **已通过并上传成功（`TESTFLIGHT_UPLOAD_SUCCEEDED=1.0.0 (127)`，耗时 5m36s；`EduPi.app` / `EduPiShare.appex` / `EduPiWidget.appex` 均校验为 `1.0.0 (127)`，`CODESIGN_OK`，`HERMES_BUNDLE_VERIFIED bytes=9092005 tokens=8/8`）** |
