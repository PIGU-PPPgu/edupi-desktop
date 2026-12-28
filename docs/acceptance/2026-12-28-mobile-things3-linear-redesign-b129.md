# M143 · EduPi 手机端 Apple 原生 × Things 3 × Linear 极简高定重构验收记录（Build 129 审阅版）

- **日期**：2026-12-28
- **目标工作区**：`/Users/iguppp/.openclaw/workspace/edupi-desktop-worktrees/mobile-rebuild-20261122/mobile`（分支 `codex/mobile-rebuild-20261122`）
- **测试资料**：100% 隔离 Mock 教学数据（初二(3)班、模拟课表与模拟学生姓名），未触碰任何老师真实数据。

## 1. 解决的核心视觉痛点
1. **彻底终结「白底套紫框」与全屏高饱和电光紫疲劳**：
   - 浅色模式升级为 Apple 柔和浅雾灰画布 `#F4F4F6` + **无边框纯白浮卡 `#FFFFFF`** + 柔和漫反射微影；
   - 常规主按钮转为深墨黑 `#18181B`（深色模式转为亮白 `#F4F4F6`），90% 黑白灰克制排版，将克制的电光紫 `#6E3AFF` / `#8B5CF6` 严格保留给每屏唯一焦点、进度条、激活 Tab 与未完成核心指示点；
   - 深色模式升级为 Linear × Raycast 纯黑 `#0A0A0C` + 石墨 `#141417` 层次；
   - 底部 Tab 栏移除厚重紫框枕头背景，改为清透 Apple 原生毛玻璃底栏。
2. **彻底清除工作页卡通贴纸与「框中套框」**：
   - 移除 5 个主 Tab 顶部的粗黑描边卡通 `π` 贴纸及多余 `paddingTop: 28–30` 空洞；
   - 移除 `ProactivePulseSection` 糖果紫叠卡与所有卡片颜色条/竖轨，统一为纯白/纯石墨无框极简编辑卡；
   - `TodayProgressRing` 去除嵌套灰框，改为 4px 极简线性进度条；
   - `GroupedList` 升级为 iOS 原生无框纯白圆角分组块，`Pill` 去除多余外边框，`StatStrip` 升级为纯白无框高对比数字条。
3. **五大主 Tab + 小派对话全面大瘦身（恢复原生大标题，零功能丢失）**：
   - **今日（`index.tsx`）**：恢复大标题「今日」，将 4 个方框快捷键合并为 1 条无框白底轻操作栏，把次要助手卡片后置，首屏仅留 3 层呼吸结构；
   - **工作区（`tasks.tsx`）**：恢复大标题「工作区」，将 140px 重复优先大卡压缩为 1 行置顶条，首屏直出 Things 3 质感清单；
   - **班务（`homeroom.tsx`）**：恢复大标题「班务」，去掉顶部三连胶囊与双 Hero 卡叠罗汉，以唯一 `HomeroomClearanceRingCard` 为核心；
   - **班级（`classes.tsx`）**：恢复大标题，撤除占掉半屏的巨型复合头卡，把 70%+ 首屏还给高可读学生名单；
   - **积累（`workbench.tsx`）**：恢复大标题「积累」，撤除臃肿头卡，呈现极简 3 数指标条 + 2×2 无框纯白资产卡；
   - **小派对话（`chat.tsx`）**：撤除顶底花哨卡通插画与贴纸，升级为极简几何 `π` 浮雕徽标 + 单行 4 模式轻胶囊 + 纯白无框浮动输入台 + 3 条清爽建议行。

## 2. 实际代码渲染验收截图（2× Retina）

### 场景 A · 浅色模式（Apple 浅雾灰 `#F4F4F6` + 无框纯白卡）六屏全景：今日 / 工作区 / 班务 / 班级 / 积累 / 小派对话
> 测试场景：隔离教学数据，挂载真实重构后的 `tokens.ts`、`Card`、`GroupedList`、`Pill`、`StatStrip`、`SearchField`、`SegmentedControl`、`TodayProgressRing`、`HomeroomClearanceRingCard` 与 `ProactivePulseSection`，375×780 视口 2× Retina 渲染。

![浅色模式六屏全景（今日/工作区/班务/班级/积累/小派对话）](./assets/2026-12-28-minimal-redesign-light-6screens.png)

### 场景 B · 深色模式（Linear 纯黑 `#0A0A0C` + 石墨 `#141417`）三大核心屏：今日 / 班务 / 小派对话
> 测试场景：同一隔离数据切换至深色模式，验证高对比亮白主按钮、电光紫微光焦点与暗色层级可读性。

![深色模式三大核心屏（今日/班务/小派对话）](./assets/2026-12-28-minimal-redesign-dark-3screens.png)

## 3. 自动化检查结果
- `npx tsc --noEmit`：通过（0 errors）
- `npx eslint --max-warnings=0`（全部 16 个改动核心文件）：通过（0 errors, 0 warnings）
- `mobile/scripts/b16-quality-test.mjs`（8/8）、`mobile/scripts/l4-core-test.mjs`（11/11）、`mobile/scripts/wslh-contract-test.mjs`（19/19）、`scripts/b20-realtime-ws-test.mjs`（4/4）、`scripts/b21-voice-tools-and-models-test.mjs`（3/3）、`scripts/m142-custom-voice-duplex.test.mjs`：全部通过
- **发版状态**：`./scripts/ios-testflight-upload.sh` 成功完成归档、签名校验与上传（`TESTFLIGHT_UPLOAD_SUCCEEDED=1.0.0 (129)`，耗时 7m27s）。
