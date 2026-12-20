# EduPi Desktop Phase 12 Layer 5 驾驶舱实机验收记录（2026-12-20）

## 1. 隔离与安全边界声明
- **工作区**：独立隔离 worktree（分支 `feat/phase12-l5-cockpit-sync-20261220`），零触碰主工作区原有未提交文件。
- **数据隔离**：使用纯临时目录（`os.tmpdir()` 下合成 `bridge-data-root`、`l5-data-root`、`l5-state`），全程保留真实教师数据目录（`~/.openclaw/workspace/edupi`、`~/.edupi`、`~/Library/Application Support/com.abcwyc.pi-agent`、`/Applications/EduPi.app*`、`~/.pi/agent/*.json`）零修改。
- **端口隔离**：独立 L5 守护进程使用临时 loopback 端口（`127.0.0.1:0`），隔离 Next.js 监听 `127.0.0.1:31420`（严禁占用 `30141`）。
- **边界守恒**：全链路严格维持 `external_send: false`、`fact_write: false`、零飞书改动、零 Windows 构建。

## 2. 自动化门禁与回归测试摘要
- **Core `main` 契约锁定**：已同步锁定至合并后的 `PIGU-PPPgu/edupi` `main` `9c67223261752abe9d041a84d5d4fbd73081f18c`（tree `b9347d34`，含 PR #513 与 PR #514；`desktop_bridge_port.mjs`、`runtime_schema_hash`、双组件清单与 C3 679 项写入器矩阵零漂移）。
- `npx tsc --noEmit`：0 错误。
- `npm run lint`（全仓库 ESLint + `check:branding` 2/2）：0 错误。
- 实核合约、Core v2 端到端、模板运行态与 Supabase 对齐测试（`EDUPI_CORE_ROOT` + `EDUPI_TEACHER_TEMPLATE_CORE_ROOT` 指向合并后的 Core `9c672232`）：**62/62 PASS（0 skip）**。
- 桌面端 L5 路由/组件/客户端/感知器/守护进程打包全套单测（6 个核心测试文件，含 Phase 12 与多轮 Codex 回归）：**53/53 PASS**（含 `edupi-l5-daemon-supervisor.test.mjs` 对接 Core `9c672232` **6/6 PASS**）。
- 隔离 Playwright E2E（1440×900 Chromium）：**`PHASE12_PLAYWRIGHT_E2E_PASS`**，12/12 `/api/edupi/l5-engine` 请求全部 `200 OK`，`pageerror = 0`。

## 3. 实机运行截图与测试场景核验

### 场景 1：首页顶部高优先紧急提醒条 + 注意力余量/预判校准徽章 + 多周事务链时间线 + VoI 可解释抽屉与顺延队列
- **测试场景**：进入 `/?edupi=1&module=dashboard` 首页，连接隔离合成的 Phase 11 L5 守护进程（含 `safety_alert` 紧急提醒、近 24h 注意力预算 `4/6`、已结算校准记录、2 条跨周事务链、待确认成品包），展开「决策依据与顺延 (9)」抽屉。
- **核验结果**：顶部非饥饿红色 `安全预警` 条及 `立即处理` 按钮清晰可见；标题栏展示 `注意力余量 4/6` 与 `校准命中 100%`；跨周链面板在 `已完成` 与 `已采纳` 阶段均提供 `重置阶段` 按钮；展开抽屉完整展示「为什么现在推荐 (2)」「已自动拦截噪音 (4)」「高负载顺延队列 (3)」；操作栏清晰区分 7 天 `忽略` 与橙色 `永久静默此类`。

![场景 1：首页紧急提醒条、注意力余量、多周链与 VoI 决策依据抽屉](./01-home-l5-urgent-voi-budget.png)

### 场景 2：草稿编辑防丢保护 + 一键复制记住改法 + 班级/学科作用域严格过滤与芯片留存
- **测试场景**：展开可复制草稿框并修改正文，点击「复制并记住改法」（发送确定性幂等 `requestId`），收起并重新打开草稿验证编辑文本严格保留且触发橙色编辑态标识；随后打开「偏好记忆」抽屉并切换至 `八年级1班 · 物理` 作用域芯片。
- **核验结果**：绿色回执提示写入 2 条风格记忆并提炼 1 条脱敏教学技能提案；切换 `八年级1班 · 物理` 后列表由 5 条精准过滤为 4 条（仅保留全局与 `八年级1班 · 物理` 记忆，完全排除 `七年级3班 · 数学` 记忆），且 `七年级3班 · 数学` 筛选芯片持续留存在顶部范围栏供随时回切，无旧 SSE 帧回写覆盖。

![场景 2：草稿编辑防丢保护、复制记住改法与八年级1班/物理作用域精准过滤](./02-draft-edit-protection-and-scoped-memory.png)

### 场景 3：多周事务链 `reset_stage` 重置 + `预判校准` 面板 + `permanentMute` 永久静默闭环
- **测试场景**：切回 `全部班级/学科`，打开「自治与预算」抽屉核对「预判校准」总览与分品类 MAE/命中率；点击月考跨周链已完成阶段的「重置阶段」（`reset_stage`），随后点击待确认卡片的「永久静默此类」（`permanentMute: true`）。
- **核验结果**：月考链第 1 阶段由 `已完成` 重置回 `待启动`（进度更新为 `1/3 · 下一步：考前薄弱点复习单`）；卡片完成永久静默并出现 `已忽略 lesson_prep` 徽章与绿色提示「已永久静默此类（可在「偏好记忆」中随时恢复）」；`预判校准` 面板实时更新为 `累计预判 5 次 · 已结算 4 次 · 命中率 75% · MAE 0.32`。

![场景 3：跨周链重置阶段、预判校准面板与永久静默闭环](./03-chains-reset-calibration-and-mute.png)
