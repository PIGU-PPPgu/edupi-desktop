# EduPi 产品闭环 PR 路线图

2026-12-10 **`v0.3.137`（Apple Silicon Mac 正式版，Latest）已修复实机 L5 便宜模型错选 `:free` 视觉模型隐患、内置零 PII 7 天 L4 自用观测看板并锁定全绿 Core `288ef936`（PR #504），完成云端独立安装验收与本机 `0.3.136 → 0.3.137` 实机升级验收；飞书继续延后，Windows 与 Linux 构建继续暂停。**
- **Core、盲测实证与 Desktop 交付**：Core [PR #504](https://github.com/PIGU-PPPgu/edupi/pull/504) 合入 `main` `288ef9369676135c5596a503ad663611a73edb02`（`Core Quality` CI Run `#48316721465` 全绿，双组件清单与 `runtime_schema_hash` 零变更）；基于 `288ef936` 零反调复验 `45s` `E-R04 semantic-v2`（`qwen3.8-flash` `15/16`、`glm-5.3` `14/16` 且 `deadline_exceeded 4→0`，累计 `0/48` 误放行）及全新 30 题零重叠盲集 `noise_safety_30.json`（跨 `deepseek-v4.1-flash` 与 `qwen3.8-flash` 噪音 FAR **`1/32 = 3.13% <= 10%`**、token 降 `33%–38.5%`、`0/12` 误静默、`0/8` 临床漏检）。Desktop [PR #580](https://github.com/PIGU-PPPgu/edupi-desktop/pull/580) + [PR #581](https://github.com/PIGU-PPPgu/edupi-desktop/pull/581) 合入 `main` `3782b0933ed6a1b5bc6f510552b6442e5126c20f`（修复 `pickTwoTierModelsForProvider` 屏蔽 `:free`/`-vl` 并优先默认模型同前缀族、新增零 PII 7 天 `L4 观测` 徽章与双层巡航提示、优化「预判」按钮布局、同步全绿 Core `288ef936`；隔离真浏览器 E2E 完整实证双层路由、实时预判、2 次 1 秒快捷反馈推动 `0/20 → 2/20` 观测、技能沉淀聚合与 1 键批准启用及整页重载回读）。
- **签名公证与实机升级**：macOS-only Draft Run `#48355292162` attempt 2（指纹 `sha256:eb4d5713...`，保留首轮 `EduPiStudentUI` 测试失败 Run `#48352961741` 与 attempt 1 Apple Notary 瞬时断网记录）、独立双冷启 `macos-installed-acceptance.yml` Run `#48383613330`（`e.JSON` `passed`，9/9 回读 `true`，内置 Core `288ef936` `13,434` 文件）、本地 `0.3.136` Minisign 交叉验签、Publish Run `#48384479890`（Release `v0.3.137` ID `475527977` 与 `updater-feed` `aeeeb554` 三方逐字节一致）及本机 `0.3.136 → 0.3.137` 实机升级验收全部通过：四进程连续稳定超 `2m` 零重启，在线 `l5_daemon_host :58294/health` 实证 **`cheapModelId="group/coding-l1"` / `strongModelId="group/coding-l3"`**，`/api/edupi/status` 全绿（`51` 学生 / `6` 课表 / `24` 日历 / `160` 任务 / `149` 会话与 `~/.pi/agent/` 哈希 100% 保留），临时目录 `1.2 GiB` 已清理，`/` 可用 `581 GiB`。剩余外部人工门禁（30 题盲标校准 κ、7 天真机 `L4 观测` 自用、物理休眠恢复与双人盲审）见 [签名更新发布账本](./2026-09-07-signed-updates.md)。

2026-12-09 **`v0.3.136`（Apple Silicon Mac 正式版，Latest）已同步 Core L4/L5 四层加固主干 `ee692146`（PR #502 + #503）并完成云端独立安装验收与本机 `0.3.135 → 0.3.136` 实机升级验收；按用户要求本版暂不接飞书，Windows 与 Linux 构建继续暂停。**
- **Core 与 Desktop 交付**：Core [PR #502](https://github.com/PIGU-PPPgu/edupi/pull/502) + [PR #503](https://github.com/PIGU-PPPgu/edupi/pull/503) 合入 `main` `ee6921464737271854f24c1442960e15d06fc16b`（思考模型 JSON 自愈与 `8192` 单轮上限、行政缓免考证明豁免与 4 类噪音静默、L5 Daemon 解除单条 `suspended` 停摆、家长会 5+ 页 PPTX / 行政回执含公式 Excel / 零姓名一键复制稿；3 轮真模型巡航 `failedWfs=0/3` 且第 2/3 轮命中 `appliedMemories=1`；静态 `writer_matrix` 行号 `341→342` 偏移已在后续 Core [PR #504](https://github.com/PIGU-PPPgu/edupi/pull/504) `288ef936` 修复，写入点保持 `679` `+0`）；Desktop [PR #575](https://github.com/PIGU-PPPgu/edupi-desktop/pull/575) + [PR #576](https://github.com/PIGU-PPPgu/edupi-desktop/pull/576) 合入 `main` `6914ffe43ea466af93adbf0bf1a5853ee52d774e`（收口 `l5-workspace` / `l5-desk` 至本地 `l5-engine`、`EduPiL5ReadyInbox.tsx` 新增 1 秒快捷反馈标签与历史风格徽章、同步 12 处 Core 锚点与版本号）。
- **签名公证、实机升级与 L4 盲测**：macOS-only Draft Run `#48295132043`（指纹 `sha256:99046b5e...`）、独立双冷启 `macos-installed-acceptance.yml` Run `#48308848392`（`e.JSON` `passed`，9/9 回读 `true`，内置 Core `ee692146` `13,434` 文件）、本地 `0.3.135` Minisign 交叉验签、锚定 `6914ffe4` 的 Publish Run `#48310279265`（Release `v0.3.136` ID `475105242` 与 `updater-feed` `38f5023f`）及本机 `0.3.135 → 0.3.136` 实机升级验收（四进程连续稳定超 `7m` 零重启、`/api/edupi/status` 与 `l5_daemon_host :50362/health` 全绿、3 组包内 Phase 3 隔离探针 `BUNDLED_PHASE3_PROBES_ALL_OK`、`~/.pi/agent/` 配置哈希 100% 保持、临时目录 `1.2 GiB` 已清理、`/` 可用 `562 GiB`）均已通过；同期官方 `zai-coding-cn / glm-5.3-flash` 限额重置后完整盲测 `E-R04 semantic-v2` 为 **`15/16`**（负例 `8/8` 全拦截 `0` 误放行，单正例保守拦截故收据为 `not_passed`）。完整证据与未验边界见 [签名更新发布账本](./2026-09-07-signed-updates.md)。

2026-12-09 **`v0.3.135`（Apple Silicon Mac 正式版，Latest）已同步 Core 一期/二期主干 `dc0a807e`（PR #500 + #501）并完成云端独立安装验收与本机 `0.3.134 → 0.3.135` 实机升级验收；Windows 与 Linux 构建继续按用户要求暂停。**
- **Core 与 Desktop 交付**：Core [PR #500](https://github.com/PIGU-PPPgu/edupi/pull/500) + [PR #501](https://github.com/PIGU-PPPgu/edupi/pull/501) 合入 `main` `dc0a807e9ff29a78dc1b370babb6e3d66b9a9b22`（tree `d3fea09f`，`Core Quality` Run `#48142016451` 19/19 `success`，Codex `12/12` 线程清零，writer matrix `679` / `runtime_schema_hash` / `desktop_bridge_port.mjs` 零变更）；Desktop [PR #572](https://github.com/PIGU-PPPgu/edupi-desktop/pull/572) 合入 `main` `5a0ef5c1e7c20528b0aa8c40eabf0782612b6314`（同步 Core 锚点与双清单、新增 `POST /api/edupi/connectors/feishu/runtime` 前台托管拉起路由并扩展 Supervisor 白名单至 `feishu`、修复 M85 3 处 ESLint `any` 报错、将 yanked `serde`/`serde_core`/`serde_derive` `1.0.229` 升级至 `1.0.230`；`Dependency security audit` Run `#48204463242` `3/3` `success`、Codex `d2383d9c` 零问题）。
- **签名公证与实机验收**：macOS-only Draft Run `#48205673912`、独立安装双冷启 `macos-installed-acceptance.yml` Run `#48216581420`（`e.JSON` `passed`，9/9 回读 `true`，内置 Core `dc0a807e` `13,434` 文件）、本地 `0.3.134` Minisign 交叉验签、Publish Run `#48217164306`（Release `v0.3.135` ID `474558440` 与 `updater-feed` `adca69a3`）及本机 `0.3.134 → 0.3.135` 实机升级验收（4 进程零重启、`/api/edupi/status` 与 `l5_daemon_host` `:63333/health` 全绿、4 组包内 Phase 1/2 探针与 SQLite `edupi_l5_decision_observations` 迁移验证、`~/.pi/agent/` 配置哈希 100% 保持、临时目录 `1.2G` 已清理、`/` 可用 `569 GiB`）均已通过，完整证据与明确未验边界见 [签名更新发布账本](./2026-09-07-signed-updates.md)。

2026-12-01 Desktop 配对升级至 Core v2 安全主干（`8e7bc170`，含 PR #483 `e635ef58` 与 PR #484 `cross-spawn@7.1.2`）及双栈依赖安全修复：**开发源码、真实 Core v2 子进程集成、云端作用域隔离、并发预占锁、任务产物绑定、常开定期扫描与依赖安全全套回归验收通过；签名 macOS 安装包构建与公开 Release 继续单独记录，不在本 PR 提前宣称安装版通过。**
- **Core 基线**：`PIGU-PPPgu/edupi` `main` 合并提交 `8e7bc17011e3a6748c4075ad310ad7b71fd8cc75`（PR #484 `cross-spawn@7.1.2` + PR #483 ADR-072 单一 Pi 微内核 `./extensions/edupi_kernel.ts` / 8 正交工具 / 47 技能零改动 IDF 全文加载 / Node+Python 隔离科学沙箱 / 双速 GVR / 行事历提前 1–7 天备稿）。
- **Desktop 交付**（分支 `codex/desktop-core-v2-sync-20261201`，PR #526）：
  1. 升级 `contracts/edupi-core-compat.json`、`lib/edupi-bridge-manifest.ts`、`lib/edupi-bridge-contract.test.mjs`、`lib/edupi-teacher-template-runtime.test.mjs` 与 `supabase/contract-alignment.test.mjs` 精确固定 Core v2 `8e7bc170` 及双组件清单哈希（`desktop: sha256:77620d23...` / `runtime: sha256:fee8bf7a...`，冻结 `runtime_schema_hash: sha256:7160b2be...` 不变）。
  2. 新增 `lib/edupi-core-v2.ts`、`lib/edupi-core-v2-runtime.ts`、`app/api/edupi/core-v2/route.ts` 与 `lib/edupi-core-v2.test.mjs`：从权威 `readEduPiEducationSnapshot()` 采集 `workspace.calendar` 与活跃 `workspace.tasks`（排除 `hold`/已完成项并按 `sourceEventId` 去重）；将配置同步至 Core L5（`l5_workspace_cycle` / `l5_workspace_feedback`）；加装跨并发原子预占锁与云端作用域 `409` 门禁；将真实生成派发至 Core `prepare_task` 或 `agent-computer` 并在产物核验+`task_id` 绑定后才晋升为待审成品；在 `edupi-preparation-runtime.ts` 接入激活后常开定期扫描器（`external_send: false`、`fact_write: false`）。
  3. 依赖安全修复：`package.json` 锁定 `cross-spawn@7.1.2`（`GHSA-ghv9-86vm-4v8m`），`src-tauri/Cargo.lock` 升级 `cookie@0.18.3`（`RUSTSEC-2026-0594`），并补入 `scripts/dependency-security.test.mjs` 与 `scripts/rust-dependency-security.test.mjs`。
  4. 升级 `components/EduPiCoreAutonomyPanel.tsx` 新增「Core v2 内核与提前备好」标签页，区分待备好、后台生成中与已核验待审成品。
- **验证证据（2026-12-01，Node `v22.23.1` + 真实 Core v2 `8e7bc170`）**：
  - `./node_modules/.bin/tsc --noEmit` 0 错误；`npm run lint` 0 错误；`npm run security:audit` 0 漏洞；
  - `edupi-core-v2`、`edupi-preparation-runtime`、`edupi-bridge-contract`、`edupi-core-autonomy-routes`、`edupi-ready-deliverables`、`edupi-teacher-template-runtime`、`supabase/contract-alignment`、`dependency-security`、`rust-dependency-security`、`security-audit-workflow` 与 `EduPiAdminPanel` 行为回归全部通过。

2026-12-01 M53 Core 深度优化 × 全端升级适配 Core `4fc48e77`（基于 `origin/main` `800f2b15`）：**开发源码、真 Core 子进程集成与隔离浏览器全栈 E2E 验收通过；签名安装包、TestFlight 打包与外部生产认证门禁（E-R04 / E-BLIND / E-DESKTOP / E-TEACHER）继续独立记录、未放行。**
- **Core 分支**（`PIGU-PPPgu/edupi` PR #482，原开发分支 `codex/core-runtime-bridge-optimization-20261201` 提交 `4fc48e770e3202775ca7d07bec054aed402c7cac`，Rebase 合入 `main` 提交 `88464227bb23864463059903e3bd133809610d88`）：
  1. 修复 `core_runtime_daemon.mjs`：`rsi_status_read` 注入实时 `live_telemetry`（ProactiveBench F1/FAR、L4-W 受阻率、L5 拒收率与反思种子），`rsi_cycle_run` 缺省自动采集实时 L4-W/L5 遥测与 `l5_reflection` 轨迹种子（消除旧版 `?? 0` 硬编码），新增严格 TypeBox 校验的 `rsi_skills_read` RPC 并加入长耗时白名单。
  2. 优化 `extensions/rsi_evolution.ts`：新增严格受限回环校验的 `EDUPI_DESKTOP_RSI_URL` 降级路由（`http://127.0.0.1|localhost|::1/api/edupi/rsi`），使 4 个 RSI 工具与 Level-1 渐进披露无需单独常驻 `30359` 端口即可在桌面端对话直接运行。
  3. 补齐 `capabilities/web-curriculum-intel-v1/capability.json` 至双组件清单并重算 `edupi-core-runtime-v1` schema 哈希、双组件清单与单写者审查矩阵。
  4. **Core 实测证据**：`check:core-runtime-contract`（`sha256:7160b2be...`）、`check:core-runtime-manifest`（`runtime: sha256:bb75d00b...` / `desktop: sha256:a56ebdb5...`）、`test:web-intelligence`（22/22）、`test:l5-workspace`（8/8）、`test:rsi-v2`（134+3 项含 `test_rsi_extension` 18 项）、`eval:autonomy-scorecard`（`L5-Core-Candidate` / 5 柱隔离门全绿，外部 E-R04/E-BLIND/E-DESKTOP/E-TEACHER 诚实保留 `BLOCKED_EXTERNAL`）、`test:bridge-transport-parity`、`test_core_runtime_writer_detector`（639 项全绿）、`test_edupi_c1_capability`、`test_core_runtime_daemon`（44 项全绿）全部通过。
- **Desktop 分支**（`codex/desktop-agent-ux-20261201`）：
  1. 升级 `contracts/edupi-core-compat.json`、`lib/edupi-bridge-manifest.ts` 与 `lib/edupi-bridge-contract.test.mjs` 精确固定 Core `4fc48e77` 及双清单文件 SHA-256；扩展 `desktop/core-runtime-host.mjs`、`lib/edupi-runtime-supervisor.ts`、`lib/edupi-runtime-health.ts` 与 `/api/edupi/status` 默认激活 L4-W / L5 / RSI 自主闭环（RSI 对话蒸馏默认关闭，`external_send=false`，`fact_write=false`）；`lib/edupi-runtime.ts` 与 `lib/rpc-manager.ts` 接入 `web_intelligence.ts` / `rsi_evolution.ts` 与 `EDUPI_DESKTOP_RSI_URL`。
  2. 新增 `lib/edupi-core-autonomy.ts` 及 `/api/edupi/web-intel`、`/api/edupi/l5-workspace`、`/api/edupi/rsi` 三条路由；新增 `components/EduPiCoreAutonomyPanel.tsx`（设置 → 自动运行）、升级 `EduPiProactiveHub.tsx`（透出 L5 `surface_now` 建议并支持一键反馈）与 `EduPiCoreCompatibility.tsx`（展示自主引擎实时激活状态）。
  3. **Desktop 实测证据**：针对真实 Core `4fc48e77` 运行 `edupi-bridge-contract` / `edupi-runtime-health` / `edupi-core-root` / `edupi-runtime` / `core-runtime-host` / `edupi-runtime-supervisor` 共 **73/73** 通过（0 跳过）；`lib/edupi-core-autonomy-routes.test.mjs` 真 Core 子进程全闭环通过；`tsc --noEmit` 0 错、targeted `eslint` 0 错 0 警、`EduPiAdminPanel` & `EduPiProactiveHub` 5/5 通过；隔离 Next.js 开发服务（`PORT=30199` + 真 Core `4fc48e77` + `/private/tmp/edupi-data-m53-e2e`）Playwright Chromium E2E 全部通过（`M53_DESKTOP_REAL_CORE_E2E_PASSED`，0 页面/API 错误）：实证 L5 感知与拒收误差 `0.76` 自动驱动 RSI 将 L5 阈值从 `0.72` 调优至 `0.76` 并合成真实动态 Swarm Skill，且知情同意开启/撤回清除均经整页重载验证真实落盘；已目视验收 4 张截图（`m53-desktop-autonomy-l5-light.png` / `m53-desktop-autonomy-rsi-light.png` / `m53-desktop-autonomy-rsi-dark.png` / `m53-desktop-compat-light.png`）。
  4. **产物清理与未验证边界**：已停机并删除 `.next/`（697 MiB）与 `/private/tmp/edupi-data-m53-e2e`、`m53-next-dev.log` 及临时脚本（根分区可用 `663 GiB`）；尚未打包/签名 macOS `.app`、未推送远端或发布 Release，Windows 构建继续暂停。

2026-11-23 R24.4c 风险续修最新状态：生产源码 `fd6c736`，候选 `.125`。云错误状态、提醒相对路径、本地备课/绑定误回落、材料丢 ACK、会话创建依赖、聊天完整请求持久化、账号草稿隔离、读取 scope 隔离、fenced journal 恢复及 queued 界面反馈已修复；真实 HTTPS 复验材料、聊天请求精确重放和不同实例接管。最终源码整套 5,321 tests／5,245 passed／0 failed／76 conditional skipped，types 通过，lint 0 errors／7 warnings；跳过不计通过。PR523 普通合并及同源 Mac 签名安装发布继续单独记录，尚未完成。Mac 原生操作实际返回 `screen_locked`；物理设备清单仍只有 simulated，两个外部条件不影响继续 CLI 和签名准备。证据见 [R24.4c 验收](../acceptance/2026-11-22-mobile-api-sync/README.zh-CN.md)。

2026-11-23 R24.4c 接续：用户要求补完剩余 Risk、实体 iPhone 登录/写入/断网/重启、Tauri WebView 冷启动，以及当前源码的 macOS 签名、公证、安装、升级和 Release。基线为 PR519 merge `81f53d02` 加 PR520 版本提交；以下逐项记录，整体仍为**部分实现**，不得以一个 PR 或模拟器编译完成代替全部验收。Windows 继续按用户明确要求暂停。

| R24.4c 欠项 | 当前状态 | 本轮验收条件 |
| --- | --- | --- |
| 学生名单、档案及版本恢复云 writer | 已实现，PostgreSQL/HTTPS 验收通过；安装 UI 待验 | 同名/跨班身份保护、固定请求身份、冲突拒绝、写后重读和双客户端 |
| Pi 云会话、SSE、prompt 与本机 Runtime 租约联动 | 已实现，HTTPS+真实 Pi harness+页面两轮及重启回读通过；安装 UI 待验 | 保留本机 Core 与模型密钥；账号/workspace 隔离、请求重放、事件续读、执行者 fencing 和重启恢复 |
| 通用对象删除与恢复 | 已实现，HTTPS 和页面材料→回收站→材料回读通过；安装 UI 待验 | 软删除、tombstone 与目标版本绑定；跨入口回读、重复与旧版本冲突 |
| 材料上传及新增 cloud UI 边界 | 开发页面及真实 Storage 验收通过；安装 UI 待验 | 真实暂存入口、断网保留、Storage 字节核对、重复请求与冷启；本轮实际断网→服务重启→联网后队列 0、暂存结算 |
| iOS 持久写队列与登录恢复 | 已实现，33 条 Swift cloud 测试和 5 条 UI 测试通过；实体待验 | 首次完整 envelope 持久化、断网排队、进程重建、账号/workspace 切换不串数据 |
| 实体 iPhone 验收 | 外部阻塞 | `xcrun devicectl list devices` 当前只有 simulated；接入可信物理 iPhone 后执行完整流程，模拟器不代替实体结论 |
| macOS 当前源码发布与升级 | 待最终源码冻结 | 新版本独立于 `.123`；公开资产安装、WebView 冷启、旧版检测/下载/验签/安装/重启及数据核对 |

2026-11-23 开发续验：当前候选版本 `.125`，基线 main `f0cb69e9`，工作分支 `codex/edupi-cloud-risk-completion-20261123`。独立审查发现的专用租约、请求上下文、终态/损坏 journal 和材料结算问题均修复并补永久回归；班级真实 Core + 独立 PostgreSQL 14/14、三域 HTTPS 保存/重建重放/回读、真实值日关联任务已通过。最后整套检查、独立复审、合并和 macOS 签名发布仍独立记录，不将源码/开发通过写成安装完成。专项证据见 [R24.4c 验收](../acceptance/2026-11-22-mobile-api-sync/README.zh-CN.md)。本轮新装的 `/private/tmp/edupi-core-fc89-20261122/node_modules` 仅为固定 Core 计算验证，待本轮构建/验收结束且无进程使用后清理，保留该工作树源码与锁文件。

2026-11-22 R24.4c 可选 Supabase 同步：**部分实现，本次开发范围验收与独立复审通过，完整产品、安装与发布未验**。基线 `5c7ae60f` 的独立整合保留 local 默认、本地 Core/教师数据/模型/session；增加 Supabase 登录与明确选择工作区、普通任务/事实生命周期/材料元数据 outbox，队列和回执绑定账号/工作区，客户端重建后可恢复重试。审查发现的权限、上传路径、租约、旧页面 scope、队列阻塞和 202 展示问题均已修复并关闭；最终全套 5,113 tests／5,056 passed／0 failed／57 conditional skipped，另有实际客户端 HTTPS、Storage 权限、双连接租约和 broker E2 证据。两条新安全迁移已备份部署并核对字节。源码合并状态以对应 PR 记录为准；R24.4b 的本地宿主账号服务、完整 R04/L4、实体 iPhone 写入、Desktop 文件上传及安装 Release 不因此勾选；Windows 继续按用户要求暂停。证据和逐项未验条件见 [R24.4c 云同步验收](../acceptance/2026-11-22-mobile-api-sync/README.zh-CN.md)。

R24.4c 最终受验功能为 `dde8c9cf`；后续两次 Desktop HTTPS 重跑因 TLS 建连前 `ECONNRESET` 无结论，未计通过。安全补丁 `5168149e` 将 `url`／`form_urlencoded` 更新为 `2.5.9`／`1.2.3`，修复 CI `45012858152` 新发现的 `RUSTSEC-2026-0592`；修复后的 CI 与源码合并状态分别读取 PR #518 的最新 checks 和 merge 记录。

2026-11-23 智学网 `0.3.123` 已正式发布到 Apple Silicon Mac。签名安装版用合成数据验证了等待提示、二维码、扫码结果和冷启动后重开原对话读回结果。GitHub Mac 上的 App 内 `.122 → .123` 自动升级及合成资料与默认模型回读通过，保留本机隔离失败记录。真实教师扫码、学情同步与回读和完整 L4 仍待验收。[智学网扫码验收](../acceptance/2026-11-20-zhixue-desktop-login-bridge.md#2026-11-23-macos-03123-安装验收与正式发布)

2026-11-18 最新发布状态：**`.118` 已完成 Mac-only 签名、公证、同包双冷启安装验收，并按用户明确批准公开为正式 GitHub Release。** 签名源 `7935753a`／Core `fc89b3bc`、run `44303236812` success；首轮安装 `44316698278` 因 harness 旧 Core pin 失败，`5ef4bd0f` 最小修复后原 DMG 第二轮 `44318046052` success，失败证据保留。Release `449948350` 已回读 `draft=false`、`prerelease=false`、GitHub Latest `.118`，原三项 Mac 资产和 `.117` 资产未变；自动更新 feed 仍 `7924328e…`。Rust audit 的 `RUSTSEC-2026-0543` 仍失败，按本次 macOS 书面例外保留；PR509 仍 Draft。GUI、updater、真实教师流程及真实 GLM 语义未在本次安装流程执行，普通 R04 语义门仍 false，完整 R04／R15／L4 均未完成。Windows runner／构建／打包／smoke／升级继续暂停，未经用户明确恢复不得启动。当前段取代下方源码候选与审计阻塞阶段状态，详见 [R04 当前验收](../acceptance/2026-11-18-core-recall-desktop.md)。

2026-11-18 风险续修历史：picomatch lint 依赖链已用官方 glob 与两个固定 consumer 的窄适配替换，另升级 Next 16.4.6、Hono／Node server／XML parser 的官方安全补丁；干净 npm ci 后 audit 全部级别 0，适配行为 13 passed、依赖安全 29 passed、类型／完整 lint／生产前端编译通过。最终功能 head `ca54e91` 的 Linux source 与 npm/application audit 均通过；Rust chrono 完整锁文件审计仍失败，Mac 无启用路径不替代该门。SDK／周期模板页面／32 项连接证据仍有效；全量最终 4981 tests／4924 passed／0 failed／0 cancelled／57 conditional skipped，跳过不计通过。后续 macOS-only 签名、安装及正式 Release 已由上段更新；普通 R04 语义仍 false，GLM `429/code1310` 不调用。

2026-11-18 前序 R04／L4-P1-5、P1-6 源码接线记录，当前状态以上段收口补记为准：Core 已固定最终合并 `fc89b3bc`，与受测 `b60d4b29` 同树，官方 main CI `44145905596` 成功；Desktop 已正常合入 `9d1b4c45`，继续保留 PR508 的班级与账号功能。普通 R04 的独立设置、每问 capture、持久预算、只读恢复和取消接线已实现，源码语义门仍为 false；真实 GLM `429/code1310` 的语义验收继续外部阻塞。Main4 周期模板的独立 zero-model grant、精确 scope／IDs、窄 owner 通道、首次 owner 创建和全局停止已接入；真实 Core fixture 的周／月创建、replay 与冷启通过，实际页面和最终组合验收仍在执行。`.118` 为新的 Mac-only 源码候选，尚未签名或公开；`.117` 资产和正式通道保持，**不触发任何 Windows runner、构建或安装验收**。本段取代旧的“Core 待 CI／待 pin”状态，不改变完整 R04／R15／L4 未完成结论。证据见 [R04 当前验收](../acceptance/2026-11-18-core-recall-desktop.md)。

2026-11-17 当前：**`.117` 已完成三平台签名并公开为预发布；Mac 公开安装与两次冷启、隔离 `.116→.117` 原生升级及 G3/G5 冷启回读通过，Linux AppImage 隔离原生升级通过。** Mac 公开安装 run44011387309，Linux 升级 run44011387634，本机原生升级 proof 为 `native-116-117g-final-observed-proof.json`；新 g 基线350项逐字节保护及UI归还通过，旧 f 基线失败保留。本机正常安装仍`.115`，完整 R04/R15/L4 未验收。**用户因费用明确暂停 Windows 构建及 runner；后续不再派发 Windows 作业**。PR504仅作本机源码修补与独立复审，保持Draft，未新建Windows运行。正式 Latest70、feed792、固定Core98及已公开资产保持，详见[当前状态与边界](../acceptance/2026-11-17-unverified-risk-closure.md)。

同日R03补验：本机Mac h隔离事项可从提醒进入精确task，普通A／事项B两草稿独立落盘；系统通知实际显示开启，但6次认领均延后，0提交／打开，原因未证明。Mac再次锁屏后停止自有进程，经副本15行等价核对、原WAL保留与未改动的restore/check，原UI和350项恢复通过。发送、绑定及UI离开重入未完成，不能以持久回读替代；完整R03不勾选。临时App与重复依赖已清理2,763,821,056字节实际可用空间。

## R24 万事留痕算法与账号入口

2026-11-17：接续本轮 R24.1–R24.4a，完成当前主线的配套开发验收。Core 从 `64930d5d` 派生，[PR472](https://github.com/PIGU-PPPgu/edupi/pull/472) 和探针 [PR473](https://github.com/PIGU-PPPgu/edupi/pull/473) 均已合入；[Desktop PR508](https://github.com/PIGU-PPPgu/edupi-desktop/pull/508) 从 `c19cd15d` 派生，固定实际 Core merge `6ca5d8ab`，本节作为其交付记录随 PR 合入。原工作树和已有修改保留；本节不改写上方安装版、发布或原有 R01–R23 状态。

| 编号 | 范围 | 开发状态 | 合并、发布与安装 |
| --- | --- | --- | --- |
| R24.1 | 成绩文件、人工身份匹配、单考、跨考、修订和 Core 重开 | 开发验收通过；CSV、同名阻断、人工匹配、改分/取消/恢复、两考及冷重开均已操作 | Core472/473 已合；Desktop508 交付；未发布、未验安装版 |
| R24.2 | 排座与分组、教师特征、约束、手动调整和保存 | 开发验收通过；排座交换、容量错误阻断、两组三人跨组交换、保存与冷重开 | Core472/473 已合；Desktop508 交付；未发布、未验安装版 |
| R24.3 | 值日轮换、免值日、替班、工作量、任务往返及历史恢复 | 开发验收通过；免值日/替班、工作量、单任务往返、关联后恢复及 v6 冷重开 | Core472/473 已合；Desktop508 交付；未发布、未验安装版 |
| R24.4a | 可配置扫码客户端、同账号手机号/邮箱/微信绑定、宿主会话和后台接口 | 开发验收通过，限合成服务；含冷重启、过期刷新、关闭停轮询、同请求恢复/取消和退出保留业务数据 | Desktop508 交付；未发布、未验原生 WebView |
| R24.4b | 独立账号后台与真实身份验证 | 外部阻塞：缺服务、小程序确认、短信与邮箱验证资源 | 未接入原云账号 |
| R24.4c | 默认本地 Core 与可选 Supabase 同步 | 部分实现；本次普通任务、事实生命周期、材料元数据和隔离开发验证见专项验收，完整产品流程仍有欠项 | 合并状态见 PR #518；服务器安全修复已部署；签名安装、升级、Release 和实体 iPhone 未验 |
| R24.5 | 成长报告、行为评价、风险 SOP、班主任行动地图 | 未实现，仅记录后续接入位置 | 本轮范围之外 |

规则与接入位置见 [班级计算](../architecture/classroom-integration.md) 和 [账号接口](../architecture/account-service-contract.md)。版本、命令、操作和失败边界见 [配套集成验收](../acceptance/2026-11-17-classroom-account-integration/README.md)。最终配对 E2、114项 Core 班级、4351项 Desktop 全仓和26项本轮定向回归通过；45项配对通过、1项条件跳过，跳过不计通过。Core 全套仍有三项同锁基线失败，原 CI 的额外探针超时已由 PR473 以定向回归修复；Desktop CI 的 Rust 维护警告仍失败且锁文件未变。开发通过不等于全仓 CI 全绿、真实账号或安装版通过。

## 早期阶段记录

2026-11-17 R15 最新运行证据：**Linux116 AppImage前置run44004124512通过；Windows前置run44004124764在真实WebView阶段blocked；Mac117 CI2两次真实启动ready但后置只读/cleanup失败，未公开。** Windows同SID shell及匹配驱动通过，错误仍需具体诊断，清理通过；Linux不是升级验收。Mac已用真实Core复现系统Python无sidecar WAL读取失败，改包内Node只读并补逐目录身份/部分失败证据；78项及独立复审通过，待下一次真实CI。PR503已合并，正式Latest70/feed792、Core98及完整L4限制保持。

2026-11-17 R15 安装验收入口：**PR501已合并4ffb2833；首次Mac CI在App启动前因验收脚本错误要求开发fixture失败，清理通过，冷启仍待验**。现按既有分发合同补精确闭包文件清单，真实117包13359运行文件及30项定向检查通过，独立复审与重跑待完成。Windows原生WebView前置脚本16项实际PowerShell／helper通过、审查P1/P2关闭，升级执行器未实现；Linux原生升级入口12项helper通过、独立复审待完成，均未实跑。7平台隔离cohort已按真实签名生成，待提交固定URL。上述源码准备不改变117仍Draft、Core98、正式70/feed792及完整L4状态。

2026-11-17 R15 实际安装补证：**`.117` 三平台签名构建与整轮Draft proof成功；Windows精确NSIS安装、单实例和隔离Core通过，Linux Deb两次启动与同库回读通过；Mac最终三资产原生安全核验通过、安装待验**。签名run43967319356／源a557，Windows安装run43975180076／asset756730447；Mac最终DMG756856348，九资产指纹47068a9d。独立Mac安装入口的29项含隔离守卫检查通过，SQLite内容丢失P2已修复并独立复审，真实App冷启待CI；不证明旧客户端升级或教师GUI通过。`.116` Draft标签元数据已恢复，九项资产未改，仍Draft。详见[未验收项收口](../acceptance/2026-11-17-unverified-risk-closure.md)；Core98、正式Latest70/feed792及完整L4状态保持。

2026-11-17 当前未验收项收口：**PR498／499／500正常合并，117实际签名源a5577740／Core98e4f7cd；source CI43962527784成功，签名run43967319356已派发。** 116三平台builder真实成功，Linux／Windows安装smoke通过，Mac私有完整三包安全核验及DMG/updater全树通过；整体draft-proof仍failure（选择性重跑时间下界错误），不作正式发布proof。新CLI2.12.4、认证版本gate和单平台祖先skip修复均已源码验收；正式70／feed不变。115临时副本已隔离启动但CUA实际返回Mac锁屏，原生G3/G5点击0，未通过GUI；退出后原3WebView／4UI配置已归还并独立核对，期间models七项价格／maxTokens变化保留，其余349项和G4两全文件匹配，原350字节审计明确false。Main4周期create_task仍被固定Core门禁拒绝，完整L4不放行。当前段取代下方准备阶段状态，详见[未验收项与风险收口](../acceptance/2026-11-17-unverified-risk-closure.md)。

2026-11-17 R18／R20、R15／R04／L4 未验收项继续：**已定位原生鼠标自动化输入限制，人工鼠标仍待验收；Windows/Linux 与真实升级重新进入范围**。非持久 WKWebView 中实际记录 CUA drag 的原生按键状态与 Web `buttons` 全为0，命中把手且捕获成功后触发正确松键保护；未改生产 hook，真实 hook 新增该序列与后续正常拖动回归，12项通过。本轮未启动正常 EduPi，App/helper为0。该证据取代“自动拖动原因未定位”，不将安装版鼠标、跨平台或完整L4标绿；旧“Windows/Linux暂缓”只保留为历史状态。见[未验收项与风险收口](../acceptance/2026-11-17-unverified-risk-closure.md)。

2026-11-16 R18／R20 `.115`：**Mac签名、私有冷启、公开预发布、匿名三资产完整下载和公开DMG重装冷启通过；原生自动鼠标拖动无结论**。同源`6d14dbba`／Core`98e4f7cd`、run43629706865 attempt4、Release446714564；本机115、114回退保留。两次原G4两条历史及About115/70实际观察、Cmd+Q、3WebView完整恢复和350项原字节保护通过；原生双栏键盘调宽、草稿、Markdown预览展开恢复通过。鼠标自动化未观察到宽度变化，不能标为鼠标验收通过，完整R18/R20用户交互仍保留该项。A/B/C失败及D额外等待超时均保留，未回写源数据、停飞书或放宽日志检查。当前状态取代下方进行中记录；正式70／feed不变，完整L4未放行。见[对话侧栏验收](../acceptance/2026-11-15-elastic-chat-panels.md)。

2026-11-16 R18／R20 `.115`：**Apple 预检已恢复，同源attempt 4的Mac签名构建进行中**。固定Desktop`6d14dbba`／Core`98e4f7cd`、run43629706865；15:18:35预检success，Draft446714564已创建，标签精确固定源码。attempt3的403与账户观察另存，当前记录取代下方协议阻塞状态；安装、原生交互和公开下载尚未验收，本机114、正式70／feed保持，完整L4未放行。见[对话侧栏验收](../acceptance/2026-11-15-elastic-chat-panels.md)。

2026-11-16 R18／R20 `.115`：**同源签名重试 attempt 2 仍被 Apple HTTP403 阻塞**。用户表示账户状态应已恢复后，实际重跑run43629706865，冻结Desktop`6d14dbba`／Core`98e4f7cd`不变。北京时间03:04:20公证预检再次提示必需协议缺失或已过期，release/build跳过；已认证核对115无tag、Release或签名资产，未安装未公开。当前结果取代下方attempt1状态；前端生产构建及页面证据继续有效。本机114、正式70／feed不变，完整L4未放行。原始日志与exact-attempt API已留存，见[对话侧栏验收](../acceptance/2026-11-15-elastic-chat-panels.md)。

2026-11-15 R18／R20 弹性侧栏与输入区：**源码及生产前端编译通过，Mac115公证外部阻塞**。PR494正常合`6d14dbba`，受测`2b193957`与merge同树，source CI43627036466三项全通过。实际页面验证双栏、草稿、SDK本地回执、插队／停止、预览与窄屏两层菜单；独立审查缺陷已修复。Mac-only run43629706865 attempt1的Apple预检返回HTTP403“required agreement missing or expired”，release/build跳过，115无tag／Draft／签名资产、未安装未公开；需账户持有人检查协议或会员状态后恢复同一冻结分支。本机114及其公开安装验收保留、正式70／feed不变。此记录取代115“仅待验收”状态；见[对话侧栏验收](../acceptance/2026-11-15-elastic-chat-panels.md)。

2026-11-15 R04／L4 G4 `.114` **Mac-only公开预发布与公开DMG重装冷启验收通过**：冻结Desktop `febea954`、Core `98e4f7cd`，Release443426142三资产匿名完整摘要一致；实际原生取消0→首条1→续录取消1→第二条2，审核、两条历史、真实Quit／cold、公版重装后同记录回读及About`.114`／正式`.70`均通过。最后受控350项逐字节保持、3WebView恢复、global prefs未回写，跨日旧保护失败另存未改绿。正式Latest／feed不变，Windows/Linux暂缓，R04/R15/完整L4仍不勾选；此记录取代下方13日锁屏状态，详见[`.114`验收](../acceptance/2026-11-13-g4-macos114-release.md)。

2026-11-15 R18／R20 对话侧栏与输入区：**源码已实现、隔离开发交互及独立审查通过，`.115` 签名安装待验收**。教师与通用对话左右栏接入弹性把手，共用原宽度偏好；输入框保留真实草稿、发送和流式控制。实际验证双栏缩放、取消、刷新、320–1440px、首条发送继续编辑、插队回读、停止、文件预览；合成 loopback 回执不计为真实模型或教学质量验收。两项详情焦点缺陷已修复并独立复审。见 [对话侧栏验收](../acceptance/2026-11-15-elastic-chat-panels.md)。G4 `.114` 已公开 Mac 预发布，匿名三资产完整摘要已匹配，公开 DMG 安装复验继续单独记录；完整 R04／R15／L4 保持未勾选。下列 2026-11-13 状态已由此记录取代。

2026-11-13 R04／L4 G4 当前状态：**`.114` 源码合并、Mac签名构建和本机安装校验通过；原生两条内容验收因Mac锁屏外部阻塞，Release保持Draft，未公开。** Desktop `febea954`／PR491正常合 `2feec5e6` 同树，Core固定 `98e4f7cd`；source CI43290926327三项、109项交互及route、clean legacy/Main4均通过。Mac-only run43292901925 attempt1成功，Draft443426142的三资产完整摘要、验签／篡改拒绝、App/DMG公证、Gatekeeper、双App全树及31份冻结源码均通过；唯一App已为退出的`.114`。隔离进程因锁屏未操作任何UI，已停止并恢复3个WebView来源；350项资料与配置严格字节保持，`.112/.108`回退及失败证据保留。Draft说明已更新，正式`.70`／feed不变。实际两条录入／接受／历史／冷启、公开匿名下载及公版安装启动待解锁后继续；R04/R15/完整L4均不勾选。此段是当前状态，阶段记录保留；详见 [`.114`验收](../acceptance/2026-11-13-g4-macos114-release.md)。

2026-11-13 R04／L4 G4 macOS `.112` **已安装，原生录入、审核和同根冷启回读通过，公开待课次重复行定位**：沿用冻结 Desktop `82288419`／Core `98e4f7cd`，Mac-only `43189419976` attempt 2 成功；三项资产完整摘要、更新包验签及篡改拒绝、App／DMG 公证装订与 Gatekeeper、双 App 整包一致和 31 份冻结源码核对均通过。安装首轮因回退目录瞬时句柄被严格门拒绝并自动恢复 `.108`，失败证据保留；占用解除后按原门重试，唯一 App 已为 `.112`。原生实际完成 11 月 12 日合成课次登记、取消零写、保留首尾空格换行的教学反思提交／接受／历史，再退出并同根冷启动回读；事实、observation 和 accept review 各一条。原生列表出现两个相同 slot 行，独立定位中，未公开。正常 App 已退出，350 项真实资料／配置全字节保持，3 个原 WebView 来源恢复并复核，`.108` 与资料备份保留；正式 `.70`／feed、Windows/Linux 与完整 L4 均未放行。详见 [`.112` 验收](../acceptance/2026-11-12-g4-macos112-release.md)。

2026-11-12 R04／L4 G4 **源码已正常合并，macOS `.112` 同源签名 attempt 2 执行中，安装与公开待验**：Core #463 的精确候选 `98e4f7cd0c31dd30954574d2040bb1b948cdd954` 经完整 Mac CI `43162688017` attempt 2 成功后合入 `263802b549e047fa50c315cd8090c7976709bdeb`；Desktop #489 的精确候选 `82288419f2ce6dc5a5f7b8c5542241dd04da3662` 经 CI `43172341169` 三项成功后合入 `187e403a60383ea24090bcee2b80a86fba2a9eb6`。两库均实际验证候选为合并祖先且整树相等；clean `.112` 的 legacy/Main4 原发布 canary 均通过。macOS-only `43189419976` attempt 1 的签名、公证和三包一致性通过，最终替换因 Draft 标签变成 `untagged-*` 失败；原记录保留，未安装或公开。已将原 `.112` tag 精确锚定冻结源码并恢复同一 Draft `442713191` 的元数据，现完整重跑 attempt 2，没有换 SHA。旧 `.108` 正常运行和外部同步的资料变化保留，新完整 350 项与 3 个 WebView 备份及严格保护门于 18:07 CST 通过；安装前后仍须现场复核。正式 Latest `.70`、feed 和完整 L4 状态不变。本段取代旧 G4 待合并状态，完整证据见 [`.112` 验收](../acceptance/2026-11-12-g4-macos112-release.md)。

2026-11-11 R04／L4 G4 课后反思来源接线**已实现并完成本地源码集成，隔离开发验收通过，待 Core 主线合并与安装验收**：承接崩溃前工作树，源码提交 `08b19e7` 后以 `e327efb7` 将 Desktop main `38106005` 合入本 G4 分支，固定 Core `8f205869`。教师录入经精确来源登记、授权 CAS 回读、新版本 durable 写入和审核；泛用或跨课来源拒绝，原文保留，移除课表、停用、重启及重新启用后的完课和内容历史可读。修复带 query 的三个桌面读取接口在 HTTP 前失败的问题。337 项相关测试无失败、无跳过，真实 Core 联合 17 项流程检查、48 次启动通过，模型调用 0；实际隔离页面完成录入、接受、刷新、历史和冷重启回读，取消零写。独立审查指出的历史来源集合遗漏已复现并修复。集成后 G5 89 项及 Main4 显式收件人确认联合、周期材料两期文件／投影／哈希复验均通过；Core 含 main `509082bd`，G4 仍为 Draft PR463，尚未合入 Core main；Desktop G4 也尚未合入 main。本轮不打包、安装、清理或改真实资料，完整 L4 未放行。[版本、命令、失败及页面证据](../acceptance/2026-11-11-g4-reflection-source.md)。

2026-11-10 R04／L4 周期内部材料**隔离两期配对部分验收通过，完整产品验收未完成**：Core [#462](https://github.com/PIGU-PPPgu/edupi/pull/462) 已合入 `509082bd937890309013ca84b37a82fade89ed9a`，受测 head `b84317e9cf2367876d35b5cc7032da6e16c61444` 的 Core Quality `42715042069` 成功且合并 tree 同树。Desktop 隔离工作树 `b28a0fa4ba80293badf821ba63f04fde16e2f472` 加本轮配对修改，以 `EDUPI_CORE_ROOT=/private/tmp/edupi-core-preparation-size-20261110 node --test lib/edupi-bridge-contract.test.mjs` 得到 12/12 通过，以同一环境变量运行 `node scripts/test-edupi-recurring-materials-e2.mjs` 得到 `status=passed`、`projectionFailures=[]`：合成 11 月 9 日和 16 日两期各执行一次、各两份 507 bytes 文件，文件 route 正文、education 的 `relative_path`／`size_bytes`、磁盘及持久哈希一致，Core 子进程退出重启后执行身份和文件保持。此结果修复下方旧配对两份 456 bytes 文件却报告 `size_bytes=0` 的症状，不追认旧验收通过。父进程观察到配置模型端点调用 0 次，Core 子进程网络未监测；本轮未重新操作浏览器。签名安装版、自然七天到期、真实 OS 睡眠、真实模型及教学质量仍未验证，R04／L4 不标绿。详见[两期验收](../acceptance/2026-11-09-recurring-materials-desktop-e2.md)。

2026-11-10 05:34 CST R04／L4 同一合成根恢复后**回读通过，完整产品验收未完成**：Desktop `d9e1baba431209dfbddbe9e596e796c00239c16c` 加未提交修改、Core `01fcdcf3d45dfaa45c350c1ec88cc551bb4652df` 的 `127.0.0.1:30373` 保持合成根 `edupi-desktop-p0p2-canary-C5AWS9`。旧 runner stopped 日志、新 runner／Next 身份及启动时间证明同根恢复运行；独立只读复核未自行重启或重新操作浏览器。新候选 preparation 为 ready，education 为 draft_ready，两份文件 HTTP 正文与磁盘及持久哈希一致，各 456 bytes，执行仍为同一 ID、attempt 1；Node 断言通过。计划检查已返回 `needsScan=false`、`remaining=0` 和四条 pending 合成建议，持久记录一致，取代下方“计划检查未完成”的当前状态，历史失败与旧候选 0 产物仍保留。受测 Core 的两份产物元数据仍报 `size_bytes=0`；Core 独立分支 `7a67db51a35f33f60acbce9feec5c7196fe91fc2` 为修复代码候选，待 Desktop 配对验证，不计已发布或安装版通过。证据路径、命令方式与限制见[两期验收](../acceptance/2026-11-09-recurring-materials-desktop-e2.md)；确定性扫描回复不证明真实判断质量，R04／L4 不标绿。

2026-11-10 R04／L4 隔离页面新候选**部分通过，完整产品验收未完成**：在带未提交修改的 Desktop 隔离源码预览 `127.0.0.1:30373`，合成每周内部材料任务 `teacher_recurring_113eba987994cd315ebed9085490a14e_2026-11-09` 显示已准备、两份文件；两份正文从任务及材料索引均能打开，各自返回同一关联任务，页面刷新后任务和两份材料仍在。持久记录为 `draft_ready`，文件哈希与磁盘复算相同。此新候选补足了隔离页面的材料跨入口观察，但不覆盖下段旧候选 0 产物与计划检查失败，也不证明自然跨期、真实内容质量、全进程无外发或签名安装版；此前浏览器 403 和欢迎层重现亦保留。受测为 `d9e1baba431209dfbddbe9e596e796c00239c16c` 加未提交修改，不能仅用 HEAD 表示完整受测版本。细节见[两期验收](../acceptance/2026-11-09-recurring-materials-desktop-e2.md)，R04／L4 仍不标绿。本段更新下段“尚未从候选打开文件”的阶段状态，仅针对新候选。

2026-11-10 R04／L4 隔离两期重验仍为**脚本通过、产品待验收**：Desktop 隔离工作树用实际 Core main `01fcdcf3d45dfaa45c350c1ec88cc551bb4652df` 运行 `EDUPI_CORE_ROOT=/private/tmp/edupi-core-main-pair-20261109 node scripts/test-edupi-recurring-materials-e2.mjs` 退出 0。合成 11 月 10 日与 17 日各 2 份内部材料、attempt 均为 1，文件 route 哈希回读及 Core 重启后持久记录一致，`projectionFailures=[]`；5 次 Core 子进程启动，父进程 49 次 loopback fetch、配置模型端点 0 次调用，Core 子进程网络未监测。此结果与下段浏览器本期候选 0 产物、计划检查失败分别保留；不能推断自然七天、安装版或完整产品闭环通过。详见[两期验收](../acceptance/2026-11-09-recurring-materials-desktop-e2.md)。

2026-11-10 R04／L4 隔离验收追加证据，**完整产品验收仍未完成**：staged 资源隔离副本执行 `EDUPI_STAGED_STATUS_DIAGNOSTIC=1 node scripts/test-staged-desktop-runtime.mjs` 退出 0，首次 status HTTP 200，Core、projection、kernel 均 ready，Core 身份 `01fcdcf3d45dfaa45c350c1ec88cc551bb4652df`，occurrence contract `1.2`。另在带未提交修改的 Desktop 隔离源码预览 `127.0.0.1:30373` 打开合成本期候选 `teacher_recurring_2d56c0dd0d148e4e94fa11263f3238e7_2026-11-09`：详情可见，但本期产物 0、执行记录空，材料页没有本期教案；`/api/edupi/plan-overlaps` 虽为 HTTP 200，业务体仍报“计划检查未完成，请重试。”、`remaining=4`。旧两期合成时钟脚本通过不证明这次浏览器本期生成；旧暂停／恢复与 403 观察仍保留。源码预览的工作树 HEAD 单独不是受测完整版本。签名安装版、自然跨期、真实睡眠、系统通知点击、真实内容质量和连续教师使用未验证，R04／L4 不标绿。细节见[两期验收](../acceptance/2026-11-09-recurring-materials-desktop-e2.md)。
2026-11-10 G5 源码合并与远端检查：Desktop [PR485](https://github.com/PIGU-PPPgu/edupi-desktop/pull/485) 的受测 head `0889ae31cab6a3051133003297e710c0d1da09a4` 已合入精确 main `5a524b893b03627be13ca8b495cd760aeda7a589`；其 Core 固定点仍为 `8707afde2b4b3d7e7bb9b92b2df9e5e559a607e0`。唯一手动触发的 [Dependency security audit 42706025107](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/42706025107) 回读 `headSha=0889ae31cab6a3051133003297e710c0d1da09a4`、`conclusion=success`，Ubuntu 的 `audit`、`rust-audit`、`linux-source` 三个 job 全部成功；该流程未打包客户端，也未构建 Windows。下段 macOS arm64 定向测试与隔离联合 canary 是 G5 行为证据；此次远端源码检查不替代签名安装版、生产数据或完整 Core 适配验收。

2026-11-10 G5 家长问题收件人确认 **源码配对与隔离联合流程通过，已实现待安装验收**：Desktop 基线 `d9e1baba431209dfbddbe9e596e796c00239c16c` 加本轮 G5 变更，Core 固定到当时及本次回读的 `main` HEAD `8707afde2b4b3d7e7bb9b92b2df9e5e559a607e0`。在 macOS arm64／Node `v22.23.1`，以该精确 Core 根运行 `EDUPI_CORE_ROOT=/private/tmp/edupi-core-main-8707af-20261110 node --test app/api/edupi/proactivity/parent-question-recipient/route.test.mjs components/EduPiParentQuestionConfirmation.test.mjs lib/edupi-proactivity-control.test.mjs lib/edupi-bridge-contract.test.mjs`，预期来源与收件人必须精确绑定、显式确认、阶段回执和撤销可恢复，实际 89 passed、0 failed、0 skipped。另运行 `EDUPI_E2_KEEP=1 EDUPI_CORE_ROOT=/private/tmp/edupi-core-main-8707af-20261110 node scripts/test-edupi-capability-canary-e2.mjs --source-candidate --main4 --require-recipient-confirmation`，预期确认文本、来源、重复确认、重启回读、严格撤销及回执篡改拒绝均成立且不外发，实际退出 0、报告 `status=passed`、`externalSend=false`；隔离证据根 `/private/tmp/edupi-capability-canary-e2-BjZJFa`、`/private/tmp/edupi-capability-canary-v3-W88nI2` 保留，未清理。`git diff --check`、类型检查及相关 ESLint 通过。此记录取代下文较早 Core 固定点的 G5 源码配对状态；尚未执行签名安装版及生产根迁移验收，也未启用公开更新，不能把合成 canary 写成生产外发或完整 Core 适配证明。

2026-11-09 R04／L4 周期工作隔离浏览器补验**部分通过，完整产品验收未完成**：受测 Desktop 为 `6ccf12f6ad43bc2460f20d07104f299a3f65856c` 加本轮未提交修改。隔离源码预览对合成周期任务实际点击暂停、恢复，对本期候选暂缓、修改决定为拒绝；各步刷新后状态保持，模板拒绝本期候选后仍进行中。刷新回读为现场观察，未保存本轮页面快照；隔离持久数据只可独立核对最终状态和决定历史。该操作与下段两期合成时钟及 Core 子进程证据分开记录，详见[两期验收](../acceptance/2026-11-09-recurring-materials-desktop-e2.md)。预览中 staging 两次及 models 一次 403，刷新后新手教程第 3/8 步重现；未验证正常签名安装版、自然七天、真实教师内容及系统通知点击，L4 未通过。下段“未经过浏览器”仅指两期脚本自身，已由本段补充实际浏览器操作。

2026-11-09 R04／L4 周期内部材料最新状态**已实现待完整验收**：Core [PR459](https://github.com/PIGU-PPPgu/edupi/pull/459) 已合入 main `01fcdcf3d45dfaa45c350c1ec88cc551bb4652df`，Desktop 隔离树将 Core 兼容身份固定到该实际 main。macOS arm64／Node `v22.23.1` 对该配对运行 `EDUPI_CORE_ROOT=/private/tmp/edupi-core-main-pair-20261109 node scripts/test-edupi-recurring-materials-e2.mjs`，预期单模板两期各执行一次、文件可读且重启后不重复，实际退出 0、`status=passed`、`projectionFailures=[]`：2026-11-09 与 2026-11-16 各两份材料，五次真实 Core 子进程启动，两期 attempt 均为 1，四份文件经 Desktop route 读回的哈希与持久记录一致，首期文件跨期保持。Desktop 合同测试 12/12 通过。先前首次两期投影失败和新 Core 工作树缺依赖导致的三项合同测试失败保留在[定向验收记录](../acceptance/2026-11-09-recurring-materials-desktop-e2.md)；后者在确认 lockfile 相同并复用既有依赖后重跑通过。此证据使用隔离合成根及测试时钟，未经过浏览器、签名安装版或自然七天；真实模型、教学内容质量、Core 子进程网络和完整无外发也未验证。R04 周期工作保持已实现待完整验收，L4 未通过；“Self-Driving Organizations”所需多人权限、跨人委派与审批、撤销审计和长期实际运行均不由此证据覆盖。下方 Main4 状态是较早阶段，未被追认为本轮安装或生产验收。

2026-11-08 R04／L4 Main4 本轮源码交付**已合并，完整产品验收未完成**：Core [PR458](https://github.com/PIGU-PPPgu/edupi/pull/458) 受测 head `690092a653c4170b901df3d717db318b22b2e4d6` 的 [Core Quality 42475431088](https://github.com/PIGU-PPPgu/edupi/actions/runs/42475431088) 成功，同树合入 Core main `be80d52f95cf4ff1bf0e3fd8ed4cd4780fa5cb26`。Desktop [PR479](https://github.com/PIGU-PPPgu/edupi-desktop/pull/479) 受测 head `73e1a86ae450ea03b0b0b375549ed66c171aeaa1` 的 [Dependency security audit 42481115268](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/42481115268) 中 `audit`、`rust-audit`、`linux-source` 均成功；相同 tree `8594e9e54748563e7a1428ce1b078737c91cddbe` 合入 Desktop main `57cbe3749664f84382407ab21fc5ea4f91d9b821`。当前源码配对的 Main4 合成 canary 在 macOS arm64／Node `v22.23.1` 退出 0，操作和日志见下一段。隔离浏览器实际操作“待我确认”：家长问题收件人由“待确认”变为“已确认”，页面刷新后仍显示“已确认”；证据为 `/tmp/edupi-main4-gui-evidence-20261108/page-2026-11-08T12-50-00-515Z.yml`、`page-2026-11-08T12-51-21-176Z.yml`、`page-2026-11-08T12-54-20-066Z.yml` 和同目录截图。随后在隔离夹具中审核一条家长沟通草稿为“教师接受”，备注“隔离夹具审核：仅接受教师内部候选草稿，不授权外发。”；刷新和隔离服务重启后，通过 GUI“工作区 → 已完成”重新打开同一任务 `capability_task_7a26c4aec680a72c3dcdff1dd59394f7`，审核记录、备注与 `accepted` 状态仍在，`externalSend=false`。重启后 `GET /api/edupi/workspace` 返回 200、`boardStage=done`、`reviewedAt=2026-11-08T13:18:21.929Z`，持久文件为隔离根 `/tmp/edupi-capability-canary-v3-bUF2XK/.edupi/output/capability_work_state.json`。浏览器仅模拟测试令牌的 Tauri 传输，本地 Pi Agent 断连提示由本次隔离测试阻断产生，不能当成安装版验收。教师真实 GUI 全流程、生产根迁移、签名安装版、正式未见语义、真实模型与 OS 睡眠仍未验证；复合产品回答保持 held，不勾选完整 L4。本段取代下两段关于 PR479 待 CI／合并及教师 GUI 完全未操作的阶段状态。

2026-11-08 R04／L4 Main4 当前配对隔离验收**通过，完整产品验收未完成**：Desktop [PR479](https://github.com/PIGU-PPPgu/edupi-desktop/pull/479) head `003c80d68a52d0c393f5f65183bf248e3dca6cc9` 与 Core main `be80d52f95cf4ff1bf0e3fd8ed4cd4780fa5cb26` 在 macOS arm64／Node `v22.23.1` 的干净隔离工作树运行 `EDUPI_CORE_ROOT=/tmp/edupi-core-l4-integration-20261108 node scripts/test-edupi-capability-canary-e2.mjs --main4 --require-recipient-confirmation`，预期退出 0 且不接触教师资料，实际退出 0、`status=passed`、`mode=main4-isolated-test-fixture`、`productionMigration=false`。合成根 V3→V4 后 SQLite `user_version=4`，G5 规划 generation `1→4`、history tip `27→40`，V1 tombstone 摘要保持不变；真实 Core 进程重启后任务和产物读回，家长问题来源刷新、确认／审核／撤销和拒绝路径通过。`capabilityModelCalls=0`、`externalSend=false`；三次 synthetic chat 调用只在隔离 fixture 中。日志 `/tmp/edupi-desktop-main4-merged-core-20261108.log`，SHA-256 `63269bdce50966192aa92e0e28c2902409217f759209b962f127bbae52564f86`。该证据只覆盖当前配对的源码与合成资料；PR 的最终 CI／合并另行核对。教师 GUI、生产根迁移、签名安装版、正式未见语义、真实模型与 OS 睡眠未验；复合产品回答仍 held，不勾选完整 L4。

2026-11-08 R04／L4 Main4 本轮源码配对**已实现待完整验收**：Core [PR458](https://github.com/PIGU-PPPgu/edupi/pull/458) 的受测 head `690092a653c4170b901df3d717db318b22b2e4d6` 在 [Core Quality 42475431088](https://github.com/PIGU-PPPgu/edupi/actions/runs/42475431088) 成功后，同树合入 Core main `be80d52f95cf4ff1bf0e3fd8ed4cd4780fa5cb26`。Desktop [PR479](https://github.com/PIGU-PPPgu/edupi-desktop/pull/479) 将该实际合并 SHA 固定到兼容清单；家长问题接收人确认组件已在审核看板接入。下方旧 head 的隔离源码实测保留为历史证据，不能视作新 pin 的验收；当前 pin 的隔离证据见顶部。教师 GUI、生产根迁移、签名安装版、真实模型与正式未见语义仍须分别验收；复合产品回答保持 held，本项不勾选完整 L4。

2026-11-08 R04／L4 Main4 清洁源码配对**已实现待完整验收**：Desktop `090896d2b5d5af1cc18a7f32f7be6bb59668ebb1` 与 Core [PR458](https://github.com/PIGU-PPPgu/edupi/pull/458) head `4bc48998de7f337a7a7c57ea95b0f41deb5bacc7` 在 macOS arm64／Node `v22.23.1` 的清洁隔离工作树运行 `EDUPI_CORE_ROOT=/tmp/edupi-core-l4-integration-20261108 node scripts/test-edupi-capability-canary-e2.mjs --main4 --require-recipient-confirmation`，预期与实际均为通过。临时合成根完成 V3→V4 迁移、真实 Core 进程重启、G5 来源刷新及确认／审核／撤销回读；SQLite `user_version=4`，规划 generation `1→4`、history tip `27→40`，V1 tombstone 摘要全程不变。G5 零模型调用、无外发；三次聊天使用仅监听本机的合成服务。日志 `/tmp/edupi-desktop-main4-e2-final-20261108.log`，SHA-256 `23d20c3e4d4ea3ca66eacb6ba11ed1d34091852ddd96a0cea36b39d1459a1b26`。此前首次运行因旧课次范围筛选失败，已在 `80c9d218` 修复并补测；`090896d2` 又修正发布 CI 临时目录的清洁检查。

该历史结果只验证上述临时合成数据的源码配对，不证明生产根迁移、教师界面、安装版或发布通过。Core PR458 的合并身份与 Desktop PR479 的当前状态见顶部；教师界面实际操作仍待验收。

2026-11-05 R04／L4 `.108` Release 已改为[Mac-only 公开预发布](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.108)：资产身份与已验安装包相同，匿名 API／DMG CDN Range 可达，正式 Latest/feed `.70` 不变，Windows/Linux 未构建。固定 Core `5419e302` 的周／月内部材料与隔离行政来源链已验；当前 Core Main `f9449462` 的 G5 家长问题来源链尚未接入 Desktop，不能称为“全部集成完”。周期暂停的通用状态文案和系统通知实际显示／点击仍待补验，原生发送提交回执已有证据。完整身份与边界见[发布账本](2026-09-07-signed-updates.md)。本段取代下方 `.108` 仍为 Draft 的阶段状态。

2026-11-05 R04／L4 `.108` G3 通知证据更正：隔离安装版两条 `core_g3` 提醒已在北京时间 13:37 持久记录原生 `submitted`／送达回执及同一 dispatch；下段“无发送回执”取代为**原生提交已验、系统实际显示与点击跳转未验**。复测结束时授权已停、App 已退出，3 个 WebView 来源恢复，真实资料／配置 346/346 字节不变；签名 Draft 与正式 feed 均未改。[精确回执](2026-09-07-signed-updates.md)见发布账本顶部。

2026-11-05 R04／L4 `.108` Mac 安装版技术验收：固定 Desktop `b92393ba`／Core `5419e302` 的签名 Draft 三资产、本机完整验签、唯一安装位、原生每周／每月任务、周期暂停／恢复／修改、合成 G3 三产物和右侧预览、同根冷启动回读均通过；安装及两轮隔离退出后真实资料／配置 346/346 字节不变，3 个 WebView 来源复原。第二次 G3 系统通知补验被 Mac 锁屏中断，收件箱已有两项但无原生发送回执，系统通知点击不计通过；暂停状态的泛用概览文案误写“已完成”，实际周期区显示“已暂停”且恢复有效，列为后续 UI 修正。精确清理 8 处可重建产物，实增可用 `3,826,812 KiB`，保留 `.107` 回退、真实资料备份和私有证据。`.108` Release 仍 Draft，正式 feed `.70`，Windows 暂缓。[资产与验收详情](2026-09-07-signed-updates.md)取代下方 `.108` 待原生续验的阶段状态。

2026-11-05 R04／L4 `.108` 当前 Mac 安装进度：Core [PR446](https://github.com/PIGU-PPPgu/edupi/pull/446) 与 Desktop [PR475](https://github.com/PIGU-PPPgu/edupi-desktop/pull/475) 均已合；Desktop Main `b92393ba`／Core `5419e302` 的唯一 [签名 Mac run41959805505](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41959805505)/attempt1 成功，本机同轮三资产、Minisign、Apple Accepted／装订／严格签名／Gatekeeper和包内18份源码通过。唯一 `.108` 已原位安装，`.107` 回退完整；安装后真实资料与配置 346/346 字节不变。隔离安装版已实际创建并重读每周／每月任务，固定 Core ready，外发关闭。**原生 CUA 因当前 Mac 锁屏待续；UI、冷启动资料门、WebView 偏好恢复和生成物清理未完成**。Draft 未公开，正式 feed `.70`，Windows 暂缓。完整资产 ID、摘要、指纹和阻塞见[发布验收账本](2026-09-07-signed-updates.md)。本段取代下方 `.108` 待签名安装的阶段状态。

2026-11-05 R04／L4 `.108` 当前源码候选固定 Core [PR446](https://github.com/PIGU-PPPgu/edupi/pull/446) 已合 Main `5419e30289048c3e3d416cfd02805db9f462882e`，受测 head 同 tree，`core-quality` [CI41953173022](https://github.com/PIGU-PPPgu/edupi/actions/runs/41953173022) 成功。该修补使来源行政草稿走零模型路径、同授权下手工行政案例保留 Durable，planning 读取失败不会误入 Durable；两条 Core 隔离测试、完整本机 `npm test` 和组件清单门通过。Desktop 当前源码完成已解决冲突准入修复并固定新 Core 清单，3592 项源码测试通过／48 条条件跳过、精确 Core 合同与 host 配对 23/23、类型、lint、版本门、Mac staged 构建通过；新配对的隔离 staged 服务分别写入重读每周／每月任务，并执行来源行政三产物、通知 claim、暂缓、来源删除撤回和停用后阻断，`externalSend=false`。其他三种行政审核分支沿用 #443 的隔离服务证据，尚未在 #446 的安装版复测。当前仍待 Desktop PR/CI、签名 Mac 原位安装、原生 UI 和真实资料保持；staged 服务级通知 claim 不等于 macOS 通知点击。唯一正常 App `.107` 已退出，Windows 暂缓，正式更新源不切换。本段取代下方 `.108` 中 #444 作为当前配对的旧状态。

2026-11-05 R04／L4 `.108` 当前源码候选固定 Core [#444](https://github.com/PIGU-PPPgu/edupi/pull/444) 已合 Main `5339f04de91aaa7b96a70f9678ce063b9821d48c`。Desktop 同步 Bridge schema／五 fixtures／双组件清单，接上每周／每月教师内部材料创建、修改、暂停／恢复、暂缓／拒绝后重审，并把行政日历来源限定在隔离 Mac、当前 owner grant 和精确 G3 范围。无 Core 根的 `npm test` 3592 通过／0 失败／48 条件跳过，类型、lint（0 错误／1 既有警告）、版本门、Core 合同镜像 12/12 及 staged 资源构建通过；固定 #444 的隔离 staged 服务完成每周／每月周期任务写入重读，且行政来源生成三项内部产物、原生通知 claim 授权、暂缓、删除来源后撤回、停用后拒绝通知，`externalSend=false`。其他三种行政审核分支曾在 #443 下以隔离服务通过；#444 本轮只重跑受其变动影响的暂缓链。审查又发现来源与手工行政案例并存时 Durable 分流问题，Core [#446](https://github.com/PIGU-PPPgu/edupi/pull/446) 已提交修补，本机 `npm test` 通过，远端 CI 运行中，当前 `.108` 尚未消费 #446。仍待 Desktop 最终 pin／PR/CI、签名 Mac 安装、原生 UI 和真实资料保持验收；服务级 claim 不等于实际 macOS 通知点击。唯一 `.107` App 已退出，Windows 暂缓，正式更新源不切换。本段取代下一段旧 `.108` 源码阶段状态，不取代 `.107` 安装历史。

2026-11-05 R04／L4 周期内部材料 Desktop `.108` 源码候选：Core [#442](https://github.com/PIGU-PPPgu/edupi/pull/442) 已从首次 [CI 41911813416](https://github.com/PIGU-PPPgu/edupi/actions/runs/41911813416) 的 writer matrix 旧行号失败修到 [CI 41919930172](https://github.com/PIGU-PPPgu/edupi/actions/runs/41919930172) 成功，合 main `e0ace52d` 且与受测 head 同 tree。Desktop `codex/l4-recurring-macos-20261105` 固定该 Core 的 Bridge schema／五 fixtures／双组件清单，接上周／月内部材料创建、修改、暂停／恢复和暂缓后重新接受；首期、结束期 366 天、月 28 日及产物约束由 API 与表单校验。全量配对测试 3612 通过／0 失败／16 条件跳过，类型、lint（0 错误／1 既有警告）、版本门及 Mac staged 资源构建通过；隔离 staged 服务真实创建→修改→暂停→恢复→暂缓→重新接受并重读 `progress`，`externalSend=false`。初次 staged 创建／审核因 Core 常驻节奏器推进快照而误报失败，现以已验证的写入回执返回 accepted-pending 并重读目标版本，复测通过；这不抹去初次失败。**当前仅源码与 staged 验收，待 Desktop PR/CI、签名 Mac 安装与数据保持**。唯一 `.107` App 已退出，正常资料根未用于本候选；Windows 暂缓。本段不取代下方 `.107` 安装与发布验收。

2026-11-05 R18／R20 `.107` **Mac-only 技术预发布已完成**：固定 Desktop main `80066ecb`／Core `008d3e63` 的签名、公证、三资产本机验签与唯一安装位原生合成流程按下方证据完成；Release [v0.3.107](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.107) 为 `prerelease:true`、非 Latest，匿名 API／DMG 64 KiB 前缀与完整本机验签包匹配，正式 Latest/feed `.70` 不变。首次隔离操作事故使原始 346 项全程字节门**失败**并留存 5 个真实运行态变化；事故后两轮仓库守卫续验 348/348 不变、3 个 WebView 来源恢复，不能抹去原始失败。唯一 `.107` App 已退出，`.106` 回退与私有事故证据保留；仅清理四个精确可重建目录，同卷可用实增 `2,186,973,184` 字节。真实智学网登录／同步、Windows/Linux 与正式自动升级未验。[公开与清理证据](../acceptance/2026-11-04-login-computer-use.md#2026-11-05-107-mac-预发布与本机清理)。本段取代下方“`.107` 待公开”的阶段状态。

2026-11-05 R18／R20 `.107` **Mac 安装与受控隔离续验通过，原始资料门失败保留，待公开预发布**：唯一 `/Applications/EduPi.app` 已从 `.106` 原位安装验签的 `.107`，`.106` 回退包在私有 checkpoint。安装后原 346 项资料逐字节相同；首次测试漏 Tauri 隔离标记并因 Quit 后读取旧 CUA 绑定重开普通 App，真实根 5 个运行态文件变化，故**原始全程 346 项门失败**。两份误落普通配置的合成授权文件已可逆移出，原始与变化后文件均封存。随后以事故后当前根新建包含普通配置缺席状态的 348 项基线，仓库 `before-cua`／`stopped` 守卫覆盖两次原生运行，首次和冷启动后均 348/348 字节不变；3 个 WebView 来源恢复。合成 Core-first 插队、单次扫码弹窗／右栏及冷启回读通过，合成授权已停、App 已退出；真实智学网服务登录未验。Release `.107` 仍 Draft，正式 feed `.70`，Windows/Linux 未构建。[事故和逐项证据](../acceptance/2026-11-04-login-computer-use.md#2026-11-05-107-mac-安装与受控续验)。本段取代下方“`.107` 安装待验”状态。

2026-11-04 R18／R20 `.107` **源码合并、Mac 签名 Draft 验签通过，安装待验**：Desktop [PR471](https://github.com/PIGU-PPPgu/edupi-desktop/pull/471) 合 main `80066ecb`，源码 CI 三项成功；Mac-only [run41812467078](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41812467078) attempt1 成功，三项最终资产、Minisign／篡改拒绝、App/DMG Accepted／装订、strict codesign、Gatekeeper、18 项包内固定源码本机通过，集合指纹 `sha256:7e102c312fc8842c087a4bbc290bba5a087914c1a44d9b767b2e0830be86d233`。唯一正常 App `.106` 仍在运行；`.107` 未安装、未原生插队／真实扫码、未公开或切正式 feed，Windows/Linux 不构建。[逐项证据](../acceptance/2026-11-04-login-computer-use.md#2026-11-04-107-mac-签名-draft-待安装)。本段取代下方 `.107` 源码候选阶段状态。

2026-11-04 R18／R20 `.107` 聊天扫码与插队**源码已实现待验收**：真实 `.106` 对话中同一教师请求重复查智学网状态 34 次，未发起新扫码；本机自定义扩展旧登录成功回执与更新的 `needs_login` 矛盾，已私有备份后最小修复。Desktop 在合成开发页验证引用弹窗不再裁剪、右栏可展开与恢复；运行中直接显示排队／插队，Core 主动运行采用中断确认后原有持久捕获发送，避免直接绕过 Core。定向 8/8、完整 `npm test` 3569 通过／48 条件跳过、类型／lint／版本门通过；目前尚未源码 PR／CI、Mac 签名／安装、真实扫码与原生插队，唯一正常 App `.106` 在用。固定 Core `008d3e63`，Windows/Linux 暂不构建。[逐项证据](../acceptance/2026-11-04-login-computer-use.md#2026-11-04-107-聊天扫码与插队源码候选)。本段不取代下方 `.106` 已通过的安装证据。

2026-11-04 R18／R20 `.106` Mac 技术发布验收：Desktop PR469 合并后源码 CI 三项成功，Mac-only run41771302378 同轮签名／公证／资产验签通过；唯一安装版 `.106` 在隔离真实 App 中由老师亲自确认 `observe`，取得截图及新快照，并以无点击 `mouse_move` 验证输入，冷重启后会话和右侧图片仍可打开。真实资料／Pi 配置 346 项与 3 个 WebView 来源保持，旧生成副本已按精确清单清理。[v0.3.106](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.106) 公开为 Mac-only 预发布；正式 Latest/feed `.70` 不变，Windows/Linux 安装包未构建。智学网旧授权过期，本轮没有新扫码同步，本机自定义登录脚本也未进入签名包；该项不能按电脑操作的通过结果追认完成。[证据](../acceptance/2026-11-04-login-computer-use.md#2026-11-04-106-macos-安装与预发布)。本段取代下方 `.106` 源码待验的阶段状态。

2026-11-04 `.105` 安装版电脑观察实际失败：签名安装、隔离进程和 346 项真实资料保持通过，但两次原生 `observe` 分别超时与触发已授权状态下的 macOS `AXFocusedApplication` 无值；原生窗由老师亲自允许后仍无快照。唯一安装版已验签回退 `.104`，3 个 WebView 来源恢复，`.105` 保持 Draft。`.106` 源码以原生截图回退处理该精确 AX 缺口，本机 Rust／Pi 桥接／类型／目标 lint 通过；源码 CI、新签名 Mac 包和原生复验后才能发布。Windows/Linux 继续延后，正式 feed/Latest `.70` 不变。[逐项证据](../acceptance/2026-11-04-login-computer-use.md#2026-11-04-105-原生观察失败并回退106-修复候选)。本段取代下方 `.105` 待安装的阶段描述。

2026-11-04 R18／R20 `.105` 源码与 Mac 签名包已验：PR467/PR468 合并，唯一 Mac-only run41702073796 成功、三资产和公证本机复核通过；唯一 `.104` 正在运行，等待老师正常退出后再做真实资料备份、`.105` 原位安装与 native observe。旧智学网快照随后服务端判为过期，需要新的扫码；本机凭据文件仅收紧权限，内容未改，临时凭据副本已清除。`.105` Release 仍是 Draft，正式 feed/Latest `.70` 不变，Windows/Linux 未构建。[证据](../acceptance/2026-11-04-login-computer-use.md#2026-11-04-105-已签名待原位安装)。

2026-11-04 R18／R20 登录与电脑操作：真实 `.104` 会话中多次电脑工具调用均停在 `status`，并未观察屏幕；智学网登录快照在隔离 profile 连续两次服务端验证有效，后续同步却被 Chrome profile 竞争及“error 被当运行中”卡住。Desktop [PR467](https://github.com/PIGU-PPPgu/edupi-desktop/pull/467) 已合源码，明确 observe 与 status 的差别、同一教师请求的登录／同步限次；本机自定义智学网脚本以私有备份后修复浏览器关闭、互斥和状态回读。`.105` 版本与签名安装仍待；当前唯一 App `.104` 在用，真实账号文件未改，Windows/Linux 不构建。[诊断与测试](../acceptance/2026-11-04-login-computer-use.md)。

2026-11-04 `.104` 本机清理：唯一安装 App 运行中且身份未变；旧版二进制、下载分段与解压副本共 13 个精确目录已移除，本次窗口同卷可用增加 `10,260,120 KiB`。当前签名 DMG、真实资料备份、源码和证据保留；本地 `.99` 回退 App 已移除。[明细](../acceptance/2026-11-03-chat-visuals.md#2026-11-04-本机旧版安装物清理)。

2026-11-03 R04／R18／R20 `.104` Mac-only 技术交付：Desktop PR463/PR464 已合 main `ff814494` 且对应源码 CI 成功，固定 Core `008d3e63`。同轮 Mac 签名、公证和三资产本机验签成功；唯一 App 原位安装、隔离原生 HTML/SVG 与扫码／图片右栏、冷启 Core ready 和 349 项真实资料保持通过。`.104` 已公开为 Mac-only 预发布，匿名 DMG 范围下载前缀匹配；正式 feed/Latest `.70` 不变，Windows/Linux 未构建，完整匿名重新下载未做。本轮冗余下载和工作树生成缓存已按精确路径清理，签名 DMG、回退与证据保留。[验收与边界](../acceptance/2026-11-03-chat-visuals.md#2026-11-03-104-macos-安装与预发布)。本段取代下方 `.104` 待签名、`.103` 待补验的阶段状态。

2026-11-03 R04／R18／R20 `.104` 源码候选：聊天 SVG 修复 PR463 已合 main `0d02c4da` 且三项源码 CI 成功；随后固定最新 Core main `008d3e63` 的 Runtime schema／清单，Mac staged 冷启、Core 身份和 13,337 文件闭包、契约镜像与篡改拒绝通过。新 Core owner-only 自选来源查询不进入产品回答，复合回答仍 held。后续配对尚未合并、签名安装，唯一 App `.99` 已退出，正式 feed/Latest `.70`。[配对证据](../acceptance/2026-11-03-core436-desktop-pair.md)。

2026-11-03 R18／R20 解锁后补验：`.103` 原生 `about:srcdoc` 已显示文字、扫码与本机图片卡片，但 SVG 数值属性被 HTML 清洗误删，右栏图形失真，故安装版失败并保持 Draft。隔离 App 退出、3 个 WebView origin 偏好恢复、当前真实资料与配置 349 项逐字节一致；唯一 App 已验签回退 `.99`。`.104` 源码候选在 Safari 实际组件中修正 SVG、仍拦截脚本和外链，类型／目标 lint／版本／生产 Web 构建通过；尚未 PR/CI、签名安装或公开。此前“`.103` 锁屏待验”的记录由本段取代。[证据](../acceptance/2026-11-03-chat-visuals.md#2026-11-03-解锁后补验与-104-候选)。

2026-11-03 R18／R20 AI 对话视觉输出：Desktop [PR459](https://github.com/PIGU-PPPgu/edupi-desktop/pull/459) 已普通合入 main `162da2bb`，与受测 head `d80d8a42` 同 tree，[源码 CI 41566334619](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41566334619) 三项成功。本机真实会话的一条扫码请求曾触发 13 次 `zhixue_login`、0 图片块；源码现包含一次启动围栏、可重开的工具图片卡片与二维码弹窗、Mermaid／隔离 HTML 预览及现有右栏入口。自写 Canvas 示意图工具已撤回，复用 Mermaid／HTML/SVG；审查追加的图片文件名 `#`／`%23` 路径问题也有定向回归。隔离空 Chrome profile 验到真实登录页二维码、复用同一进程与图片、退出自动移除，真实账号扫码未验。路径修复前本机完整测试 3560 通过／48 条件跳过／0 失败，后续路径补丁定向15项与类型／目标 lint 通过；最终 head 源码 CI 三项成功，生产 Web 构建通过；浏览器隔离页打开右栏可见导图和 HTML，但完整 AppShell 合成根的 Core 工作区返回 503，不能追认安装版。唯一 [Mac-only Draft run 41567212906](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41567212906) 签名、公证、资产及本机验签通过，但 `.102` 安装版 HTML/SVG 空白，已回退唯一 App 至 `.99` 且保持 Draft；严格资料全文件门因一次 CUA 意外正常根启动新增 3 个运行文件而失败，原有 346 项未改、备份与新增文件保留。独立 `.103` 源码 [PR460](https://github.com/PIGU-PPPgu/edupi-desktop/pull/460) 已普通合入 main `d700a128`，与受测 head 同 tree，[CI41579743413](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41579743413) 三项成功；本机完整资源 staging 和 Mac Rust 定向测试通过，唯一 [Mac-only Draft run41580432507](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41580432507) 成功并完成三资产本机验签；曾原位安装 `.103`，当前 349 项资料在文件安装、隔离运行及回退后保持；锁屏阻止原生 HTML/扫码/冷启实看，现已停止测试进程、恢复 WebView 偏好和唯一 `.99` App，`.103` 签名候选保留 Draft；正式 feed `.70`，Windows/Linux 不构建。[证据与界限](../acceptance/2026-11-03-chat-visuals.md)。

2026-11-02 R04／R19／R21 macOS `.99` 技术交付：Desktop [PR455](https://github.com/PIGU-PPPgu/edupi-desktop/pull/455) 合并 main `bf207ee5`，固定 Core `dfcdfaef`；源码 CI 与唯一 [Mac 签名 run41377353258](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41377353258) 成功，App/DMG 公证、Minisign/Gatekeeper、本机同轮资产和包内源码通过。唯一 `/Applications/EduPi.app` 已由 `.97` 更新 `.99`；隔离原生取消不再误报完成，双阶段 3/3、Core-first 捕获→持久 outbox→Pi 接受、冷启不重跑、TCC 重测和 WebView 恢复通过。安装和隔离后 347 项真实资料字节不变；另一次**正常资料根启动**写入提醒运行态、3 个 SQLite 文件和两条会话自定义记录，严格全程字节门失败，前后字节均封存且未覆盖当前变化。`.99` 已公开为 Mac-only 预发布，正式 feed/Latest 仍 `.70`；Windows/Linux、旧客户端原位升级及真实跨到期睡眠保留原范围。十个精确生成目录已清理，同卷可用增加 `6,897,954,816` 字节；`.97` 回退、真实资料备份和原始证据保留。[完整验收](../acceptance/2026-11-02-macos099-release-status.md)取代下方 `.98`失败与`.99`候选的当前状态。

## 历史阶段记录

2026-11-02 R19／R21 `.99` 源码修复候选：已将 `.98` 安装版取消后误报完成的根因定位为通用 Pi 工具图仅看 `isError=false`，忽略 `edupi_workflow` 的结构化 `details.status=declined`。最小修复使未启动／受阻工作流不画完成图，其他工具仍显示；20 项定向、真实合成 JSONL 投影、类型、目标 lint、版本核对和 Mac Rust 源码编译通过。`.99` 尚未 PR/CI、签名或安装，`.98` Draft保持不公开，唯一正常 App已回退 `.97`；[验收记录](../acceptance/2026-11-02-core429-desktop-source.md)保留真实资料变化和开发预览超时，不能以源码结果替代新包原生复验。

2026-11-02 R19／R21 `.98` 原生验收失败并回退：Core #432 固定身份、签名公证和只读子会话确认执行通过，但取消确认后工具回执“工作流未启动”而顶部图误报“已完成 1/1 项”。唯一 `/Applications/EduPi.app` 已从测试 `.98` 回退原 `.97`，WebView 偏好恢复，`.98` Draft 未公开、feed仍`.70`；测试退出期间出现正常模式进程并产生 14 条通知活动／7 项重试时间变化及3个SQLite运行文件，均保留并封存，343项其他基线文件未变，真实资料全文件保护门仍按失败记录。源码最小修复已有20项定向通过，待独立新版本源码 CI、唯一 Mac 签名和原生取消／确认／冷启复验；Windows/Linux 仍后置。精确证据和边界见[配对验收](../acceptance/2026-11-02-core429-desktop-source.md)。本段取代下文 `.98`“待安装／可公开”的中间状态。

2026-11-02 R04／R19／R21 最新状态：Desktop [PR454](https://github.com/PIGU-PPPgu/edupi-desktop/pull/454) 已合 main `88dc3089` 并固定 Core #432 main `dfcdfaef`；双方最终源码 CI 成功，Core 来源歧义 P2 的拒绝回归及审查线程已关闭。唯一 Mac-only [签名 Draft run41366765178](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41366765178) attempt1 成功，三资产同轮摘要、Apple 公证装订、Minisign/Gatekeeper、包内固定源码均经本机核验。状态为**签名包已验、唯一安装与隔离原生流程待验**：正常 App 仍 `.97` 且运行，真实资料未动，`.98` 未公开且 feed 仍 `.70`。Windows/Linux 未构建；owner-only 来源证明仍只读，复合回答继续 held。精确资产和未完成项见[验收记录](../acceptance/2026-11-02-core429-desktop-source.md)。本段取代下面所有 #429/#430 与 `.98`“尚未构建”的中间状态。

2026-11-02 R04／R19／R21 最新源码配对：Desktop `codex/core429-macos-workflow-20261102` 本地候选已改固定 Core #432 合并提交 `dfcdfaef` 与精确 Runtime schema／双组件清单；Core #432 受测同 tree 的 PR CI 成功，合并后 Main CI 仍在运行。Core 同 Goal 多当前 guard 的合成拒绝与 20 来源冷进程并发本机通过，#430 原 P2 线程已解决；owner-only 证明仍不授权复合回答。Desktop Draft PR454 远端仍停在旧 #429 身份，待最终本地配对通过后一次推送；`.98` 尚未签名、安装或发布，唯一正常 App 仍 `.97`。本段取代下方 #429/#430 中间身份的当前状态；证据见[配对记录](../acceptance/2026-11-02-core429-desktop-source.md)。

2026-11-02 R04／R19／R21 最新本地配对中间身份：Desktop `8a371f9` 已读 Core #430 合并提交 `37121971` 的精确 tree、schema 与双清单，并在隔离 Mac 根复核 Bridge／宿主、C1 E2 和 Core-first 工作流子会话。Core PR CI 成功，但合并后仍有同一 Goal 多 guard 的未解决 P2 审查线程，Main push CI 未终结；原 Draft PR454 远端仍固定 #429，当前本地 #430 pin 未推送以避免重复审计和签名构建。正常 `.97` App、公开 Release/feed及教师资料未改，不把 owner-only 联合证明放行成产品复合回答。历史 #429 成功证据与本轮界限见[配对记录](../acceptance/2026-11-02-core429-desktop-source.md)。

2026-11-02 R04／R19／R21 配对中间状态：Desktop `a096aff`／Draft PR454 临时固定已合 Core #429 main `7ddb5735` 与精确 Runtime schema／双组件清单；`f5fe7bb` 仅预备 `.98` Mac 候选版本元数据，未构建。C1/C2/C3、私有模型宿主、三域合成 canary 与 Core-first 工作流子会话授权均在隔离 Mac 根通过。带该 Core 根的完整本地测试降并发后3571通过／16条件跳过／0失败，Rust 1.90 的 Mac 原生 `cargo check` 与 `.98` 锁定版本检查也通过；默认高并发另有同一测试的 25 秒硬超时，单文件复跑通过，失败不改写为绿。Core #430 精确 CI 已成功，但仍有同 Goal 多 guard 的未解决 P2 审查意见，尚未合并；Draft PR454 三项依赖／源码审计已通过，仍不冻结签名候选或更新正常 `.97` App。联合来源证明不授权复合回答。精确版本、操作、临时缓存及缺证见[配对记录](../acceptance/2026-11-02-core429-desktop-source.md)。

2026-11-02 R19／R21 动态工作流风险修补候选 `57c2185`／[PR #453](https://github.com/PIGU-PPPgu/edupi-desktop/pull/453)：v2 私有状态在不向浏览器返回任务／结果的前提下支持显式确认续跑；成功／失败分支、有界重试与调用总上限已实现，宿主围栏限制子会话只能读取当前工作区。拟稿只产出待审文本，教师资料写入仍走主会话门禁；审查指出的日志容量、旧草稿和失败回执续跑问题已定向修复。完整本地测试3539通过／48条件跳过／0失败，合成跨进程和实际浏览器证据见[原验收记录](../acceptance/2026-11-01-dynamic-workflow.md)。当前只完成源码候选，PR/合并、Core 新主线配对与签名安装技术验收未追认，公开客户端不变。

2026-11-02 AI 协作动态工作流源码交付：Desktop [PR #450](https://github.com/PIGU-PPPgu/edupi-desktop/pull/450) 已普通合 main `b2eea255e1b800f56773f7633725e1d04a428371`，tree `ef51c8ee7f72124d7551632cf9f71a20fd835ce8` 与受测 head `6f1ed346` 相同。五条审查线程经修复后解决；本轮未触发仓库路径过滤之外的付费 Actions，完整本地测试见下段。源码合并不等于签名安装、Core-first 实机捕获或公开发布，原验收边界保留。

2026-11-02 R19／R21 AI 协作工作流增量：Desktop `7d961c7`（阶段图起于 `12fa399`）把聊天区顶部虚线状态换为可收起的实际执行阶段图，并新增经可见确认的动态阶段／只读子任务运行与私有状态日志。同阶段并行、阶段间传结果，失败不伪造后续完成；Pi 当前配置的四项只读工具隔离、一次合成真实模型调用、开发页状态刷新／收起保留／窄窗与键盘均通过。PR450 五项审查风险已修，收窄会话不自动获得工作流工具，完整本地测试3528通过／48条件跳过／0失败。状态为**源码已实现待签名安装验收**，Core-first 已捕获父回合的子任务链仍缺安装版实测；本增量也不补足 Core 主动运行的阶段／父子 run 合同。条件分支、循环与跨进程续跑未实现。精确操作与边界见[动态工作流验收](../acceptance/2026-11-01-dynamic-workflow.md)。公开应用和更新源未变。

2026-11-02 R04／R12／R17 `.97` 本轮 macOS 交付完成：PR449 已合并，签名 run `41309796894` attempt 2 成功，`v0.3.97` 已公开为 macOS Apple Silicon 预发布；已从公开 DMG 安装，原生关于页实际显示当前 `.97`、最新正式版 `.70` 与“当前版本高于最新正式版。”。336 个受保护真实资料文件在安装与隔离验收前后字节一致，恢复原 WebView 偏好后已在正常资料根启动，留给用户查看。清理十个临时产物与旧 App 副本约4.56 GiB，仅保留 `.96` 回退与真实资料备份至用户验收。最新正式版 `.70` 和 `updater-feed` 未变，Windows/Linux 未构建；Core 仍固定 `56c7ed54`，既有 G1 超时与来源遗漏问题未修复。用户验收及完整跨平台升级仍待；[本轮证据](../acceptance/2026-11-01-macos097-release-status.md)取代此前 `.96` 及 `.97` 待安装、待公开和旧回退保留的阶段状态。

2026-11-01 `.96` 本轮交付状态：Mac-only 签名 run `41285449694` attempt 1 成功，源 head `acbd12b0`／Core `56c7ed54`，PR446 普通合 Main `ff97f054` 且同 tree。**0.3.96 已签名、公证、安装，并在正常资料根启动**；隔离原生档案保存／取消／重新进入／冷启与图表键盘操作通过。正常窗口的最后目视核对受 Mac 锁屏阻挡，用户验收仍待。真实教师／学生档案与146个会话未变；并发模型配置、同步时间和追加日志逐项审计，保留严格全文件检查失败，未覆盖当前配置。重复安装包／解包副本约1.80 GiB及合成夹具已清理；唯一 `.94` 回退与升级前资料备份保留到用户验收。`.96` 仍为 Draft `430428870`，公开 `.94` macOS预发布与 `.70` updater feed 均未改变。Core Main G1 CI 超时仍记录为失败，同源本机20.2s通过不替代CI。Core 独立线程新报告的 R04 来源核对风险尚未在此包修复，候选 `14b516b` 不追认进入 `.96`。状态与逐项证据见[本轮验收记录](../acceptance/2026-11-01-macos096-update.md)，本段取代下面同日各阶段快照。

2026-11-01 `.96` 生产源码由本构建线程接手，已配对 Core `56c7ed54`、schema `c0bc5246` 和双组件清单，补齐隔离宿主2项真实依赖并接通精确隔离行政授权下的G3 Durable。完整本机配对为3538通过／16条件跳过／0失败，三域真实宿主／私有SQLite／冷启去重E2通过；类型、lint及既有安全策略通过。Core同tree PR全CI通过，但精确Main复跑41282473308在G1 loopback等待后仍running而失败，原失败与独立复验继续保留，未写作Main CI通过。未合#422与过时heartbeat夹具不进入本轮最小生产PR；唯一签名构建、安装及原生验收仍待。[本轮范围与证据](../acceptance/2026-11-01-macos096-update.md)区分各项状态。

2026-11-01 `.96` 源码截止点更新，取代下段“等待 #422”的构建前置：Core #422 候选 `8914b6f2` 的完整 Test 失败且未合，不纳入新包。Core 最新合并 `56c7ed54` 与 PR427 受测 head `a414b8e5` 的 Git tree 同为 `3b71abb04d5933715104f2a95f7f0e3df2720bfe`，后者完整 Core Quality `41274979051` 成功；精确 Main 复跑 `41282473308` 仍运行。现有 Desktop 线程优先完成此已测主线的身份／宿主配对与隔离 E2，再由本线程构建唯一 `.96`；本机正常 App 仍 `.94`，未安装。旧六领域 PR 链已有后续注册式主线路径替代，不整体合入；G6为 hold/feedback，不等于独立自动执行域。

2026-11-01 R04／R12／R17 `.96` 安装更新已获用户授权：从 Desktop main `833ddb32` 准备新 Mac-only 候选，已包含 PR442 档案图表；本轮负责唯一签名构建与本机更新，现有桌面线程串行完成 Core #422 组合 CI／普通合并、六领域接线链核对和最终 Core 配对。当前只准备 `.96` 版本元数据，尚未派签名 run、安装或退出正常 `.94` App。旧 `.95` 固定旧 Core，不能作为本轮产物；公开 `.94` 和 updater feed 不变，Windows/Linux 延后。自有30146／30147预览已停，在无跟踪和无句柄核对后清理 `.next` 与本轮隔离临时根，原缓存分配401900KiB、同卷可用增411463680字节；截图、源码、教师数据与在用依赖保留。

2026-11-01 当前 Core→Desktop 交接，取代下文旧 pin：[R04 #426](https://github.com/PIGU-PPPgu/edupi/pull/426) 精确 [CI](https://github.com/PIGU-PPPgu/edupi/actions/runs/41236122240) 成功，合入 Core Main `5598ac4b03b8c230fd0b94bb20d3a57bee09c8a8`，合并树与受测 head 相同。Desktop 下一配对须固定该 SHA、更新 Runtime schema `sha256:c0bc52462cf2b42aa63cf8fec23f7fdb3199145ddd8d74e8133d6d58b7a2c5e2` 和双组件清单；Bridge schema 不变。Core Main 本次推送 [CI](https://github.com/PIGU-PPPgu/edupi/actions/runs/41261512198) 仍在运行。#426 只提供选定双来源同案只读证明，不授予查询同案或答案正确，复合回答仍拦截；单来源逐属性误判、新未见语义门、同包安装和教师价值仍未通过。精确清单与未验条件见[验收记录](../acceptance/2026-11-01-l4-browser-rehearsal.md#core-g1-合并与-desktop-交接)。

2026-11-01 G1 Core 历史里程碑：[Core #424](https://github.com/PIGU-PPPgu/edupi/pull/424) 和 [#425](https://github.com/PIGU-PPPgu/edupi/pull/425) 的精确 CI 均成功，先后合入 `2b3e5596`、`e07885b1`；后者的 Main 推送 [CI](https://github.com/PIGU-PPPgu/edupi/actions/runs/41240090581) 也成功。正确最终解的错误步骤由有界有理数算法纠正，新 Durable 草稿按默认单节 45 分钟收束；旧版 55 分钟草稿经新 Core 重启回读，四份产物与状态哈希不变，追加模型调用 0。旧 Desktop pin 和签名包不含这些修复。

2026-11-01 R12／R17 档案参考图增量：用户要求更忠实复刻，本轮 `1b95d923` 将概览换为双图表、紧凑记录表与独立人物／班级侧栏，原详情与历史入口保留。范围切换、路径绘入、悬停／键盘读点、减少动态效果、记录筛选／展开／CSV下载均在IAB合成预览实操；跨日刷新和班级已解决筛选缺口已修。88项定向、类型、目标lint、CSS解析通过；归一并排比较后[设计QA](../../design-qa.md)为passed。[开发与视觉验收记录](../acceptance/2026-11-01-reference-dossier.md)列出数据范围与缓存旁路；当前为**开发验收通过、待安装和用户核验**。未打包、未改公开资产或正常App，活预览与在用缓存有明确保留／清理条件，不将前轮或`.95`包追认为包含本轮UI。

2026-11-01 macOS L4 本轮执行顺序：沿用下方 R03／R04／G1–G6 编号和[现有 R04 接续计划](../acceptance/2026-10-31-r04-bridge-production-gap.md#r04-接续计划)，不另建权威账本。先在最新 Core／Desktop 主线、隔离合成根和 Codex 内置浏览器中核对六领域自然触发、草稿审核、反馈与来源修订；发现失败先修并复验。随后完成 R04 单来源部分支持禁例的新未见语义测试、教学答案与来源核对，以及不含真实睡眠的 Core 重启／重放／旧版拒写／回滚。每项记录精确版本、环境、操作、预期、实际、证据和未验条件；浏览器结果不冒充签名安装版。0.3.95 安装、原生通知、升级与真实资料保持须待正常 App 由用户自行退出后执行；本轮不触发系统睡眠，不操作正在使用的电脑窗口或真实教师数据。正式盲测与真人价值独立记账。

本轮首批实际结果：0.3.95 签名包内 Web UI 在隐藏内置浏览器完成合成 G4 调整审核、版本 1→2、旧产物 `stale` 和 Core host 强制重启后回读；G1／G2 Core E2、G3–G5 Desktop／Core E2、G1 教学规则 124 项和离线盲测合同通过，均不是同一安装版六领域验收。R04 单份半题来源在错误合成模型回执下仍可返回，保持**风险未关闭**；R03 旧版直读新版认证 gate 的旧预期已被拒写与备份恢复验收取代，Core [PR423](https://github.com/PIGU-PPPgu/edupi/pull/423) 的定向复验通过、精确 CI／合并待回读。完整版本、命令、失败和边界见[本轮验收记录](../acceptance/2026-11-01-l4-browser-rehearsal.md)。

11 月 1 日续验取代上段“PR423 CI／合并待回读”的状态：该 PR 的精确 CI 成功并合 Main `62600c32`；R03 当前旧版拒写及备份恢复的 Core 工程门通过，签名 App 回滚未验。校历/行程去重与 PDF/PNG/JPEG/DOCX 课次备课链、六领域反馈和脱敏用量账本的隔离回归退出 0。真实 GLM 7 次合成备课调用有 2/3 场景通过，正数题错误中间步骤被数学门拒绝；有界确定性修复 [Core PR424](https://github.com/PIGU-PPPgu/edupi/pull/424) 已完成本地精确旧输出重放与合成回归，CI／合并／新安装配对待验。R04 单份半题来源风险、正式语义盲测、广泛教学质量与真人价值仍未通过；各项操作和证据见[续验记录](../acceptance/2026-11-01-l4-browser-rehearsal.md#11-月-1-日续验)。

11 月 1 日 G1 第二次实测补记：修后正数题 2 次固定套餐 GLM 请求产生 `draft_ready` 和四份哈希匹配的候选材料，错误中间步骤被 Core 确定性纠正；旧验收脚本把新增修复计数字段判错，保留原始失败记录并补只读产物核验及离线脚本回归。此项仍待 PR424 当前 head 精确 CI、合并与 Desktop 新 pin；R04 逐属性支持风险不因 G1 结果改变。

2026-11-01 R12／R17 档案界面增量：按用户参考图重做班级入口，先呈现班级档案、成长时间线、学习关注和真实档案积累，名册独立切换；学生打开为完整主内容页，移除窄抽屉，保留编辑、家校、历史与网络图。代码 `609150cc` 已在隔离开发环境以合成数据实际验收，确认1160px主区、未分班返回、同名ID隔离、滚动477→0→477、取消／模拟保存重读、历史大字号、范围／图谱／重试及320–1440宽度。76项定向回归、类型、目标lint、样式解析通过；审查提出的三项导航／过滤问题已修。状态为**开发界面验收通过、待安装及用户核验**，未改已发布`.94`资产与更新源、不触发打包或正常App测试；临时浏览器／服务已停，`.next`和隔离根已清。具体预览、命令和未验证边界见[档案验收记录](../acceptance/2026-11-01-class-dossier.md)，不追认本路线其他流程验收完成。

2026-11-01 R04 `cb28c87f` 源码配对收口：Desktop [PR437](https://github.com/PIGU-PPPgu/edupi-desktop/pull/437) 已普通合入精确 Main `8d8e6720d810db700b659c93b677e6e6b2850c4e`，固定 Core 的主线CI成功；Desktop 合并树在本机真实 Core host／Pi SDK／打包闭包定向检查及完整 `npm test` 3518通过／15条件跳过／0失败。该 PR/commit 没有触发远端 Desktop check，不能借旧 `.95` CI 冒称新提交通过。`.95` 已签名包仍固定旧 Core `2a0016a4` 并待唯一 Mac 安装验收；本次新身份仅为源码，未来签名安装须另记。8条旧命令、2类投影和可信双来源正向证明仍受 Core 生产合同限制。[分步计划与完整证据](../acceptance/2026-10-31-r04-bridge-production-gap.md#r04-接续计划)。

2026-10-31 R04 下一 Core 配对：Desktop 原分支已快进到 `.95` 已合源码 `78a08128`，精确 Core main `cb28c87f` 的 CI `41204099294` 成功。相对 `.95` 固定 Core `2a0016a4`，Bridge／Runtime schema 和 12 条命令／1 类投影未变，Core 内部梦境和钉钉限时修补令双组件身份更新。Desktop 下一源码配对的真实 Core host、C1 审核／冷读、Pi SDK 召回、包闭包、类型及发布元数据本机定向验收已过；源 PR／CI／新签名安装另记，不能改写已签名 `.95` 包内身份。8 条旧命令和 2 类投影仍由 Core 生产合同标为 unsupported，可信同案两来源与逐属性证明尚未实现。[分步验收计划与证据](../acceptance/2026-10-31-r04-bridge-production-gap.md#r04-接续计划)沿用 R04，不另建状态账本。正常 `.94` App 在用，未安装 `.95` 或测试新配对，也未派 Windows。

2026-10-31 R04 `.95` 最新配对状态：Core [PR416](https://github.com/PIGU-PPPgu/edupi/pull/416)／[PR417](https://github.com/PIGU-PPPgu/edupi/pull/417) 已合 Main `2a0016a4f9499c97e705fd8d4b28acdbc49d2d91`，[精确 Main CI](https://github.com/PIGU-PPPgu/edupi/actions/runs/41173532043) 成功；Desktop [PR433](https://github.com/PIGU-PPPgu/edupi-desktop/pull/433) 已合 Main `3edfff1d3706213b36638594e504aea5d9ce4e3f`，[精确 Main CI](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41174302513) 成功。唯一 [Mac-only 签名 Draft run41174329943](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41174329943) 完整成功；同轮三资产 GitHub 摘要、Minisign 与篡改拒绝、本机 App／DMG 严格签名、Apple 装订、Gatekeeper、App／更新包身份和 11 个来源文件均核对通过。状态为**源码与签名候选已实现待安装验收**：正常 `.94` App 仍在运行，按 [AGENTS.md](../../AGENTS.md) 不启动第二实例、不替用户退出；`.95` 尚未安装或作原生 UI／冷启动验收。Bridge 当前仍只支持 12 条命令与 `education_workspace`，另 8 条旧命令及 2 类投影保留 unsupported，详见[生产合同缺口](../acceptance/2026-10-31-r04-bridge-production-gap.md)。Release 保持 Draft，公开 `.94` 预发布与自动更新源未切换，Windows/Linux 暂缓；签名与待验条件见[唯一发布账本](2026-09-07-signed-updates.md)。本段取代下方 `.94` 作为最新候选的旧状态，不改写 `.94` 的历史验收记录。

2026-10-31 R04 本地旧构建清理：按用户要求删除 11 份旧 App 整包、5 处打包目录、2 处临时 Cargo 缓存及4个空目录，精确目标均无占用，工作树产物无 Git 跟踪。原分配 `14170748 KiB`，同卷可用空间实测增 `13142964 KiB`，约 `12.534 GiB`。EduPi 的 Spotlight 索引仅保留 `/Applications/EduPi.app`，该 `.94` 安装版二进制摘要未变；资料、配置、证据、源码与在用依赖保留，只留一份未登记的 `.93` 回退包，清理条件为用户完成 `.94` 自行更新核验。此次未执行安装或 GUI 核验，公开预发布及自动更新源不变；本段取代下方多份旧 App 暂留的历史状态。[完整清单和保留范围](2026-09-07-signed-updates.md)见原账本顶部。

2026-10-31 R04 `.94` macOS 预发布已公开：按用户要求，[v0.3.94](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.94) 从 Draft 改为公开 `prerelease:true`，保持非 Latest。固定签名源码 `daf00916`／Core `d87b44d6` 和原验收三项 Apple Silicon 资产身份均不变；匿名 API／页面可达，公开 DMG 完整下载摘要与已安装验收包相同。公开 Latest 与自动更新源继续 `.70`、7 平台清单和 feed commit/blob/SHA 均未动；Windows/Linux 未构建，自动升级未验收。此前数据保持门的历史失败和风险复核继续保留。三份已完成用途的本地下载副本按精确路径清理，原分配 `461344 KiB`，可用空间实测增 `461324 KiB`；正常 App、回退与证据保留。本段取代下方 `.94`“仍 Draft”和下载副本暂留的历史状态，完整记录见[唯一发布账本](2026-09-07-signed-updates.md)。

2026-10-31 R04 `.94` 真实根风险复核：初次安装验收多出的到期提醒精确指向安装前就存在、10月31日到期的真实计划任务，计划文件字节不变；原101提醒在事故时未改，Core事件与业务表未改，两个SQLite可读，authority只推进writer代次/生命周期。当前文件和原备份均保留，没有为追求字节一致而删除有效提醒或重置Core。首次非隔离启动的精确UI发起者仍为推断，故保留原325项门当时失败的历史；后续隔离流程由已合[PR431](https://github.com/PIGU-PPPgu/edupi-desktop/pull/431)／Main `2932034f` 加入只读进程环境护栏，脚本在真实App运行时拒绝通过，阻止按流程绑定CUA；纯测试2/2和两次受控隔离325/325均有证据。状态为**生成状态差异已解释、后续误入真实根风险有失败关闭门**；不宣称首次从未变化，不自动公开`.94`。[完整归因和命令](2026-09-07-signed-updates.md)在原发布账本顶部。

2026-10-31 R18 `.94` 当前补验：PR420 的逐字UI源码与已验`.93`版本相同，并在唯一`.94`原生App的受控合成根中实际观察手写、三句逐字、最终无光标及第三句截图/点击/跳转在同一次CUA调用中进入`02 / 08`；后续模型页截图不当作点击时刻。隔离测试退出后真实325/325项相对本轮独立基线逐字节相同，WebView三来源恢复；前述`.94`初次安装异常的3项运行态差异保留，不由此追认。签名tar与回退留存，精确清理可重建的更新包解压副本和Core依赖克隆，逻辑分配 `1336804 KiB`，同卷空闲实测增 `977012 KiB`；正常唯一`.94` App随后由主任务启动供用户使用，未在本轮再触摸其GUI。R18证据见[原生逐字记录](../acceptance/2026-10-29-r18-onboarding.md#当前状态)，发布／数据风险见[唯一验收账本](2026-09-07-signed-updates.md)。公开Release/feed和Windows/Linux范围不变。

2026-10-31 R04 `.94` 最新 Mac 状态：固定 Desktop Main `daf0091685252e564c593774d40fe05ba9564c55`／Core `d87b44d628cdd3ded19a0bf82ec9cf82abd433f4` 的唯一[签名 Draft run41120530586](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41120530586)成功，同轮三资产摘要、Apple App/DMG Accepted、装订、严格签名、Gatekeeper和Minisign本机核对；唯一App已安装`.94`，隔离PDF的owner门、取消零写、确认单条采用、月历及冷启动状态保持和TCC两项授权均实际通过。**安装数据保持验收仍部分完成：**首次原生退出序列后真实325项中有3个生成运行态文件变化，新增1条到期提醒，旧101条未改；已保留安装前备份和当前文件，不擅自覆盖。独立受控隔离启动先核对进程环境再绑定CUA，正常退出后相对于异常后基线325/325相同，原3个WebView来源恢复；这不追认首次异常。当前App已退出，`.94` Release仍Draft，公开预发布`.89`／feed`.70`，Windows/Linux延期；下载、解压和回退副本因异常复核保留，无物理空间清理结论。[资产、行为与差异证据](2026-09-07-signed-updates.md)在原发布账本顶部。Core Bridge v1.1当前12/12可交互能力均配对，另8条命令和2类投影由Core固定合同声明不支持，不能算Desktop漏接；Core新增来源／Goal只读证明仍未进入产品召回路径，后续正向放行须Core先给出完整生产合同和验收。

2026-10-31 R04 `.94` Mac 候选准备：Desktop Main `9061be99` 已合 Core `d87b44d6` 的源码配对；当前工作分支把应用／Cargo／组件版本和发布说明同步为 `.94`。本机版本验证、发布工作流52项测试及Cargo元数据通过。签名 Draft、唯一安装版及公开feed仍以[发布账本](2026-09-07-signed-updates.md)为准，当前未触发新构建；`.93` 安装版仍固定旧 Core `028450cd`，不冒充 `.94` 验收。新Core校验用依赖副本已移入精确废纸篓项，未永久删除，也不计为释放空间。

2026-10-31 R04 后续 Core 配对当前状态：已在原 Desktop 分支固定 Core Main `d87b44d6` 和新的双组件清单；Mac 本机的 Core 来源／Goal 只读证明、真实 broker→Pi SDK、Bridge、完整打包闭包和3514项配对测试均通过，内部候选来源字段不能从 Owner 回执进入 Desktop。精确 [Core Quality run41111244444](https://github.com/PIGU-PPPgu/edupi/actions/runs/41111244444)/attempt1 已完整成功；Desktop [PR426](https://github.com/PIGU-PPPgu/edupi-desktop/pull/426) 已普通合入精确 Main `c386edf7ad0f507ffe9a5e6105d72fd7c1f89163`，仓库未报告独立PR检查；新配对的签名安装未执行，不能追认 `.93` 包内 Core `028450cd`。本项为源码配对及本机/远端Core验证通过、待下一Mac候选安装；[操作、身份与未验门](2026-09-07-signed-updates.md)在原发布账本顶部。

2026-10-31 R04 下一输入（历史只读评估，源码配对状态见上段）：Core [PR415](https://github.com/PIGU-PPPgu/edupi/pull/415) 在 `.93` 固定候选完成后合入 Main `d87b44d628cdd3ded19a0bf82ec9cf82abd433f4`，新增记忆来源与当前 Goal 的只读证明、更新双组件清单；Bridge／Runtime schema与命令未变。精确 Core Quality run41111244444 当时尚在运行；这批未被包内固定 Core `028450cd` 消费，不改写下面已验 `.93` 安装身份。

2026-10-31 `.93` TCC 当前结论：正常经 LaunchServices 启动唯一已签名 `/Applications/EduPi.app`、同时明确使用隔离根时，应用内辅助功能与屏幕录制均显示已授权，重新检测仍保持。终端直接执行同包二进制曾把录屏显示为未授权，尽管系统设置的 EduPi 开关开启；两种路径分开记录，未改TCC或系统设置。App退出后原WebView来源与真实325项资料再次核对一致；精确回执见[发布验收账本](2026-09-07-signed-updates.md)。屏幕观察工具本身未在本轮重新触发。

2026-10-31 R04／R18 `.93` Mac 安装版当前状态：Desktop Main `ceb576b406479270327fb707dd0755c8f6e8fc0a` 精确固定 Core Main `028450cdef5596538b436b1f69051d2964f792f2`；Core PR与Main完整CI、唯一Mac-only签名 [run41092582414](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41092582414) 均成功。三项同轮资产ID/大小/SHA、Apple App/DMG Accepted、装订、严格签名、Gatekeeper、Minisign及篡改拒绝在CI和本机核对；Release `.93` 仍Draft。唯一 `/Applications/EduPi.app` 已安装 `.93`，隔离原生逐帧证实“手写→介绍零字／部分／全文”、光标结束消失和打字中进入模型步骤；固定Core的合成PDF原文、owner围栏、取消零写、确认单条采用、跨日程及冷启动保持实际通过。真实资料与配置325项字节不变，原3个WebView来源恢复，App已退出；本轮两个下载／解压目录按白名单精确清理，旧`.92`和资料备份保留。公开Mac预发布仍`.89`、feed`.70`，Windows/Linux延期；原生减少动态效果未改系统偏好，只沿用隔离浏览器证据。精确资产和可复核记录见[发布验收账本](2026-09-07-signed-updates.md)，本段取代下方`.93`“正在构建”状态。

2026-10-31 R04／R18 `.93` 历史构建状态（已由上段取代）：Core PR413 的精确[完整CI](https://github.com/PIGU-PPPgu/edupi/actions/runs/41084223087) 与本机完整 Core 测试通过，Main固定 `028450cdef5596538b436b1f69051d2964f792f2`；Main的精确Core Quality run41091654483亦完整成功。Desktop PR422已合 Main `ceb576b406479270327fb707dd0755c8f6e8fc0a`，最终固定Core进程、Bridge、打包闭包、隔离SDK记忆回执及type/lint均过；欢迎逐字效果与Hono修补在同源。唯一 [Mac-only签名Draft run41092582414](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41092582414) 已从精确Main源码启动，待资产/签名/公证完成后才做原生逐字、Core身份、隔离持久化和真实资料保持验收。当前安装`.92`、公开`.89`、feed`.70`不变，Windows/Linux延期。[逐项账本](2026-09-07-signed-updates.md)记录证据与未完成门。

2026-10-30 R04／R18 `.93` 历史准备门槛（已由上段取代）：Core Main `87c06e64f8e321b4e6bd76018697fb6c67ee7cfc` 补多来源复合召回最终 held，Core Quality run41064510840 在 G1 恢复测试的1秒租期上失败，测试夹具 [PR413](https://github.com/PIGU-PPPgu/edupi/pull/413) 已提交，其新CI attempt1 又受独立 Durable live 子进程20秒硬截止阻断，attempt2 已越过两处原失败但在完整测试未结束前达到45分钟 job 上限被取消；本机精确源码完整 `CI=true npm test` 约31分钟退出0；自托管 job 限时与原临时保活同步延至60分钟，新 head `1f823073` 的 run41084223087 运行中；Desktop [PR422](https://github.com/PIGU-PPPgu/edupi-desktop/pull/422) 已提交新 pin／双清单与 SDK 回执回归，未合并。包含欢迎逐字介绍的 PR420 与 `@hono/node-server` 2.1.5 修补的 PR421 均已合 Main；本机新Core配对、完整3513通过／16条件跳过、type/lint、定向24项安全测试及 `npm audit` 0 项已通过。签名包尚未构建，`.92` 安装结果与本候选分开；公开 `.89` 和 feed `.70` 不动。当前状态以[发布验收账本](2026-09-07-signed-updates.md)为准。

2026-10-30 R18 自我介绍动效增量：三句个人口吻介绍在手写欢迎完成后逐字打出，带标点停顿及临时光标；全文预占位、无障碍直接提供全文，减少动态效果时立即可见。开发与生产浏览器实际验证 0→12→69 字、打字前后零位移、输入中直接进入 02/08、320px 短窗及减少动态效果；修复初轮单步动画末帧只显 17/69 字后完整复验。定向 6 项、类型、目标 lint 和生产构建通过，**已实现待安装验收**。[录屏与证据](../acceptance/2026-10-29-r18-onboarding.md#当前状态)。

2026-10-30 R04 最新 Core 召回围栏配对：Core Main `42d464edcb0950ffca99549bae52821a5b7dea01` 的 [CI](https://github.com/PIGU-PPPgu/edupi/actions/runs/41052122748) 成功。Desktop [PR418](https://github.com/PIGU-PPPgu/edupi-desktop/pull/418) 已合 Main `6832956df3b10beaf048d71755c3a73098e214bc`，更新固定 pin／双组件清单，并对新 `compound_unverified` held 回执补独立 SDK 接线回归；真实 Core 进程、Bridge 合同、打包闭包、隔离 SDK 召回均通过，完整 Desktop 测试 3512通过／16条件跳过／0失败，type/lint 通过。PR418 路径过滤未触发远端检查；新 Mac 安装候选仍待。下方 `.92` 的原生安装结果只覆盖其固定 Core `86ef6c9`，两份候选身份不混用。私有测试日志见 `~/edupi-install-checkpoints/core-pair-42d-20261030/evidence/`。

2026-10-30 R04／R18 Mac `.92` 当前安装状态：Desktop Main `938e8c76f59a5ea1c755f20d4587b84c65f90480` 固定 Core `86ef6c98676789e61dec81594c75968922a964e3`，同轮 Mac 签名 [run41046509399](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41046509399) 成功，Release `v0.3.92` 仍为 Draft。唯一 `/Applications/EduPi.app` 已安装 `.92`，签名、公证、装订、Gatekeeper、更新包验签和篡改拒绝实际通过；隔离原生 PDF 接入、身份门、取消与确认采用、跨日程及冷启动保持通过，真实资料和配置 325 项字节不变，原 WebView 来源已恢复，App 已退出。本轮四个确认可重建的缓存/下载目录已精确清理，回退与证据保留。[资产和操作证据](2026-09-07-signed-updates.md)列出精确身份。R18 首屏文字和主按钮在原生 AX 可见，尚不含本轮新增的逐字打字效果，手写持续时长未在本轮计时；下方“待安装验收”只代表旧阶段。公开 Mac 预发布仍为 `.89`、自动更新源 `.70`，Windows/Linux 继续延期。Core Main 后续 `42d464ed` 的召回证据围栏将单独配对，`.92` 安装结果不代表它已被消费。

2026-10-30 R18 首屏口吻新状态：按用户继续修正，将能力说明改为 EduPi 第一人称打招呼，说明想成为老师身边的教师助理、记住班级变化并提前准备工作，希望老师少赶工、多留时间给学生和自己。保留手写动画，配套增加段落空间；隔离开发页 1440/768/320×568/480、减少动态效果与进入模型步骤实测通过，定向 6 项、类型、目标 lint 和 diff 检查通过。此轮未重跑生产构建，状态**已实现待安装验收**。[证据](../acceptance/2026-10-29-r18-onboarding.md#当前状态)取代下方能力陈述为当前口吻。

2026-10-30 R18 首屏自我介绍新状态：保留已验的全屏手写 `Welcome To Edupi`，按用户反馈把两张能力分类卡替换为一段具体自我介绍：截止前备好交付内容、自动记住学生与班级情况，减少重复整理，让老师保留判断与沟通时间。基线 Desktop `8d2ec910`、分支 `codex/onboarding-intro-positioning-20261030`；隔离开发/生产浏览器实看桌面及 320×568/480，定向 6 项、类型、目标 lint、生产构建和差异检查通过。状态**已实现待安装验收**，本机现有安装包尚未包含本次文案与布局。[证据](../acceptance/2026-10-29-r18-onboarding.md#当前状态)取代下方“两张卡片”为当前首屏状态。

2026-10-30 R18 首次欢迎视觉增量：按用户新反馈，全屏持续手写 `Welcome To Edupi`，预览卡改为“提前交付”和“班级情况自动记忆”两项；本地 Caveat 字体附 OFL 许可证。隔离浏览器在 1440/1024/768/320px 实际检查描写中、完成后、延迟字体、减少动态效果、进入模型表单和 320×480 短窗，6 项定向测试、类型、目标 lint 与 diff 检查通过。状态**已实现待安装验收**；`.89` 安装版和已固定源码的 `.90` Mac Draft 都不含此视觉更正，下一签名候选仍需原生复验。[逐项证据](../acceptance/2026-10-29-r18-onboarding.md#当前状态)。

2026-10-30 R18 发布状态：按用户选择，[v0.3.89](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.89) 已从 Draft 公开为 **macOS Apple Silicon 预发布**。受测源码、唯一成功 Mac run、三项签名资产 ID/大小/SHA、本机安装签名与 325 项真实资料保持在发布前后核对一致；匿名 GitHub API 可见。公开 Latest Release 和七平台自动更新源仍是 `.70`，`.89` 没有 Windows/Linux 资产，也未作为三平台正式版发布；`.90` 新 Core 候选继续单独验收。[发布回执](2026-09-07-signed-updates.md)取代下方 `.89`“仍为 Draft”的历史发布状态。

2026-10-30 R04 新Core来源配对：Core Main `86ef6c98676789e61dec81594c75968922a964e3`（PR408）的 Main CI `41020434456` 已成功；其树 `296ace449592430b6df679bc29ca4d362cde7f13` 与已合并源头5e92fa18同树。新提交为PDF可见来源在原14秒围栏内的一次限时重试与只在诊断开关下输出的阶段计时；Bridge v1.1、occurrence v1.2、Runtime schema及命令集合不变，双组件清单变更。Desktop消费者源码已更新精确commit及双manifest身份，固定Core的身份/进程测试43通过／1环境跳过；真实Desktop隔离路由对新Core的PDF/PNG/JPEG来源读取与明确采用均通过，PDF及JPEG两条完整备课链用本机合成模型各2次调用，产物/反馈/预留在宿主冷启后回读保持，无外发。Core本机`test:material-visual-source`、`material_schedule_read --documents`通过，源工作树无改动。以上是**源码/隔离根配对证据**；唯一已安装`.89`仍固定旧Core `f599fc38`，新Core未打包安装，不能提前记安装版通过。私有证据 `~/edupi-install-checkpoints/v0.3.90/evidence/`，待源码PR/CI及后续Mac签名候选。本文不改写`.89`已验身份或公开feed状态。

2026-10-30 R18／Core 配对安装版 `.89`：Desktop [PR406](https://github.com/PIGU-PPPgu/edupi-desktop/pull/406) 接线及[PR407](https://github.com/PIGU-PPPgu/edupi-desktop/pull/407) 版本/高危锁文件修补已合 Main `02ee02ffe99d25397124850d1df663268687fa71`，固定 Core `f599fc389eecde7de4718a731e8304524c11dc72`；来源CI41011700612三项成功，[唯一Mac Draft run41012563998](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/41012563998) 同轮签名公证及三资产验签成功。唯一 `/Applications/EduPi.app` 已安装 `.89`，原生新隔离根“身份缺失→明确建立→提案ready→取消零写→确认单条采用→日程跨模块可见→正常退出冷启回读”通过；日程仍保留教师“推断／待确认”状态，不称内容质量已由教师核验。原真实325文件字节全同，3个WebView origin恢复，生成缓存/下载副本精确清理约1.72GiB可用增量，旧App及资料备份保留。`.89`仍是Draft，公开feed`.70`，Windows/Linux延期。Core随后新合Main `86ef6c98676789e61dec81594c75968922a964e3` 改PDF可见来源重试及双组件清单，CI41020434456进行中，**未消费、未宣称`.89`已配对它**；下一轮须独立评估/验收。详情见[签名账本](2026-09-07-signed-updates.md)与[引导验收](../acceptance/2026-10-29-r18-onboarding.md)。本段取代下方`.89`仅源码待安装快照。

2026-10-30 R18 首次行事历 Core 接线：源码 [PR406](https://github.com/PIGU-PPPgu/edupi-desktop/pull/406) 已合 Main `468ce72e964327d066af44cd88cbceade03db9ac`，固定最新 Core `f599fc389eecde7de4718a731e8304524c11dc72`。只有教师在提案中明确点击“建立本机身份”，Desktop 才对当前根已接入材料调用 Core owner bootstrap；普通读取不引导授权，也不自动启用主动运行或采用日程。28项定向、完整3479通过／48条件跳过／0失败、typegen/类型/目标lint、`.89` 本机生产构建通过；安装版所带同版 Core 在隔离根从 `owner_uninitialized` 经显式初始化到提案ready、合成日程accepted，另一进程回读同一匹配回执，未外发。`.89` 签名Mac包与原生按钮/冷启仍待验；当前唯一App仍`.88`，公开feed`.70`，Windows延期。原私有证据 `~/edupi-install-checkpoints/v0.3.88/evidence/owner-bootstrap-source-e2.json` 与 `owner-bootstrap-cold-reread-e2.json`，源码PR未触发路径过滤的自动CI；版本PR的CI另验。本段取代下方“首次行事历仍无接线”的当前状态，不改写`.88`安装版当时的未通过事实。

2026-10-30 R18／Core 配对安装版：`.88` 源码 [PR404](https://github.com/PIGU-PPPgu/edupi-desktop/pull/404) 已合 Main `133c657be73a897c77539302ac8dcd34e0c8ba21`，固定当前 Core Main `f599fc389eecde7de4718a731e8304524c11dc72`；[唯一 Mac-only run40911065931](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/40911065931) 成功，三资产摘要/Minisign、Apple Accepted、装订、strict codesign、Gatekeeper 和同轮 App／DMG／tar 三份身份核对均过。唯一 `/Applications/EduPi.app` 已从 `.83` 替换为 `.88`，旧包保留回退；原生隔离根中欢迎、教师资料保存、名单两人导入、跨模块回读与冷启动保持通过。ICS 暂存材料冷启动保持，但安排提案在全新隔离根提示“教师身份暂不可用”，未采用，R18 的首次行事历完整流程仍部分实现待验收。原真实325保护文件逐字节相同，三个 WebView origin 已恢复，App 正常退出。公开 Release/feed 仍为 `.70`，`.88` 保持 Draft；未构建 Windows/Linux，未调用真实模型。[签名与资料证据](2026-09-07-signed-updates.md)和[引导证据](../acceptance/2026-10-29-r18-onboarding.md)记录本轮边界。本段取代下方“.88待源码PR/签名/安装”的阶段状态。

2026-10-29 R18 `.88` 当前源码候选：此前直接设置与 affectUI 经 PR401、路由预检经 PR402、公证传输重试经 PR403 合并；`.87` 唯一 [run40880339423](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/40880339423) 的 App 与 DMG 均获 Apple Accepted，DMG已装订/Gatekeeper通过，但 App 原件最终缺票，整轮失败、Draft三资产不计可安装。已核实 Tauri CLI 2.11.4 会吞掉 `stapler` 的非零状态。当前修补同轮 App/DMG/更新tar的票据、签名和身份验证后再批量替换Draft三资产；未降低失败门。UI 交接最新五文件摘要 `cf6f07ca…d4575edc` 已核对并合入，生产模式实际复验全屏欢迎和四个直接表单、320px滚动可达，修复外层聚焦滚动。Core Main `f599fc389eecde7de4718a731e8304524c11dc72` 现行教学题召回已成组更新pin和双manifest；带真实Core的Desktop身份/召回检查45pass/1条件skip、Core定向与打包闭包3/3通过。`.88` 源码PR/CI、Mac签名Draft、唯一App安装/资料保护待完成；Windows延期、公开feed未改。[引导证据](../acceptance/2026-10-29-r18-onboarding.md)继续沿用。

2026-10-29 R03/R04/R18 Mac `.83` 安装版验收**通过**，取代下方“GUI/恢复/清理待完成”阶段快照。固定 Desktop PR398/Main `f164abb76c7d4392817e14581edaa978cae71678` 与 Core PR402/固定 pin `810455114565bab788cf89eb2524a995713ad3f3`（Core Main `4fad3d7cd774569af958a55476d7b962ed9fb615` 同tree）；[Mac-only签名Draft run40740037970](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/40740037970)/attempt1、同轮3资产摘要/Minisign、公证Accepted/装订、strict codesign/Gatekeeper均通过。唯一`/Applications/EduPi.app`为0.3.83；原生导航展开/收起/恢复边界415/115/413物理像素，冷启收起115，主内容与二级栏联动正常，关闭`.82`主导航P2。3条活跃记忆（其中`.82`新增幂等单条）、旧4产物历史只读、日程A/B合并状态冷启保持；原真实教师325保护文件安装及清理后字节一致，原ui-prefs/3 WebView origin恢复，App已退出。原生与数据证据`~/edupi-install-checkpoints/v0.3.83/evidence/gui-completion-083.json`、`gui-083-navigation-geometry.json`、`protected-data-after.json`。

按精确白名单卸载4个只读映像、删除38条生成路径，allocated合计20,603,296KiB；逐步`df`可用量增量合计19,941,660KiB（可能含其他文件系统活动），未动源码/正式App/回退/备份/教师资料/模型认证/废纸篓。Core398三份普通文件的单文件`lsof +D`结果无效，不据此声称通过；删除前所属根目录`lsof +D`无句柄及runner/进程检查有效，已在`cleanup-core398-file-lsof-correction.json`纠正。`cleanup-total-final.json`与`cleanup-final-verification.json`记录路径、保留项和末次签名/资料复验。`.83`仍为Draft，feed未更新；Mac-only流程的全平台draft-proof/manifest/notify被条件跳过。Windows按用户要求未构建，真实教师根未启动、跨到期睡眠未执行；这些不改写本轮Mac合成根技术验收结果。

2026-10-29 `.83` Mac签名包与唯一应用文件安装已完成，原生主导航几何复验及最终资料/界面状态恢复正在串行执行，取代下方“尚未构建/安装”的阶段快照。源码PR398已普通合为Desktop Main `f164abb76c7d4392817e14581edaa978cae71678`/tree `a04fbe28a4336fa07936b3543e6567e2da0e8f48`，与受测head336129c1同tree；audit、rust-audit、linux-source三项源CI成功。仅删主导航根grid列宽过渡、补结构回归及版本0.3.83，Core仍固定受测 `810455114565bab788cf89eb2524a995713ad3f3`/Main4fad同tree。纯源码/受限无窗WK证据不视为原生宽度验收。

唯一[Mac-only signed Draft run40740037970](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/40740037970)/attempt1/headf164整轮success，notary-preflight/release/Mac build全success；Mac-only的manifest/draft-proof/notify条件skipped，不计七平台publish proof。Draft Release427004734/tag v0.3.83/targetf164未公开、feed未改。最终三资产同轮官方ID/bytes/SHA及本机回读一致：DMG `686020813`/`235169768`/`8e5398f0b55b4f98af705bc1f45fa8a793f10dc1dacbee32cb1cecacc572061a`，app.tar.gz `685998981`/`236481260`/`e6ed236f4c11cf351321946bed22d4a8379ed1a123c2bcd3233cddc1d9f0ee6a`，sig `685999539`/`404`/`0f39be68530a2934c9cdc26d4a2d0068900de4f30922a763bd0dd142eea0ace7`；Mac-only集合指纹 `sha256:27d94602f8918bea3898984aa10fc4f14300bc27d3ee54bb0c0de8fb5aee9e7a`。永久updater公钥/真实Minisign及篡改拒、App与DMG各自strict codesign/Apple Accepted/装订/Gatekeeper、tar11逐文件、Core双完整闭包及资源820份package.json只有一份qs6.16.1（Core qs/Lark 0）均独立通过。App Apple公证ID `77bbc56e-8482-4cef-9d95-8898e21864f1`、DMG `dbdf4980-45ef-4f7b-a07b-728bf5250be5`，原Job全文SHA `d5f51f5f3a10f34fffaa60387b1e669438219bd7a37c5767f77f4a1008bbfefd`，未借旧attempt。

`/Applications/EduPi.app`已在App/helpers停止态唯一安装0.3.83，binary SHA `592789f36f0c22bbe674f5f7506aea9e1f45bd78104e7cfd33bc1013996efdd9`、CDHash `c59312b73060d0342de2b37634a514bf646110ba`，安装后strict codesign/Gatekeeper再次通过，原.82整包在`.83/rollback`可回退。安装前原教师.edupi175文件、Pi全会话146文件和四配置共325个对象已在私有700目录按基线逐字节备份，文件替换后325全部字节一致；合成UI根247文件也单独备份，原3WebView origin已备份并只暂隔离workspace/draft/unread。当前唯一原生CUA操作权已交“重做设置与管理中心”任务，只核导航收起至少1秒后轨道应由约208CSS缩到58CSS、主内容同步移动及展开/冷启恢复，顺带被动确认既有4产物/日程/记忆未失；没有结果前不能勾选主导航P2关闭。结束须正常退出App、原ui-prefs/WebView归位、真实资料最终分类并按精确白名单清理。Windows没有构建，Release仍Draft。证据 `~/edupi-install-checkpoints/v0.3.83/evidence/` 中signed83-package-handoff、signed83-notary-accepted-proof、preinstall-real-profile-backup、protected-data-after-file-installation、mac-installation。

2026-10-29 `.83` 来源准备中，取代下方`.82`尚待导航P2修补的当前状态。`.82` 真实安装版已通过旧备课4产物当前/历史只读、旧A/B日程合并与同消息两次同参记忆写入单行/冷启保持；主导航收起后约55秒仍占约208CSS像素，二级栏折叠正常，真实对照图与mtime已存 `~/edupi-install-checkpoints/v0.3.82/evidence/gui-082-navigation-width-persistent.json`。私有无窗口WebKit夹具遇框架自行创建窗口后按守卫exit2，只是受限诊断，未做ablation或代替安装版。源码原分支仅取消根`grid-template-columns`几何过渡，保留已存在的高优先级collapsed 58px规则；PostCSS结构回归先RED后定向21/21、0skip，独立审阅继续。Core受测pin仍 `810455114565bab788cf89eb2524a995713ad3f3`（Main4fad同tree），五处版本元数据与发行说明已改0.3.83；源码PR/CI、新Mac-only Draft/安装和真实CUA宽度复验尚未进行，不能把源码改动当修复完成，也不重复构建Windows或公开feed。`.82` Draft与签名证据保留，当前安装版已正常退出、原Root/ui-prefs及3WebView origin恢复；安装前324原受保护文件逐字节不变，严格after仅因一份本次授权合成Pi会话exit1，分类证据已封存。只有下一次候选技术门与原生宽度复验通过后才按精确清单清理。

2026-10-29 `.82` 原生验收阶段结论，取代下一段“GUI仍在执行”的当前状态。唯一已安装 `/Applications/EduPi.app` 在明确合成根里实际完成：原同一accepted任务4份备课产物当前及历史版本可读、只读无保存；原A/B计划合并且冷启后A时间地点与唯一备注保持、B软删、active日程18/raw20，无旧意图重现；一次Native Send使真实模型连续2次同参`memory_write`，回执同ID、第二次replayed=true、仅1新增活跃记忆，正常退出重启后两原工具结果及同ID/唯一条仍在。旧.81保留的记忆ID/rev2/history2和旧132 marker仍在；首页/设置管理与权限状态实际打开，辅助功能和录屏显示已授权。证据 `~/edupi-install-checkpoints/v0.3.82/evidence/gui-completion-082.json` 及相邻原生截图/AX记录；没有写入真实教师业务资料。

**未通过的单项P2**：主导航“收起”后标签隐藏/按钮可恢复，但在真实2880物理截图里左栏仍接近展开宽（源码应约58CSS）；二级对象栏的收起/恢复正常。截图 `gui-082-main-nav-collapsed.jpg` 与 restored 对照已保留，当前没有computedStyle证明，不能把源码CSS规则当作运行修复。源修复仅在原分支导航CSS与直接回归范围内调查，拟把其余Native结论作为固定已验事实，定位后只建下一次Mac签名候选，再以原生CUA复验本P2；`.82`不记UI全通过、不公开Release/feed，也不提前清理。

GUI操作者已正常Cmd+Q、App/helpers与bundle句柄0、原`ui-prefs.json`逐字节恢复且没有重开真实根。parent已恢复原3个WebView origin，全部与原备份相同；严格`protected-data-after.json`按设计exit1且证据保留，独立分类确认差异只是一份本次授权的合成Pi会话：原324个真实业务/会话/四配置文件逐字节不变，来源、两同参工具调用与冷启会话已逐项核实（`protected-data-after-gui-classified.json`）。原正式82 App及.81回退、私有220MB原资料备份和所有签名包/缓存均保留；只有新候选本P2复验和最终资料/回退条件满足后才执行精确清理。Windows按要求延期。

2026-10-29 Mac .82 已完成源码合并、签名包和唯一应用文件安装；原生GUI串行验收、最终资料复核与清理仍在执行，取代下方“候选未构建/未安装”状态。Core PR402正常合 Main `4fad3d7cd774569af958a55476d7b962ed9fb615` 与固定受测 `810455114565bab788cf89eb2524a995713ad3f3` 同tree `229ff8931c47786f232a9b81a24c0225a321f6af`；受测CI `40707976667` 与Main push CI `40713863110` 均成功，research64/64、Windows job skipped。Desktop统一UI PR396/Main `4f824f1e` 的源码/主线各三CI成功；最终严格Core pin PR397/Main `f3c528b2e590cdd72693dd4b32b62cf181128bfb` 与本地受测head同tree `f7b1ebde`，31条Core定向真合同0skip、type与release:verify通过；最终源带原诊断两文件SHA不变。

唯一[Mac-only签名Draft run40714440977](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/40714440977)/attempt1/headf3c整轮成功，notary-preflight/release/Mac build全success；按平台条件draft-proof/manifest/notify均skipped，不能算七平台publish门。Draft Release426835465/tag v0.3.82/target f3c保持未公开、feed未改。该轮最终3资产ID/bytes/官方SHA逐项下载回读匹配：DMG `685607755`/`235176528`/`19c0b1d74fbd9610f20d32e18cabc6a1b5209b595ddda820b99ceda89adeb58c`，app.tar.gz `685581064`/`236481506`/`e05e4e0bba19057361734a347c0907d07e338862c377961cf50c8b3f5658c0ec`，sig `685581622`/`404`/`4a3bb83eb9f74e11b97af7e79e35cb8de0b8e538aa42cc1bec51d8f048feb167`。真实Minisign及篡改拒绝、永久updater公钥、App/DMG各自Apple Accepted/装订/strict codesign/Gatekeeper、tar11身份逐文件、双完整Core闭包、资源820份package.json内唯一named qs6.16.1且Core qs/Lark未进入Mac闭包均已验；App notary ID `4a8b1281-9ed7-4c91-a0bd-f2a4438a729b`、DMG `5183d480-58f7-417c-af57-0809b835f3c7`。同轮Mac-only资产指纹 `sha256:51d26965f8b3aafb4f9244da5ca528301a82cf8e9e3ca3841ddc08ac9bbe468c`。这些是Mac-only包技术证据，不代表Windows/Linux安装或已公开发布。

`/Applications/EduPi.app` 已在停止态安装0.3.82， binary SHA `5fef328558f1f5bc15e68e6de151d8b6677163693f97f36cd6dd3fdd2661f9e2`、CDHash `80b74350e9340c3fc8bcf7634f66c41aa927eff5`，安装后strict codesign/Gatekeeper再验通过，原0.3.81整包保留回退。安装前原教师`.edupi`175文件、Pi全会话145文件与四配置/凭据经私有备份按旧baseline逐字节核对；文件替换后324保护文件全部字节相同。原3 WebView origin已备份并仅暂隔离workspace/draft/unread，当前由“重做设置与管理中心”独占.82原生CUA启动、同已存在备课产物/日程/记忆的版本读回与新双调用幂等/冷启核对。未完成该GUI报告前不写“安装版全通过”，不提前恢复原UI状态或清理本轮包/缓存；真实教师资料根、模型认证、系统TCC/launchd/时钟能源未改。Windows按要求不构建，Release保持Draft。证据 `~/edupi-install-checkpoints/v0.3.82/evidence/` 下的 signed82-package-handoff、mac-package-verification、preinstall-real-profile-backup、mac-installation 与 protected-data-after-file-installation。

2026-10-28 Mac .82 最新配对状态，取代下方 cc1d 临时候选。Desktop UI/设置统一源码 PR #396 已按原分支正常合并为 `4f824f1ea9bd78fb811562cd19c1ed529e04791a`，受测源head `cd13e525` 与merge tree同为 `a6190fc1`；其 audit、rust-audit、linux-source 三个源码CI均成功，原两诊断SHA未变。Core主线新 `ecf245c7` 的v16召回来源判定确会改变Mac双闭包，故Core原分支普通合并为 `810455114565bab788cf89eb2524a995713ad3f3` / tree `229ff8931c47786f232a9b81a24c0225a321f6af`，保留原备课历史只读与同消息记忆幂等修补。schema仍8701，Desktop component `5609d8bf`/raw `806e3ff4`，Runtime component `e804c300`/raw `a1d78292`。旧cc1d完整Core CI成功只证明旧头；新8104的10条合并定向命令通过，新头完整CI/PR402合并待完成。Desktop目前已把严格身份改为8104，type与release:verify通过，实际Core合同组合仍在执行；新的小范围pin PR尚未创建，Mac.82标签/签名构建/安装尚未执行。

本次私有Mac验包脚本的4项实证假通过缺口已保留RED反例，修补后13/13定向guard测试与独立只读复核无剩余确定P0–P2；涉及真实schema/raw清单实体比对、job attempt强制匹配、当前App原生签名/装订/Gatekeeper命令及tar11逐文件校验。当前没有用这份脚本验.82包，也没有下载新资产或写通过报告。原.81 App正常停止后，原3 WebView origin恢复且与备份一致，真实教师资料和四固定配置保持；.82已备份现存合成资料247文件逐字节相同，建干净私有source-only源副本但不替代原分支。后续按实际同一run资产、签名、公证及唯一App安装/冷启复核后才清理。

Core统一修补已固定为 `cc1d11940430792a7e30d2f552a964b980ee9794` / tree `d05107af699c36c73d24fb4a220d0db274b0cc9c`，schema仍8701，Desktop component d5070654、Runtime74640e84；原57b之后仅旧备课投影历史只读兼容、同消息记忆幂等及直接回归/生成清单，无新增数量推断实验。旧来源revision仅允许初始两个epoch、完整未截断Core回执，回溯日期的ABA和满100审计记录均拒；记忆同消息不同call精确参数复用回执，改参冲突/跨消息隔离/已删除事实不复活。memory最终13/13、实际冷进程与并行writer通过；artifact现场冻结4文件及r1/r2读回SHA正确、原记录无修改。统一官方生成/type/protocol/双closure/writerC3七命令均过，正常源PR/完整CI仍待；Desktop已消费三严格身份，Mac新包仍未构建。

原生GUI已正式归还。parent在App/helpers停止态恢复原3 WebView origin，全部matchesBackup且无新增origin；strict全字节保护检查如实exit1保留，补充分类证明323原文件321不变、2个后台日志原前缀SHA不变仅追加788/553B，另1份新会话严格是本次授权合成CWD/一个user/两次memory_write。原教师业务/会话0改、四固定配置字节同，不覆写并发日志去制造零差异。证据 `protected-data-after-gui-classified.json`、`webview-prefs-restore-before-install.json` 及 `gui-completion.json`；该次.81结论不替代.82安装复验，尚未清理。

2026-10-28 Mac .82 统一交付进行中，取代下方 .81“GUI继续”的当前状态。新首页、统一组件/动效及设置管理中心源码已普通合并到原分支，原 UI 工作树/index/mv 未动；3476 项本地测试为3428通过、48条件跳过、0失败，type与lint通过，不能替代新安装版视觉验收。版本准备0.3.82，尚未创建tag、构建、安装或公开feed。

.81 实机已完成原计划合并并实际CUA冷启动回读：A原时间/地点保持、备注只合并一次，B软删，日程19→18、原始20行未新增；同一accepted备课任务保留。实机又发现两项待修：原4份备课产物文件及SHA均完整，但新来源投影导致API409 stale_source；一次Send后模型两次相同memory_write落2个独立ID，冷启动后重复仍存在。两项已在Core原分支完成针对性源码修补与负例验证，最终清单、独立审阅及源CI继续；旧receipt不重种、不静默改写。Native随后已对重复合成记忆执行可见删除、编辑和历史恢复，保留原ID/原文/版本2及两条历史；二次正常退出后由CUA冷启回读、主动rescan均通过，日程仍18条、原意图不再出现。该记忆恢复证据不是旧备课产物写权限，后者只恢复历史只读。新.82仍须核对同对象跨版本保持、四份旧产物阅读及同消息两次写入只落一条，当前不得记新安装通过。证据为~/edupi-install-checkpoints/v0.3.81/evidence/gui-081-{artifact-upgrade-regression,memory-double-write-owner,plan-merge-owner,cold-retention-owner}.json。

当前Native GUI由“重做设置与管理中心”串行独占，Mac实际锁屏时等待用户自行解锁，parent不绕过或同时操作App。Core与Desktop源门通过后只构建Mac；Windows延期。未清理本轮下载/回退/编译目录；最终App停止、原Root/WebView恢复和真实资料/配置保持复核后，才按精确路径清理可重建生成物。

2026-10-28 Mac.81 已完成签名包与唯一应用文件安装，GUI串行验收继续。固定Desktop `a78303e53e9b986a9b942994b77f796081456b50`、Core `57b6c1fd754e69b3f04d50f39fa07fc1e9b3bad2`；Core398正常合main7d659且同tree d5f，官方完整CI40652352539/attempt1通过、research63/63。Desktop394/395已正常合并；395仅三身份+账本，按paths不触发额外CI，新增真实合同12/Corebroker1/type与独立清单核验通过。

唯一Mac签名Draft run40657262218/attempt1全success，Draft426417109保持。三资产最终ID/bytes/官方SHA、永久updater公钥锚/Minisign与篡改拒绝、App/DMG各自签名/装订/Gatekeeper、tar与DMG11身份文件、两Core完整闭包均实际通过。资源实扫820份package.json，仅OpenConnector一份named qs6.16.1；Core的qs/Lark中危不被组件闭包消费。Mac-only指纹 `sha256:673f489d18ab38eec956347499fcc747f4e3ee964ffe427646b2e84f56adb519`，不构成七平台publish证明。

/Applications/EduPi.app 已真实替换为0.3.81，binary SHA256 `a994020a9782b6912142d956b56b68b878fdd6a841eafbb275deef57767c0d07`，CDHash4d2f238833cab53c611a2ed412b6571b5225f843、TeamBY3XZG2839；安装后strict codesign/Gatekeeper再验通过。旧.77整体保留为配对回退，原Root/会话/模型与认证323保护文件在文件安装前后逐字节一致。原3个WebView origin已备份并仅暂隔离workspace/draft/unread，结束需恢复复核。10:34Z文件安装后App/helpers仍停止，installation-handoff已具体交给另一UI任务独占真实流程，parent不并发操作GUI。

历史显式恢复、原A/B计划合并、记忆新marker与冷重启去重仍在实际执行，文件安装不代替这些流程通过；完成后再保护复核和清理，当前未清理下载/回退/构建产物。原UI-Test-Data244文件快照已保护，旧已保存记忆不重试、原intent不重建。Windows延期；Release/feed未公开或改写。本节取代下方旧候选“未构建/未安装”状态，后续真实GUI结果另记。

2026-10-28 Core主线同步追补：此前固定ABA的完整CI40633463071/attempt2已通过，但正常合并398时主线新03ffd造成生成件冲突。现普通组合57b6c1fd保留两父，原样消费已合主线的召回时段/叙事数值边界、连续原文与多日持续事项；未追加数量算法或真实模型实验。新19条定向命令通过；Runtime schema仍8701，回复decoder/status/reason/shape不变，Desktop只更新三严格身份至57b6、component d09ae44a/6cd5b247和raw清单。完整新CI与Core合并仍待，不能沿用ABA通过替代新组合。全Core开发依赖2条qs/Lark中危在双manifest/严格复制闭包中均未消费，Desktop实际qs为6.16.1，待最终包遍历补证。Mac.81仍未创建tag或构建，Windows延期，原改动和资料保护保持。

2026-10-28 R04/R15/R18 统一源码检查：原适配分支已普通合入 UI `132a806e` 和最后 `1409dd6e`，保留双方历史。固定 Core `aba5ffa7019c24a917726ffa4baef37242bc704d` 包含本次主线6225与UI两项日程修补，schema8701c073、Desktop component441ac188、Runtime02fefc91；独立审阅、Main1/Main3备注/身份/鉴权与Desktop实际合同/API通过。本地完整Core首轮在旧手写能力清单漏列新命令处保留失败，修正后daemon与原链余下16项、research62/62全过，不改写首轮exit1；远端完整质量门继续。Desktop完整3417通过/48条件skip/0失败，type/lint通过、npm审计各级0。合并时保留最新安全依赖并补当前SDK记忆写入/遗忘回执；原历史/重播/编辑/压缩隔离不放宽。原教师目录、会话、配置已恢复且App正常退出，旧合成资料244文件已保护。版本.81只准备源码，当前CI与合并未完成，尚未打包、安装、清理或公开feed；窗口验收仍需实际执行。此记录取代下方“正在合并”与旧交接待授权状态。

2026-10-28 当前合并状态：人类已授权直接交接，统一 UI 与 Core 后串行完成 Mac 安装、冷启动、数据保持及精确清理，Windows 延期。正在将原适配分支与设置重设计分支合并；Core 以本次读到的 main 6225be76 加上 UI 所需的两项既有日程修补为固定范围。下方各候选与 UI 快照保留历史证据，不能视为统一源码或新安装已通过。冻结 .80 包不改写，新的组合源码尚未打包或安装。

2026-10-28 R04/R15最新交付状态：Core适配与Mac .80签名包技术验收通过，安装等待唯一App交接，覆盖下方候选准备状态。Desktop PR392已普通合9039d7e4、Core9a26、qs6.16.1；同tree源码CI40557788634全过。唯一Mac run40559942024/attempt1整轮success，Draft425835563保持；三资产大小/SHA256、永久updater公钥/Minisign与篡改拒绝、App strict签名、App/DMG各自装订与Gatekeeper、updater与DMG的11身份文件及双Core完整闭包均实际通过。完整SDK暂存组3pass0skip，原条件健康/快照/审核接口也以新合成根独立补验1pass0skip。资产指纹7a7f815d405f75c0e92278c54634abfda9406b5eff3381b67c820b331e970d5b。实际App仍被另一UI任务准备重装，已向用户询问跨聊天交接授权，未获答复前不抢占或发消息；未安装、未启动测试App/模型、未写原资料/模型配置，下载包与只读mount保留待验收。另自有CI的11个明确缓存目录已清理2.086GiB，源码、依赖、已装App与Trash保留，安装产物清理仍待。Windows延期、公开Release/feed未改写。[实际证据与保留路径](2026-09-07-signed-updates.md#2026-10-27-十一条召回空返与mac交付)。

2026-10-28 R04/R15最新状态为.80候选准备，覆盖下方.79待构建记录。Core9a26保持，qs补丁已由Desktop PR391正常合56de9112，源CI40552172778三job全过，应用2589pass48skip0fail，告警35已实读fixed。.79 Mac run40553664101在Verify macOS Core host wiring失败：提醒夹具遗漏旧候选9a574的硬编码期望，实际运行时身份为正确9a26；Draft425795064/原target56de/零资产保留。现保留严格compat比较，再独立比较真实Core checkout HEAD；15秒期限、取消、业务字节和零Runtime/model断言未改。本机按release.yml同三命令及五个Core环境执行，首组3pass、中组26pass1条件skip、三领域capability链通过，type/lint/版本清单检查通过，独立复核无新增确定P0–P2。未重跑或改写.79；准备.80源码CI后再签名、隔离安装与精确清理，真实模型0、Windows延期，App/真实资料/feed未动。[原账本证据](2026-09-07-signed-updates.md#2026-10-27-十一条召回空返与mac交付)。

2026-10-28 R04十一空返的源码修补与Core集成通过，Mac交付继续：Core [PR391](https://github.com/PIGU-PPPgu/edupi/pull/391)已普通合为9a26adb825b4f6803d0e79a36576e074d431f59a，与最终CI40530149184/attempt3的源码9a574c9f同tree32aa2a78；完整test、research58、type、protocol、双closure、audit0及tracked clean均通过，Windows明确skip。已包含最新main的PR390/50a9联系证据修补，数量仅作当前正文单位组合判别并保留裸g代数；HTTP取消传到后端并等待实际回收。十一条逐项诊断及原失败保留，真实模型0。Desktop [PR390](https://github.com/PIGU-PPPgu/edupi-desktop/pull/390)已正常合为80f424169a1b4d640c7b539fe960817e2084dfa5，与最终源CI40546928341的head c702d0fb/实际Checkout a893b34a同treea8f5fa6e；应用2586pass48条件skip0fail/type/lint、完整Rust audit零告警、Linux源码和实际GLib/D-Bus检查均通过。Mac新pin实际17pass/1暂存SDK条件skip。推送时新披露qs中危告警35，已最小修补6.16.1、23项安全检查与audit各级0通过；保持未构建.78标签，改以.79继续源码CI、Mac签名Draft、隔离安装与精确生成产物清理。[逐项证据](2026-09-07-signed-updates.md#2026-10-27-十一条召回空返与mac交付)。

2026-10-27 R03/R04源码与Mac本机追补通过，覆盖下方“513/JPEG未补验”和旧召回状态。[Core PR389](https://github.com/PIGU-PPPgu/edupi/pull/389)正常合为固定155275d1155d0cb5003574c2ee8fa35f0f353add，与受测组合9b760fa4整树相同；[Desktop PR388](https://github.com/PIGU-PPPgu/edupi-desktop/pull/388)已正常合为e623f4a4，交付严格来源判别/实际模型标记、隔离worker温度0、懒调用、跨host预算及取消drain。Core完整本机test、58条research、type/环境/contract/closure及全依赖审计0通过；GitHub自托管CI40479526735已success，实际checkout46680e4与最终Core155同tree396e8eca，Windows检查skip不计pass。Desktop实际513新增登记捕获、515正文17页完整认证、冷重启/重放/旧binding拒绝通过，完整261.546秒；同根大历史组合p50约1470→741ms而保留prewrite fsync和全认证。JPEG第6图片自然捕获到默认Durable2调用/4稿、审核/合成反馈/冷重启保持在组合源码复验通过。Core独立v11固定GLM套餐首测60查询：queryhit37/45、source41/50、precision100%、禁例/跨班/跨期0；13冻结源码hash与组合全同，原11held/旧失败不改，本任务新增真实模型调用0。应用2588pass45skip0fail/type/lint、组合配对105pass1条件skip通过。原7文件SHA保持，不打包、不安装、不清理、不做Windows。[逐项证据及边界](2026-09-07-signed-updates.md#2026-10-27-召回与大历史认证追补)。

2026-10-27 R03/R04/P1-N02/P1-N03的Desktop消费者源码已配对当前Core `849e4a08`，覆盖下方仍固定9f、v3/可见材料仅诊断的旧状态。[PR387](https://github.com/PIGU-PPPgu/edupi-desktop/pull/387)交付源码`5a9c8d31`、`fa90ab28`、`c323dfc3`和测试`b30b1fc8`：同一Core的四项身份、双组件逐文件闭包、PDF/PNG/JPEG read/apply及G1来源确认、图片独立正文核对、已激活Main3常驻兼容和取消后退出收尾。Main1保持原路径，不自动迁移真实数据，不新增Desktop调度或外发。

本机Mac26.6/arm64、Node22.23.1：三格式真实Core/API与超限held通过；PDF/PNG各经5干扰后第6份真实来源→自然登记/捕获→自动Goal/队列→默认Durable两调用/四产物→审核/合成反馈→冷重启不重复。Main3同owner/root冷恢复459条来源及15页认证正文读回通过。应用2587pass/44条件skip/0fail、type/lint、材料51项、Core配对55pass/2缺种子数据根skip及单独原生提醒只读证明1项通过；退出围栏四项旧红后绿，最终含负例7项通过。原457次压力总时限失败、后续停止态reader误断言及字体/合成provider失败保留，不能改记第513次通过；Core R04 v9原工程失败与父项L4状态不被覆盖。[精确证据、边界及集成记录](2026-09-07-signed-updates.md#2026-10-27-当前core消费者源码配对)。签名包、安装、Windows、真实资料迁移本轮均未执行，清理保持禁止；GitHub集成由PR387记录，不把源码通过记为安装通过。

2026-10-26 R15/R22/R23完整Rust告警源码修复通过，覆盖下方3ZIP/7warning延期状态：[PR385](https://github.com/PIGU-PPPgu/edupi-desktop/pull/385)正常合入77b8b081，head96d71daa/实际CI checkout058ed4c6/合并同树7e56d279。ZIP9.0.5、两yank兼容补丁、GTK0.19/GLib0.22与zbus6.1真实迁移；22个父源码按官方归档保持来源与许可，功能不裁剪，测试开发依赖也迁维护实现。新CI40223742082三job全绿：完整720包`cargo audit --deny warnings`零告警，App2573pass42skip0fail/type/lint，Linuxall-targets/10项实际GLib与私有D-Bus测试/xcap全格式源检查通过，Mac1.90生产check与签名拒写6项通过；不称零rustc警告或Windows/安装通过。原各轮编译、测试配置、开发依赖审计及链接失败保留并逐项修复，不以skip计pass。原修改/Core9f/Pi保持，未Windows构建、打包、安装或清理。[完整证据与边界](2026-09-07-signed-updates.md#2026-10-26-完整rust依赖告警源码修复)。

2026-10-25 R15/R22的Mac更新路径源码修补通过，安装继续暂停：[PR383](https://github.com/PIGU-PPPgu/edupi-desktop/pull/383)正常合入2d4fdce6，head e9de2b27/实际CI checkout fdc60d1e/合并同树5a6e6ef5。正式updater2.14补安装入口复验和上游Mac旧App恢复保护，必要同步Tauri2.12/API及原生链，Core9f/Pi不改；本机Rust1.90的locked/offline生产check、6项纯mock签名拒绝、JS10项/依赖4项/type/lint通过。新CI应用npm0/安全20pass/全套2567pass42skip0fail，Rust仍3旧zip/7非Macwarning，未豁免或称整轮绿；新Mac348节点不含这些包。requireSignedVersion仍false兼容旧签名，新版新增可信version匹配与默认system-proxy，准确边界已记录；旧minisign已有的S拒绝不冒充新修复。GitHub旧Zod34已自动fixed、open alerts0，覆盖下方同步滞后状态。原修改保留，不打包/安装/清理或做Windows，实际App替换/失败恢复与原生WebView仍未验。[本轮技术证据](2026-09-07-signed-updates.md#2026-10-25-mac更新路径源码风险)。

2026-10-24 HTTP/邮件依赖修补通过，取代下方npm非Zod待处理状态：PR381正常合入3c57391a，head2ca7f526/实际CI checkouta84dacc0/合并同树5c76d303。Undici8.12.2、scoped Nodemailer10.1.4之外锁元数据保持，Pi1.0.2/Core9f与catalog外发deny-all不改；依赖来源是现有网络层及完整连接器目录，未换架构或开邮件功能。旧8项红、最终本机12项定向通过；MIME既有归一化经旧/新版实际基线澄清，未伪造修复。新CI应用成功：npm各级0、安全20/20、全套2563pass/42skip/0fail/type/lint；Rust仍旧3zip/7warning而不记整轮绿，其包名不在保持不变的Mac图。独立审阅通过，原7dirty/真实数据/凭据保持，不打包安装清理或做Windows，已装App未更新。[本轮证据](2026-09-07-signed-updates.md#2026-10-24-http与邮件依赖安全修补)。

2026-10-24 Zod源码修补通过，取代下方待处理状态：PR377最终head a57513f1正常合入b260e919，与新CI实际checkout26bebb53同树d2b1b780。锁仅Zod4.6.5→4.6.7三字段变化，原OTEL optional peer保留；新增回归旧三项红/新定向四项绿、六类有界集合提前拒绝、真实MCP内存调用、完整lint/branding/type通过，独立审阅无新增P0–P2。新CI仍因既有Undici与Rust报告失败、后续应用步骤skipped，不称全绿；同公告原锁2high7mod→新锁1high7mod，除Zod外结果逐字段相同。GitHub告警34首读仍open待后台同步，未伪记关闭；不扩大其他包升级、不打包安装清理、Windows不动。[本轮证据](2026-09-07-signed-updates.md#2026-10-24-zod高危修补)。

2026-10-24 Mac原生编译门通过，取代下方同日的1.88/未编译状态：按新授权将本机默认Rust升级至精确1.90.0并保留旧1.88；原树`5deaabf5`及原`.78`准备差异保持，Rust源码/依赖锁未改。arm64调试与现有release优化配置的locked/offline编译、链接均通过，无编译警告或错误；全部test targets编译成功，安全白名单原生单测37pass/0fail，21项仅编译。为遵守不打包，进程级配置只禁用bundle及包资源暂存，默认功能与权限配置不降级；不启动或安装客户端，未做真实TCC或公证，不称完整生产包验证。target约5.8GiB及新工具链按要求保留，未清理、未派Windows或安装包CI。[本轮证据](2026-09-07-signed-updates.md#2026-10-24-rust190与mac原生编译)。

2026-10-24 新增Node风险待处理：推送提示并只读核实Zod4.6.5高危告警34，锁/安装版本一致，已有Dependabot PR377更新4.6.7；本轮Rust编译任务未消费该更新，不以原生编译成功或旧npm报告0覆盖新告警。[准确边界](2026-09-07-signed-updates.md#2026-10-24-rust190与mac原生编译)。

2026-10-24 Mac依赖风险收口：原缺缓存已按固定锁补齐，arm64的`cargo tree --locked --offline --edges normal,build`和完整target metadata实际通过，不是原生编译证明。官方tauri-utils2.10.2/urlpattern0.6移除5个停止维护的UNIC包，最终Mac树346包/metadata359节点；原报告及最终Rust报告涉及的包名均不在该Mac图，原Windows依赖选择保持。KaTeX精确0.18.2统一全部消费者，隔离污染反例先红后绿、npm审计各级0；真实CUA公式/矩阵/Mermaid内嵌MathML及两管线安全负例通过。最低Rust与指南对齐1.90/Node22.19；本机仅1.88，未安装工具链或编译App。[PR375](https://github.com/PIGU-PPPgu/edupi-desktop/pull/375)已正常合入`a6abeba9`，与源码CI40004124906实际checkout5a43b64/headed57同树2f8da7fc；应用2556pass/42条件skip/0fail/0cancel/type/lint，完整Rust仍仅3旧zip错误/7条非Mac警告，未豁免或称全仓全绿。独立复核通过，原.78准备/诊断保留，不构建、安装或清理，Core pin仍9f。[当前证据](2026-09-07-signed-updates.md#2026-10-24-mac依赖树与共享渲染风险)。

2026-10-24 当前源码收口：R06/R14/R15的宿主版本/权限进度由 `e95400b4` 实现，`0930349d`仅修既有测试夹具；远端三项P2再由 `13a377dd` 补齐失败申请撤销、原页面只读重试，以及不受刷新吞掉的控制确认回执。真实组件组合76/76、独立新增25/25及6个并发探针、最新CUA隔离源码预览通过，原18项测试体和连接测试不改断言。另以 `e98c7303` 精确锁定Tokio1.53.3，官方crate摘要/安全10项/root metadata通过；CI确认0386消除，仍3个旧zip错误/12条警告，未豁免。新Mac离线依赖树缺旧归档未完成；Core pin9f、Windows依赖边不变。[PR373](https://github.com/PIGU-PPPgu/edupi-desktop/pull/373)已正常合入 `dd4ea313`，与最终CI39996430535受测checkoutc8d24f3/head13a同树c433182a；应用2547pass/42条件skip/0fail/0cancel/type/lint通过，三条意见在修复实测后正常关闭，无admin/auto或规则变更。前两次CI和失败保留，不称全仓Rust或整轮全绿。不构建、不安装、不清理，原.78准备和诊断改动保留未提交。[当前证据](2026-09-07-signed-updates.md#2026-10-24-原生身份与权限进度)。

2026-10-23 最新：Core351已正常合入9f1292b4，最终整树Mac CI39971800148成功；双清单重算/严格SDK/schema与42项本机主机/召回/用量检查、DOCX确认采用/取消/篡改/冷读、文件课表拒写均通过。获当次明确允许后，仅追加一次的保留旧根升级也通过：同owner/root/原grant、旧source/4产物/反馈拒写、旧反馈历史幂等、自动plan/draft生成4新产物/当前反馈、manual tasks0、Runtime关闭，授权已用尽，不再启动该根；原失败保留。Desktop源码由PR371正常合入a6993d08，与应用CI实际checkout fa32fcb及head96a同树f0ff6d8e；2504pass/42条件skip/0fail/type/lint通过。全仓Rust仍有既有3项zip错误及13warnings，未豁免或改称全绿；Mac同锁的已有闭包不含zip，新的offline重算因本机索引缺项不可用，Tokio unsound警告仍待原生阶段处理。当前是源码/配对验证完成，签名构建与新安装按用户要求暂停，Windows仍延期、未清理已有产物或真实数据。独立本机CLI排查只留私有checkpoint。[当前技术证据](2026-09-07-signed-updates.md#2026-10-23-macos适配恢复)。

2026-10-23 当前阻塞与修复：Core321已正常合入65eb且完整Mac CI通过，但真实同根升级暴露旧task来源字段混合缺陷，不记闭环。最小修复92608b21与七类生产normalizer反例、四项相关回归及独立复核通过，已推[Core Draft #351](https://github.com/PIGU-PPPgu/edupi/pull/351)，精确CI39934743106待结果；Desktop未提前消费未合修复。旧合成根已停重复启动，额外一次修复后同根验证待用户答复。源码安全审计现仅6low，其他级别0；65eb组合2535pass/10skip/1个原15s条件用例cancel，隔离原时限复测通过，五项材料E2按实际支持/拒写分别记录。新包、安装、清理仍暂停，不以局部通过称完整适配。[当前技术证据](2026-09-07-signed-updates.md#2026-10-23-macos适配恢复)。

2026-10-23 用户确认Mac迁移，非系统旧数据不扩展恢复，主要恢复macOS适配；原事故记录不改记成功，清理继续禁止，先做源码/配对测试而不触发签名包，Windows/Linux仍延期。三类旧失败已补针对及独立证据：输入框与跨任务回执58/58、缺key当前工具结果与历史隐私过滤40/40；真实SDK删除A后同名B保持的旧Core反例/新Core2项通过。Next/DOMPurify严重公告已补丁更新，Pi/React保持，8项安全门与104项检查兼容通过；当前组合源码2531pass/13条件skip/0fail及完整type/lint通过，实际隔离页面一次发送、空框、草稿切换/刷新、公式/流程图与折叠均通过。冻结最新已合main f59eea96（完整Mac CI39921209093成功），正常同步自有Core321至5ea0cb49，双清单官方重生、独立闭包核对通过，精确CI/合并/正式pin仍待；继续日程来源修订后旧产物拒绝与当前备课/反馈接续，不以源码测试或换pin代替安装。[当前证据](2026-09-07-signed-updates.md#2026-10-23-macos适配恢复)。

2026-10-21 当前停止条件：本机Finder清理超出仅删除一个测试目录的授权，已停止清倒并通知用户，等待恢复方向；不得记为清理验收通过。公开70及311个受保护文件回读全同，其他Trash项目受影响范围不完整。停止打包、安装和写测试，自有Core321排队CI取消且零步骤；保留原树、七项未提交修改与事故记录。完整源码套中已有三类失败尚待修，折叠源代码与实际预览证据保留，未进入新安装版。[当前边界](2026-09-07-signed-updates.md#2026-10-21-v0378-源码收口)。

2026-10-21 新增P2折叠样式：已实现待安装验收。`a191c1c5` 统一79个summary入口和六类自定义折叠为细线箭头，保留开合、键盘、嵌套和业务状态，数据库列不偏移；markdown/icon-only详情与导航树独立保留。28项针对、独立16项、真实React单次读取与实际浏览器明暗/窄屏/键盘/减少动态/强制颜色均通过，截图已保留。临时预览已关闭；进入新 `.78` 候选，不冒充公开70或旧签名77已包含。[逐项证据](2026-09-07-signed-updates.md#2026-10-21-v0378-源码收口)。

2026-10-21 最新安装追补：旧70→77两任务/fork/草稿/肯定Pi回执/真冷启动、三域审核及已有评价冷读、九产物保持、ICS原生明确采用/重复去重/取消零写及冷读通过。用量撤回后不再收集，获当次授权擦除8条后真正冷启动仍0记录/0pending，业务摘要保持。唯一App已恢复原签名公开70并停止，310/311原字节相同，仅版本记账变化，三origin偏好恢复；2.65GiB结束产物可恢复移到单一废纸篓，永久删除尚待答复。首条残稿、压缩隐私、准确AX诊断、连接失败详情和折叠五项已提交且独立复核；Core同名修复[PR321](https://github.com/PIGU-PPPgu/edupi/pull/321)最终头1da9cb71同步已合main#314/#308，精确Mac CI39547253513待结果。原83零步骤CI因新push取消，不算产品失败。新 `.78` 仅准备版本，正式pin仍03、尚无tag/run/资产，继续最终配对和安装；DOCX班级选择用户不便，真实睡眠另约，不重建77或派Windows/Linux、更新feed。[逐项当前证据](2026-09-07-signed-updates.md#2026-10-21-v0378-源码收口)。

2026-10-21 最新安装门：`.77`同轮run39520241032仅DMG公证查询网络-1009失败，未获DMG Accepted/最终证明；保留Draft419005601，不重跑付费构建/发布。另经同轮tar+sig独立核实App公证Accepted、现有票据、strict codesign、Gatekeeper、Minisign/篡改拒绝及包内Core03/schema/双组件完整闭包，允许仅隔离App安装；不把它改记整轮Draft成功。唯一公开70刚隔离启动做旧版草稿基线，新鲜311文件/3origin偏好保护已完成，77实际交互继续。用户明确真实睡眠另约，先完成其他验证。[准确技术边界](2026-09-07-signed-updates.md#2026-10-21-v0377-源码与配对门)。

2026-10-21 当前构建：Desktop[#370](https://github.com/PIGU-PPPgu/edupi-desktop/pull/370)已正常合并为`128a19d3`，与最终应用CI39519044904受测树一致；2443通过、42条件跳过、0失败及type/lint/高危门通过。原三项睡眠中超时的Runtime/host/reminder在当前可操作桌面下以原时限实测3/3、无skip，旧失败保留。唯一[Mac-only .77 run39520241032](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/39520241032)固定Core03bbb893、attempt1，目标闭包/Apple route/应用质量/完整Core配对已过，继续宿主门、打包签名与原生安装；不构建Windows/Linux、不发布feed。用户当次确认的76单一废纸篓目录已由Finder永久删除，净增可用空间约3.56GiB，其他项目和公开70保留。本段取代下方“未合并/无tag/run”的同项中间快照。[当前技术门](2026-09-07-signed-updates.md#2026-10-21-v0377-源码与配对门)。

2026-10-28 R18 串行交接：本机唯一安装为 Desktop `132a806e`／Core `4b3ba5e5` 的本地 .77 预览，未公开发布。新版抽屉实际可见，三份教学产物修订保存及跨材料入口回读、教师接受一次均已原生操作；历史菜单选择和合并冲突恢复尚未完成。历史版本按钮组与日程直接单选已源码实现并通过独立复核；最终源码检查 3288 通过／14 环境门控跳过，类型／定向 lint 通过，这两项尚未安装。真实 memory_write 一次已持久化一条隔离偏好，但模型收到失效提示，未重试，故障证据保留。按 Core 适配任务的串行交接要求暂停新打包、应用替换及生成物清理；原资料与原会话正在恢复收口。固定源码、App 身份、Core 两项修补、回退和未验项写入私有检查点 `subfeature-audit-20261027/handoff-20261028.json`。R18 完整范围仍部分完成。

2026-10-28 R18 当前续验：唯一安装版为 `b02375d3`／Core `af19ac04`，本段取代下方旧版当前快照。原生已验证新会话发送清稿、下一条草稿跨模块保持、已接受事项调整仅一条决定、方法停用及第二方法试用后验证拒绝。正式备课由同一测试任务产出四份 MD，参考 DOCX 的八段来源已确认；初稿只含两题，教师补齐第三题与审核尚未通过。实际发现材料抽屉不可见、800px 方法详情溢出，以及旧重复日程别名阻挡明确冲突处理；新源码已完成抽屉、聊天窄窗菜单、嵌入预览、编辑焦点和任务提示修正，配对 Core `4b3ba5e5`，独立复核闭环。Desktop 3282 通过／14 环境门控跳过，完整类型／lint及配对 Core 30/30 通过；原失败哨兵和动画反例保留。新源码尚未安装，以上修正不计原生通过。完整子功能范围仍部分完成；当前隔离数据，结束前恢复原目录、原会话及试用前配置。未公开发布或更新 feed。

2026-10-28 R18 源码检查点：安装版仍为 `d0e33c08`／Core03；待安装源码已完成聊天清稿、窄窗对象栏、成长六模式、今天判断表单与目录代次、材料稳定班级 ID／名称，以及正式计划备注更新。六份独立复核均已闭环；最终 Desktop 3201 通过／40 环境门控跳过、完整类型／lint 通过，实际配对 Core 闭包／运行／防篡改 30/30。Core 本地提交 `af19ac04`，Bridge v1.1／安排 v1.2 身份不变；新版 notes audit 状态降级 Core03 需配套数据恢复。D0 实机已完成六种 Today 决定、两页列表、成长验证发布和一份方程参考的接入／预览；仍需新版真实发送、缩窗、合并 held／恢复／重启，以及备课生成与人工核答。内部哈希预览标题等子功能欠项继续保留，R18 整体仍部分完成，未公开发布。

2026-10-28 R18 当前状态：唯一安装版为 `d0e33c08` 本地 .77 预览，Core `03bbb893`；本段取代下方旧版当前快照。已原生回读新对话身份、后台取消同 ID 重试与自然完成焦点、工作区创建/状态/回收恢复及日程成功删除回焦。实际发现首次发送清稿失败、800px 对象栏遮挡事实编辑、成长表单焦点/双主动作，以及带时间计划合并生成第三项；第三测试项已原生软删，原两项保持，合并未判通过。聊天清稿已源码复核；导航仍在独立反例闭环，成长表单和 Core 正式备注更新在实现。完整子功能验收仍部分完成，未公开发布；当前隔离目录，结束前恢复原教师目录和原会话。证据位于私有检查点 `subfeature-audit-20261027/evidence/` 与 `native-action-results.json`。

2026-10-28 R18 当前状态：唯一安装版为 `066840c2` 本地 .77 预览，Core03 保持；本段取代下方旧版“当前/最新”快照。冷启八组数据一致、strict/deep通过。暗色按钮、设备检测/启停键盘回焦、新日程held自动展开精确候选及明确采用/保留后回读、删除取消、回收站恢复回焦均已原生复验。后台四字段草稿取消重开、真实Word生成/系统预览、运行取消→同job重试→文本产物实际打开通过，原教师会话无新增测试消息。成功删除及任务自动完成后的焦点、后台表单布局/滚动等新增源码在独立审查中，尚未安装。全部子功能范围仍**部分完成**，当前仍在隔离资料，结束前必须恢复原教师目录；未发布或更新feed。

2026-10-27 R18 最新状态：唯一安装版已为 `a1641f6a` 本地 .77 预览，学生编辑、记录分页／筛选／修订／恢复、图谱操作、同伴跨入口回读及教师直接审核已有新增原生证据；完整子功能仍部分完成。另复现保存失焦、转班标签缓存、折叠历史反向 Tab，源码已修复待新包；家校与材料补正另列。窗口再次全局不可读，IAB 仅连接安装包本地服务补充预检，不计原生通过；当前隔离根结束前必须恢复。

2026-10-27 R18 安装版已到 `2f599f21`，三类表单键盘焦点、原生取消回焦、暂缓和拒绝已操作；学生三字段取消／保存及跨班同名回读通过。学生详情顺序／空态与直接审核回焦源码已实现，70 项针对检查、类型、完整 lint 通过待新包实机。完整子功能仍部分完成；窗口暂不可读，沿同一账本继续，不勾整项。

2026-10-27 R18 当前安装已更新 `cb6aa7be` 本地预览，Core03 不变；新面板、Tab、原生恢复取消／确认、暂缓与双击一版本、导入重导无重复已在本机操作。完整子页与子功能仍**部分完成**，焦点补丁 33 项针对检查通过待新安装复验；当前隔离根恢复义务及实际动作沿同一验收账本记录。

2026-10-27 R18范围更正：用户要求全部子页与子功能逐项操作，上轮主要页面及代表性分支的实机证据不等同于完整验收。当前**部分完成，完整子功能验收中**；继续在唯一安装版使用隔离资料执行保存、取消、删除、恢复及回读。沿用R18编号，动作清单及证据挂回[同一验收记录](../acceptance/2026-10-23-admin-settings-redesign.md)，不提前勾选完成。

2026-10-26至27日 R18逐页UI子项本机验收通过：唯一App为`4e75ad52`本地.77预览，Core03保持。名单分页/非空日期保留、任务鼠标单击和Enter/分类历史往返、日程多视图和周文字排布、表格横滚、空态、窄窗抽屉自有滚动及列表Tab/Escape均有原生证据。54d9逻辑全套2602通过/40环境跳过/0失败，之后仅CSS，最终prepare/type通过。工具输入曾无响应，代理从访达正常打开恢复后继续实测；同版本正常Quit至0、冷启65907→93586，模型/偏好与51/160/24/6保持。314保护文件无增删，业务/配置摘要保持，运行态/日志/10条custom追加另记。累计清理11.16GiB可重建占用，各批观测空闲增量之和11.42GiB，临时App0，原.70保留。既有Core/用量错误、R18零失败请求条件、用户视觉认可及跨平台单列，R23整体仍部分实现，未合并或发布。[逐项证据](../acceptance/2026-10-23-admin-settings-redesign.md#2026-10-26-逐页面组件与交互优化)。

2026-10-26 R18主导航与全应用折叠子项本机验收通过：最终`cafce3a4`已装唯一App，主导航中性选中与品牌层级更新，二级栏整列隐藏、标题栏恢复，无18px细线；97个原生details站点及聊天自定义折叠采用共享样式。macOS宽窄窗、搜索/滚动/焦点、学生与日程详情、跨模块、代表性披露、草稿保留/放弃和真冷启实际通过。最终全套2575通过/40环境跳过/0失败，类型/完整lint通过；314保护文件无增删，业务与配置保持，运行态/日志/custom追加另记。清理6生成目录及2临时App约5.12GiB，观测空闲增5.15GiB。Core03与原更新渠道保持；既有Runtime/用量异常及用户观感单列，未公开发布/合并，R23仍部分实现。[逐项证据](../acceptance/2026-10-23-admin-settings-redesign.md#2026-10-26-主导航与全应用折叠重做)。

2026-10-26 R18前轮设置布局：`cd14396d`曾装本机.77预览，按用户纠正改为自适应居中和正常留白，保留已认可分区，并复核各页层级、模型高级披露及深色选中态。macOS逐页、宽窄窗、键盘、草稿切页/放弃、中文连接搜索和JEV定位实际通过；业务记录与配置保持，6个生成目录及2个旧App清理完成。本轮安装由上方导航改版取代，此前未受影响证据保留。[前轮布局验收](../acceptance/2026-10-23-admin-settings-redesign.md#2026-10-26-自适应居中与页内布局复核)。

2026-10-24 R14/R23 新增目录与恢复子项本机验收通过：最终 `fd007801` 正常签名预览已装入唯一App，Core03保持；官方1549/1554图标映射、中文搜索（飞书3/钉钉2/谷歌云盘1）、分类/同页详情/键盘返回、单结果布局均原生通过，测试项折入诊断。真人凭据手动refresh及受控本地到期后的真实SDK自动refresh通过；GitHub路径离线检查/回读失败不丢成功回执，离线冷启PID97578→45149仍可读，恢复网络ready，同ID重授权保留原#379，线上/离线重放写审计/dispatch/远端issue始终各1。本轮无新增Issue；自然8h等待与首次POST响应丢失实服未验。中途锁屏已解除，最终正常App验收开关已移除、中继已停止，停掉后再次检查/回读/重放通过。2526通过/40环境跳过、类型/lint/复核及high门通过，6low仍在。清理8生成目录/旧App约5.13GiB、观测空闲增5.25GiB，临时App0；保留原.70与数据/源码。未公证/合并/公开发布，R23通用权限合同仍未实现。[完整证据](../acceptance/2026-10-23-admin-settings-redesign.md#2026-10-24-官方目录与连接恢复验收通过)。

2026-10-24 R23 GitHub OAuth/测试 issue 当前状态：**本机管理页子项验收通过**。用户完成客户端注册和授权后，源码补丁 `45abdc9e` 修复真实 GitHub 回调的固定 `iss` 被误拒，已重签装入唯一 `/Applications/EduPi.app` 本地 `.77`，server 基线 `ac693c14` 和 Core03 保持。真实应用 OAuth 账号 `PIGU-PPPgu`、scope仅public_repo，预览确认后创建并回读 [TEST issue #379](https://github.com/PIGU-PPPgu/edupi-desktop/issues/379)；正常 Quit 至进程0，再启动PID13429→23413，同一OAuth/issue/回执保留，重新GET回读ID更新、写入ID保持，持久dispatch和远端测试issue均只有1，没有重复创建。补丁回归先红后绿7/7、独立复核7/7、语法/diff、原生操作后签名通过，不将基线全套结果冒称补丁全套。教师记录/配置和51/160/24/6保持，Runtime/提醒状态及会话custom另记。验收后清理两份旧`.77`临时App与测试副本约1.81GiB，观测空闲增1.85GiB；原`.70`和私有备份保留。R23通用Core grant/Receipt、其他服务、跨平台和长期token续期仍未完成/未验；未公证、合并或公开发布。[逐项证据](../acceptance/2026-10-23-admin-settings-redesign.md#2026-10-24-github-oauth-写入与重启验收通过)。

2026-10-24 R23 真实连接续验历史：源码 `468f82e8` 的前轮本地 `.77` 预览已通过 JEV 真实原生连接1198ms和既有gh登录下固定 `github.get_current_user` 调用/审计/真重启回读，未执行 OAuth 或写入。JEV451根因是Node未读取已有macOS系统HTTP代理，直连命中地区限制；修复未改系统网络或密钥。前轮528项定向、类型/lint、独立复核和签名通过，清理约4.51GiB。本轮新安装及OAuth欠项以上方当前状态为准；[历史证据](../acceptance/2026-10-23-admin-settings-redesign.md#2026-10-24-jev-与-github-只读续验历史)。

2026-10-23 R14/R23 管理界面当前状态：`codex/settings-admin-redesign` 的 `f3c09cd6` 已完成本机 Developer ID 签名预览并安装到唯一 `/Applications/EduPi.app` 0.3.77，固定 Core03；未公证、未合并或公开发布。原生设置的保存、明暗/语言、更新检查、资料编辑取消和真实重启回读通过，JEV 配置保存/回读及超时重试通过，但真服务 HTTP451 未连接成功；OpenConnector 页内 1554 服务、搜索 npm/操作/必填参数/返回列表均实际通过。正常资料旧目录绑定经既有事务备份重绑并再次重启后 Core/投影/Kernel ready，51/160/24/6 与 17 模型保持；教师业务、认证/JEV和UI偏好摘要保持，Runtime元数据及会话追加另记。已删除本轮约8.21GiB生成产物，可用空间实增约7.40GiB，保留一份旧App及私有数据回退备份。本次 UI 子项为**本机预览验收通过**，JEV上游与R23授权执行、Windows/Linux仍不计通过。[逐项验收](../acceptance/2026-10-23-admin-settings-redesign.md)。

2026-10-21 当前正式配对：Core[#311](https://github.com/PIGU-PPPgu/edupi/pull/311)已完整Mac CI39504481691并正常合入`03bbb893`，受测/PR/合并树均`8fc34936`；Desktop JSON、严格adapter、schema/双清单同步，配对切片独立复核通过。上传ICS、文本DOCX、OCR只读、文档revision、slot alias五项source E2均实际通过，保留首轮旧adapter503及一次owner读取超时，后者完整复现通过但根因未定。类型/定向lint、精确身份与47项workflow检查通过；本机另三项限时检查在Maintenance Sleep期间取消/超时，未计通过，已按原期限纳入Mac包装前正式Core门。TLS新锁应用CI39509871662通过，Rust完整日志仅余Windows zip三项，Mac目标闭包无zip，不豁免全仓失败。原分支[Draft #370](https://github.com/PIGU-PPPgu/edupi-desktop/pull/370)待最终源码CI/正常合并，仍无`.77` tag/签名run/资产；继续唯一Mac签名与实际安装。ICS/DOCX新采用走owner当前读取/原生确认，旧更新/配对/CANCEL/EXDATE/文件课表缺owner合同仍409保暂存，不能记成功；旧8命令/两未来投影也未实现。公开70、真实数据与用户偏好保持，包就绪后从旧版UI重建跨版草稿；不构建Windows/Linux或更新feed。[精确证据与前序失败](2026-09-07-signed-updates.md#2026-10-21-v0377-源码与配对门)。

2026-10-21 安全门追补：`631051b7` CI因MCP新high公告失败，未执行应用兼容门，原失败保留；`ac88d02d`将MCP client/server/core固定2.3.0，自有REST拒重定向，真实双loopback改前泄6请求、改后目标0。实际MCP宿主与传输边界5/5及独立复核通过；更新后全套2450通过/39需正式Core环境跳过/0失败、完整lint/type通过，高危/严重审计0。Core311精确CI仍排队，正式pin/签名/安装尚待，不以安全源码绿提前结案。[证据](2026-09-07-signed-updates.md#2026-10-21-v0377-源码与配对门)。

2026-10-21 TLS门更正：`4f1d3c53` 应用CI39507494122已通过，Rust整轮实际5项而非预期3项，新披露证书验证与根证书两条已精确补丁更新、8项依赖回归及独立复核通过，真实Mac闭包含新webpki且不含旧zip。新锁审计仍须CI，不提前称整仓安全通过；Core311已结束排队、正在测试，最终配对与安装继续等待其正常合并。[最新技术证据](2026-09-07-signed-updates.md#2026-10-21-v0377-源码与配对门)。

2026-10-21 最新状态：唯一App已恢复原签名公开`.70`并停止，业务/模型/认证文件保持，311文件中308原样，仅版本记录和两份日志追加，原前缀与界面偏好恢复摘要均复核。`.76`已实测两任务/fork/冷恢复、跨班记忆/删除恢复、正常与安全过滤、九草稿打开、一个审核落盘及原生导出取消/成功，不据此补勾完整三域审核反馈或用量撤销擦除。原分支八项源码修复独立复核通过；Native故障定位无parent的CF系统通知路径，明确主窗口/缺窗拒绝/锁后到期重验已实际编译、Rust6/6通过。全套初次2484/1/38，唯一旧sessionId断言已真实SDK26/26修正；最终新pin/source CI及签名安装仍须通过。Core反馈来源切片58a13b2f待正常PR完整CI/合并；未消费未发布Feishu/floor。继续完整macOS收尾，不重建76、不构建Windows/Linux或发feed。[逐项状态](2026-09-07-signed-updates.md#2026-10-21-v0376-退出与源码修复)。

2026-10-21 当前安装实测：`.76` 唯一 Mac run39461851799/attempt1 的签名、公证 Accepted、装订、最终验票及 Gatekeeper 均通过；三资产全摘要、Minisign/篡改拒绝和 Mac-only fingerprint 已核对，仍 Draft，不更新公开 `.70` feed。唯一安装 App 在合成根完成旧版两任务保持、双任务续聊/独立 fork/真重启，以及可信召回跨班、原生删除后新回合和冷恢复不回生姓名、回收站恢复、工具关闭/冷保持/恢复、第三方资源正常→安全→正常。实际发现已接受消息误报待核对、短暂断连，以及 observe 未进入原生确认而超时，不能标完整通过。原分支补精确持久回执与导航后草稿保护、保持安全核对的有界缓存和本地连接详情；包内 Core 技能独立拒写也在复核。三域与本地用量原生流程、observe 修复复测及最终恢复/清理仍连续执行，不停在测试或 pin。新 Core 审计交接未消费，当前 `.76` 身份仍固定 `2fbd3726`。[逐项证据](2026-09-07-signed-updates.md#2026-10-21-v0376-安装实测与修复中)。

2026-10-21 当前 `.76` 修复：`.75` run39448839994 的 App/DMG 均 Accepted，但 DMG 装订票据时 Apple CloudKit 明确 `-1005`/exit68，整轮失败、未安装，公开 `.70`/feed 不变。缺口为旧重试仅覆盖验票而漏掉装订；原分支增加同一票据端点的最多三次装订、未知/混合端点立即拒绝，最终签名/公证/Gatekeeper/精确资产门不降级。新回归先红再绿，82 项发布工具、lint/branding、release:verify 与独立复核通过；Core 继续冻结 `2fbd3726`，准备新 `.76` PR/CI 与唯一 Mac 候选，不重跑旧候选。持续相同外部断连再现时不无限建包；安装全流程仍待技术门后继续。[发布账本](2026-09-07-signed-updates.md#2026-10-21-v0376-装订断连修复)。

2026-10-20 当前执行追补：Desktop [#368](https://github.com/PIGU-PPPgu/edupi-desktop/pull/368) 正常合并为 `e8bae20a`，与应用 CI39447897756 通过的源码树相同；固定 `.75` 唯一 Mac run39448839994/attempt1 正在运行、Draft418561011尚无资产，公开 `.70` 不变。TCC 原“开关开着却拒绝”已用系统日志定位为旧固定 cdhash 不匹配；经用户系统验证，仅为当前签名 App 重新登记辅助功能和录屏，隔离冷启动 `.70` PID24633 的实际页面与两项系统 preflight 均确认已授权。`.75` 新进程/observe 仍须安装后验证。保护文件 309/311 相同，仅两个已有运行日志追加，原前缀保持；不称全根摘要未变，不改真实业务或凭据。[发布账本](2026-09-07-signed-updates.md#2026-10-20-v0375-固定-core-删除隐私配对)。

2026-10-20 当前固定 `.75` 配对：Core [#301](https://github.com/PIGU-PPPgu/edupi/pull/301) 已正常合并为 `2fbd3726`，树与完整 Mac CI39440308530 成功的 `9b73bb16` 相同；本轮冻结该身份。真实 SDK/用量 3/3、完整配对 25/25 与新增已删学生姓名/工具历史冷恢复 2/2 均通过，无跳过，独立复核关闭空上下文假绿问题。`.74` run39439367689 在完成最终签名前主动取消、Draft/0 资产，原身份不改写；原 Desktop 分支准备独立 `.75`，仍继续源码 CI、唯一 Mac 签名包和实际安装，不停在 pin。TCC 实际画面仍停在用户身份验证，不能据“已完成”回复标为生效；其他工作继续。公开 `.70`/feed 保持，Windows/Linux 不构建；旧外发结算及混合收件人不冒充已修。[发布账本](2026-09-07-signed-updates.md#2026-10-20-v0375-固定-core-删除隐私配对)。

2026-10-20 当前最终配对追补：Core #300 已正常合并为 `d6698585`，源码树与完整 Mac CI39434072570 通过的 `909b599` 相同，Windows 原生/retention 跳过。Desktop `.74` 已固定最终 main 和新双清单；真实 SDK/用量 3/3、三域强制收件人确认 E2、完整配对 25/25、类型与发布工具 61 项通过。`.73` 在打包前取消、无资产，保留原身份；`.74` 继续经 Desktop PR/CI、唯一 Mac 签名候选与原生安装验证，不停在 pin。TCC 仍等待系统身份验证，其他检查继续；公开 `.70` 和 Windows 延后边界不变。[发布账本](2026-09-07-signed-updates.md#2026-10-20-v0374-hfs-实测修复)。

2026-10-20 当前 HFS 实测追补：`.73` 原分支源码已由 #366 正常合并、应用 CI 通过，但真实 HFS+ 卷揭示系统 `df` JSON 的精确 `hfs ` 填充被 Core 拒绝，故在打包前主动取消唯一 run39430899748，保留 tag/无资产 Draft，不重跑。Core #300 `909b599` 只规范化该精确单空格，28 项回归、类型/合同/闭包与同一真实 HFS+ 卷红绿、根指纹回读和路径拒绝通过，Mac CI39434072570进行中。Desktop 准备独立 `.74`，临时配对修复及双清单，必须等 Core 正常合并身份后再经 Desktop 门与签名安装；不是把换 pin 当交付。旧公开 `.70` 仍唯一安装，TCC 当次授权已获用户允许、系统验证由用户亲自完成；Windows/Linux 不派发，公开 feed 不改。此段取代下方 `.73` 当前状态。[发布账本](2026-09-07-signed-updates.md#2026-10-20-v0374-hfs-实测修复)。

2026-10-20 当前最终 Core 配对：Core [#299](https://github.com/PIGU-PPPgu/edupi/pull/299) 正常合并为 `c9a1d0f3`，树与完整 Mac CI `39424830485` 通过的 `6117bb9` 相同；Windows 原生和 retention stress 跳过。Desktop 原分支准备独立 `.73`，精确消费该合并身份与双清单，保留已接入的可信当前消息召回、三域授权/持久 outbox、收件人确认、审核反馈及默认关闭的本地用量。最终 Core 的 22 项合同/提醒、3 项真实 SDK/用量及强制收件人确认三域 E2 通过，包闭包复用相同树的有效证据，单次超时及原失败仍保留。原 `.72` 根拒绝未复现，两个只读诊断及原 ambient 重放通过；新 Darwin 原生名称证明修复的是独立已确认缺陷，未把它伪称原故障原因。`.73` 尚无签名/安装证据，继续完成唯一安装路径的隔离流程、跨版本数据回读和恢复；公开 `.70` 不变，Windows/Linux 不派发。[发布账本](2026-09-07-signed-updates.md#2026-10-20-v0373-最终-core-配对)。

以下 `.72` 为历史快照，当前状态以上述 `.73` 记录为准。

2026-10-20 当前 Mac 构建结果：`.72` 固定 Desktop `ecba24e0`、Core `ae99a886` 的唯一签名 Draft run `39414914751` 在首个配对 Core 根准备时被 `unsupported_root` 拒绝，尚无安装资产；没有把失败降级或重跑同一版本。源码已合并，公开 `.70` 保持；只读 Mac 原生文件系统诊断 #365/run39416411366 正在定位跨 macOS 类型数字问题，Windows/Linux 不派发。安装闭环仍必须完成，见同一[发布账本](2026-09-07-signed-updates.md#2026-10-20-v0372-macos-接线与安装准备)。

2026-10-20 当前接线状态：Core #297/#298 已合并，最终 main `ae99a886532eb811682f417b7eb8cb7b47298e7a` 与组合 CI `39410686488` 全绿的源码树相同；此记录取代下方仍称待合并的中间快照。Desktop 已实接可信当前消息召回、精确三域授权与自然消息 outbox、公开收件人确认、审核评价、本地用量同意和未知回执恢复，并固定最终 schema/双清单。全量 2384/36/0、类型/lint/high audit 及真实 Core 定向通过；仅 Mac `.72` 签名安装待执行，公开 `.70` 不变，Windows/Linux 不派发。正式用量政策/协议与云接收端未提供，默认关闭不作虚假放行。[发布账本](2026-09-07-signed-updates.md#2026-10-20-v0372-macos-接线与安装准备)。

2026-10-20 最新 Core macOS 接线：沿用 Desktop 原分支和 Draft [#364](https://github.com/PIGU-PPPgu/edupi-desktop/pull/364)，准备独立 `.72`，尚未构建或安装。已配对核对 Core 合并主线 `e74367ba`，并补普通对话的可信召回、三域精确授权和自然消息执行、草稿评价、本地用量同意与持久队列。Core 新增收件人明确确认由 [#297](https://github.com/PIGU-PPPgu/edupi/pull/297) 承接；同家长多学生、跨学期、来源歧义的审查问题已补回归。该 PR 首轮 Mac CI 的既有 G2 崩溃夹具未到指定边界；已用 2.1 秒回环响应复现旧测试租约窗口不足，仅调整测试窗口和真实到期等待，生产租约及拒写门不变。可信召回 Core 分支仍在完成固定版本检查，组合合并 pin、签名包、实际安装与重启均待本轮执行，不沿用 `.71` 证据。Windows/Linux 不构建，公开 `.70` 和 feed 保持。详细状态见[发布账本](2026-09-07-signed-updates.md#2026-10-20-v0372-macos-接线与安装准备)。

2026-10-19 Mac-only 技术候选：Desktop Draft [#364](https://github.com/PIGU-PPPgu/edupi-desktop/pull/364) 从精确 `5c3c7d91` 临时固定未合并 Core 旧快照 `d510792d`；复查时 Core #286 头已到 `ac03fb9`，不能借旧候选验新头。[v0.3.71 Mac-only run 39191284249](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/39191284249) 的预检、配对集成、签名、公证 Accepted、装订和最终 Gatekeeper 均通过。最终 DMG ID `655167318` / SHA-256 `be090a55…`，本机完整下载与只读挂载独立验签；唯一安装版在合成根中完成 Core 精确身份、任务创建及真重启后同 ID 回读，随后恢复原签名公开 `.70`。受保护 167 文件仅既有飞书错误日志增长。`draft-proof` 因仅 Mac 按设计跳过；Windows/Linux 未构建、Core #286 未合并，仓库级 Rust 审计仍因 Windows 目标 `zip 4.6.1` 漏洞失败，不得公开 `.71` 或更新 feed。用户确认后，访达只永久删除本轮 DMG 下载目录与测试 App 两项，原占用约 224 + 943 MiB；其余废纸篓项目保留。[精确资产和验收账本](2026-09-07-signed-updates.md#2026-10-19-v0371-仅-macos-draft-与隔离安装)。

2026-10-19 Windows 构建暂缓：用户明确要求在其通知 Windows x64 电脑准备好之前，不再触发 Windows 构建或原生检查，以免产生托管 runner 费用。Core [#286](https://github.com/PIGU-PPPgu/edupi/pull/286) 旧快照 `d510792` 的 Mac 自托管质量检查通过、Windows job 因付款或支出上限零步骤失败；复查时当前头 `ac03fb9` 的 Mac `core-quality` 通过，`windows-native-inspector` 为 skipped，均非 Windows 验收。Desktop [#364](https://github.com/PIGU-PPPgu/edupi-desktop/pull/364) 保持 Draft 和旧快照临时 pin；不派发 `platform=all/windows` 签名 Draft、Windows preview/smoke/debug，也不发布依赖 Windows 验收的新版本。原 `edupi-1` 心跳已暂停。公开安装与七键 feed 保持 `.70`；待 Core 审查与最终身份确定后重配对，Windows runner 就绪后补 Windows 安装技术验收，暂缓不是通过。

2026-10-18 Core 配对历史快照：Core [#283](https://github.com/PIGU-PPPgu/edupi/pull/283) 已合并为 `525e1b8`，Desktop 从该精确树核对 Runtime schema、Bridge/课次 fixtures 与双组件清单。配对 E2 发现旧格式校历删除后，另一次材料刷新会把已删来源重新生成为到期备课任务；Core 独立 [#286](https://github.com/PIGU-PPPgu/edupi/pull/286) 用删除账本 ID 封住派生任务，并补同名日历/课表 ID、持久化候选、合成班务、无类型引用、可变事件类型及长班会槽位身份的隔离。新增 501 条已删课表来源时“今天”容量回归并修复为只传当前事件证据；相关删除仍抑制机会。持久化长班会槽位证据的同前缀误拦截已补红绿回归。Mac CI 复现材料 M2 删除后反馈目标仍可用，已增加来源 ID 与版本证据双重绑定；日历/课表同 ID 同版本碰撞、能力包和旧日历触发器也已补类型隔离，教师反馈整组针对性测试通过。Desktop 合成六类删除/恢复与提醒回读、打包 Core 闭包在上一临时 pin 已通过；当时仅临时配对该 PR 提交 `d510792`，待 #286 合并后须替换为精确合并提交并重跑，尚未形成签名候选。Core PR CI 的 Windows job 未分配 runner，GitHub 注明账户付款或 spending limit，零步骤执行；不能记成测试失败或通过，不改账单门。公开安装/七键 feed 仍是 `.70`；使用日志没有 Desktop 采集、同意 UI 或上传队列，Core 本地擦除测试不能追认为云端或安装版删除验收。

2026-10-17 本地构建与分支清理：在 `main` `d4d58f53` 核对工作树状态、开放 PR、忽略规则和进程占用后，先归档移除 20 个闲置工作树与分支；再把三个旧工作树的源码分别提交、归档并移除。本地分支最终 34 → 11、工作树 35 → 12；首轮删除两处可重建缓存，磁盘可用 12.63 → 15.07 GiB。`mv/` 明确排除，误合入的源码已由 #362 回退，本地文件保持原样；开放 PR、唯一安装版和发布验收材料保留。分支 SHA、恢复命令、测试与未验证边界见[本地清理验收](../acceptance/2026-10-17-local-build-branch-cleanup.md)。发布状态仍以以下 `.70` 记录为准。

2026-10-15 当前发布路线：`.70` 精确源码 `ea03b523`、Core `b12b5cb` 的三平台同轮签名 Draft、公证装订与九资产证明已通过；[publish run 38687334676](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/38687334676) 将 Release 和七键 feed 公开为 `.70`。macOS 唯一安装路径已从 `.56` 原位验签升级至 `.70`，隔离根/标记文件和受保护教师业务/模型/认证文件保持；Linux 公网安装通过。Windows 首轮公网烟测用旧普通模式工作区门超时；修正验收夹具后，[同一公开包复测 38691364876](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/38691364876) 通过普通壳、原生拒写、隔离 Safe Mode Core/投影及原生源码检查，#358 已合并为 `ed23b2d4`。只记 Windows 公网安装技术烟测，不扩写为完整教师 UI；历史 `.56` 兼容分支恢复有界只读等待但未重跑。直接测试启动器的服务 `SIGTERM` 来源及 macOS TCC 开关与进程探测不一致继续作为技术风险记录，未改安全权限。[逐项发布证据](2026-09-07-signed-updates.md#2026-10-15-v0370-正式发布与技术验收)。

2026-10-15 历史 `.70` 构建前路线：`.69` [三平台 Draft run 38675336208](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/38675336208) 的 Mac 已越过上一轮日程冲突阻断，却在下一项课次变更的重启后只读 GET 遇 `ECONNRESET`，仍未进入 Mac 签名/公证。原分支当时准备独立 `.70`：课次、上传校历及反馈的测试服务先完成带授权只读预热，只读 GET 仅允许一次连接重置重试，写入不重试；本机真实暂存服务三项通过。后续 PR/CI、签名 Draft 与正式发布结果以本页顶部当前状态为准。

2026-10-15 本地分支清理：清理记录已由 Desktop [#352](https://github.com/PIGU-PPPgu/edupi-desktop/pull/352) 合入 `main`。当前主目录切至最新主线并保持干净；53 条闲置本地分支移入可恢复归档，常用分支由 87 条减至 34 条，原有 35 个工作树保持。分支引用清理没有测得空间释放，也不改变 `.68` Draft 或公开 `.56` 的发布状态。命令、版本、清单和未验证条件见[本地分支清理验收](../acceptance/2026-10-15-local-branch-cleanup.md)。

2026-10-15 历史签名门：Desktop [#350](https://github.com/PIGU-PPPgu/edupi-desktop/pull/350) 已合 `main` `539ada0`，`.68` [三平台 Draft run 38594840857](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/38594840857) 中 Windows/Linux 成功，Mac 的签名打包和 updater 公钥检查通过，但 Apple notary 状态轮询报 `-1009`、无网络路由；上传回执不等于公证 `Accepted`，后续装订/替换/最终验证及 `draft-proof` 均未执行。九项资产与 `.67` 不混用，Release 保持 Draft，公开 `.56`/feed 不变。当时连续 Apple 链路失败后暂停新的付费三平台构建；断连横幅、TCC、旧客户端原位升级、真实睡眠、真人质量及 Windows/Linux 完整教师流程仍欠证。[发布账本](2026-09-07-signed-updates.md#2026-10-15-v0368-三平台-draft-失败)。

2026-10-14 历史签名门：Desktop `main` `cc153157` 的 `.67` [三平台 Draft run 38582208711](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/38582208711) 中 Windows/Linux 成功，Mac 到 Apple 公证 Accepted、DMG 装订和首次 Gatekeeper 通过；最终重复 CloudKit 票据校验因连接中断 `-1005` 失败，`draft-proof` 跳过，九资产不得当作通过发布。原分支已以先红后绿的回归测试加入该特定票据端点的有界重试，并准备 `.68`；当时仍待 PR CI、全新三平台 Draft 和资产证明。公开 `.56`/feed、真实教师数据不变；断连横幅、TCC、旧客户端原位升级、真实睡眠、真人质量及 Windows/Linux 完整教师流程仍欠证。[发布账本](2026-09-07-signed-updates.md#2026-10-14-v0367-draft-失败v0368-构建前快照)。

2026-10-14 历史打包验收追补：PR #349 将后续课次、上传校历与反馈 E2 的每个新服务器也等待首个业务路由的无副作用响应，本机固定 Core 的三项真实 standalone E2 已重跑通过；当时 Mac hosted runner 仍待新 CI/签名结果，原 `.67` 候选版本与公开 `.56` 不变。

2026-10-14 历史安全门追补：`.67` [PR #349 首轮 CI](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/38575076924) 的 npm 门通过、Rust 审计因当天新增的四条 rustls 0.23.45 漏洞失败；原分支随后把锁文件更新到官方 0.23.46，保留原审计门。公开 `.56`/feed 与真实教师数据未变，具体证据见[发布账本](2026-09-07-signed-updates.md#2026-10-14-v0367-构建前快照)。

2026-10-14 历史构建门：`.66` [三平台 Draft run 38539592345](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/38539592345) 的 Linux/Windows 成功、Mac Core 根准入已通过，但打包服务首个日程冲突 GET `ECONNRESET`，仍无 Mac 签名、公证或同轮资产证明。原分支提交 `2163fdc4` 让隔离验收等目标只读路由返回预期 403，`.67` 本机按 CI 顺序的四项打包集成通过；生产产品功能/Core pin 不变。唯一公开 `.56`/feed 不变，断连横幅、TCC、旧客户端升级、真实睡眠、真人质量和跨平台完整教师流程仍欠证。[发布账本](2026-09-07-signed-updates.md#2026-10-14-v0367-构建前快照)。

2026-10-14 历史构建门（.65 失败后、.66 构建前）：`.65` [三平台 Draft run 38532458614](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/38532458614) 的 Linux/Windows 通过、macOS Core 合成根准入失败，缺 Mac 资产与同轮资产证明，Release 保持 Draft。原分支已用固定 Core `b12b5cb` 对验收夹具改为私有工作区根并增加脱敏根错误码，`.66` 待 PR CI/新三平台构建；未改 Core 写入准入或产品功能。公开 `.56`/feed 不变，断连横幅、TCC、旧客户端升级、真实睡眠、真人质量和跨平台完整教师流程继续欠证。[发布账本](2026-09-07-signed-updates.md#2026-10-14-v0366-三平台签名试用候选待构建)。

## 2026-10-13 本地缓存继续清理

- R14 本地产物清理：本轮验收通过。删除 42 份已结束实验的重复依赖、1 份与安装版相同的旧回退应用及 11 个已合并的闲置 Core 本地分支；删除目录原占用合计 24.53 GiB。`df -k` 回读可用空间 2.72 → 28.67 GiB，净增 25.94 GiB；APFS 与并发项目会影响该差值。详情见 [清理验收](../acceptance/2026-10-13-local-cache-cleanup.md)。
- 42 个目录的 HEAD、Git 状态、修改及锁文件摘要前后相同，Desktop 35 条和 Core 115 条工作树注册路径保持，两仓库 Git 连通性检查通过。七份安装 checkpoint 的证据和恢复说明、在用及共享依赖、冻结研究依赖保留；安装版 0.3.56 的版本文件、主程序和签名清单摘要保持。持续研究服务仍为 HTTP 200、researching、循环启用。本轮未构建、安装或执行功能验收，产品功能与发布状态不变。

2026-10-12 当前 `.64` 安装验收追补：同一签名三平台 Draft 的 macOS 唯一安装版，在隔离单班数学根内对新合成任务完成后台通知一次领取、一次投递、教师亲点后一次 `opened`，原生 URL 精确进入该任务；发一条本机合成消息后 Core 捕获、Pi 单次落盘，离开重进和真实 App 冷重启均返回原 Session、原消息，没有重发或额外模型调用。旧通知点击只打开工作区、无 `opened`，不追认。冷启动与任务加载时仍两次短暂出现“本地服务已断开”横幅，随后自行恢复；失败瞬间原因未采到，`.64` 保持 Draft。唯一公开 `.56` 已恢复且签名/Gatekeeper/摘要通过，真实教师业务及模型/认证文件逐项未变，本地 `.64` DMG/测试 App 约 1.1 GiB 已清理。TCC/旧客户端原位升级、真睡眠、真人教学质量、Windows/Linux 教师流程及 `teacher_usage` Desktop 接线继续未验。[逐项证据](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-12-v0364-安装版定向通知点击与重启复验)。

2026-10-12 历史快照（首次 .64 安装回退后）：Desktop [#342](https://github.com/PIGU-PPPgu/edupi-desktop/pull/342) 已合 `main` `7ea73fa2`，固定 Core `b12b5cb`；[三平台签名 Draft](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/38199564546)、资产证明与 Mac 公证通过。本机唯一安装路径的 `.64` 隔离根冷启动和 Core/双清单身份核对通过；合成任务通知仅完成一次 OS 投递，**尚无点击回执**。从应用内提醒“继续聊”首次发送时本机模型已停、Core 实报降级，消息安全保稿；恢复回环模型并明确重连 Core 后，旧意图核实无 Pi 投递才放弃，新请求完成 Core 捕获、Pi 单次落盘和任务 Session 绑定，离开重进及冷启动后仍找回同一会话；ICS 已确认日程的日期/时段也在重启后回读。此证据不代替系统通知点击路径。隔离 App/模型已退出，原签名公开 `.56` 恢复到唯一安装路径，本地 `.64` 测试 App/DMG 已清理；Release `410117571` 保持 Draft、公开 feed 仍 `.56` 七键。新 `teacher_usage` Desktop 接线、真实睡眠、App 管理 TCC/旧客户端原位升级、真人教学质量和完整 Windows/Linux 教师流程继续缺证。[当前验收](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-12-v0364-安装版任务续聊恢复与日程重启回读)。

2026-10-12 历史 `.64` 构建前状态：精确 Core 的 2354 通过/11 跳过/0 失败、暂存 13,300 文件、Cargo check/58 项测试、提醒来源证明预算/原生工作线程及连接探针修复均在签名之前完成；这些源码检查不独立证明原生通知或发布。详见[当时记录](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-12-v0364-core-b12-配对与真实提醒证明源码门)。

2026-10-12 历史 `.63` 安装状态：`.63` 精确 Core `6b0f2a2` 的三平台同轮签名 Draft 与 Apple 公证通过；macOS 唯一安装版在隔离根完成任务首次发送、绑定续聊、Safe Mode/恢复正常及 G1/反馈不重做，合成 ICS 预览后明确采用并跨材料/日程/Core 回读。系统接受诊断通知，教师亲自点击并确认自动进入提醒收件箱；Codex 未截到过渡页面，这也不是对应真实任务的通知续聊证明。真实睡眠、真人教学质量、旧客户端原位升级与 Windows/Linux 完整教师流程未验，偶发本地连接横幅未定位。因此 Release `409693213` 仍 Draft，公开 feed 仍 `.56` 七键。隔离进程已退出、签名公开 `.56` 恢复、真实资料逐文件核对完成，本地测试包约 1.1 GiB 已清理。[诊断通知复验](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-12-v0363-诊断通知人工点击复验)、[原安装版验收](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-12-v0363-三平台-draft-与-macos-安装版续聊安全模式)。

历史 `.63` 差异：它签名后 Core `main` 曾到 `70d0097`，L4 用量证据改变 Runtime schema/组件清单；上方 `.64` 已将该差异及后续 #280 配对到 `b12b5cb`，但不追认 `.63` 的安装证据为新 Core 验收。[当时记录](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-12-v0363-三平台-draft-与-macos-安装版续聊安全模式)。

2026-10-11 最新发布门：`.62` 二次签名安装复验发现任务内首次消息未发送、Safe Mode 两个只读入口仍执行第三方扩展，已判为不可发布。`.63` 源码修复、隔离开发服务与最新 Core [#278](https://github.com/PIGU-PPPgu/edupi/pull/278) 精确 pin `6b0f2a2` 的配对通过，仍待 PR/CI、三平台签名 Draft 和新安装版验收；公开 `.56`、唯一安装 App 与七键 feed 已恢复。本机 `.62` 重下载与测试 App 已按用户要求清理。任务续聊重进、TCC/通知、真实睡眠、真人教学质量及完整跨平台安装不据源码测试补勾。[唯一验收](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-11-v0362-二次安装复验发现发布阻断)。

2026-10-11 当前开发门：Core `main` `2ecf3465` 的 R03 静止准入与双组件清单已由 Desktop [#340](https://github.com/PIGU-PPPgu/edupi-desktop/pull/340) 固定到 `.62`；此前 `57093b` 的持久 outbox、Core 肯定捕获后发送 Pi、G2 隔离品牌和 DOCX 待审建议由 [#331](https://github.com/PIGU-PPPgu/edupi-desktop/pull/331) 合入，`.59` 注册消息、`.60` ICS 明确采用、`.61` DOCX 配对分别由 [#332](https://github.com/PIGU-PPPgu/edupi-desktop/pull/332)、[#333](https://github.com/PIGU-PPPgu/edupi-desktop/pull/333)、[#334](https://github.com/PIGU-PPPgu/edupi-desktop/pull/334) 合入。`.58`–`.61` 签名 Draft 未过发布门；`.62` 精确源码 `7848c112` 的三平台签名 Draft 与公证/`draft-proof` 已通过，本机资产摘要/签名/包内 Core 亦核对。此后唯一安装路径实际完成 `.62` 隔离冷启动、单班 G1 合成草稿、四产物、审核与反馈写回，随后 Mac 再次锁屏；续聊、安全模式、TCC/通知、真实睡眠和真人质量未验。已退出测试进程、恢复签名公开 `.56`、删除约 1.1 GiB 本地候选包；`.62` Release/feed 不公开。自然改期/取消只捕获、不静默改写原 Goal，产品审核闭环仍待；双系统完整教师流程、DOCX 重进刷新、主动模式图片材料身份继续缺证，详见[唯一验收](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-11-v0362-macos-安装版部分验收与回退)。

## 2026-10-10 本地构建产物清理

- 状态：验收通过。应用户要求，`AGENTS.md` 已加入本地构建产物用后清理规则；已核对 35 个 Desktop Git 工作树，在 7 个目录中删除 51 个未跟踪、已忽略且无打开文件的生成路径，清理前目录占用合计 54.62 GiB。
- 磁盘可用空间从 19.24 GiB 增至 66.00 GiB，前后回读净增 46.76 GiB；51 个路径均已不存在，6 个其他工作树 Git 状态保持，主目录只改清理规则和本轮记录。源码、工作树、原有修改、依赖、教师数据、配置和已安装应用保留；未重新构建或打包。版本、环境、范围与命令见 [清理验收](../acceptance/2026-10-10-local-build-cleanup.md)。本轮无合并、发布或升级操作。
- 用户追加检查旧安装包和临时文件后，继续删除 1 个 v0.3.45 升级临时应用备份、9 份已结束测试副本的重复依赖和 30 个旧 TypeScript 编译缓存，共 40 个路径、占用约 3.28 GiB；本次磁盘可用空间回读 64.41 → 67.76 GiB。9 个源码与记录目录共 3,925 个文件摘要保持，安装版 v0.3.56 的版本文件和主程序摘要保持，30 个工作树 Git 状态保持。105 个 Core 工作树无额外遗留构建目录；本地安装包搜索只命中两份报名材料压缩包，均保留；今日生成的 1 个缓存及 iCloud 笔记内容保留。状态仍为验收通过，详见同一份清理验收的继续清理记录。

2026-10-10 历史 `.57` 失败记录：Desktop #330 已合 `main` `7faa74fd`，但 `.57` 三平台 Draft [run 37987228603](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/37987228603) 全部在私有 Core checkout HTTPS 403 停止，Release `408319110` 为 Draft/0 资产；签名、公证、安装及 feed 都未发生。当时要求更新新 Core 仓库只读凭据并重试；该行动已由上方新 pin 状态取代。公开 `.56` 与已安装应用保持，详见[唯一验收](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-10-v0357-draft-私有-core-检出阻塞)。

2026-10-10 历史 `.57` Core 配对记录：Core 假期 #233、家庭来源记录 #259、备课执行只读 #260 已在迁仓后的 `PIGU-PPPgu/edupi` 合 main `75d6d666`，三批精确 Linux/Windows CI 均通过；retention stress 跳过。Desktop 原分支 `c1b9241b` 已固定当时 Core SHA、Runtime schema 和双组件清单，并迁移发布地址到 `PIGU-PPPgu/edupi-desktop`；本地 2247 pass/11 skipped 与家庭/备课真实 Core 隔离路由通过，[PR #330 CI](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/37985942722) 双绿。此段为当时状态，后续合并及新 pin 以上方记录为准；安装/TCC/真实睡眠/真人质量仍缺独立证据，公开 Release/feed 保持 `.56`。[唯一验收](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-10-迁仓与-core-主线配对待发布)。

2026-10-08 R03 通知风险追补：原“claim 落盘后异常无法恢复”已在 Desktop 源码补原子 native-send、精确 UUID/租约、未知结果保留及教师明确再提醒；[PR #322](https://github.com/Intellinfinity/edupi-desktop/pull/322) 与精确质量检查已合 main `b88af212`，定向/全套/隔离实际页面证据见[唯一验收](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-08-r03-系统通知未知结果恢复)。状态为**已实现待签名安装验收**，不是 TCC/真实通知/睡眠通过。Core 假期 #233 人审与家庭/阶段 main 合同仍为外部门；公开 `.56` 和 Core pin 不变。

2026-10-08交付状态：Desktop [#320](https://github.com/Intellinfinity/edupi-desktop/pull/320)已用精确`b195512` Core身份通过CI37709332574并合main `ec856c1ccd033df0e04681f8e3a6ba11caf848a2`；原分支已快进。2225通过/12跳过/0失败、本机闭包15/15与暂存Core启动通过。此段取代下方“当前配对补丁未提交/CI待跑”的中间状态；`cbc145f`的DOCX实际页面证据仍不改名。Core #233人工审阅和新家庭/阶段合同未合，安装/TCC/原生采用/真实睡眠/真人质量仍未验。[证据](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-08-core-239240-追补)。

2026-10-08当前pin追补：Core #239/#240已合，Desktop原分支从下述`cbc145f`继续精确更新到`b195512`；Bridge/Runtime schema与fixture不变，双组件摘要更新。决策日志去重/前缀保护不提升G1/G2/G3授权。已过本机新Core定向与Desktop闭包，暂存/最终CI仍按新精确身份重验；下述DOCX页面证据仍只绑定`cbc145f`。[当前验收](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-08-core-239240-追补)。

## 2026-10-08 最新 Core 配对执行

Desktop #319已在精确`7e14329`安全CI和独立复审后合入main `68ef3d3`；源码P0–P2继续保留安装/TCC欠证。随后在原工作树上消费Core已合main #234–#238 `cbc145f`，同步Bridge/Runtime schema、双组件与fixture；历史只读草稿不再冒充当前ready，新增受管Core DOCX原文预览→选片→明确确认→回读，隔离合成材料正路径已实测。当前配对补丁未提交/发布，详情与剩余边界见[唯一验收](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-08-core-234238-配对与-docx-来源)。

Core假期#233仍受人工审阅门且与最新main有6文件冲突；家庭/阶段合同也尚未合main。签名安装、TCC、原生材料采用、真实跨到期睡眠、真人教学质量未开始，不能借源码通过结案。公开`.56`、feed和真实教师根不变。

## 2026-10-08 截图复查当前状态

本节取代下文“家庭人物/阶段合同未实现”的旧描述，不把源码证据提升为安装验收。Desktop原分支`8fba506`上P0–P2追加修复保留为未提交改动：提醒的末端来源门、学生家校人物来源/审核、真实Core备课阶段只读消费者、时效/跨月/分页及文风收口。隔离生产源码页已在1440×900/800×900逐项实际操作；最后家校能力缺失只显示单条错误，`npm test`在末次小UI调整前为2217通过/9跳过/0失败，调整后定向4/4和类型/ESLint通过。证据详见[唯一验收](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-08-p0p2-截图复查)。

Core main已从当前pin`9ad3556`前进至`7bdee47`，含新材料选择、规划读视图、方法来源与DOCX片段合同；精确配对仍待。Core家庭和备课阶段在独立未合分支，只读checker/定向E2通过但不等于main能力。Core假期PR #233当前与main冲突且无人审，不能宣称后台节假日门已过。源码PR/CI/合入、Core人工门与新main配对、签名安装/TCC/原生采用/真实睡眠/真人教学质量依次留在本轮，不发新Release/feed，也不动公开`.56`安装。

## 2026-10-08 当前配对

P0–P2桌面源码由#315合入，Core #231由#316合入；随后main #232更新Runtime schema，本轮继续同步到精确`9ad3556`并接上传只读提案、当前来源重读与明确确认。源码全量2153/9/0、23项配对、lint/type/high audit及实际合成上传/取消/硬刷新/授权失败页面证据见[唯一验收](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-08-core-232-提案消费)。安装与原生确认按用户约定后置，没有发新包/feed。

Core假期后台#233已合最新main到`9891941`且CI37629587781通过，但Core要求人工审阅后合入，尚未消费。该门不使其他已交付项退回未开始；G5身份、真实阶段/子任务和真人质量欠项也不消失。

本轮Desktop #317已经CI37656835517通过并合入main `4bd4822`，源码`23286e5`；#232配对与消费源码交付完成，原生授权UI仍未验，Core #233的人审/消费仍待。没有构建或发布新安装包。

## 2026-10-07 P0–P2 与最新 Core 收口

本节取代下方“实施中”的当前状态，原条目与失败保留。原分支与改动均保留，P0消息/日程可靠性、P1前台时效/分页/资源和P2大图已有源码与隔离页面证据；Core已精确配对main #230 `0c2c72a`及Pi/PiDurable1.0.2，不只改版本数字。2130pass/9skip/0fail、完整closure15/15、真实私有host数学两阶段/预算/取消/断链分别记录在[唯一验收](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-07-p0p2-与-core-230)。最终源码`81b7bce`经CI37609659017双绿，Desktop #315已合入main `6dffa0c`；安装和发布仍后置。

| 原任务 | 当前状态 | 仍需的证据或合同 |
| --- | --- | --- |
| R14/R18/R20、R04/R09 | 隔离源码运行验收通过 | 安装版、真实提供商和真正升级独立后置；历史数据不按文本批量去重 |
| R03/R04/R05/R08 | 前台验收通过，后台部分实现 | Core假期后台独立修复与人工合入门；提醒改期/真实通知和安装偏好另验，不用隐藏绿条充当后台修复 |
| R06/R14/R15 | 源码运行验证通过，安装暂停 | 10/24原生宿主版本/权限进度41项及CUA隔离预览通过；真实签名/TCC/重启、App管理提示及冷端口恢复仍须新App实测 |
| R06/R16/R18 | 隔离源码运行验收通过 | 连接器只是现有目录/配置入口，未配置账号与执行权不随引用打开 |
| R10/R12/R17 | 学生大图与来源验收通过，人物关系部分实现 | G5身份/来源仍待Core合同；只展示原始家校接触，不从姓名/一次互动判定监护或好坏 |
| R22、Core #223–#230 | 源码/私有宿主配对通过 | 普通Pi scoped memory缺Core opaque绑定仍held；真实provider、安装与PDF可见性不借旧证据 |
| R19/R21 | 既有任务卡/右栏/文件有效，阶段合同未实现 | Core未公开真实阶段/父子run/总数，禁止虚构进度和子代理计数 |

公开`.56`、其`a84590c`Core与七键feed未改变；新源码未签名/安装/发布。原真实睡眠、真人质量、六领域Live和后置Windows安装、Univer、远程手机欠项仍保留。

后续main #231已读交接并配对到`93a1aea`，生产schema/双组件不变，带该精确根的全量2130/9/0与类型通过。该切片只是PDF可见文字研究诊断，不进入生产闭包，不放行未经核实资产；原#230页面证据不重命名。Core假期后台仍走独立人工合入门。

Desktop #316与CI37623902199已通过并合入main `a2c9af9`，上述#231配对交付完成。假期后台另在Core #233，源码`60e9010`；最终Core CI及人工合入门未过前不写入Desktop pin，不把独立Runtime通过当作已消费或安装。

## 2026-10-07 P0–P2 实施中

用户已授权先修P0–P2，再消费更新后的Core；下方“只审计”条目保留为此前阶段记录。本轮仍用原`codex/route1-core-a8fe471-20260926`，保留原计划改动，未重置、清理或另建Desktop分支。Core精确`a84590c`和SDK1.0.2未变，未操作正式安装或真实资料根。

| 原任务 | 当前状态 | 本轮具体证据与剩余门 |
| --- | --- | --- |
| R14/R18/R20 | 部分实现 | 真实Pi SDK复现1次发送/1条落盘/2个气泡，已按entry/request身份修复，不按文本去重；全套复审发现同会话跨窗口SSE grace和冷加载所有权回归，正在补验。新会话实际页首次发送在SSE冷编译5秒前置超时，未进入prompt；连接重试和完整未发内容恢复还未通过页面门。 |
| R04/R09/R20 | 已实现待验收 | calendar_add/import改用已有正式v1.2 intake；真实隔离Core验证同名三天分开写入、同日重放不增、待确认/日期未知、读回、真正Core重启保留和竞争写者拒绝；错误保留白名单且请求/操作绑定，无自动补录。模型文字和记忆回执不作为日历写入成功。 |
| R06/R14/R15 | 已实现待验收 | 原生身份含当前版本/路径/进程/bundle/签名团队，未知权限不伪报授权，更新有App管理前置提示。原生显示偏好按已验证隔离状态失败关闭；字节超限/旧备份/迟到读和跨页更改已修并复审。Cargo目标通过；安装版TCC和真正升级仍后置。 |
| R03/R04/R05/R08 | 已实现待验收 | 共用上海自然日规则、默认3天/0–365配置、历史保留、未来课次/运行中/未知日期、实际完成倒序、10条和完整分页；今天删重复输入，仅简报/接下来/工作判断，旧节日集中问一次。实际页配置7天刷新保留，15天显示36/恢复3天显示27、历史36；列表硬刷新位置和更多/历史URL还在最后页面复核。 |
| R06/R16/R18/R20 | 部分实现 | 5个资源入口已分别真实点开；四类真实引用已添加/移除/重添，老师输入与引用分开且刷新保留。新会话发送受上述SSE前置失败影响，成功发送/重载/跨会话和窄窗不得提前计通过。 |
| R10/R12/R17 | 已实现待验收 | 学习/成长记录术语和独立大图；1440/800实际缩放/平移/Escape/筛选保留、20→22加载、修订历史/并发拒写/重试保稿、同名隔离及参与者删除同步通过。家校接触仅显示原记录与身份待核实；原始Pi来源会话文件因合成ID缺失未验，安装另验。 |
| R04/R12/R17/R19/R21 | 部分实现 | Core已确认假期仍生成课前任务的负例已记录，前端不显示普通假期课不算后端解决；完整人物/G5关系及真实阶段/子任务合同缺口仍保留，留在随后Core配对范围，不做假计数、家长推断或自动外发。 |

隔离证据目录：`~/edupi-desktop-p0p2-canary-QgYYbX`；正常停止/复用同根一次，仅用一个Next服务和确定性loopback模型。新增材料经过正式Core intake及读回、PDF实际可解析，学习记录22条、互动11条、知识与Skill均为合成。`ui-copy-audit`已按页删装饰眉题/冗余说明和空容器，保留真实来源、日期、错误、授权后果和无障碍名称；文风通过不替代业务或安装验收。首次全量2046通过/15失败/27跳过的记录保留，修复后尚待最终全量，不把旧结果改写成通过。

## 2026-10-07 用户实测重新审计

- 用户提供v0.3.56截图并要求先梳理：消息重复、写入失败与权限状态、应用身份和更新授权提示、过期事务/排序/数量限制、假期课程、今天视角、AI协作资源与输入引用、图谱大视图/家长关系、ZCode流程与界面文风。只做问题审计与计划，不修改产品代码、不构建、不操作真实数据或系统开关；既有发布通过不代表这些用户流程通过。
- 新问题挂回R03/R04/R05/R06/R08/R09/R10/R12/R13/R14/R15/R16/R17/R18/R20/R21，不建立第二套执行账本；截图不转录学生资料到仓库。文风skill检查结果未通过；已定位前端日期排序、全量看板和按星期展开课程等静态缺口，重复发送与权限根因尚未运行复现，不能宣称已定位或修复。
- 优先顺序为会话/写入可靠性与权限身份 → 统一时效/节假日/分页及今天 → 协作资源和运行入口 → 学生/人物大图；文风删减贯穿每批。默认过期超过3自然日只收起前台、不删除/拒绝/完成，历史可找；每组前台10条，父母身份核实与关系观察分开，Core仍拥有唯一对象与调度状态。[具体问题与验收](2026-10-04-desktop-teacher-workflow.md#2026-10-07-用户实测问题)。

## 2026-10-07 R23 发布检查点

- 用户授权三平台构建并发布、安装验收后置。`.56`精确源码`6d8e696`的全平台构建`37521682413`、发布`37527490223`通过，[正式Release](https://github.com/Intellinfinity/edupi-desktop/releases/tag/v0.3.56)及七键feed已公开；本机九资产摘要、四份更新签名/篡改负例、匿名Raw/API路径通过。任务卡、右栏及文件整合已进入正式下载版。
- R23的**发布**已通过，**安装与实际升级**仍未验；原生工具实际锁屏，唯一正式安装仍`.45`。完整教师闭环、真实睡眠、内容质量与六领域Live不据此补勾。Core保持`a84590c`/SDK1.0.2，#223/Durable、Univer和远程手机仍分别待办；旧Mac资产完整保留，证据见[唯一账本](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-07-v0356-三平台正式发布)。

## 2026-10-06 任务卡与文件右栏

- 原R01/R02/R04/R18/R20的前三项呈现整合已完成源码和开发页验证：仅按真实任务Session绑定显示卡片；统一任务详情与文件预览位置；列表按实际artifact ID/路径去重，计划交付不算文件。教师新看板操作优先于历史状态，任务切换清除旧右栏，暂缓保留只读文件与输入草稿。
- 隔离开发页完成两任务切换、键盘、1440×900/800×900、两份Core草稿、续聊绑定、右栏审核暂缓和重载恢复。证据与失败记录见[唯一验收](../acceptance/2026-10-05-pi1-a1-risk-verification.md#2026-10-06-任务卡右栏与真实文件)。sharp高危已用0.35.5补丁处理，最终1982 pass、27 skipped、0 fail、类型/lint/高危审计通过；[CI 37487513876](https://github.com/Intellinfinity/edupi-desktop/actions/runs/37487513876)双绿，PR [#308](https://github.com/Intellinfinity/edupi-desktop/pull/308)合并为 `c4bde1545553d774b5f139a603e589fa7d7738e6`。
- 此项不替代A–D全部验收、安装版、真实跨到期睡眠或真人教学质量。Core仍为`a84590c`，Pi/PiDurable1.0.2；新Core阶段/子任务合同、Windows、Univer与远程手机继续后置。正式安装仍`.45`，既有`.54` Draft保留，本批不构建或发布。

## 2026-10-06 签名包与 ZCode 参考

- 用户“先构建”已完成：`.54`源码PR #305合并，签名run `37408179317` 成功；最终DMG摘要、App/DMG签名、Gatekeeper和包内Core身份本机核验通过，交付包保留在持久检查点。只读挂载后已卸载，正式安装仍`.45`，Release仍Draft。[完整证据](../acceptance/2026-10-05-pi1-a1-risk-verification.md)。
- 用户提出学习ZCode，已核对官方开源仓库、Apache-2.0/NOTICE及时间线、右栏、产物恢复源码。参考项挂回原A/B/C；后续前三项源码与开发页状态已由本文顶部取代，真实阶段/子任务计数与恢复操作仍须Core合同支持。[评估与最小范围](2026-10-04-desktop-teacher-workflow.md#2026-10-06-zcode-参考评估)。

## 2026-10-06 恢复 macOS 构建

- 用户要求先构建，`.53` attempt3实际获得runner；测试/类型/lint通过，新披露的source-map-js高危使审计门失败。锁文件已最小更新至1.2.2，审计无高危/严重项，正常PostCSS映射与异常偏移拒绝验证通过。剩6低危、3中危仍记录，不强制升级。
- 新候选 `.54` 保留Core `a84590c` 和Pi/PiDurable1.0.2，只构建macOS并核验签名资产；`.53`身份不覆盖、正式`.45`不替换、公开feed不推进。[证据与边界](../acceptance/2026-10-05-pi1-a1-risk-verification.md)。

## 2026-10-06 安装交互与任务分叉收尾

- `.52` 已用 Codex 原生工具完成单班G1→两稿→修改保存/取消→暂缓→跨入口只读历史、续聊、分叉、App重启、安全模式对话与按钮恢复正常模式。Core attempt=1、备课调用1次、审核1条保持；合成模型不算真人教学质量。详见[验收记录](../acceptance/2026-10-05-pi1-a1-risk-verification.md)。
- 修复任务内分叉丢失路由task的缺口：保留明确任务，自动重绑以抽屉任务和即时路由为准。两任务页面、行为回归、独立复审和CI `37363398268` 通过，PR #302合并为 `42dec58`。`.53` 签名run `37363416800` 两次因未分配GitHub runner失败；attempt2的macOS job未执行任何步骤，Draft `404064845`资产0。按约定暂停心跳，安装补验为外部阻塞。Core精确 `a84590c`，Pi/PiDurable 1.0.2不变。
- 公开 `.45` 已恢复；173项资料中172项一致，仅既有飞书错误日志变化，业务与模型配置保持。真实跨到期睡眠、真人质量、第三方插件安装过滤和公开更新分别欠证，不将A–D或路线1整体标完成。

## 2026-10-06 macOS 原生安装验证

- 实际 `.52` App 已完成隔离冷启动，Core `a84590c` bundled/ready、双组件与 schema 匹配；原生窗口和安装服务都只见合成根，G1/G2/G3 关闭。原生工具可以操作 EduPi，当前未验交互的阻塞是后续再次锁屏。
- 生成、审核、续聊、Safe Mode 和安装版重启尚未执行完，不能标记路线 1 全部完成。已从摘要与签名核验通过的官方包恢复 `.45`，保留 `.52` 标签/候选、合成根与证据；真实教师业务文件和模型配置保持。临时 App 备份不完整的原因尚未确认，回退介质已改放持久目录。[本轮证据与恢复入口](../acceptance/2026-10-05-pi1-a1-risk-verification.md)。

## 2026-10-05 Pi 1 与 A1 风险验收

- **最新结果：** 页面发现并修复“暂缓已写入却报失败”的 Core 快照错配；Core [#222](https://github.com/Intellinfinity/edupi/pull/222) 经 CI `37275916396` 合并为 `a84590c`，Desktop pin/双清单摘要已对齐，schema 和 Pi/PiDurable 1.0.2 不变。真实页面再点暂缓返回 200、记录一次、只读回看及拒写通过。工具关闭的冷恢复/分叉/分支导航和迟到 UI 请求覆盖也已修，原会话实际服务重启后仍关闭。
- Desktop #298 经最终 CI `37281657664` 合并为 `bffbd91`。`.52` macOS Draft CI `37281905644` 成功；DMG 下载摘要、App 严格签名、App/DMG Gatekeeper、内嵌 Core/SDK 独立核对通过。安装交互仍被实际辅助功能 `permission_denied` 阻断，本机 stapler CloudKit TLS 复核失败单列；候选不发布，正式 App/feed 仍 `.45`。
- 历史缺证拒绝、旧版拒读不破坏、同根完整备份恢复，以及 G2 有限真实模型→审核修改回读→去重/停止/重启保留已取得分层证据。详情与失败记录见[本轮验收](../acceptance/2026-10-05-pi1-a1-risk-verification.md)。G2 证据属于服务与合同消费者，不能当作安装或真人质量。
- `.51` 签名构建在最终 App CloudKit 核验断网，整次 CI 失败，下载也曾中断；没有安装或发布。源码修复改用新 `.52` macOS 候选；`.51` 资产不覆盖，正式 App/feed 仍 `.45`。桌面控制权限实际失败，已请求恢复，不能写成安装通过。
- 用户本轮要求先解决 Risk 和 Unverified，解除本批“运行验收后置”的限制。沿用当前分支和 A1/B/R22 编号，验证历史缺证拒绝及文件保留、旧版拒读与完整备份恢复、实际页面、有限真实模型调用和 macOS 签名安装。Windows 安装、Univer 与公开发布继续延期。
- 基线为 Desktop `0972f4f`、Core `fb2bb9f`、Pi/PiDurable `1.0.2`。已有代码 CI 复用；准备新版本 `0.3.51` 的 macOS-only Draft，不覆盖旧 `.50` 资产。隔离运行仅使用合成材料，默认关闭 G2/G3/G4，启用试用须遵守 Core 既有许可。
- 本轮状态为验收进行中，尚未据此勾选产品通过。当前公开 App 与 feed 仍为 `.45`。先建立新的真实资料只读指纹，安装时保留原 App 并于验后恢复；不沿用已不存在脚本的旧摘要。

## 2026-10-05 A1 暂缓草稿只读回看

- 在 Pi 1/Core 配对风险修复后继续原 A1。Core [#220](https://github.com/Intellinfinity/edupi/pull/220) 的 `22a9f19` 从已合并 `4f0bab6` 开发，不改执行候选许可或新增状态库。明确教师暂缓、真实同次完成记录、当前来源与文件完整性全部通过后才允许回看；系统 hold、撤回、跨范围、未知 stale 或缺原始完成记录继续拒绝。
- 已实现的读取合同：正文与 preparation 索引行的 `access` 为 `editable` 或 `read_only`，只读修订返回 `artifact_read_only`。任务保持 held，work-case 只加入 Core 核验过的同组产物 ID。calendar 来源快照使用显式无产物输入避免递归；读取本身不恢复任务、不扣预算、不运行模型、不写账本。
- 既有 reconciliation 为有资格的完成草稿记录 `held_review_revision`；来源失效或审核变更清除此证明。旧无 transition history 的推导记录携带 `transition_history_inferred`，不能被保存后升级成真实完成证据。兼容旧记录不等于已验明旧 Core 降级；安装回退继续后置。
- Desktop 正文读取必须有有效 access；只读隐藏编辑、保存、恢复和 AI 修订入口，历史仍可查看。编辑途中变只读保留可复制的输入，只有明确“放弃修改”才清除。任务列表显示“只读”，不把暂缓改写成已确认。
- 工程证据：Desktop 四份定向测试 23/23 通过，追加两类冲突后只重跑编辑器 11/11 通过，TypeScript/目标 lint/diff 检查通过；Core 隔离文件读写、来源失效、旧证明拒绝、calendar 与 work-case 投影、writer/manifest 检查通过。独立复审发现并修复推导历史误获资格和返回按钮暗含丢稿两项 P2。交付与合并：[Desktop #297](https://github.com/Intellinfinity/edupi-desktop/pull/297)；代码 `cc750b1` 的最终 [CI 37237061458](https://github.com/Intellinfinity/edupi-desktop/actions/runs/37237061458) 质量与 Rust 审计双绿，后续只补本账本。状态为**源码已配对、代码检查通过、产品验收后置**；真实页面、跨入口安装流程和真人验收均未执行，不据此勾选 A1 产品验收。
- Core 首轮 CI `37230192277` 在既有异常投影输入测试失败；`22a9f19` 恢复数组与空项保护并加负例。[CI 37231393002](https://github.com/Intellinfinity/edupi/actions/runs/37231393002) 双绿后，主线新合并 #221 `cce31e0` 导致生成清单冲突；已在原分支合入为 `a7f591d`，四处冲突重算解决，最终 [CI 37233969057](https://github.com/Intellinfinity/edupi/actions/runs/37233969057) 双绿。#220 已合并为 `fb2bb9f8caa1b9633ea9954ca8fdde168856754f`，Desktop 精确 pin 和双清单已同步，Core Git/文件/依赖闭包及 schema 静态核对通过。
- Runtime/Desktop component manifest 为 `6926a207465b53c1101a20e2ebe46cfb9d321add41fa1492be2d815dcc0e4f37` / `4cbd73946f3af1becbd8ac4b27baa99190405a274b2694b438ff1f539943f834`。SDK 仍是 1.0.2，schema 与 fixture 不变；新教学 Durable 私有试点继续不从 Desktop 启用，`d23de57` 的启动边界负例通过。Desktop 只读消费者 `89892b7`、样式 `2ff9384`、配对 `cc750b1` 均由 #297 交付；主线 Pi1 配对已单独合并，正式 App/feed 未更新。

## 2026-10-05 Pi 1.0.2 与 Core #218 对齐

- 用户要求先消除 Core 适配落后与已有风险，再继续 A1。已核对 Core `main` 为 #218 `8d0bcdfaf08e529e453c44e71096942b664bddb7`，Pi/Chord/PiDurable 精确为 1.0.2。Desktop 原 0.84.1 正在迁移会话管理、分叉、空工具资源隔离与标题上下文；保留所有已有提交和未提交改动。
- 上轮 G2 只读分支已合入 #218 的源码，保留 checkpoint 恢复、只读状态与默认关闭的 Durable；独立 Bridge 合同编译 TS2339 已通过局部类型修复关闭，wire schema 没有为类型修复改变。Runtime/Desktop 清单按合并后代码重算。
- 依赖已干净安装并移除旧 Pi postinstall 替换器。兼容清单增加 `core_sdk`，发布校验与 Core 打包入口检查 Desktop SDK、Core SDK、Durable 版本及固定 bundle 摘要，防止后续只改 pin 留下旧 SDK。Durable 仍由 Core 单一写者持有，Desktop 不另建执行库或自动打开行政试点。
- Core [#219](https://github.com/Intellinfinity/edupi/pull/219) 在 [CI 37225328980](https://github.com/Intellinfinity/edupi/actions/runs/37225328980) 质量与原生安全检查通过后合并为 `4f0bab6eb339944c0354d03e7bdd7b008a4866cf`。Desktop 已整体更新精确 pin、Bridge schema/夹具及两份清单，取代下文“新字段未配对”的状态。Runtime schema 为 `5d7080f2…`，Runtime/Desktop 清单为 `a9b0da22…` / `8cee54a6…`；实际 Core Git 身份、文件与依赖闭包只读核对通过。
- 本机工程检查：干净 `npm ci` 审计 0 漏洞；SDK 安全与对齐门、Core 新合同审核回读、受影响 C1/跟进组件测试通过。Pi 1 会话定向组 62/62，后续缓存与分叉保存失败修复后重跑相关 22/22；TypeScript、目标 lint、发布版本清单和 diff 检查通过。使用临时数据、内存 provider 或纯函数，没有真实教师配置和外部模型调用。Core 依赖单测曾误包含一次本地 HTTP 请求，已记在其检查记录，不能写成本轮完全未跑 HTTP。
- 风险修复包括：上轮合同 TS2339、Pi 只读状态赋值、主题新增必需颜色、同模式重载仍取旧扩展代码、分叉首写失败后的旧会话注册键。新 SDK 会话历史使用 SessionManager，工具全关使用官方 hook 和资源隔离，保留用户消息前分叉语义；Durable checkpoint 不代表发布或审核完成。
- Desktop [#296](https://github.com/Intellinfinity/edupi-desktop/pull/296) 已合并为 `0ec80644ffb15b0ebb89a9aec249543e64ae8eda`；最终 [CI 37229711216](https://github.com/Intellinfinity/edupi-desktop/actions/runs/37229711216) 质量与 Rust 审计通过。前两次 CI 暴露的 G1 夹具缺 G2 开关模拟及两处 VM 测试变量 lint 错误已修，不改生产门禁。状态为**源码配对已合并、产品验收后置**，已继续 A1。
- 页面、真实模型、教师流程、睡眠/通知和安装验收继续后置，不启动 Windows 安装或手动试机，不改真实数据根、模型配置、launchd 或正式 App/feed。后续每轮 Core 适配先核对远端 main、SDK 锁版本、schema 与两份组件清单；版本门校验用于阻止混搭，不代表会自动启用 Core 新试点。

## 2026-10-05 G2 只读合同增量

- **已实现待配对与验收**：Core 独立源码分支 `codex/core-g2-read-projections-20261005` 的 `d48089e` 从已合并 #217 `00d05a1` 起步，为公开跟进增加 `next_step`，为 `owner_read` 增加 G2 剩余预算和执行记录。预算复用现有签名调用账本，最多 4 次；执行投影只读当前 owner 的已验证账本，不触发恢复、重排、模型调用或写入。缺文件/损坏为不可用，来源失效或无法证明分别为 historical/unverified，不公开 input、draft、permit 或路径。
- Desktop 在原分支准备可选字段消费：有公开下一步才显示/允许编辑，修改使用现有 CAS 并核对回读；旧 Core 缺字段时写入前拒绝。预算缺失或未核实时显示未知；执行记录按授权过滤并折叠展示，停用后仍可读，claimed 不称正在运行，历史完成记录不称当前草稿。
- **配对与交付边界**：Desktop 正式 pin、冻结 schema 和两份组件清单仍指向 #217，不提前指向未合并 Core。Core 新合同需要 Bridge 1.1/Runtime v1 schema 与 hash 同步；待 Core 合并后才能整体 repin。Core PR 会自动启动 Windows 任务，本轮按用户后置要求只保留源码分支，不创建 Core PR、不自动合并、不修改 CI 门禁；Desktop [#296](https://github.com/Intellinfinity/edupi-desktop/pull/296) 保持 Draft。
- 本段取代下方“字段尚未实现”的源码状态，不改变其“已合并 Core 尚未提供”的事实。仅做必要的纯函数/VM/隔离文件单测、编译、定向 lint 和代码复审；运行、页面、E2、模型、安装与真人验收统一后置。正式 App/feed、真实数据根、模型配置、launchd 未动；A1 暂缓产物只读和其他原欠项仍保留。

工程证据环境为 macOS arm64 / Node 22.23.1。Desktop 预算/执行代码 `d28e61e`：`lib/edupi-proactivity-runtime.test.mjs`、`lib/edupi-proactivity-client.test.mjs`、`components/EduPiProactivityCanary.test.mjs`、`app/api/edupi/proactivity/route.g2.test.mjs` 与 `route.rollback.test.mjs` 的定向单测通过；覆盖同一次只读、G1/G2 预算隔离、停止后记录保留、来源缺失不伪空队列及未知/耗尽/历史状态。`tsc --noEmit`、目标 ESLint、diff 检查通过。新 Core 组合器输出接 Desktop 边界的内存合同检查通过，不含真实服务或模型。Core 的两个新增隔离文件单测、原 G1 预算回归、Bridge/Runtime schema、fixture、writer matrix、两份清单静态重算及项目 typecheck 通过；[Core 检查记录](https://github.com/Intellinfinity/edupi/blob/d48089e/docs/loop/2026-10-05-g2-read-projections.md)保存命令与完整哈希。

Desktop 下一步编辑代码 `43864d3`：`node --test components/EduPiFollowUpReview.test.mjs lib/edupi-follow-up-review.test.mjs components/EduPiC1Review.test.mjs` 的初始合同/VM 检查通过；复审修复后只重跑受影响的两份组件测试，25/25 通过，目标 ESLint 与最终 `tsc --noEmit` 通过。同 ID 后台更新会保留两个输入并阻断旧基线提交；显式取消重开后只发送教师改过的字段。提交中禁止再输入，失败后解禁。旧 Core 的 nextStep 写入仍在 dispatch 前拒绝。

额外检查失败单列：Core 独立编译 `contracts/edupi-bridge-v1.1.ts` 报既有 `legacyTimetableCommand.properties.slots` 的 TS2339，未在本增量修复；项目 typecheck 不覆盖这项，不能替代它。独立复审发现并修正了同 ID 编辑被新 CAS 重基线、选定 grant 下无归属记录被误过滤为空、两处旧派生哈希断言，最终未见剩余 P1/P2。没有删除门禁或将未运行的 daemon/传输测试计为通过。Core `d48089e` 已推普通源码分支且无 CI run，Desktop 增量沿原 #296 Draft 交付；没有新建 internal 仓库或替代 Desktop 分支。

## 2026-10-05 Core #217 源码适配

- 当前实现消费 Core `00d05a1ecb8f4bbc461305337b7059a02e757b69`，取代下方 #216 的配对现状。Runtime/Bridge/课次 schema 和 12 个公开命令不变；Desktop/Runtime component manifest 分别更新为 `fd150b8384542e84333f5a12924f09b5190de34a831f5b950f0b225c18b01269` / `356666c4a97417aebf1b98eb6f4948f0b79bbe02298acd5d791a2c54d61fd018`。CAS 同步 Core 的即时唤醒时间归一化与 decision 稳定排序。
- **已实现待验收**：G2 私有配置/停止标记/授权与 G1 独立；仅隔离标记且非 Windows 可明确启用数学跟进，7 天、Core 持久预算最多 4 次。模型请求复用现有私有 IPC 与隔离 worker，Core 工厂保留提示词和结果校验，凭据不进入 Core 子进程。G1 行为/12 次预算、G3/G4 默认关闭及外发禁止不变。
- **已实现待验收**：同一普通消息在两域分别绑定独立来源与捕获 ID，仍由同一 session 撤回账本管理。G2 直接把捕获的 message_ref 交给 Core enqueue，不在 Desktop 解析学生、生成事实或另建 scheduler；queued/replayed 不代表生成完成。
- **已实现待验收**：消费公开 follow_up review target，提供摘要、观察依据、当前版本审核与独立价值反馈；不伪造 G1 文件/workCase。旧审核回包不能清空另一对象草稿，historical/unverified 反馈不能标为当前“已评价”；跟进计数、冷加载和已审核详情入口已接入。
- 实现提交按合同、授权/模型、消息及消费者分为 `7855956`、`48bdb92`、`e9e4960`、`c76f48d`。仅进行了必要合同、假传输/组件单测、定向 lint、TypeScript 与独立代码复审；未跑 App/浏览器、Core daemon、实际模型、E2、全套、CI、打包或安装。审查发现的回包和反馈来源竞态已修复并有先红后绿的回归。新配对没有借用旧安装证据。
- Core 仍未公开 G2 的逐执行状态、剩余预算和 next_step 回读。Desktop 返回/显示预算未知，不提供缺失字段的编辑，不读取私有 store 补数；A1 暂缓只读仍未实现。启用新 observation-only 私有格式后，回退必须保留兼容 Core 并关闭 G2，或恢复启用前备份，不能直接用旧 Core 覆写同一数据根。
- 本节是源码实现记录，不是验收完成；[Desktop PR #296](https://github.com/Intellinfinity/edupi-desktop/pull/296) 为 Draft，主线合并、整体 CI 与产品验收分别待后续执行。正式 App/feed 仍为 v0.3.45，真实数据、模型配置和 launchd 未修改。

## 2026-10-04 执行顺序调整

- 用户明确要求先完成 Core 适配，交互、端到端、安装和真人验收统一后置。本轮只进行必要合同单测、静态检查与代码复审；不启动验收 App/模型，不打包，不触发 Windows 构建或测试。
- 当前消费 Core #217 `00d05a1`：精确 pin/两份清单与 CAS 身份规范化；G2 独立默认关闭的启动、授权、模型通道；已捕获消息交给 Core 入队；公开 follow-up 草稿摘要、审核与反馈消费。G1 原范围/预算、G3/G4 默认关闭与外发禁止保持。
- Core 暂未公开 G2 逐执行状态/剩余预算和 `next_step` 回读，本轮不读私有账本补齐，不把入队等同完成。A1 暂缓产物只读合同仍是独立 Core 前置；历史验收记录不改写成新配对已验。

## 2026-10-04 Core #216 配对

- 本日收尾远端 Core main 已推进到 `17abf51`，原 `22bf414` 的“最新 main”记录由本段取代。Desktop 已更新精确 pin、Runtime/Desktop 两份组件清单；独立核查确认仅依赖安装、安全检查/清单和日期夹具变化，业务模块、IPC/桥接/课次 schema 与 12 命令不变。新配对 20 项合同检查、隔离备课/来源失效/重启去重闭环、全量 Node 1849 通过/26 既有跳过/0 失败、TypeScript 与发布组件校验通过。见[配对验收](../acceptance/2026-10-04-core-216-pairing.md)。
- 状态是源码/隔离服务已验，未打包、未安装、未公开发布；正式 App/feed 仍 v0.3.45。A1 暂缓只读、完整 A4、B 剩余入口和 C–D，以及真实睡眠、真人质量、六领域 Live 原欠项保持；#216 不构成这些能力的新验收。
- 交付/合并记录：[Desktop PR #295](https://github.com/Intellinfinity/edupi-desktop/pull/295)。最终代码 `6fdbfb7` 的 [CI 37205247426](https://github.com/Intellinfinity/edupi-desktop/actions/runs/37205247426) 全绿，后续仅补本验收记录；发布与新安装验收未执行。

## 2026-10-04 桌面教师工作流优化

- 用户同意按“任务/草稿 → AI 协作 → 今天/提醒 → 设置 → Office 呈现 → 受控连接器”的顺序推进。详细范围、源码文件、失败分支和验收标准见[实施计划](2026-10-04-desktop-teacher-workflow.md)，沿用原 R01/R02/R04/R13/R18/R19/R20/R21/R23，不另起重复模块。
- 首批围绕“上传数学材料 → 自己提出要求 → 阅读/修改草稿 → 审核 → 从任务或对话找回”。暂缓后的产物回看有 Core 合同前置，不能只改 Desktop 绕过；任务详情数量修正已随 [PR #293](https://github.com/Intellinfinity/edupi-desktop/pull/293) 合并。正式版仍 v0.3.45，源码/页面/签名安装/发布分别记录。
- 当前为**首批部分实现，A3 核心编辑流程源码与页面通过**。`023b5c2` 修复读取失败无恢复入口、保存后预览版本陈旧和刷新索引导致退出受管编辑器；真实 Core `22bf414` 的隔离页面已走完修改、取消、历史恢复、冲突保稿与明确重存、服务重启读回。读取 503 后重试、索引暂缺仍保留对象身份及切普通文件清除编辑状态均通过。两种窗口实测、边界和证据见 [A3 验收](../acceptance/2026-10-04-preparation-editor-recovery.md)。A1、完整 A4 与 B–D 仍未完成，不把局部编辑通过算作整个教师工作流完成。
- A3 已经 [PR #294](https://github.com/Intellinfinity/edupi-desktop/pull/294) 合并为 `ade8b40`，[CI 37202667865](https://github.com/Intellinfinity/edupi-desktop/actions/runs/37202667865) 通过。继续 B 实测发现已准备任务的 GET 会自动跳走，阻碍“开始协作”；`ae8b42f` 将跳转限于教师主动发起的准备，同时移除教师界面的旧内部层级条与 Session 哈希，并修复窄窗工具图标遮字。材料、任务、产物三入口完成实际合成发送和会话回读；B 仍部分验收，其他入口和失败分支欠项保留。
- Windows 构建/安装/排查、远程手机与学校部署后置；Univer 暂不接入。保留原真实睡眠、真人质量及六领域 Live 欠项，不以桌面优化取消安全和发布门。A–D 完成后集中进入新 macOS 候选验收，本批不打包、不替换正式 App。

## 2026-10-04 依赖安全与同步修复

- 9 月 30 日至 10 月 3 日的 npm 审计红叉已本地复现，计 12 项依赖告警；修复后标准 `npm audit --audit-level=high` 为 0 漏洞，不改门槛或添加豁免。Next/ESLint 配对更新到 16.3.8，Undici 8.10.2，OpenConnector 的 Nodemailer 10.0.10；Pi SDK 保持 0.84.1。为其 shrinkwrap 增加窄范围安装补丁和实际加载版本检查；Next lint 的无补丁 braces 链通过小型目录匹配适配器移除，所有原 lint 规则保持。实现说明见[依赖补丁](../security-dependency-patches.md)。
- 上游同步仓库改为 `Intellinfinity/edupi-desktop`，增加只检测的手动验证入口，不自动合入上游代码。另修复 15 项历史测试的到期时钟：固定测试时钟在 fixture 日期，生产授权逻辑不变。全量 1858 项中 1832 通过、26 既有跳过、0 失败；TypeScript、lint、workflow actionlint、版本清单通过。包内无 WebView Core 冷启、连接器目录/Console 及执行拒绝验证通过，包内实际库版本也已核对。
- 本次依赖与同步修复为**源码与包内验证通过、已合并、未发布**。[PR #291](https://github.com/Intellinfinity/edupi-desktop/pull/291) 合并为 `3f1c5f7`；修复提交 `6c82e87` 的 [CI 37138282482](https://github.com/Intellinfinity/edupi-desktop/actions/runs/37138282482) 在 Ubuntu / Node 22 上通过 npm 审计、干净安装后的实际依赖树、针对性回归、全量测试、TypeScript、lint 和 Rust 审计。首次 CI 暴露的 Pi 安装清单与实际补丁版本不一致已修正，没有删除检查或降低审计门槛。
- [上游检测 37137387704](https://github.com/Intellinfinity/edupi-desktop/actions/runs/37137387704) 在 `701e73c` 上通过；`detect_only=true` 下 prepare / publish-review 有意跳过，未创建上游合并提交或 PR。本轮不重新构建 Windows 安装包、不改 Core pin/真实数据根/launchd；本机和公开 feed 仍 v0.3.45，尚未为此变更生成新的签名候选，不能把源码依赖修复宣称为正式安装升级完成。路线 1 的真实睡眠、Windows 和真人质量验收状态不变。

## 2026-09-29 v0.3.50 代码收尾

- 路线 1 保持部分验收。PR #287 已合并为 `6eb1cad`，v0.3.50 macOS 签名、公证与安装实测已验证审核刷新、synthetic 反馈、重启保留、用户真实系统通知点击续聊及草稿隔离。9 月 30 日到期后 21 秒自动生成 4 草稿，后续自动检查不重做，但系统日志没有跨到期睡眠证据，睡眠恢复仍未验。本轮已退出隔离进程并恢复公开 v0.3.45，心跳暂停，证据/候选保留。Windows 验收延期，候选未发布，六领域 Live 与真人价值不宣称通过。详见[验收记录](../acceptance/2026-09-26-route1-core-a8fe471-installed-loop.md)。

## 2026-09-29 路线 1 当前状态（取代下方临时安装状态）

- v0.3.49 已完成三平台签名 Draft 和 macOS 隔离正式安装实测；单班草稿、站内续聊、任务审核暂缓、synthetic 反馈及重启保留均有证据。系统通知实际点击、跨到期实睡和 Windows Safe Mode 安装仍缺，任务详情遇 409 后缺直达刷新。状态为**部分验收**；#287 与 Release 均 Draft，公开 feed 仍 0.3.45。完整证据及失败路径见[路线 1 验收](../acceptance/2026-09-26-route1-core-a8fe471-installed-loop.md)。
- 本轮测试结束已停止隔离 G1 App 进程/本机模型桩，并把唯一 `/Applications/EduPi.app` 恢复为签名 v0.3.45；0.3.49 DMG/备份及隔离 Core 数据保留，真实教师根与模型/认证配置 9 项摘要不变。下方关于 0.3.49 “当前临时安装/active”的文字是历史中间状态，不代表本轮收口。

## 2026-09-29 路线 1 签名安装现状（取代下文旧候选状态）

- v0.3.49 签名 Draft run `36525542297` 全绿且 Mac 公证/装订通过；唯一 `/Applications/EduPi.app` 暂时为该签名候选，公开 feed 仍 0.3.45。隔离单班的课表/PDF/确认摘录及合成周次已在安装版触发后台 4 份草稿；站内提醒续聊和同任务 Session 两条消息持久回读通过。来源冲突导致旧草稿 stale，页面明确保留原安排后第二次生成；来源稳定后不再重复。真实教师根与模型配置 9 项摘要保持。详见[实际验收](../acceptance/2026-09-26-route1-core-a8fe471-installed-loop.md)。
- 状态仍为**部分验收、未发布**：签名版任务详情审核连续遇过时快照，只能经“今天”刷新后写入暂缓；签名版价值反馈尚未记录。原生通知账本有 delivered，无点击；跨到期真实睡眠未验；Windows 预览 `36525434938` Safe Mode 隔离启动没有 Core 状态而失败。用户优先 macOS，Windows 安装验收延期，不降级发布门。#287 与 Release 均继续 Draft。
- 后续签名版已通过任务详情写入 1 条 synthetic 价值反馈，普通退出/冷启后 4 份草稿、同任务 Session 与 2 条消息、反馈均重读保持，稳定来源没有再次模型调用；这取代上条“反馈尚未记录”。仍缺系统通知手动点击、真实跨到期系统睡眠、任务详情过时快照的一步刷新、Windows Safe Mode 运行门和最终 PR/发布。Mac 自动锁屏阻断剩余 UI；测试根 G1 仍只在精确班科内 active，外发关闭。

## 2026-09-29 路线 1 状态（取代下文旧候选快照）

- Desktop `1b614ee` 精确配对 Core `22bf414` 且 G1 默认关闭；macOS 未签名隔离 `.app` 完成真实任务审核拒绝、Core 回读和审核详情反馈入口的合成写回。发现并修复 canary 反馈误记为真人的壳→服务信任边界；旧测试根的一条误标记录不计入价值验收，新记录和干净包内 E2 均强制 `synthetic`。重复点击已评价任务不再写新记录。状态为**已实现待正式安装验收**，不是发布完成。
- 同一 G1 精确 grant 下，学生跟进、课后复盘、校历行政、家校沟通、安全隐私的合成消息均被 `domain_out_of_scope` 收住，未建 Goal/外发；状态为**安全 hold 的服务级证据**，不是五域 Desktop Live 已实现。G2/G3/G4 Live 默认关闭，G5 关系/材料/课次及学期归属仍须核实。
- #287 仍 Draft，最新预览 `36440865994` 因 Windows 安装脚本清理失败而非全绿；已改精确进程树清理，待 CI 复测。用户本轮要求 macOS 路线 1 优先、Windows 安装验收延后；不降低 CI 和安全门，也不将 Windows 项勾为完成。正式签名/公证 v0.3.49、唯一安装副本、真实跨到期睡眠和本版系统通知点击仍未验。详见[逐项验收](../acceptance/2026-09-26-route1-core-a8fe471-installed-loop.md)。

## 2026-09-28 路线 1 最新门禁（取代下文旧候选快照）

- 最新包内与未签名 Mac canary 已在 Core `22bf414` 上验证班级编号/课次时间/材料同范围绑定，1 次后台调用生成 4 份内部草稿；停用暂停 grant 且草稿可读，真实 9 项教师文件摘要不变。合成图标不支持数学内容质量验收，Mac 锁屏阻止新包教师审核 UI。并行预览 `36434622199` 的 Windows 原生守护与 NSIS 成功，安装脚本因同路径测试进程残留在正常模式阶段停止；已修精确清理，最终新 pin 仍须再跑 Windows Safe Mode 正向安装。详见[验收记录](../acceptance/2026-09-26-route1-core-a8fe471-installed-loop.md)。
- Core [#215](https://github.com/Intellinfinity/edupi/pull/215) 已在 Windows/质量 CI 双绿和独立复审后合并 `22bf414`；Desktop v0.3.49 精确更新 Core pin，Runtime schema 仍 `8b4d701c…`，Runtime/Desktop 清单为 `4c21528e…` / `351d8fd6…`。同名双班的课表 ID、材料范围和旧无编号投影已加安全回归；教师页面新增明确班级编号与课次时间绑定，尚待安装版操作。#287 仍 Draft，当前并行预览 `36434622199` 仅检验上一提交的 Windows 私有状态句柄修复；最终配对需另跑三平台 CI、签名安装与六领域逐项验收。下条旧 #214 pin 仅是历史。
- [预览 `36416523796`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36416523796) 质量/Mac 包成功，Windows 私有状态守护 2 项句柄共享测试失败而阻止 NSIS；已改为持有数据读取权限以参与 NT 共享校验，下一次 Windows CI 未通过前 G1 仍关闭。Mac 未签名 UI 另揭示课表只存班名、没有稳定班级编号，主动备课候选为 0；现补显式班级编号/上课时间/时区及材料同编号选择，待安装版重验。详见[路线 1 验收](../acceptance/2026-09-26-route1-core-a8fe471-installed-loop.md)。
- Core [#214](https://github.com/Intellinfinity/edupi/pull/214) 已通过 Windows/质量 CI 并合并 `748f9b5`；Desktop v0.3.49 已精确 pin 相同 commit、Runtime schema `8b4d701c…`、Runtime/Desktop 清单 `ef1dbede…` / `80d26d1a…`。本机包内闭环新增停用后草稿读取和教师手工修订 revision 2 回读，原有 4 产物/1 模型调用/审核/合成反馈/重启去重继续通过；新 Windows 根 admission 保持 G1 默认关闭但允许停用后 Core 读回。#287 仍 Draft，v0.3.49 正式 CI/签名安装、Windows 正向安装流程、真实跨到期睡眠与五个非 G1 领域 Desktop 消费仍未完成；不能将 staged 证据当正式版验收。
- v0.3.48 的三平台签名 Draft 与 Apple 公证作业全绿，macOS 隔离正式安装版验证了通知真实点击、同任务续聊/会话持久、正常/Safe Mode 重启和真实教师文件摘要不变；但安装版材料暂存目录误放在 Core 根内，被安全边界拒绝，因此 **Draft 不发布**，唯一正式 App/公开 feed 保持 v0.3.45。v0.3.49 代码已将 canary 状态移出 Core 根，未签名本地 `.app` 跑通材料 intake 和 1 次模型调用生成 4 份内部草稿；受管草稿正文读取和 Windows 停用后根 admission 的缺陷正由独立 Core/Desktop 修复，正式签名安装、Windows 正向链、真实跨到期系统睡眠及六领域尚未通过。细节与证据见[路线 1 验收](../acceptance/2026-09-26-route1-core-a8fe471-installed-loop.md)；下条 v0.3.48“待签名安装”是历史快照。
- 最新配对已取代下一条合并前快照：Core [#213](https://github.com/Intellinfinity/edupi/pull/213) 在 [CI `36374708664`](https://github.com/Intellinfinity/edupi/actions/runs/36374708664) 质量/Windows 双绿与独立安全复审后合并 `453e303`；Runtime schema `8b4d701c…`、Runtime component manifest `adfbb5d…`，Desktop manifest `2fdf719f…` 不变。Desktop v0.3.48 已更新精确 pin，仅把 Core 明确验证过当前来源和历史完成草稿的 `completed_source_changed` 当作需核对；普通 `stale_source` 继续阻断。新配对的合同/闭包 13/13、默认关闭 Runtime 与对话反馈 E2、staged 完整闭环（4 产物、1 模型调用、审核与 synthetic 反馈、重启无重做）、全量 Node 1819 passed/26 skipped/0 failed 和静态/审计已通过。#287 仍 Draft，v0.3.48 三平台 CI、签名安装、六领域及睡眠/通知点击仍待验；正式 App/feed 不变为 v0.3.45。下一条的 #213 待合并状态仅是历史。
- v0.3.47 签名 Draft [run `36365475375`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36365475375) 三平台和 Apple 公证作业成功，Mac 下载摘要/`codesign`/Gatekeeper 通过，但隔离包内完整闭环在停用重启后重新启用时两次返回 `proactivity_preparation_blocked`；Core 先记授权恢复前 `permission_denied`，再记旧草稿 `stale_source`。该 Draft 保持未发布，真实 `/Applications/EduPi.app` 仍 v0.3.45。宽放所有 `stale_source` 的本地试验因材料缺失/课表漂移可被误归类而经独立复审否决，未提交、其 staged 通过不算新配对证据。Core [#213](https://github.com/Intellinfinity/edupi/pull/213) 已在干净独立分支增加仅完成草稿且当前来源有效时的 `completed_source_changed`，本机 Core 全量/定向测试通过，Windows CI 及合并待完成；Desktop v0.3.48 只认可该新码，仍需更新精确 pin、重新打包和逐项安装验收。详见[路线 1 验收](../acceptance/2026-09-26-route1-core-a8fe471-installed-loop.md)。
- 当前配对：Core [#212](https://github.com/Intellinfinity/edupi/pull/212) 在最终 [Windows/质量 CI `36360296383`](https://github.com/Intellinfinity/edupi/actions/runs/36360296383) 双绿及独立复审后合并 `8fe5fae`，仅提供默认关闭、需 Desktop 来源守护的 Windows 内部 canary 合同；直接 Core CLI `=1` 未获安全许可。Desktop #287 `e8d920d` 精确 pin 新 Core，v0.3.47 候选已准备；Runtime schema 不变，两份 manifest 分别配对为 `2fdf719f…` / `cf7aaeb8…`。本地合同 10/10、闭包 3/3、隔离后台/对话反馈 E2、1843 项 Node 测试中 1817 通过/26 跳过、静态与审计通过。新 pin [完整预览 `36361825497`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36361825497) 质量/macOS DMG/Windows NSIS 三绿；[独立 Windows 预览安装复验 `36364307325`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36364307325) 通过批准资产/清单/正常模式拒绝/单实例检查，复验的 quality/package 有意跳过。#287 `fbe794c` 独立只读复审未见可证实代码阻塞，仍保持 Draft；正式签名、Windows 安装资源 ACL 正向验证、六领域桌面流程、真实模型/通知点击/跨到期睡眠/教师审核均未验，不得以预览通过冒充路线 1 完成。
- 最新安全增量：Core #212 Draft 的 `188fde7` 在 [CI `36351848853`](https://github.com/Intellinfinity/edupi/actions/runs/36351848853) Windows/质量双绿，隔离根的 owner/SQLite/safe_store、deterministic G1 单次草稿/重放不重做及弱 ACL journal 拒绝通过；后续四账本与真正 Live/正式安装继续未验。Desktop #287 的 [Windows 来源护栏探针 `36353475290`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36353475290) 以受限 Secret 取批准资产，6 项 ACL/路径测试及持句柄真 Node22 加载 1 项通过；双 stop 竞态已用单锁修复，macOS 真实子进程回归通过。该 probe 没有 NSIS 安装资源路径、quality/package 或教师流程证据，#287/#212 均仍 Draft；不能提前 repin、合并、发布。
- Desktop [完整预览 `36354201144`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36354201144) 的 quality、macOS app/dmg、Windows NSIS 三项全绿；quality 1843 total / 1816 passed / 27 skipped / 0 failed。Windows 临时安装预览包并只证明旧 Core `3397b71` 的正常模式拒绝，非批准 Core 安装验收；Mac 包为未签名预览。当前只有课前准备的 grant，其他五域默认为 `held/domain_not_authorized`，Desktop 不得借 G1 代替逐域精确授权/许可；G2/G3/G4 Live 与 G5 未核实关系/材料继续关住。
- 最新 Core 来源门：[#211](https://github.com/Intellinfinity/edupi/pull/211) 已合并 `ecaeb294`，[最终 CI `36340950913`](https://github.com/Intellinfinity/edupi/actions/runs/36340950913) Windows/质量双绿，固定 181248 字节 native asset 可在受保护 NTFS 加载且单字节篡改被拒；**生产 root/writer/G1 仍关闭**。Desktop `50fd12d` 把 Windows G1 限到显式标记的当前用户 home 下独立命名根、包内 Core、Safe Mode 和当前单班单科许可；普通启动强制 canary 标记为 0，隔离状态/模型目录不沿用真实配置，手机桥接关闭。系统 TEMP 在 Core 真 Windows 核验中已被拒，不能绕过规范路径/ACL 门。Desktop `2403606` 将 Core 只读 token 缩到 Next 构建后的独立 staging 步骤，打包前再次无 token 验证；1842 项测试中 1816 通过、26 跳过、0 失败，TypeScript/lint/actionlint、macOS Cargo 37/37 通过。旧预览 `36344329083` 因凭据范围重构取消，不算 CI 通过。Windows 真 Tauri/NSIS 与正式安装仍未验，Desktop pin 仍 `3397b71`，#287 保持 Draft。Core root/writer [#212](https://github.com/Intellinfinity/edupi/pull/212) 仍为 Draft。

- 范围/预算：Core #204 已合并 `3397b71`；Desktop #285 已合并 `38d8c95`，compat pin 精确为 Core `3397b71`。最终预览 CI `36296800201` 全绿，隔离包内单班草稿/通知失败/审核/synthetic 反馈/重启有工程证据。状态为**已实现待正式安装验收**，不能记为六领域完成。
- 授权租约：Core #207 已合并 `c61a841`，旧 grant 在暂停/恢复或版本更新后不能继续调用或提交；当前 Desktop pin 仍停在 #204，尚未消费这项增强。状态为**Core 已实现、Desktop 待重新配对**。
- Windows 根：Core #205 已合并 `ed0499d`，但仅只读原生探针通过；Windows 实际写入、SQLite、并发替换与模块来源证明未完，G1 仍返回 `native_attestation_required`。状态为**部分实现**；完整安全修复合并后才更新 Desktop pin。
- Core #206 后续合并 `a595f5a`，真 Windows 受保护目录、SQLite WAL/SHM 继承和 inherit-only ACL 拒绝已验证；批准资产/可执行加载与实际 Core writer 仍无，`windows_g1:disabled`。这增加安全基础证据，不改变上段**部分实现**与 Desktop 不 repin 的状态。
- Core #209 合并 `4579b79`，真 Windows 受保护输出目录的 O_RDWR 刷盘通过并修正 C3 调用点分类；完整 owner 生命周期仍未验。Desktop Draft #287 已把 Windows Normal Mode 的 G1 启用请求与 supervisor 启动均关住，Safe→Normal 状态和 Tauri 重启代码已修，本机全量/静态/Cargo 测试通过；安装版仍未验收，PR 保持 Draft。
- Core #210 合并 `4845cde`，真 NULL DACL 拒绝通过；Desktop #287 预览 `36320878317` 与 `36327042388` 三项作业全绿。私有 Draft 资产旧探针 `36329205990` 返回 403；改为 prerelease 后，独立 Windows 探针 [`36336815225`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36336815225) 用**同一只读 Secret** 验证了 181248 字节 PE 与固定 SHA-256，资产读取阻塞已解除。该 probe-only run 未打安装包；Core loader、writer 和生产 Windows 根证明仍待通过，G1 继续 fail-closed，Desktop 不 repin、不发布。
- Desktop #287 `0c3208b` 已接 CI 受限凭据与包内固定资产 staging，合同/来源祖先/原始字节验证失败即不入包；1840 项测试中 1814 通过、26 跳过、0 失败，TypeScript/lint/audit/actionlint 通过。Core #211 当时仍是 Draft，现以本节首条合并记录为准；Windows 真批准合同打包与 root/writer 未验，本项继续**部分实现**。
- Desktop [Windows staging 探针 `36339707485`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36339707485) 已对 #211 精确提交 `bcd3f97` 实跑正式 staging 函数，固定资产读取、祖先与 SHA 核验、临时落盘及清理均通过；不含 NSIS 或安装。#211 早期 CI 失败已由本节首条最终双绿取代，G1/root/writer 门不变。
- 发布/安装：v0.3.46 正式 run `36298536318` 已取消，Release 保持 Draft（4 个 Linux 资产），公开 feed 与唯一正式 App 仍为 v0.3.45。状态为**未发布、正式安装未验**；Windows 根过门后再做签名/公证和 macOS/Windows 六领域逐域验收。系统通知真实点击、跨到期实睡、真人反馈和真实材料内容质量均未验，不能用源码或 canary 结果补勾。逐域矩阵见[路线 1 验收](../acceptance/2026-09-26-route1-core-a8fe471-installed-loop.md)。
- 六领域 Desktop 消费：当前普通对话 canary 只让课前准备继续，其他五领域返回 `domain_out_of_scope` 并撤回。状态为**部分实现**，不是“六领域只待安装验收”；后续必须在 Core 许可范围内补 Desktop 路由，再按允许/澄清/hold 分别验收。
- Windows 同身份威胁边界：真实 Windows runner 已证实同教师账号可在持有无 DELETE 共享的目录句柄时改名根。首次 G1 安装 canary 须在 Safe Mode 暂停第三方 Plugin/Skill；这只减小同身份扩展风险，不等于正常模式抗恶意插件。若要覆盖该攻击，需受管 VFS/独立写者或进程隔离。现有 Core 门继续 fail-closed，不能因改名后身份漂移检测通过就放行。

## 2026-09-27 路线 1 正式版候选（未发布）

- 安全重检发现旧 Desktop 无条件启动 G1，Core `a8fe471` 可在未授权单班单科范围时扫描其他合格课次并调用模型；旧 canary 的 G1 active、测试总数和 1 次合成调用都不能证明生产安全。v0.3.46 PR #285 已改 Draft，预览 run `36270079017` 已取消。当前实施 G1 默认关闭、Core 当前授权/来源和跨重启模型预算硬门；完成新 pin、CI、发布与唯一正式 App 验收前不标记通过。Windows G1 的 `native_attestation_required` 不绕过，原生证明另列未实现。
- Core [#204](https://github.com/Intellinfinity/edupi/pull/204) 已合并为 `3397b71`，Runtime schema 与两份组件清单已更新；Desktop 候选现精确固定该 commit，默认冷启 G1/G2/G3 pending。隔离 staged 包内闭环得到同班 4 份内部草稿、1 次本地模型调用、站内及原生通知领取、失败去重、教师审核和 synthetic 反馈、重启后不重做；这些仍不是正式 App/Windows/系统通知点击/真实睡眠证据。PR #285、三平台发布和唯一正式 App 验收继续开放。

## 2026-09-26 路线 1：Core a8fe471 安装版主动闭环（部分验收）

- 用户验收选择：后续只在公开、签名并公证的正式 EduPi 安装版验收路线 1，不再同时启动两个本地 canary。两份测试 App 已退出，本机模型桩不再监听，测试 canary 的通知权限已恢复为关闭；隔离数据留作开发证据，不当作正式验收。当前正式 v0.3.45 仍固定旧 Core，未包含路线 1 合并代码；必须先另行正式发布并安装，才能继续本功能的安装版验收。系统通知点击和跨到期实睡仍为未验，不因测试实例准备过而勾选。
- 合并状态：Desktop [#281](https://github.com/Intellinfinity/edupi-desktop/pull/281) 已于 2026-09-26 09:51 UTC 合入 `main`，merge commit `d80bb12934c2805eb14eff57021d42e22f16be07`。发布状态：未创建路线 1 正式 Release，现有 v0.3.45 安装版未覆盖。用户验收状态：仍为下述部分验收，不因合并升级为完整通过。
- 合并后的签名隔离 canary 已只为自身开启系统通知；严格签名检查通过、设置回读“已开启”，关窗后台两条隔离提醒的原生 API 返回送达并持久落账。`notificationOpenedAt` 仍为空，横幅可见性与系统通知点击同任务续聊尚无证据；macOS 屏幕共享时关闭通知的全局隐私设置未改。详见同一[验收记录](../acceptance/2026-09-26-route1-core-a8fe471-installed-loop.md)。
- 独立 Desktop `codex/route1-core-a8fe471-20260926` 从 `9ff46e5` 起步；Core `main` 精确 `a8fe471`（#192 功能、#193 仅文档）。Runtime schema/bridge/课次 schema 不变，Runtime/Desktop component manifest 分别配对到 `844eebaf…` / `8092bd3d…`。隔离 macOS `.app` 已实测冷启 G1、单班数学 4 份内部草稿、失败通知站内回退、Core synthetic 反馈、站内续聊绑定、菜单栏恢复与原生重启保留。回执 outbox、原生点击队列、权限延期和冷启恢复已在 `ebc6c6e`、`34e6d8b`、`71e32de` 修复；最终源码 1810 项测试中 1784 通过、26 跳过、0 失败。[最终预览 CI 36232143818](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36232143818) 的质量、macOS app/dmg、Windows NSIS 全绿；Windows NSIS 在隔离根实际安装启动，包内 Core 明确拒绝 `native_attestation_required`。真实跨到期系统睡眠、系统通知成功点击、原生 UI 反馈表单和 Windows G1 全链仍缺；路线 1 不记作完整闭环。实施表见[路线 1 计划](2026-09-26-route1-core-a8fe471-installed-loop.md)，实际证据见[验收记录](../acceptance/2026-09-26-route1-core-a8fe471-installed-loop.md)。
- 主验收是隔离的单教师/单班/单科可信事件 → G1 后台到期草稿 → 通知点击续聊 → 教师审核及 Core 反馈。包内无 WebView 冷启曾红测无 Core DB，受身份校验的启动唤醒后 staged 实测 G1 active/G2/G3 pending；通知 attempt 去重与精确点击续聊已通过源码/持久层回归，但这些都不是安装版草稿/睡眠/系统通知证据。G2/G3/G4 默认关闭且仅隔离 canary 可启用；G5 监护关系、材料和课次/学期归属未经 Core 证明时保持 hold，不自动外发。Core a8 Windows Runtime 明确要求尚未实现的原生盘证明，不绕过；macOS/Windows 安装证据、PR/CI/合并状态分别记录，不提前打勾。

## 2026-09-26 v0.3.45 官方 Console 签名版（已发布，本机原位升级与公网安装通过）

- Desktop [#277](https://github.com/Intellinfinity/edupi-desktop/pull/277)、[#278](https://github.com/Intellinfinity/edupi-desktop/pull/278) 已合并；[三平台正式发布 run 36190180285](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36190180285) 与 Apple 公证装订全绿，[公开 v0.3.45](https://github.com/Intellinfinity/edupi-desktop/releases/tag/v0.3.45) 有 11 项资产和七个平台签名键。Linux [公网安装](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36194964574) 与 Windows [公网安装及诊断](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36197070379) 全绿；后者的匿名 API 限流由 CI-only [#279](https://github.com/Intellinfinity/edupi-desktop/pull/279) 修复，令牌在启动安装器前清除，未重发包。公开 DMG 摘要、严格签名、Gatekeeper 与包内 Console 只读 smoke 通过；本机 stapler 查询被 CloudKit TLS 阻断，runner 装订验证通过。详细证据见 [官方 Console 验收](../acceptance/2026-09-26-openconnector-official-console.md)。
- 本机唯一 EduPi.app 从 v0.3.44 经应用内下载、安装和自动重启至 v0.3.45，Core `86a49de`、51/160/24/6 教师数据、五份配置摘要、7897 更新代理和现有手机开关保持。签名版原生 Console 实际完成概览、服务搜索、Action 参数、运行记录和窗口关闭重开；半屏截图 768×846，服务/参数页面未见横向裁切，安装版连接写入/Action POST 继续 403。账号、OAuth、真实 Action 和 Core grant/Receipt 仍关闭，R23 继续部分实现；Windows/Linux UI 点击未验，不能以只读 UI 发布写成 R23 完成。

## 2026-09-26 R23 官方 OpenConnector Console 接入（历史源码阶段，发布状态由上方取代）

- 教师指出 v0.3.44 的独立目录页不是上游已有的连接器界面。Desktop 在固定的 OpenConnector v1.6.5 源码上构建官方 Console，保留 Overview、Providers、Actions、Runs；独立原生窗口不继承主窗口 Tauri capability。出处、许可、补丁和生成资产摘要可重建，见 [官方 Console 验收](../acceptance/2026-09-26-openconnector-official-console.md)。
- 隔离浏览器已看到 1554 个服务、18010 个 Action、服务搜索、参数详情和运行记录，800 像素无横向溢出；staged Console 与旧目录 host 均保持写入/执行阻断。账号、OAuth、真实 Action 和 Core grant/Receipt 仍未实现，R23 继续“部分实现”。本段当时的三平台发布、安装版原生窗口及真实教师数据状态已由上方 v0.3.45 安装验收取代。

## 2026-09-26 v0.3.44 独立管理页与意图预检签名版（本机原位升级通过）

- Desktop [#274](https://github.com/Intellinfinity/edupi-desktop/pull/274) 合并为 `0af3f6e`；[正式发布 run 36139803358](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36139803358) 三平台、Apple 公证装订与 manifest 全绿。[公开 v0.3.44](https://github.com/Intellinfinity/edupi-desktop/releases/tag/v0.3.44) 含 11 项资产和 7 个有签名的平台键；Linux/Windows 公网安装及诊断全绿。独立下载公开 DMG 的摘要、只读挂载版本、严格签名与 Gatekeeper 均通过；本机 stapler 因 Apple CloudKit TLS `-1200` 无结论，runner 装订验证通过。详见 [v0.3.44 发布验收](../acceptance/2026-09-25-v0.3.44-signed-release.md)。
- 教师解锁后，本机唯一 `/Applications/EduPi.app` 从 v0.3.42 经应用内下载、替换、重启到 v0.3.44；Core `86a49de` 与 Core/投影/Kernel ready、`externalSend=false`、五份配置摘要保持。工作区在升级前已变为 51 学生/160 任务/24 校历/6 课表，前后保持；与前一日 51/240/43/9 的差异未归属，不拿旧数作本轮基线。1440×901、800×901 原生页实际完成服务选择、Action 搜索、参数查看和离开再进入；安装包 catalog smoke 仍阻断 execute。公开 DMG 的压缩镜像冷启动曾超 15 秒，复制资源与正式安装目录均通过。正式教师语义盲测、受管外部 Action 和 Core grant/Receipt 继续部分实现或未验收。

## 2026-09-25 OpenConnector 独立管理页与 JEV 意图预检（历史源码阶段，发布状态由上方取代）

- 应教师要求，OpenConnector 从“连接”中的小卡片升级为管理中心独立入口；按服务浏览、服务内 Action 列表、全局/服务内搜索与参数详情使用包内 headless runtime，只读、令牌保护、`blockedActions/blockedProxies` 不变。上游 headless NPM 包不附带 Console，因此没有直接嵌入拥有凭据和执行能力的完整后台。Core grant/Receipt、可信授权与真实 Action 仍属 R23 部分实现。
- 借鉴 `jev-chat-windows` 的固定候选意图评测，新增 21 条仅含合成教师短句的六领域 + 弃答预检。现有 JEV 实服 21 次请求中六领域各 3/3、模糊语句 3/3 弃答，21/21 与合成标签一致；正式双裁决语义盲测仍 `not_run`。隔离浏览器 1280×720、800×900 独立页面及 staged 官方包的 1554 Provider/Action/inspect/阻断执行已有证据；本段源码状态已由上方 v0.3.44 公开发布取代，本机签名安装版仍待验证。见 [本批验收](../acceptance/2026-09-25-openconnector-admin-jev-intent-preflight.md)。

## 2026-09-25 v0.3.43 管理界面公开签名版（本机升级待验）

- Desktop [#272](https://github.com/Intellinfinity/edupi-desktop/pull/272) 合并后，正式 run [`36125163938`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36125163938) 三平台、Apple 公证装订与 manifest 全绿；公开 Release v0.3.43 有 11 项资产、7 个签名平台键。Linux/Windows 公网安装与后置原生诊断全绿；本机独立下载公开 DMG 的摘要、严格签名、应用和镜像 Gatekeeper 均通过。Mac 因锁屏且检测到实体输入，桌面自动控制暂停，尚未从现有 v0.3.42 原位更新，不能把新布局算作安装版验收。见 [v0.3.43 发布验收](../acceptance/2026-09-25-v0.3.43-signed-release.md)。
- 新版把分散的后台入口收进“工作与资源”，OpenConnector 只读目录和 JEV 设置归“连接”，主工作台直达通用设置；上游完整 Console 的账号、令牌、Action 管理没有开放。教师延后的通知点击和真实材料盲评，以及 Windows/Linux 旧版原位升级，继续保持未验收。

## 2026-09-25 管理中心与设置归位（源码/隔离页面，待发布）

- 按教师截图，管理中心 12 个入口收为 7 个；原“教学能力、学校平台、上传内容、任务与产物”连同教师/日程整合在“工作与资源”同一页。OpenConnector 的只读目录与 JEV 设置移到“连接”，后台任务归“自动运行”；工作台新增“设置”直达，常用语言/外观和教师信息收紧到首屏。OpenConnector 官方 Console 的凭据/Action/审计能力没有因此启用。隔离页面在 1280×720 与 800×900 实际操作，800 像素无横向溢出；详见 [管理与设置归位验收](../acceptance/2026-09-25-admin-settings-consolidation.md)。本段为源码/隔离页面阶段，公开发布由上方 v0.3.43 取代；本机安装交互仍待验收。

## 2026-09-25 v0.3.42 Core #191 配对签名版

- Desktop [#270](https://github.com/Intellinfinity/edupi-desktop/pull/270) 与 [#271](https://github.com/Intellinfinity/edupi-desktop/pull/271) 已合并；正式 run [`36110749260`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36110749260) 在 `ad8ab76` 上三平台、公证装订与 manifest 全绿。Release v0.3.42 公开、11 项资产、7 个签名平台键；Linux/Windows 公开安装全绿，本机从 v0.3.41 经 7897 原位下载、验签、安装、重启，唯一副本/Core #191/51 学生、240 任务、43 校历、9 课表及五份配置摘要保持。公开 DMG 摘要、严格签名和 Gatekeeper 公证核对通过；本机 stapler 因 Apple CloudKit TLS `-1200` 无结论，runner 装订验证通过。见 [v0.3.42 验收](../acceptance/2026-09-25-v0.3.42-signed-release.md)。
- 安装版管理中心准确显示 G1 可运行、G2 与共享能力待接入；OpenConnector 只读目录人工搜索返回 10 项，人工 inspect 因窗口切换未完成。G2 独立授权/受信任模型主机、R23 受管 Action 与 Core Receipt、Windows/Linux 旧版应用内升级均未因此完成。教师此前延后的系统通知手动点击和真实材料模型盲评仍未验收。

## 2026-09-25 L4 Core #191 Desktop 配对（源码/staged，未发布）

- Desktop 已精确配对 Core `86a49de`（[#191](https://github.com/Intellinfinity/edupi/pull/191)），桥接 v1.1 保持，Runtime schema/组件哈希更新。隔离 C1、G1 canary、slot alias、课前准备与 staged server/occurrence/feedback 均通过；全量 1732 passed / 9 skipped / 0 failed，TypeScript、lint、audit、release verify、Cargo metadata 通过。管理中心实际显示 G1 可运行、G2/共享能力待接入；新 Core 启动补扫的单项目 `binding_incomplete` 不再误报整机自动检查异常。见 [#191 配对验收](../acceptance/2026-09-25-core-191-desktop-pairing.md)。
- G2 live Core 入口已存在，但 Desktop 尚无默认关闭的受信任模型主机/单教师 canary，因此生产仍 `activation_pending`；G3–G5 同样未启用。只读 OpenConnector host 的 `/tmp` 路径别名静默退出已在隔离 staged 修正并守住 Action 全拒绝。本段记录源码/staged 阶段，安装版状态由上方 v0.3.42 记录取代；仍不能称 L4 established。
- 教师已明确把系统通知手动点击与真实材料模型盲评放到后续，不让两项外部验收阻塞当前 Desktop/Core 配对；二者仍保持未验收，不从路线图删除。

## 2026-09-25 v0.3.41 签名发布与提醒修复安装验收

- Desktop [#266](https://github.com/Intellinfinity/edupi-desktop/pull/266) 合并后，正式 run [`36088969006`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/36088969006) 完成三平台、公证装订和 feed，Linux/Windows 公网安装全绿；本机由 v0.3.40 经保存的 7897 代理原位升级到 v0.3.41，Core、51/240/43/9 与五份配置摘要保持。见 [v0.3.41 验收](../acceptance/2026-09-25-v0.3.41-signed-release.md)。
- 安装版提醒页实际显示 11 条待处理。经教师允许临时放行共享屏幕通知，macOS 日志确认 EduPi 测试通知展示横幅并入历史，测试后恢复原隐私设置；通知点击路由仍未观察。签名版在 0 项隔离教师数据根经历真实整机 Sleep/DarkWake/FullWake，Core ready、G1 唤醒时补查、队列和完成数未重复，真实配置与数据恢复后保持。真实模型两次合成题答案与引用核对通过；到期任务跨睡眠补跑、正式材料盲评和通知点击仍未完成，R21/L4 继续部分实现。见 [v0.3.41 验收](../acceptance/2026-09-25-v0.3.41-signed-release.md)。

## 2026-09-25 R18/R20/R21 AI 协作与提醒续聊复核（包内隔离验收，已由 v0.3.41 取代发布状态）

- 已安装 v0.3.40 的包内 server 使用隔离教师数据、固定 Core `68004b2` 和本地合成模型，实际完成管理中心与教师上下文 AI 入口、首页已有输入保护、提醒到期任务 → 发送 → Core `taskSessions` 绑定 → 离开重进原会话，以及普通/任务两份草稿的切换与重载回读；真实工作区 51/240/43/9 未变。见 [AI 协作验收](../acceptance/2026-09-23-ai-collaboration-composer.md)。
- 重现提醒工作台首次 GET 前短暂显示“0 条/暂无提醒”的误导状态；Desktop `4536d03` 改为首次读取时显示“正在读取提醒”，稳定路由依赖避免反复加载。首次读取失败时仅显示“提醒暂不可用”，不再假称没有提醒。两项定向回归先失败后通过，全量 1713 passed / 26 skipped / 0 failed；当前源码隔离页面暂停 GET 时显示读取态、返回后显示 2 条，模拟失败时显示错误态，800×900 无横向溢出。见 [提醒工作台验收](../acceptance/2026-09-20-reminder-workbench.md)。
- 本段原记录时 v0.3.40 不含该修正；现已由上方 v0.3.41 签名版安装验收取代发布状态。macOS 通知点击、真实睡眠唤醒、正式模型盲评和真实教师材料仍未因此验收，R21/L4 整体继续部分实现。

## 2026-09-24 v0.3.40 Today 注意力预算签名版（已发布，本机升级通过）

- 正式 run [`35993787607`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/35993787607) 在 `c5460ce` 上完成三平台、macOS 公证/装订和 manifest；Release [`v0.3.40`](https://github.com/Intellinfinity/edupi-desktop/releases/tag/v0.3.40) 已公开，11 项资产、7 个签名平台键，Core 固定 `68004b2`。三条 feed 摘要均为 `b3605f88…`。
- Linux 公网安装 [`35998790991`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/35998790991) 通过；Windows 完整公网安装与 diagnose [`35998805393`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/35998805393) 全绿。公开 DMG 经 7897 下载后摘要与 GitHub 一致，挂载应用为 v0.3.40、严格签名和 Gatekeeper 公证通过。本机随后完成 v0.3.39→0.3.40 代理原位升级，Core、51/240/43/9 和五份配置摘要保持，默认 4+27 / 4+8 及两列展开收起均通过；v0.3.39 保持可回退资产。证据见 [v0.3.40 验收](../acceptance/2026-09-24-v0.3.40-signed-release.md)。

## 2026-09-24 L4 Today 注意力预算（源码、packaged 与安装版验收）

- 真实工作区只读副本暴露了主动体验风险：43 个候选中 31 个待判断、12 个 held、27 个已过日期、26 个因来源更新重开；全部默认展开会把主动协作变成积压噪音。
- Desktop 不改 Core 状态或总数，只按 Core 截止日期距当天的距离排列“待你决定”，每列默认显示 4 项，其余通过原生 disclosure 展开。packaged 页面实际显示“查看其余 27 项”与“查看其余 8 项”，展开/收起通过；390×844 无横向溢出，`external_send=false`。证据见 [Today 注意力预算验收](../acceptance/2026-09-24-today-attention-budget.md)。
- 本机签名安装版实际显示 4+27 / 4+8，近期事项优先，两列展开和收起通过；它不自动处置旧候选。真实教师是否更无感仍须由反馈通道测量，整体状态保持“L4 功能收敛中”。

## 2026-09-24 v0.3.39 更新代理公开签名版

- 正式 run [`35979258168`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/35979258168) 在 `acd7ae4` 上完成三平台、macOS 公证/装订和 manifest；Release [`v0.3.39`](https://github.com/Intellinfinity/edupi-desktop/releases/tag/v0.3.39) 已公开，11 项资产、7 个签名平台键，Core 固定 `68004b2`。三条 feed 的 `latest.json` SHA-256 均为 `758e0d10…`。
- Linux 公开干净安装通过；Windows 首轮 public install 通过、后置 diagnose 暴露 Core checkout 字节恢复漏项，#258 修复后完整重跑 [`35986226781`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/35986226781) 全绿。本机随后从 v0.3.37 原位升级到 v0.3.39，同路径 Core/投影/Kernel ready、51/240/43/9 与模型/认证/设置保持、唯一安装副本 Gatekeeper 通过；完整边界见 [v0.3.39 验收](../acceptance/2026-09-24-v0.3.39-signed-release.md)。
- 本版包含本机更新代理和 Windows 覆盖替换修复；首次升级仍走旧链路，稍后合并的 #256 Today 注意力预算不在此安装包中。

## 2026-09-24 R15/R22 更新代理一次保存（macOS 全链通过，跨平台待验）

- 桌面原生设置只接受无凭据本机 HTTP 地址，独立持久化、损坏配置保守失败；Tauri updater 和服务端 Release 检查使用同一设置而不改全局网络。v0.3.39 安装版保存 7897 并重启回读后，已经同一代理完成 v0.3.40 清单/资产下载、验签、覆盖安装与自动重启；升级后代理文件和 UI 回读保持。第一次到 2% 中断、第二次成功的边界均保留；Windows/Linux 实机尚未操作，证据见 [更新代理验收](../acceptance/2026-09-24-update-proxy.md)。

## 2026-09-24 v0.3.38 公开签名版与安装验收

- Desktop `v0.3.38` 固定 Core `68004b2`，正式 run [`35967579321`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/35967579321) 的 macOS、Windows、Linux 和 manifest 全部成功。Release [`v0.3.38`](https://github.com/Intellinfinity/edupi-desktop/releases/tag/v0.3.38) 固定 `8871a1b`，非草稿、非预发布，含 11 项资产和 7 个签名 updater 平台键；三条 feed 均返回 `0.3.38`，`latest.json` SHA-256 为 `eadbc4db…`。
- macOS runner 完成签名 runtime 启动、updater 公钥、公证、staple 与 Gatekeeper；独立下载公开 DMG 的 SHA-256 为 `f58462f5…`，挂载后的 `.app` 通过严格签名校验，Gatekeeper 为 `Notarized Developer ID` 且 ticket 已装订。Linux [`35973841908`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/35973841908) 与 Windows [`35973841420`](https://github.com/Intellinfinity/edupi-desktop/actions/runs/35973841420) 均完成公开安装、包内只读目录和原生/Core readiness 验收。
- 首轮 Linux/Windows 公网验收暴露的是稀疏 checkout 脚本顶层依赖开发包 `jiti`，没有进入已安装应用。Desktop [#250](https://github.com/Intellinfinity/edupi-desktop/pull/250) 合并为 `f7349df`，让公开安装 smoke 不依赖 `node_modules`，并保留仓库态 `--managed` 验证；同一批已发布资产随后重跑，未重发或替换 Release。
- 本版已公开 R23 生产 Action 隔离、按需只读目录、教师价值与六领域漏报反馈。它不等于 L4 建立：本机未单独执行 0.3.37→0.3.38，而是后续直升 0.3.39；Windows/Linux 旧版原位升级、真实睡眠/通知点击、真实教师连续试用与正式模型语义盲测仍分别保留为 Unverified。完整边界见 [v0.3.38 发布验收](../acceptance/2026-09-24-v0.3.38-signed-release.md)。
- 旧 Desktop PR #71、#74 已关闭为 superseded，没有在落后分支上解冲突或整批覆盖主线；旧依赖 PR #32 的目标版本已在当前锁文件且 `npm audit` 为 0，亦已关闭。

## 2026-09-24 L4 真实教师价值与漏报反馈通道（已发布，待真人证据）

- G1 决策后的评价不再只写“有用性”：教师可按需记录是否实际使用、下次是否复用、原流程预计分钟、本次实际投入分钟和补充说明；时间必须成对且在 1–1440 分钟内，接受/调整之外的决定不能伪装为“已使用”。Core 当前目标的 revision、fingerprint、领域、scope 和 evidence 仍在写入前重查，失败保留同一 command 供幂等重试。
- 管理中心“自动运行”增加默认折叠的六领域漏报入口，绑定当前 Core 候选班级/学科；教师可以报告系统本应主动提示但未提示的事项。漏报使用独立 `missed_opportunity` 合同，不伪造已有目标，也不填写有用性或时间节省。
- 隔离真实 Core `68004b2` 的 HTTP 路径已完成：价值反馈首次写入、同 command replay、当前目标汇总为 30 分钟基线 / 6 分钟投入 / 24 分钟节省；漏报首次写入与 replay 后仅 1 条，`teacher_reported_missed=1`。停止并重启后两条记录仍可读，旧 Goal 反馈按来源重查降为 historical，不再计入当前价值；均 `external_send=false`。这些是明确标记的隔离工程数据，不是实际教师价值。1280 与 360 像素组件浏览器验收无横向溢出，表单控件均有可访问名称。详见 [教师价值反馈验收](../acceptance/2026-09-24-teacher-value-feedback.md)。
- Unverified：真实教师仍须按用户安排完成连续试用并提供真实决定/时间；v0.3.38 已包含该 UI 与持久合同，但尚未在三平台签名安装版中实际提交评价/漏报并重启回读。Tauri 的 Next dev WebView 存在独立 React interop 失败，静态组件浏览器验收不能替代原生操作证据。

## 2026-09-24 R23 未受管 Action 生产隔离（已发布）

- 生产 AgentSession 不再读取环境变量注册 `edupi_external_connector`；即使同时提供 enable、runtime/admin token、URL 与 capability policy，工具仍不存在。服务端在扩展和 Agent 资源加载前删除 OpenConnector runtime/admin token，避免旧配置把凭据留给同用户子进程或扩展。
- `OpenConnectorProvider` 默认只允许目录搜索与 inspect；执行、连接管理和审计回读在网络前返回稳定的 `core_authority_required`。只有隔离合同测试可显式开启旧 HTTP Adapter 的假 Provider 副作用路径；环境工厂已移除。只读 staged catalog host 的 `blockedActions:["*"]` / `blockedProxies:["*"]` 双重门继续保留。
- 此项已进入 v0.3.38，关闭了“仅凭环境配置即可让 Agent 触发真实 Action”的当前高风险路径，不代表 R23 完成。Core WorkCase/一次性 grant/Receipt、受管 Action runtime、可信人工确认和跨平台 OS 隔离尚未实现，真实 `no_auth`、API Key、OAuth Action 继续为零。证据见 [R23 生产隔离验收](../acceptance/2026-09-24-r23-action-quarantine.md)。

## 2026-09-24 R23 OpenConnector 只读目录按需查询（已发布）

- 基于已合并的只读目录资源，桌面设置新增折叠的 OpenConnector 目录搜索与参数查看；打包服务器只在桌面令牌授权后按请求启动包内 Node/host，使用私有临时数据目录、12 秒截止、最小子进程环境和单进程并发门，请求完成即退出。重叠请求返回 429；inspect 失败先清空旧 schema。API 只允许 `search/inspect`，不会重新注册 Agent Action 工具、管理账户、传凭据、POST Action 或授予 Core capability；R23 仍“部分实现”。v0.3.38 的 macOS 签名 runtime、Linux 公开安装和 Windows 公开安装流程均包含目录 smoke；正式安装版 UI 的人工搜索/inspect 仍未操作。证据见 [只读目录资源验收](../acceptance/2026-09-24-r23-openconnector-catalog.md)。

## 2026-09-24 R18/R20 AI 入口漏项修正（开发态，待发布）

- 回查发现管理中心“让 EduPi 更新档案”仍用固定句覆盖输入、无绑定 Session 的任务协作清除通用草稿、任务详情关闭与会话激活竞相覆盖 URL、教师上下文“放入对话”预填固定指令，以及首页快捷建议覆盖未提交命令。现分别改为可移除的事项参考、保留通用草稿并原子切到任务 URL、五字段事实参考及已有命令时禁用快捷建议。800×900 隔离页面操作已证明管理中心原话保留、教师上下文输入空白、快捷建议不覆盖；隔离合成任务页面核对了任务 URL 与独立空输入、返回普通对话后原草稿恢复。无真实模型发送或 Core 写入，当前签名安装版仍是旧行为。证据见 [AI 协作输入验收](../acceptance/2026-09-23-ai-collaboration-composer.md)。

## 2026-09-24 R23 OpenConnector 只读目录资源（staged，未发布）

- OpenConnector `1.6.5` 的 headless package、许可与只读 catalog host 已单独 staged 到 `resources/open-connector`，不监听 HTTP；只允许 `providers/search/inspect`，全部真实 Action 与代理由 host 协议和 runtime policy 双层阻断。本机 staged bundle 约 245 MB，实际包内 Node 启动返回 1554 个 Provider、10 个 calendar 搜索结果和 `npm.get_package` schema，执行请求被拒。macOS/Windows 无签名预览包已构建；macOS 最终 `.app` 内目录 host 运行通过，Windows staged 目录与 exe 版本门禁通过；Linux/Windows 公开安装版的后续验收门禁已准备，仍须下一正式包实测。当前证据见 [只读目录资源验收](../acceptance/2026-09-24-r23-openconnector-catalog.md)。
- 此段记录打包目录资源时的状态；上方开发态已加入按需只读查询，但正式安装版尚未发布，也没有账户凭据、Core grant/Receipt 或真实 Action 执行。R23 继续“部分实现”，手机异地服务仍排最后。

## 2026-09-24 v0.3.37 公开签名版与本机原位升级

- Desktop `0.3.37` 固定 Core `68004b2`，公开三平台签名资产和 7 个 updater 平台键已发布；Linux/Windows 公开安装启动、macOS DMG 的 runner 公证及本机 Gatekeeper 核对通过。本机从 0.3.36 设置页发起更新后原位替换、重启、Core ready，51/240/43/9 教师数据及模型/认证/设置摘要保持；签名版教学 AI 入口的空输入与独立参考已操作，但真实模型内容和提醒续聊未核对。R23 仍默认关闭且未完成受管执行/权威落账。详见 [v0.3.37 发布验收](../acceptance/2026-09-24-v0.3.37-signed-release.md)。

## 2026-09-24 R23 OpenConnector 授权止血（历史；生产执行入口现已隔离）

- 当前 Desktop 分支 `feat/jev-openconnector-integration` 将所有外部 Action 执行收敛到教师可见确认；`operationType=read`、未知元数据与 Action 名称均不再免确认。弹窗和执行使用同一 JSON 快照，不能完整展示的输入拒绝执行；授权绑定运行时幂等键。Agent/用户 bash 子进程环境移除 OpenConnector runtime/admin token 和 JEV 密钥。
- 授权止血已进入 v0.3.37；上方更严格的生产隔离已进入 v0.3.38，进一步移除了生产 Agent 工具和环境凭据。R23 仍为部分实现，下一步须建立受管进程生命周期 + Core WorkCase 权威 grant/Receipt 合同，并让 runtime 原子验证一次性授权。JEV 受管浏览器与实服执行也未完成。下方 2026-09-20 的 Adapter 验收是历史状态，由较新的安全边界覆盖。
- 合同约束与安全负测已列于 [R23 外部 Action 权限规格](../architecture/R23-external-action-authority-spec.md)；文档本身不代表实现或验收。

## 2026-09-24 L4 课表材料来源别名（已发布，真实材料未验）

- Core [#182](https://github.com/Intellinfinity/edupi/pull/182) 与 [#184](https://github.com/Intellinfinity/edupi/pull/184) 已合并；Desktop `0f2c75d` 固定 Core `68004b2`，将权威课表来源/证据用于 PDF/DOCX 的纯课表与混合材料保守别名。重复导入、增量新增、旧材料删除和快照竞争均由隔离 Core 真写入回读；缺失、歧义、已删除或被教师更正的证据不自动绑来源。教师可显式选当前课表来源，选项及提交均按指纹与独占锚点核对。详见 [课表来源别名验收](../acceptance/2026-09-24-l4-timetable-source-alias.md)。
- staged bundle 的 Core/投影/Kernel ready、来源只读 API、DOCX/OCR smoke 与隔离浏览器 800×900 通过；课表来源 503 或悬挂时 PDF 禁提交且可重试，日历来源独立可用。v0.3.37 已正式安装并回读新 Core，但当前教师课表来源列表为 0；真实材料、来源配对与真实模型语义仍未验，整体 L4 不能勾选完成。本节取代下方历史记录中“slot alias 未实现”的状态，OCR 与多项日程配对的旧证据继续有效。

## 2026-09-24 L4 G1 主动运行风险收敛（源码与 staged 验收，未发布）

- Core [#178](https://github.com/Intellinfinity/edupi/pull/178)–[#183](https://github.com/Intellinfinity/edupi/pull/183) 已依次合并。此 G1 checkpoint 当时固定 merge `26fc91ef656877b15ca3e60f14093cf52ea7b736`，Desktop/Runtime manifest 为 `sha256:9c019d02…` / `sha256:85c6a8da…`；当前唯一配对 pin 已由上方 `68004b2` 取代。Core 提供当前 canonical Goal/work-case/task 绑定、同 scope 单领域反馈目标、时钟/到期重查、owner-message 撤回到 Goal/队列/G2–G5 草稿的级联失效，以及多普通课次共享同一材料时的 intent-scoped planning source；旧 direct-source 历史仍可精确重放。Runtime schema 保持 `sha256:815f827e…`。
- Desktop [#233](https://github.com/Intellinfinity/edupi-desktop/pull/233) 已合并为 `a3def0aa3a8f4b2655d04e50007ef4fe0c62b2cf`，[#235](https://github.com/Intellinfinity/edupi-desktop/pull/235) 的未授权领域即时 tombstone 已合并为 `e47bcca6cb18fa8feeb403dd2520a7d1a4515a6b`；默认关闭的单班单科 G1 canary 为 7 天、最多 12 次模型调用、不外发。启停按数据根串行并使用 `updatedAt` CAS；停止不确定时保留 scope/grant 栅栏，只能重试停止。普通聊天仅在主 prompt 接受后、无正文 GET 证明 capability 和未过期 grant 后镜像；自然请求、修订、取消与重放由 Core 控制，多目标保持询问态。
- 会话删除传播已收敛：capture 前先持久化可预测 `message_ref` 的私有无正文 pending，Core 回执后确认；capture 与 DELETE 共享 session 锁。删除先撤回所有 pending/captured 来源，失败返回 503 且保留会话；capture 前后进程崩溃、删除并发、停止后删除和精确重放均有恢复路径。取消重放不会误伤后来新建的 Goal。
- 工程证据：Core 全量、audit 与 `core-quality` run `35916645318` 通过；Desktop 1673 tests 中 1647 passed / 26 skipped / 0 failed，TypeScript、lint、actionlint、audit 通过。真实 merge Core E2 覆盖并发启用 CAS、未授权领域即时 tombstone、多个普通课次共享材料、请求/修订/取消、synthetic 反馈排除、重启、停止、active Goal 会话删除撤回和 capture-crash pending 恢复；staged Desktop/feedback/occurrence/conflict/ICS/OCR/DOCX、Core closure 3/3、model host 2/2 通过，全部 `external_send=false`。完整记录见 [G1 主动运行试用验收](../acceptance/2026-09-24-proactivity-canary.md)。
- Risk：已关闭双 grant、换 scope 越权、过期仍捕获、取消 replay 错目标、会话删除未撤回、删除/capture 竞态和 capture 回执崩溃窗口；配置、账本或回执不能验证时 fail closed，并保留可重试对象。
- 安装版补验：当前公开签名 v0.3.37 已用隔离 data/config/agent 目录在 macOS 原生管理中心完成 G1 启用、Core active、显式停止与重启后保持 disabled；全程 `external_send=false`。恢复真实 config 后 Core `68004b2`、Projection/Kernel 与 51/240/43/9 保持。真实教师根缺少稳定 class_id 与同范围材料，因此按设计禁用启用按钮，未写合成数据绕过。
- Unverified：Windows/Linux 尚未执行 G1 原生界面启停；真实睡眠、通知点击和 Windows 旧版原位升级仍需验收。真实 provider 内容质量、60 故事/360 时间点正式盲测和真实教师连续试用未开始；G2–G5 普通聊天 ambient wiring、课表别名的真实材料验收和六领域逐域内容核对仍未完成。整体状态仍为“L4 功能收敛中”，不能写 `L4 established`。

## 2026-09-24 L4 同名多项日程逐项配对（源码与 staged 验收，未发布）

- Desktop `b029a45` 在 PDF/DOCX 来源修订中加入教师逐项配对：Core 来源指纹在模型识别前验证，预览不写入；提交重新校验候选指纹、来源 CAS、同名锚点、旧事项唯一性，保留原 Core ID，改期继续 `held`。同日同名而仅备注、结束日期或时区不同的项目可视且可访问地逐项区分。完整证据见 [逐项配对验收](../acceptance/2026-09-24-l4-document-pairing.md)。
- 隔离 Core 真实 DOCX E2、打包 Node/Mammoth 和页面点击链路通过；800×900 视口无整页横向溢出。`npm test` 1601 passed / 26 skipped / 0 failed，TypeScript、lint、actionlint 通过。公开 Latest 仍为 v0.3.36，本批未安装或发布。
- L4 的“同名多项同时变化”达到源码/staged 验收，正式安装版、真实老师材料和日历冲突最终决议仍待验；slot alias、六领域逐域内容核对仍未完成。下方 OCR 阶段记录仍有效，但本节取代旧表中“多项同时变化完全未实现”的状态。

## 2026-09-24 L4 扫描材料可信 OCR（源码与 staged 验收，未发布）

- Desktop `77e88f8` 为图片/三页内扫描 PDF 加入离线打包 OCR 来源，词级高置信与坐标校验、材料/页面哈希、单行完整日期/名称引文；不可信或无年份时 fail closed，不向模型发送扫描原图，不导入 OCR 时段、地点或课表。Core 仍固定 `c1edefd…` 且唯一拥有日程状态。准确证据和未验证条件见 [L4 扫描材料 OCR 验收](../acceptance/2026-09-24-l4-scanned-material-ocr.md)。
- 隔离 Core 的真实图片/PDF→OCR→日程写入→投影回读为 2 条 `inferred/hold`、`external_send=false`；打包 Node/PDF/WASM/语言数据的 staged smoke 与 800×900 隔离页面失败提示通过。`npm test` 1590 passed / 26 skipped / 0 failed，TypeScript、lint、audit、release verify、Cargo metadata、actionlint 均通过。
- L4 仅该 OCR 子项达到“已实现待正式安装及真实材料验收”；同名组多项同时变化的逐项配对、slot alias、六领域内容人工核对仍未完成。公开 Latest 仍为 v0.3.36。材料 OCR 失败提示刷新后不持久、正式签名包和 Windows/Linux 未验收，不能把本段记为整体 L4 完成。

## 2026-09-24 R18/R20 AI 协作输入与提醒续聊（开发态验收通过）

- Desktop `3c146fe` 及 PR #227 后续修正将“找 AI 继续聊 / AI 协作”的固定长模板改为可移除的事项参考；老师输入框留空且自由编辑，原草稿不被入口覆盖。页面参考与教师本次要求分开传给模型，历史消息默认显示老师原话，参考按需展开；工作台新要求遇旧草稿时必须明确选择。各模块改为传入对象事实，删除旧的“在这里输入”模板。
- 隔离 Core `b2c2bb8` 与本地合成模型的实际页面完成教学、成长、工作台和真实到期任务提醒续聊：异步项目就绪、切换事项、草稿恢复、发送、会话绑定、离开再进入及普通会话不串任务均回读通过；运行期排队/收回保留老师原话与参考，遇旧草稿先等待明确选择。清远端队列前同步保存本地副本，服务端精确快照后以私有恢复记录和请求 ID 处理并发/丢响应，完整落盘后 ACK 并清除明文。合入 Core `c1edefd` 对应的 Desktop 主线 #228–#230 后，全量 1590 tests 中 1564 passed / 26 skipped / 0 failed，TypeScript 与 lint 通过；AI 对话的页面 E2 仍是旧隔离 Core pin，不能替代新 pin 安装版验收。完整证据见 [AI 协作输入验收](../acceptance/2026-09-23-ai-collaboration-composer.md)。
- 此段记录的是当时的源码与隔离开发版验收；当时公开 Latest 为 v0.3.36，现由顶部 v0.3.38 发布记录取代。签名安装版的 AI 输入交互、窄原生窗口、真实模型语义和系统通知点击仍需另验，不能把提醒续聊局部通过等同 R21 全部完成。

## 2026-09-23 未完成计划与手机端目标（当前优先级）

| 顺序 | 原任务 | 尚未完成的交付 | 状态 |
| --- | --- | --- | --- |
| 近期 | L4 | 扫描 PDF/图片 OCR、同名多项配对与课表来源别名的真实材料验收；六领域内容逐域核对与真人反馈 | v0.3.40 三平台已公开并通过公网安装，macOS 原位升级与 Today 4+27 / 4+8 安装版交互通过；真实材料、教师决议、原生反馈表单和真实睡眠/通知仍未核对 |
| 近期 | R23 | JEV 受管理浏览器闭环；OpenConnector 受管 Action runtime；Core WorkCase capability 与 Receipt 落账 | v0.3.40 保持生产 Action 隔离和只读目录；安装版 JEV 已配置但单次实服测试返回 `service_unavailable`，不用于对话。实服 Action、权威落账、人工授权与 OS 隔离未实现；见 [JEV/OpenConnector 验收](../acceptance/2026-09-20-jev-openconnector-adapters.md) |
| 当前验收 | R22 / R15 | 安装版保存 7897、重启回读并从下一版经代理更新；Windows/Linux 旧版原位升级 | macOS 已从 v0.3.39 经 7897 原位升级到 v0.3.40，Core `68004b2`、51/240/43/9、模型/认证/设置/桌面偏好/代理摘要与唯一安装副本保持；Windows/Linux 旧版原位升级未验 |
| 验收批 | R21 / R22 / R25 | 通知点击回到事项、真实睡眠补跑、安装版故障插件 Safe Mode 恢复；Windows/Linux 旧版应用内升级 | 功能或源码回归已有，所列真实流程未验收 |
| 部署批 | R16 / L4 | 真实外部账号、学校隔离与备份恢复、正式盲测和教师连续试用 | 依赖目标环境、账号与真人参与，不计入本地工程通过 |
| 最后 | R26 | 手机离开局域网，经服务器安全访问同一教师会话与提醒 | 局域网桥接只是原型，远程服务尚未设计和实现 |

- R26 产品目标由用户确认：局域网同网段配对不是手机端的最终交付条件，后续不再把第二台手机的同 Wi-Fi 测试排在桌面/Core 收口之前。最终验收需在异地网络通过受认证的 HTTPS 服务完成会话续接、撤销和对象回读，Core 继续拥有状态与权限；具体托管、同步和身份合同须在实施前设计，不把当前本地 HTTP 网关直接暴露公网。
- R01/R02/R03/R04/R05/R06/R13/R14 的旧任务表仍有原生文件操作、首配、OCR、课堂内容与性能实机等逐项验收空缺；它们是已实现功能的验收/关账工作，不能与上表的待实现能力混为一谈。下方历史记录保留原始证据，以上方较新的发布与配对状态为准。

## 2026-09-23 文档同名 occurrence 消歧（工程验收通过，尚未发布）

- [Desktop #229](https://github.com/Intellinfinity/edupi-desktop/pull/229) 的提交 `082648e` 让同一 PDF/DOCX 内多条 `name + type` 相同的事项使用完整语义 variant ref；完全重复行折叠，改名重放稳定，旧 singleton ID 保持。
- 修订配对按“variant 精确匹配 → 剩余仅 1:1”执行。一项变化复用原 occurrence，并由 Core 按 revision/conflict 规则处理；日期或时段变化进入 held/conflict。多项同时变化、foreign legacy、删除 sibling 复活和教师已确认内容差异均在写入前拒绝。pre-typed inferred legacy 的同字节 typed 升级保留 canonical ID。
- 固定 Core `c1edefd…` 的真实 DOCX E2 覆盖两场同名会议、新旧 ID、一次改期无第三条重复和文档内 exact duplicate。全量 1547 tests，1521 passed / 26 skipped / 0 failed；TypeScript、lint、audit、`desktop:prepare`、staged runtime 和独立复审通过，`external_send=false`。
- Unverified：同名组两项以上同时变化仍缺教师逐项配对 UI；slot alias、图片/扫描 PDF 的可信 OCR、正式安装版、真实 provider、正式盲测和真实教师价值仍未验证。`proactivity` 仍默认关闭，整体状态仍是“L4 功能收敛中”。

## 2026-09-23 文档来源别名与材料删除传播（工程验收通过，尚未发布）

- [Core #177](https://github.com/Intellinfinity/edupi/pull/177) 合并为 `c1edefd2a2b77e3d10dfc9f0a47eceb7b5f7b1de`，将 PDF/DOCX `source_hash` 映射到 `schedule-evidence-*`，统一同哈希多副本、calendar/document 混合 evidence、calendar/timetable、准备/能力与反馈 lineage 的删除和恢复语义；Core 全量、CI 与独立复审通过。
- [Desktop #228](https://github.com/Intellinfinity/edupi-desktop/pull/228) 的提交 `3b7f1e5` 从 Core 当前 evidence 恢复 H2→H logical source alias，同时要求当前 accepted material target 证明同一 hash。删除材料或只有残留跨格式 evidence 时不自动绑定；slot、内容漂移、多 alias 和 direct/foreign 冲突继续 fail closed。
- 真实 route E2 覆盖 H2 精确重放、同哈希两份材料逐份删除、全部来源隐藏、恢复任一副本和恢复后无感重放。全量 1545 tests，1519 passed / 26 skipped / 0 failed；TypeScript、lint、audit、`desktop:prepare`、四项 staged runtime 与 bundle/model-host 8/8 通过，全部 `external_send=false`。
- 后续状态以上方 Desktop #229 为准：同一文档重复 `name + type` 已支持稳定多 occurrence 和单项变化；多项同时变化仍 fail closed。自动 alias 尚不覆盖 slot；图片/扫描 PDF 的可信 OCR、正式安装版、真实 provider、正式盲测和真实教师价值仍未验证。staged runtime 的 `proactivity` 仍为默认关闭，因此整体状态仍是“L4 功能收敛中”。

## 2026-09-23 PDF/DOCX 跨修订来源与删除传播（工程验收通过，尚未发布）

- [Desktop #226](https://github.com/Intellinfinity/edupi-desktop/pull/226) 以 `0f9ec30`、`f255674`、`bd10438` 完成 PDF/DOCX logical source、Core-owned CAS、稳定 occurrence、跨格式显式去重、旧状态接管、教师确认防降级、omission 保留和 tombstone 恢复防护；证据见 [PDF/DOCX 日程修订来源验收](../acceptance/2026-09-23-document-schedule-revision-source.md)。
- 真实 DOCX E2 已覆盖 route POST、新建/更新、同字节重放、不同字节显式绑定、stale CAS、改期 held、legacy/filename issuer、PDF/DOCX↔ICS、删 A 而 B 保持来源可见、H2 重传拒绝及明确 restore；全部 `external_send=false`。隔离浏览器来源选择与 omission 文案可见，console error/warn 为 0。
- 文档修订只增量 upsert，不因模型漏识别自动撤回。旧格式首次接管必须完整覆盖旧 issuer，并通过 held conflict 等待教师决定；Desktop 不保存第二份来源 baseline。
- packaged symlink worktree 的 trace leak 已用 exclusive owner directory、inode 与私有 marker 收敛；真实 `desktop:prepare` 后不再污染仓库根。
- 后续状态以上方 Core #177 / Desktop #228/#229 为准：H2→H exact replay alias、材料删除传播和同名 occurrence 单项变化已完成。多项同时变化、slot 自动 alias、图片/扫描 PDF、正式安装版、provider 质量、盲测和真实教师价值仍未验证。公开 Latest 仍为 v0.3.36/Core `860594a…`，整体状态仍是“L4 功能收敛中”。

## 2026-09-23 R25 故障扩展恢复与 R21 通知补验

- R25 源码回归提交 `dce3570`，环境为 macOS / Node 22.23.1。隔离的真实 Pi `DefaultResourceLoader` 在正常模式执行故障第三方扩展并记录加载错误；Safe Mode 不执行它、不删除文件，仍加载内置扩展；恢复正常模式后再次检测到同一故障。证据为 `lib/safe-mode.test.mjs` 的故障扩展用例。`node --test lib/safe-mode.test.mjs` 4/4 通过；补齐主线新增的锁文件依赖后，`npm test` 为 1510 tests、1484 passed / 26 skipped / 0 failed，TypeScript 与 lint 通过。
- R25 仍是部分验收：上述为隔离 SDK 进程，不等于在正式安装包中放入故障插件、`--safe-mode` 冷启动、点击恢复正常启动并核对用户数据。旧安装版的普通 Safe Mode 冷启动/恢复验收见下文；故障注入的安装版流程仍未执行。
- R21 本机安装版 v0.3.36 的“测试通知跳转”返回“系统已接受通知”，设置显示系统通知已开启。该结果只证明提交到 macOS 通知中心；通知中心没有暴露可操作窗口，未观察到实际送达或点击回到提醒，真实通知点击与睡眠唤醒继续为未验收。

## 2026-09-23 文本 PDF/DOCX 时间地点证据（工程验收通过）

- [Desktop #225](https://github.com/Intellinfinity/edupi-desktop/pull/225) 的提交 `fe53b51` 为文本 PDF/DOCX 增加原子 typed time/location 合同：同一原文摘录必须证明名称、日期、完整时段、时区/offset 和地点；DST、UTC/GMT、Unicode minus、冲突 offset、跨日和缓存重放均 fail closed，详细证据见 [文本材料时间地点验收](../acceptance/2026-09-23-text-schedule-evidence.md)。
- 真实 DOCX→提取→受控模型 JSON→Core v1.2 E2 通过；同字节改名不重复、typed cache 会重新提取原文重放验证、改源 hash 拒绝，最终事项保持 `inferred / hold / external_send=false`。release gate 与 symlink packaged server 闭包同步更新。
- 全量 1520 tests，1494 passed / 26 skipped / 0 failed；TypeScript、lint、audit、actionlint 通过，独立终审无 P0/P1/P2。
- 本节的跨修订来源缺口已由上方 Desktop #226 收敛；文档 omission 明确不自动撤回。仍未完成图片/扫描 PDF 的可信 OCR、重复同名同类事项消歧、source-hash alias、真实 provider 质量、Windows 安装版、正式盲测和真实教师价值。公开 Latest 仍为 v0.3.36/Core `860594a…`，整体状态仍为“L4 功能收敛中”。

## 2026-09-23 PDF、图片与 Word 日程来源身份（部分实现已验收）

- 非 ICS 材料的 schedule issuer 已从“文件名优先”改为“校验后的内容 SHA-256 优先”：同字节改名保持同一来源，同名不同字节严格分离；交付为 [Desktop #223](https://github.com/Intellinfinity/edupi-desktop/pull/223)，实现提交 `c8cb6f0`，证据见 [非 ICS 日程来源身份验收](../acceptance/2026-09-23-document-schedule-content-identity.md)。
- 全量 1509 tests，1483 passed / 26 skipped / 0 failed，TypeScript 与 lint 通过。该切片不改真实数据、不外发，也不生成正式安装包。
- 文本 PDF/DOCX 的 source evidence、occurrence/time/location 与跨修订合同现以上方 #225/#226 为准；图片与扫描 PDF 在没有可信 OCR/坐标证据前继续 hold，不自动做同来源遗漏撤回。
- 发布边界：公开 Latest 仍为 v0.3.36/Core `860594a…`；本批未发布或安装，交付与合并状态以 Desktop #223 为准。整体状态仍为“L4 功能收敛中”。

## 2026-09-23 上传 ICS 来源与循环日程收敛（开发验收通过，尚未发布）

- Core [#174](https://github.com/Intellinfinity/edupi/pull/174)、[#175](https://github.com/Intellinfinity/edupi/pull/175)、[#176](https://github.com/Intellinfinity/edupi/pull/176) 已依次合并，最终 pin 为 `b2c2bb809d4c4f8c09af7bc0e2741c025985dd3e`；Desktop 交付为 [#222](https://github.com/Intellinfinity/edupi-desktop/pull/222)，实现提交为 `e097865`、`1e4c2c8`、`1402691`、`ee71640`。完整证据见 [上传 ICS 日历来源收敛验收](../acceptance/2026-09-23-uploaded-calendar-source-sync.md)。
- `.ics` 现在走严格暂存和确定性解析，不调用模型；Core 持有原始 evidence、来源、occurrence、CAS 和 tombstone。支持全量修订、REQUEST/PUBLISH 增量、EXDATE、单次/整组 CANCEL、系列改时、recurring↔single、精确重放、重启回读和同来源其他 UID 保持。
- 风险门已覆盖错源/混源、旧 CAS、命名空间碰撞、history 截断、丢响应重试、active tombstone 与并发恢复。取消 no-op 绑定 source+evidence hash、batch request 与最终 source→ledger 复核；无关 ambient snapshot 漂移不阻塞。
- Desktop 最终全量为 1509 tests，1483 passed / 26 skipped / 0 failed；TypeScript、lint、audit、actionlint、source/staged uploaded-calendar E2、staged occurrence/conflict/feedback/desktop、bundle closure 3/3、model host 2/2 和 packaged 页面操作通过。页面实际完成首次导入及“导入 1 项、撤回 1 项”的来源更新，console error/warn 为 0。
- 发布边界：以上是当前开发分支和 packaged staged 证据，公开 Latest 仍是 v0.3.36/Core `860594a…`；未生成、签名、上传或安装包含本批的正式 Release。
- Unverified：文本 PDF/DOCX 已由上方 #225/#226 建立保守 occurrence/来源修订合同；图片、扫描 PDF 与 legacy DOC 仍缺可信合同。Windows 安装版 ICS、旧版应用内升级、通知点击、真实睡眠补跑、正式盲测和真实教师价值未验证。整体状态仍是“L4 功能收敛中”。

## 2026-09-23 L4 风险收敛与行程 occurrence 配对（v0.3.36 应用内升级通过）

- 当前发布状态覆盖下方历史结论：v0.3.30/v0.3.33/v0.3.34 的 macOS 签名 helper 启动失败，三版已改回 draft；v0.3.35 修复签名并从 v0.3.29 手动 bootstrap。v0.3.36 增加更新公钥构建门禁，本机从 v0.3.35 实际完成应用内下载、验签、替换和重启；Core `860594a…` 就绪，51/240/43/9 与模型/认证/设置摘要保持，唯一安装副本和 Gatekeeper 通过。公开 Latest/三条 feed 均为 v0.3.36。完整证据见 [v0.3.36 updater 验收](../acceptance/2026-09-23-v0.3.36-in-app-updater.md)。

- Core 风险批已按顺序合并：[Core #170](https://github.com/Intellinfinity/edupi/pull/170) 为 `03a25b0e3a2d40ceb60040d00685f3841ac57b7e`，[Core #171](https://github.com/Intellinfinity/edupi/pull/171) 为 `d1478ce6d917bbea03db7df5c01854d3500a9ef5`，[Core #172](https://github.com/Intellinfinity/edupi/pull/172) 为 `172f75531f84b0bb0fca422598bd895eb2920cb8`，[Core #173](https://github.com/Intellinfinity/edupi/pull/173) 为 `860594a05c5d32617fffdbdf03d56e6ade6dc211`。#172/#173 的 `core-quality` runs `35782721446`、`35788428478` 均通过。Desktop 现在精确 pin 最后一个 merge commit，Desktop/Runtime component hash 分别为 `sha256:5a767d1c…` 与 `sha256:f98d0de5…`。
- Risk 已完成源码与 packaged staged 收敛：反馈只接受当前 Core 目标的真实领域、班级和学科；日程按 issuer + occurrence ref 稳定标识，精确重复合并，同一 occurrence 改期进入 hold 和 owner 审核，“保留两项”对 same-ref 冲突被拒绝；来源删除、旧提醒、旧进程写入和 snapshot CAS 均 fail closed。显式冲突审核在 ambient planning 默认关闭时可用，owner 二次凭据仍必需，conversation、intent、attention 和自动调度保持关闭。occurrence E2 从首次 intake 起保持 ambient 开启，command receipt 的 after snapshot 与紧接读取完全一致，不再依赖切换模式的绕路。
- Desktop 已完成源码与 staged 证据：`npm test` 1451 tests，1425 passed / 26 skipped / 0 failed；TypeScript、lint、`desktop:prepare`、packaged Core closure 3/3、隔离 model host 2/2 通过。source 与 staged occurrence E2 均完成 intake、精确重放、v1.2 投影、改期 hold、same-ref keep-both 拒绝、replace 和重启回读；source/staged schedule conflict 在 ambient 默认关闭时完成 owner bootstrap、读取、决定、重放与重启回读；feedback 与 desktop runtime 同时通过。完整记录见 [Core 860594a 与 Desktop occurrence 配对验收](../acceptance/2026-09-23-desktop-core-occurrence-pin.md)。
- v0.3.34 发布前 P2 已修：所有 review/task/memory/delete/restore mutation 都在验证回执后重读 occurrence v1.2 当前快照，教师资料审核后时间、时区、地点和 occurrence ref 不消失；旧 owner state 缺持久 key 时普通 Core 降级启动，owner/反馈/冲突读取统一 fail closed，ambient 仍阻止启动，不自动重绑、不修改旧状态。全量 1425 passed / 26 skipped / 0 failed，source occurrence mutation E2、lost credential conflict E2 与真实旧状态升级演练通过。首次 run `35804036187` 在上传前暴露并修正 409/503 错误映射，空 draft 已删除。
- v0.3.34 曾由 merge `c492aea` 发布：Release `394223451` 有 11 项资产和 7 个签名 updater 键，Apple DMG submission `192c6e32-de59-47d3-9f12-4e5b54702eb4` Accepted；Linux `35811719843` 与 Windows `35811727023` 公共安装启动通过。macOS 实装反证后该 Release 已撤回为 draft；这些构建证据不构成 macOS 运行验收。
- Unverified：文本 PDF/DOCX 已形成保守 occurrence、时区、地点和来源修订链，但重复同名同类事项、source-hash alias、图片/扫描件仍未完成；ICS 与文档开发态收敛尚未进入正式安装版。macOS 后台通知点击与真实睡眠唤醒尚未执行；Windows/Linux 旧版应用内升级也未由干净安装替代；旧随机 owner key 没有自动迁移，已有 owner 状态缺凭据时继续保留数据并 fail closed。
- L4 仍为“L4 功能收敛中”：六领域机制和统一反馈通道已有工程闭环，但实际教学内容仍需逐域人工核对；正式盲测、真实教师 5 日基线、至少 10 日试用和不少于 20 个机会仍未开始。真实教师价值由用户组织，本地合成反馈不计入价值门。
- 版本边界：v0.3.33 只包含 Core G6 且 macOS helper 同样启动失败；occurrence/Core `860594a` 配对和两项 P2 修复已由 v0.3.35 修复发布并在本机安装验收。v0.3.29 缺 updater 插件，本次手动 bootstrap 不冒充应用内验签升级。

## 2026-09-23 v0.3.32 DMG 公证、启动回滚与 v0.3.33 恢复（历史，已由 v0.3.35 取代）

- v0.3.31 已由正式 run `35757858707` 从 merge `bef61195` 完成三平台构建、签名和 manifest，公开 Release 含 11 项资产；canonical `updater-feed` 为 0.3.31、7 个平台键，更新资产均走 GitHub API。macOS updater tar 内 `.app` 的 Developer ID、公证和 Gatekeeper 验收通过。
- R22 公证缺口已定位：v0.3.31 workflow 在 Tauri 公证 `.app` 后才生成并签名 DMG，没有把 DMG 再提交 Apple 公证。公开 DMG 的 `codesign` 通过，但 `stapler validate` 无 ticket，`spctl --type open` 为 `Unnotarized Developer ID`；因此不能把 v0.3.31 DMG 记为已装订公证。
- v0.3.32 正式仓库和首选 Raw feed 已统一为 `Intellinfinity/edupi-desktop`，旧 PIGU Raw 与 Release URL 仅作迁移 fallback；macOS 在上传后单独提交 DMG 公证、staple、Gatekeeper 验证，再按精确 Release ID 事务替换。替换前核对唯一 tag、draft 和目标 SHA，先保留旧资产，上传后重新下载核对 size/SHA-256，成功才删除备份；上传或验真失败恢复旧资产，备份清理不确定则保留已验真资产与备份并让 manifest 阻止发布。
- R22 的 DMG 链路验收通过、安装启动未通过：首轮 `35771039553` 的 Linux/Windows 构建成功，macOS 因 G6 临时根 attestation 单点失败并保持 draft；同提交单平台 run `35772209888` 完成 DMG 公证与 manifest。Release ID `394034871` 固定 merge `9f33463`，submission `500735b4-4a03-4b0b-8376-c6cf3270c48c` Accepted，runner staple/validate 与 Gatekeeper 通过，事务重传 SHA `3ee2667b…`；公开包本机 codesign 与 Gatekeeper 复核通过。
- 随后的 Linux/Windows 公共安装验收均失败；诊断 run `35783207989` / `35783220232` 证明 packaged server 缺 `next`。v0.3.31/v0.3.32 已退回 draft，v0.3.30 恢复为 Latest，feed 由非强制快进 commit `446a73a` 恢复 v0.3.30/7 键；本机更新接口也已回读 0.3.30。完整证据见 [v0.3.32 公证与回滚记录](../acceptance/2026-09-23-v0.3.32-notarized-dmg.md)。
- v0.3.33 修复普通 standalone `node_modules` 被排除的问题，保留 symlink/NFT 路径，并增加最终零 symlink/realpath containment 与三平台仓库外 staged server 启动门禁。正式 run `35789747783` 三平台和 manifest 全绿；Linux `35792864973` 与 Windows `35792875124` 公共安装启动通过。DMG submission `2a5b8e12-9340-4ca2-b6f9-7dd78f137862` Accepted，公开摘要和 Gatekeeper 通过。证据见 [v0.3.33 packaged server 恢复验收](../acceptance/2026-09-23-v0.3.33-packaged-server-recovery.md)。
- 本地门禁通过：`npm test` 1398 项中 1373 passed、25 skipped、0 failed；TypeScript、lint、npm audit、release verify、目标仓库校验、actionlint、`cargo metadata --locked` 与 28 项 Tauri/Cargo 测试通过。41 项发布事务定向测试覆盖发布/改 target/重复 tag 拒绝、上传失败、哈希不符、进程中断恢复、DELETE 响应丢失和 cleanup 持续失败；独立复审无 P1/P2。
- 当时本机唯一安装副本为 v0.3.29；更新接口检测 v0.3.33。Core/投影/Kernel ready，51 学生/240 任务/43 校历/9 课表、模型/认证/设置摘要和手机默认关闭均已记录。后来 macOS 签名 helper 启动反证及 v0.3.35 安装验收以上方当前状态为准。
- 当前 L4 配对已通过 v0.3.34 的 Linux/Windows 安装，但 macOS 包启动失败并已撤回。v0.3.29 缺 updater 插件，须等修复版手动 bootstrap 验证。R23 JEV 实服/受管浏览器/Core Receipt 与 OpenConnector 安装版 sidecar 仍未完成。

## 2026-09-22 v0.3.31 手机中断恢复与 Core G6 配对（历史，已由上节取代）

- 当前分支 `feat/jev-openconnector-integration`、PR #207；源码版本 `0.3.31` 精确 pin Core G6 `acce81e3b59ae93a998e7c1e9d1f008059ec3e85`。只使用独立干净 checkout 打包，Core 主工作树的未提交改动未触碰；下方 G5 条目是这一版本较早的历史快照，现由本节取代。打包后远端 `main` 又合并 #169 为 `156ee8e`，新增 owner 审核日程冲突；该合同不在本次签名包，下一轮配对时单独验收，不能宣称 Desktop 已消费。
- R26 手机中断恢复已实现、待安装验收：响应头和 JSON 正文都受截止时间约束；配对响应丢失后只允许同一随机请求键重放，缺失或错误键不得取回激活令牌；退出手机撤销服务端授权。发送 POST 中断不自动重发、恢复可误发草稿或凭同文本消息自动确认；后台继续回读会话，须教师查看并明确核对。浏览器延迟 POST 为模拟响应，不冒充真实模型完成；真实第二台手机、网络切换和安装版重启仍未验收。默认关闭、可信局域网 HTTP 边界不变。
- R21/R22 与 Core G6 配对已实现待远端/安装验收：可信反馈目标新增领域与班级/学科校验，未知范围不产生正向评价；日程歧义写入和旧进程写入受到 Core 围栏。Bridge v1.1、12 命令、`education_workspace` 和 `external_send=false` 不变。隔离 G6 全量 1377 通过/9 跳过、TypeScript、lint、Core 反馈和日程测试、生产资源 Core/投影 ready、反馈错班拒绝与回读及独立模型 host 通过；证据见 [G6 配对验收](../acceptance/2026-09-22-desktop-core-g6-pin.md)。公共 Release、应用内验签升级、原生通知/睡眠和真实价值仍分别待验收。
- R23 JEV 实服/受管浏览器/Core Receipt 与 OpenConnector 安装版 sidecar 仍未完成；Windows/Linux 旧版升级和学校设备继续外部待验收。不能用 G6 pin 或这轮测试总数替代这些流程。
- R22 正式发布现为外部阻塞：Desktop #207 合并为 `0d36b5f`，run `35714740346` 已通过三平台源码质量门和 Apple 六项凭据门，但三平台在私有 Core checkout 统一收到 SSH `Repository not found`；组织禁用 Deploy Key，注册新只读 Key 返回 HTTP 422。`v0.3.31` 仅为绑定该 merge SHA 的草稿，manifest/feed 未发布，本机安装版仍是 0.3.29。禁止用广权限个人 OAuth token 替代；等待仅限 Core 的短期 Contents 只读凭据或组织批准的等价方案，仍需重跑同一草稿、三平台、公证、更新与安装验收。
- R22 凭据路径修正由 [Desktop #210](https://github.com/Intellinfinity/edupi-desktop/pull/210) 承载：已把三套打包工作流的 Core checkout 统一到新仓库，并在有受限 Token 时优先 HTTPS、否则沿用旧 SSH。29 项工作流测试、release/preview 的 actionlint 和 lint 通过；不宣称该 PR 能在缺凭据时完成发布。当前 `gh auth` 返回 401，需要重新登录；PR 公开只读 API 显示 head `b33b3ed` 且可合并，依赖审计因未改依赖的路径过滤无新检查。直接 Raw feed 本机超时，经 GitHub API 读取的公开 feed 仍为 0.3.30/7 平台键。
- R21 安装版原生通知仍未验收：本机唯一正在运行的 EduPi 仍是 0.3.29、Core `d05cf89`，Core/投影/Kernel ready，51 学生/240 任务/43 校历/9 课表与模型、认证、设置文件摘要保持；原生设置显示“系统通知 待授权”，未替教师点击系统授权或宣称通知中心跳转成功。
- R27 新增 Core #169 日程冲突审核消费（未实现）：已合并 Core `156ee8e` 在 Runtime 新增 `schedule_conflicts_read`、`schedule_conflict_resolve`，要求 owner 控制与 `conflict_id`、revision、内容及冲突哈希；决定限于保留原项、替换候选、保留两个不同项。Desktop 当前 G6 pin 不包含这两个操作。先完成 v0.3.31 安全发布，再在独立 G7 配对里接日程工作台的明确审核、失效拒绝、重放和跨页重读，不提前把 Core 合并等同于可用 UI。

## 2026-09-22 v0.3.31 手机安全修复与 Core G5 配对（历史阶段）

- 该阶段源码版本 `0.3.31`，Core 当时精确 pin `7cbb280eaf33bdb259e719a0149b7f2ca343d356`；Bridge v1.1 schema、12 命令和教育投影不扩权。Core G5 的家校沟通仍为 Core 内部草稿能力，桌面端未开放外发。后续 G6 配对状态以上方新记录为准，不以更新 pin 代替真实教学价值验收。
- R26 风险修正（已实现待安装验收，取代下方 v0.3.29 LAN 隔离已验收的旧结论）：公开 v0.3.30 在开启手机入口时可伪造 loopback Host 接触桌面 API。新包将 Next 固定监听 loopback，并把限定路径的网关绑定具体 LAN 地址；配对管理要求桌面进程令牌，未探测到真实网关就不显示手机地址或生成配对码。隔离 LAN 双接口实测：伪造 Host 的会话与配对管理均为 403，合法手机配对、批准、Cookie 会话回读均为 200；0.3.31 standalone 手机页无刷新显示会话，撤销后从已打开和未打开会话均自动退出，390×844 无溢出。真实第二台手机、网络切换与 0.3.31 安装版仍未验收。LAN 手机流量仍是 HTTP，默认关闭，仅在可信局域网启用；不受信任网络需要独立的加密接入方案。
- R25 风险修正（已实现待安装验收）：Safe Mode 只传入 Core 清单列出的内置 Skill，并在 SDK 加载结果中过滤误传的教师目录 Skill；正常模式不变，不复制或删除教师 Skill。隔离 SDK 加载器测试通过；故障插件冷启动与正常模式恢复需要在 0.3.31 包内复核。
- R22 发布门禁（已实现待远端验收）：正式 Release 缺任一 Apple 六项凭据就不建 draft；macOS 在上传资产后、公开 Release 前校验 `.app` 代码签名及公证 ticket、DMG 签名和 Gatekeeper。G5 隔离生产构建的 server/Core ready、教师反馈令牌拒绝与写入重放、模型 host 独立 localhost 调用通过，macOS CI 现在重跑这三项。v0.3.31 三平台签名发布、旧包应用内验签升级和用户数据保持仍待验收。
- R21 通知中心点击、真实睡眠唤醒与补跑，以及 R23 JEV 实服/受管浏览器/Core Receipt、OpenConnector 安装版 sidecar 仍为部分实现或未验收；Windows/Linux 实机应用内升级、学校设备与账号继续外部待验收。详细操作与证据见 [v0.3.31 验收记录](../acceptance/2026-09-22-v0.3.31-mobile-safe-g5.md)。

## 2026-09-22 Developer ID 签名与公证链路

- Apple Developer ID Application 证书已创建、导入本机钥匙串并导出受限 `.p12`；p12 同时携带 Developer ID G2 中间证书，`security find-identity` 回读有效身份。
- GitHub Actions 六个 Apple Secret 已配置；发布 workflow 的 macOS 资源签名修复已推送到远端 `783faf6`，对 packaged server/Core 的 Mach-O、dylib、node addon 和 helper app 加入 timestamped hardened-runtime 签名。
- `npm test`、TypeScript、lint 和 audit 已通过；最终 run `35676436480` 三平台与 manifest 全绿。Apple submission `3e2d7f01-39bd-430f-8260-454d0df6bc28` 返回 `Accepted`，Tauri 完成 stapling，Latest `v0.3.30` 已发布并包含 11 个资产；公开 DMG 的 `codesign` 与 `spctl` 验收通过。

## 2026-09-21 对话输入、手机入口与 Core Runtime 修复补记

- Desktop 提交 `2e36729` 已完成三条反馈的代码收口：流式三点菜单与方形停止键、加号附件菜单、左下主导航手机图标及手机桥接设置定位。
- Core Runtime 修复已加入缺库 fail-closed、死 admission lease 恢复和桌面 token 边界；安装版 server/Core/projection/kernel 已回读 ready，隔离 memory-write 通过。
- 解锁后补齐安装版视觉与交互：附件菜单、流式三点菜单、方形停止键、主导航/输入区手机入口均真实操作；iPhone Simulator 经 LAN 完成配对、批准、100 会话/20 提醒回读、撤销与 loopback 恢复。测试会话已删除。
- 公开 `v0.3.29` 尚未包含本提交；`d62f3cf` 已把版本推进到 `0.3.30` 并推送。发布只剩 Apple Developer ID 证书与公证 credentials：当前 GitHub secrets 和本机钥匙串均没有这些身份，不能发布 ad-hoc 包替代公证验收。
## 2026-09-22 L4 风险、未验证项与下一步

- 合并：Core [#166](https://github.com/Intellinfinity/edupi/pull/166) 最终 head `bd39463` 的 `core-quality` 成功，合并为 `7cbb280`；Desktop [#206](https://github.com/Intellinfinity/edupi-desktop/pull/206) 最终 head `35ceb67` 的 `audit`/`rust-audit` 成功，合并为 `4d55f88`。Desktop 仍精确固定已合并的 Core G4 `368bcd8`，不把 G5 主线合并冒充已打包。该批未发布安装包，合并、发布和用户验收是不同状态。
- R21/R22 实现与隔离验收：Desktop #206 补日历/课表上传的稳定语义 ID、顺序无关来源哈希、反馈令牌、教师显式评价与精确重试。`npm test` 1326 passed / 25 skipped / 0 failed，TypeScript、ESLint、安全审计和 G4 staged server 的无令牌拒绝、绑定回放、重读通过；完整边界见 [G4 验收](../acceptance/2026-09-22-desktop-core-g4-pin.md)。原生通知点击、真实睡眠、干净安装仍未验收。`release:verify` 因公开 `v0.3.30` 高于主线/该 PR 的 `0.3.29` 而失败，本批不冒充发布。
- Risk（部分实现）：先将反馈和时间安排的权威班级/学科/身份、来源修订与删除传播接入 Core 投影；覆盖同日不同事项、用户任意上传行程的去重和冲突，不将日历/课表导入等同于所有行程。保留决策、显式评价、纠正与撤回的可追溯关系；当前只在已有可信 class/subject 时开放 Today 评价，不伪造范围或使用价值。
- Unverified（已实现待验收/部分实现）：从 Core G5 merge commit 开新 Desktop pin PR，同步 schema/fixtures/manifest 并验证 staged server；在隔离原生安装版完成 Today 审核→评价→失败重试→重启回读、后台通知显示/点击、托盘、真实睡眠唤醒、升级与权限收窄撤回，macOS 和 Windows 分别留证据（R21/R22）。现有源码通过不替代这些流程。
- L4（未验证）：完成 G6 安全 veto 和六领域 Desktop 消费，逐域非盲核对实际产物、拒绝/取消/修订/重启；六领域及安装版闭环之后冻结 60 故事/360 时间点与预算，再做正式盲测。真实教师的 5 日基线、至少 10 日试用与不少于 20 个机会由用户组织，合成反馈不计入价值门。整体状态仍是“L4 功能收敛中”，不是 `L4 established`。

## 2026-09-20 更新链路、Safe Mode 与手机桥接（v0.3.29）

- R24 更新链路迁移：验收通过（macOS bootstrap + 三平台发布）。v0.3.29 已发布，Raw `updater-feed` 有 7 个平台键，资产 URL 全部为 GitHub API endpoint；旧 v0.3.28 完成一次手动 bootstrap，版本、教师数据和模型配置保持。下一跳 Tauri 自动验签安装需等 v0.3.30 验收。
- R25 DSH 式 Safe Mode：安装版验收通过。`--safe-mode` 冷启动、横幅、只读工作区与正常模式恢复均已回读；只暂停第三方 Plugins/Skills，Core、JEV/OpenConnector 边界与数据未改。真实损坏插件夹具仍待独立故障注入。
- R26 手机继续对话：同机 LAN 验收通过。显式开关、LAN 隔离、短时配对码、教师批准/撤销、HttpOnly cookie、会话/提醒回读和关闭后回到 loopback 均有证据；未开放 Core 写入、JEV/OpenConnector、文件操作或公网隧道。真实第二台手机和网络切换仍待外部设备验收。完整证据见 [v0.3.29 验收](../acceptance/2026-09-21-v0.3.29-update-safe-mobile.md)。

## 2026-09-20 提醒工作台重构

- Desktop [#196](https://github.com/PIGU-PPPgu/edupi-desktop/pull/196) 将提醒页从窄列原生 disclosure 列表改为全宽主从工作台：左侧队列承载状态、标题和时间，右侧展示详情与“继续聊 / 查看事项 / 稍后提醒 / 从提醒中移除”；现有 Core 投影和 `/api/edupi/reminders` 读写语义保持不变。
- 修复对话页两列网格在隐藏会话侧栏后仍保留 280px 列的问题；1440×900 使用 406px 队列 + 706px 详情，800×900 与 390×844 改为纵向队列 + 详情，均无横向溢出。隔离数据根中 5 条真实投影提醒完成选择、状态切换和刷新回读，“稍后提醒”从 `0` 变为 `1` 且待处理从 `5` 变为 `4`，刷新后保持；控制台 error/warning 为 0。证据见 [提醒工作台验收](../acceptance/2026-09-20-reminder-workbench.md)。
- 源码开发版验收通过后，Desktop [#197](https://github.com/PIGU-PPPgu/edupi-desktop/pull/197) 将改动发布为正式 Latest [`v0.3.28`](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.28)；workflow `35505373874` 三平台和 manifest 全绿，11 项资产、7 个 updater 平台键完整。当前本机安装版仍是 v0.3.25，受 `github.com:443` 下载阻塞，不能把本次页面改动记为安装版通过，也不改变 R21 的系统通知点击与睡眠唤醒边界。

## 2026-09-20 v0.3.27 JEV 设置与连接适配器

- Desktop PR [#192](https://github.com/PIGU-PPPgu/edupi-desktop/pull/192) 已合并，设置页提供独立 JEV URL/API Key/模型/阈值配置；API Key 只存服务端 0600 凭据文件，不进入聊天模型或浏览器 localStorage。PR [#194](https://github.com/PIGU-PPPgu/edupi-desktop/pull/194) 已发布正式 Latest `v0.3.27`，workflow `35484119032` 三平台和 manifest 全绿。
- 本机 v0.3.25 → v0.3.27 应用内更新仍受 `github.com:443` 外部网络阻塞；三次下载中断均未进入验签/替换，不能标记安装验收通过。JEV 真实付费服务、受管浏览器执行器、Core capability grant/Receipt 落账继续按 R23 保持部分实现。

## 2026-09-19 Core 执行反馈配对

- Core PR #145 将 G1 执行结果回流 Ambient planning：`draft_ready` 投影为 `already_ready`，失败进入分类等待/升级，恢复结清旧失败，stale 重新打开为 `update`；重复回放不追加事件。Desktop 已把 Core pin 更新到 merge commit `d05cf89df067a78602883c6bd95a37f8b0c122f7` 并同步 Runtime/Desktop manifest 身份。
- 源码配对验收通过：C2/C3、packaged bundle、Ambient Today runtime、Desktop 全量 1243 passed / 0 failed、TypeScript、ESLint、audit 和 release verify 均通过。证据见 [Core 执行反馈配对验收](../acceptance/2026-09-19-core-ambient-feedback-pairing.md)。安装版与真实教师价值仍未验收。

## 2026-09-19 Core L4 Today 投影配对

- Desktop 固定 Core `e8623a34715a96a1ad94cc2971727c037886fbbd`，Today 新增只读“自动准备”分区，消费 Core `l4_preparation` 投影并区分已准备好、自动进行、需要判断；Decision 保持 `apply=false`，attention 保持 `desktop_only`，ambient planning 默认关闭，仅在 `EDUPI_AMBIENT_PLANNING=1` 时启用。
- 直接 education snapshot 读取在显式 ambient 模式下先确保受管 runtime，修复与 status ensure 的竞态，避免回落到一次性 Core 后丢失 active planning 投影。干净 Chrome 验证中 workspace、材料 staging、kernel 和 reminders 均 200，控制台 error/warning 为 0；证据见 [Core L4 Today 投影配对验收](../acceptance/2026-09-19-core-l4-today-pairing.md)。
- 本批完成源码开发版隔离验收，Desktop 版本提升到 0.3.25 以满足 release verify 的公开 Latest 版本边界；v0.3.25 尚未构建发布，安装版冷启动、托盘、睡眠唤醒、通知点击、升级和数据保持仍归 R21/R22，不由开发版证据代替。
- v0.3.25 发布与实测：最终 workflow 35442065007 三平台与 manifest 成功，本机 0.3.24 原位升级到 0.3.25 且 Core/模型保持；通知二进制进入 UN 路径，但系统设置和通知中心仍无 EduPi，点击测试只证明命令返回，不能证明显示或跳转。证据见 [v0.3.25 通知交付边界](../acceptance/2026-09-19-v0.3.25-notification-boundary.md)。


## 2026-09-17 `v0.3.20` 安装更新收口

- R18/R21 收口：v0.3.21 先修复 800px 原生最小宽度并完成原位升级；v0.3.22 再修复浮层焦点恢复与 worktree 下拉 Escape。macOS 原生 800×900 窗口实际可用，主动协作 Escape 后焦点回到入口，worktree 下拉从任意子项 Escape 后关闭；Core 与 50/240/43/9 数据在两次原位升级后保持。通知中心和点击回调仍无证据，真实睡眠唤醒继续外部阻塞。证据见 [窄窗复核与通知边界](../acceptance/2026-09-18-r18-native-window-and-r21-boundaries.md)。

- R19 权限入口补强：设置页“桌面控制”收敛为一个主按钮驱动的权限流，先辅助功能、后屏幕录制、再授权重启；等待期间静默轮询，重新检测与停止控制保留为可访问图标动作。开发页 800×900、状态机、TypeScript、ESLint 和 Tauri invoke mock 流通过，原生系统授权与安装版验收见 [桌面控制权限一键流](../acceptance/2026-09-18-computer-use-permission-oneclick.md)。
- v0.3.23 发布与升级：[#179](https://github.com/PIGU-PPPgu/edupi-desktop/pull/179) 合并后 workflow [35343391371](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/35343391371) 三平台与 manifest 全部成功，公开 Latest 11 项资产、7 个签名平台键；macOS 从 0.3.22 应用内下载、验签、原位替换并重启到 0.3.23，唯一安装副本、Core/数据/模型配置回读保持。原生 TCC 授权因 ad-hoc 签名仍不承诺跨版本稳定。证据见 [桌面控制权限一键流](../acceptance/2026-09-18-computer-use-permission-oneclick.md)。
- v0.3.23 跨平台 CI 安装：Linux [35406232707](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/35406232707) 在干净 Ubuntu runner 下载、安装 Debian 包并在 Xvfb 启动到 Core/projection ready；Windows [35406231497](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/35406231497) 下载安装 NSIS 包、启动应用并通过 native locked check。证据见 [跨平台 CI 安装验收](../acceptance/2026-09-19-v0.3.23-cross-platform-ci-installs.md)。它们不等同于学校实机升级，R22 目标设备验收继续保留。
- R21 通知授权修复：v0.3.24 在 macOS 原生命令返回前请求 UserNotifications Alert+Sound 授权，并把拒绝/超时映射为教师可处理提示；公开包二进制与 Linux/Windows runner 安装检查通过。当前本机前台为 loginwindow，安装版授权弹窗、通知显示与点击仍未验收。证据见 [v0.3.24 通知授权修复](../acceptance/2026-09-19-v0.3.24-notification-authorization.md)。
- R19/R21 追加补验：空模型安装版把模型缺失收敛为“连接模型/打开 AI 与模型”，后台管理显示“模型数据不可用”且不泄漏内部错误码；当前正式安装版连续两次 prepare ensure 后 Kernel 仍为 17 total / 15 failed / 2 succeeded，15 个缺材料 fire_key 无重复展开。系统通知点击与真实睡眠唤醒仍未验收。证据见 [行动入口与幂等补验](../acceptance/2026-09-18-r19-r21-action-recovery.md)。
- R20 追加 macOS 安装版隔离数据实测：教学重点、学生档案、材料、任务审核、日程和成长方法在安装版页面完成创建/编辑/审核/删除/恢复中的适用链路，并跨 Today、教学、材料、班级、日程、成长与回收站回读；隔离 server 重启后 Core/projection/kernel ready，对象和任务状态仍保持。2026-09-18 补齐成长“验证/发布”与真实对话产物绑定后，R20 的 macOS 安装版隔离链路验收通过。证据见 [R20 安装版对象连续性验收](../acceptance/2026-09-17-r20-installed-object-continuity.md)。
- Desktop [#165](https://github.com/PIGU-PPPgu/edupi-desktop/pull/165) 已合并，merge commit `18cd6be232737a6c0972083065f08945b371b07d`：回收站移入管理中心，聊天产物改为悬浮面板，AI 协作新增主动协作浮层并读取真实 reminder、proactive kernel 与任务投影。发布前 `npm test` 1255 tests、1230 passed、25 skipped、0 failed，TypeScript、ESLint、安全审计、Cargo locked 元数据和 release verify 均通过。
- Desktop [#166](https://github.com/PIGU-PPPgu/edupi-desktop/pull/166) 已把该批改动发布为正式 Latest `v0.3.20`，Release commit `3b173f6a95cb566bc69188542a5268d44c11c199`。Workflow [35210481151](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/35210481151) 三平台构建、发布和 manifest 全部成功；11 项资产完整，`latest.json` 有 7 个签名平台键。
- 本机已从运行中的 0.3.19 应用内原位升级到 0.3.20 并重启。磁盘仍只有一个 `/Applications/EduPi.app`；更新接口返回 0.3.20/0.3.20/false；Desktop、Pi、pi-web 组件版本分别为 0.3.20、0.84.1、0.8.7，Core commit `19c0fd5182c6c20d6534973e506d6fa36acc1b06`。
- 升级后 Core/projection/kernel 均 ready，教师资料、50 名学生、240 个任务、43 个校历节点、9 个课表、45 条记忆、20 份产物、13 个可见模型和默认模型 `zai-coding-cn/glm-5.3-flash` 回读保持。安装版实际确认聊天无回收站、产物浮层不挤压聊天、主动协作显示待处理项并可进入材料；回收站读取 5 个可恢复对象和 5 条历史。完整证据见 [安装更新验收](../acceptance/2026-09-17-v0.3.20-installed-update.md)。
- 剩余边界：Windows/Linux 应用内升级、真实系统通知点击、睡眠唤醒与重启幂等补跑未验收；macOS 仍为 ad-hoc 签名，稳定 Developer ID、公证与系统授权跨版本保持继续阻塞。

## 2026-09-16 下一轮 Core 中心桌面优化

界面继续以 Core 对象、状态和可执行动作组织。图标只替代含义明确的直接动作，并始终保留 tooltip、ARIA 名称、键盘操作和必要的数量/状态；教学对象、权限模式、模型状态、错误原因及不可逆后果继续使用文字。

| 编号 | 范围 | 验收条件 | 当前状态 |
| --- | --- | --- | --- |
| R18 | 桌面动作语言与布局：统一对话、模块标题、抽屉和工具条中的图标、徽标、悬浮说明与焦点状态，删除重复文字并消除浮层争位 | 1458px 与 800px 视口无重叠；可用 Escape/Tab；图标动作有可访问名称；页面无失败请求或脚本错误 | 第一批已随 `v0.3.18` 发布：Desktop #146 让对话文件与已删除入口共享右上角空间；[#156](https://github.com/PIGU-PPPgu/edupi-desktop/pull/156) 与 [#158](https://github.com/PIGU-PPPgu/edupi-desktop/pull/158) 统一详情动作并修复窄窗布局；[#165](https://github.com/PIGU-PPPgu/edupi-desktop/pull/165) 将回收站移入管理中心，让产物和主动协作使用不挤压消息的悬浮面板。开发版 1458/800 视口、焦点、真实 Core 数据与零错误证据见 [动作验收](../acceptance/2026-09-16-core-action-icons.md) 和 [聊天浮层验收](../acceptance/2026-09-17-proactive-chat-surfaces.md)；v0.3.20 安装版页面完成 1458×900 与 800×900 重叠、Tab 循环和 Escape 复核，v0.3.21 解除 900px 最小宽度限制，v0.3.22 在原生 800×900 完成 Escape、焦点恢复和 worktree 下拉关闭。2026-10-26追加本机`cafce3a4`主/二级导航与共享折叠验收，宽窄窗、列表焦点/查询/滚动、详情和真冷启通过；本地预览未合并发布，既有Runtime异常及用户视觉认可单列。2026-10-26至27日 R18逐页UI子项本机验收通过：唯一App为`4e75ad52`本地.77预览，Core03保持。[逐项证据](../acceptance/2026-10-23-admin-settings-redesign.md#2026-10-26-逐页面组件与交互优化)。Windows/Linux仍待验收  2026-10-27 用户扩展到全部子功能后整体仍部分完成；本机安装/签名缓存修复及未验项以上方最新状态和同一验收记录为准。 |
| R19 | Core 行动入口：把任务失败、材料缺失、模型不可用、权限和 Runtime 状态投影成同一套教师语言与下一步，不在页面暴露内部 code | 每类失败都能从当前对象进入唯一处理入口；恢复后原页面同步；技术详情按需展开 | 功能验收通过（macOS v0.3.20）：任务缺材料进入“补充材料”，模型缺失进入“连接模型/打开 AI 与模型”，Runtime 失败与恢复沿用 #127–#129/#139，后台失败沿用 #149，连接器接入要求沿用 #152；页面不暴露内部错误码。权限入口已收敛为一键主流程并随 v0.3.23 发布，安装版 server 页面回读到新入口；原生 TCC 授权仍未验收，Apple Developer ID/公证缺失继续阻塞，R19 不把权限开关冒充有效权限 |
| R20 | Core 对象连续性：对话、今天、工作区、教学、日程、材料、学生与成长使用稳定对象身份、来源和返回位置 | 从任一入口编辑/审核/删除/恢复后其他入口读取同一结果；会话与产物不串任务；返回原位置 | 验收通过（macOS v0.3.20 安装版隔离数据）。教学重点、学生档案、材料、任务审核、日程与成长生命周期完成创建/编辑/审核/删除/恢复并跨 Today、教学、材料、班级、日程、成长和回收站回读；真实对话 write 工具生成文件并绑定 session，重启后会话、94 字节产物和“本次产物”浮层保持。证据见 [R20 安装版对象连续性验收](../acceptance/2026-09-17-r20-installed-object-continuity.md)。真实数据迁移等价性归 R22；Windows/Linux 安装链路归 R22，不重复阻塞 R20 |
| R21 | 主动运行生命周期：通知、睡眠唤醒、后台任务、重启恢复和完全访问都由 Core run/receipt 驱动 | 同一触发只运行一次；通知点击回到对象；睡眠/重启补跑不重复；失败可重试并保留证据 | macOS v0.3.20 已验证主动协作浮层、真实 reminder/run 展示、“补充材料”入口和重复 prepare ensure 幂等：两次调用后 Kernel 仍为 17 total / 15 failed / 2 succeeded，15 个缺材料 fire_key 无重复。公开包后台恢复已有证据；v0.3.24 修复未请求授权，v0.3.25 迁移 UN 交付并完成本机原位升级，但系统设置/通知中心仍无 EduPi 条目；v0.3.26 继续补状态回读与真实 completion 结果；真实睡眠唤醒和唤醒后的端到端补跑仍待验收 |
| R22 | 发布、迁移与部署：单实例原位更新、数据/模型/权限迁移、跨平台安装和学校环境 | macOS/Windows/Linux 旧版升级后对象与配置保持；稳定签名/公证；多租户、设备、备份恢复和连接器真实闭环 | [#163](https://github.com/PIGU-PPPgu/edupi-desktop/pull/163) 修复下载中断自动重试并保持先验签后安装。macOS 已依次原位升级 v0.3.20→v0.3.21→v0.3.22→v0.3.23：单一安装副本、版本/组件/Core 身份、教师数据、模型配置、目标 UI 和日志全部回读通过，证据见 [安装更新验收](../acceptance/2026-09-17-v0.3.20-installed-update.md) 与 [窄窗复核与通知边界](../acceptance/2026-09-18-r18-native-window-and-r21-boundaries.md)。Linux/Windows v0.3.23–v0.3.24 均有干净 runner 安装启动与 native check 证据；教师学校设备上的旧版应用内升级、Apple Developer ID/公证、系统授权跨版本保持及学校账号/设备仍待验收或外部阻塞 |
| R23 | 快速浏览器决策与外部连接：JEV 仅建议浏览器下一步，OpenConnector 只执行 capability 白名单内 Action，Core 保持权限、状态与证据所有权 | 两项默认关闭且可独立启用；JEV 无效/超时/低置信度自动 fallback；外部写入可见确认；成功与失败均有脱敏回执；未配置时现有执行链不变 | 整体部分实现；本机管理页固定GitHub子项于2026-10-24通过OAuth/TEST #379写入回读/真重启、真实手动续期、受控到期真实自动续期、离线冷启与恢复、同ID重授权、原请求重放去重。`fd007801` 于10/24完成连接验收，当前本机界面已于10/26换为 `4e75ad52`；验收开关移除、中继停止，官方目录图标/中文查找通过。自然8小时等待、首次POST响应丢失实服未验。通用受管浏览器、Core WorkCase grant/Receipt、其他服务与跨平台仍未完成。[当前验收](../acceptance/2026-10-23-admin-settings-redesign.md#2026-10-24-官方目录与连接恢复验收通过)；原 [ADR-005](../architecture/ADR-005-jev-openconnector-adapters.md) 保留。 |

### 0.3.19 后续执行顺序

1. **R22 发布与升级。** [发布运行](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/35069469671) 当前在三平台构建；先核对三个安装包、更新包签名、组件清单和七个平台键，再在现有 0.3.17 上验收原位升级。升级前后读取应用版本、Core 身份、教师资料、模型配置、任务/学生/日历计数及进程数。当前网络下载中断已复现；若重试后仍失败，继续做可续传且最终由同一公钥验签的下载链路，不能把“检测到新版”当作升级完成。Windows 人工优化按用户要求后置，CI 安装启动与实机升级分别记录。
2. **R18 安装版交互。** 在 1458px 与 800px 原生窗口实际检查对话右上角“文件/已删除”、聊天历史滚动、抽屉和模块工具条；逐个用鼠标、Tab 与 Escape 操作，同时记录失败请求、脚本错误和控制台错误，目标均为 0。图标只用于明确的直接动作，保留可访问名称和悬浮说明；状态、权限、模型和不可逆决定继续写清文字。遇到重叠、无法点击或运行错误即修复并复测，不能用开发版截图代替。
3. **R20 Core 对象写回。** 在隔离教师数据上逐一覆盖对话、今天、工作区、教学、任务、日历、材料、学生和成长入口；从一个入口打开同一 Core 对象，实际编辑、审核、删除和恢复后从另一入口重新读取，返回原任务/会话并重启后再读一次。每类只在完整链路有证据时更新状态，现有深链回归不替代写回验收。
4. **R19/R21 主动运行。** 对模型、材料、任务失败逐个核对 Core 回执、教师可执行入口及恢复后的原页同步；安装版触发系统通知并点击回到同一对象，再做睡眠唤醒和重启后的幂等补跑。测试通知目前只确认命令返回，尚未观察送达或点击。macOS 辅助功能和屏幕录制的稳定授权需要 Developer ID 签名与公证，当前本机及 Actions 均没有相应身份，保持外部阻塞，不把系统开关视为有效权限。
5. **R22 学校与跨平台。** 获得实际连接器账号、第二租户/设备和目标学校环境后，再做真实数据隔离、备份恢复及两个 Harness 的同类任务产物回读；Windows/Linux 旧版应用内升级需各自实机证据。缺账号或设备不阻断前四项的可执行工作。

## 2026-09-16 `v0.3.18` 桌面动作、对象连续性与恢复入口

- Desktop [#146](https://github.com/PIGU-PPPgu/edupi-desktop/pull/146) 修复对话右上角重叠并完成第一批图标动作；[#147](https://github.com/PIGU-PPPgu/edupi-desktop/pull/147) 统一日程、课表和材料的 Core 对象路由；[#148](https://github.com/PIGU-PPPgu/edupi-desktop/pull/148) 在产物预览关闭或 Escape 后恢复原任务；[#149](https://github.com/PIGU-PPPgu/edupi-desktop/pull/149) 将后台失败映射为教师语言及模型/材料处理入口。每批均有隔离真实页面证据，默认页面不再泄漏后台错误码。
- Desktop [#150](https://github.com/PIGU-PPPgu/edupi-desktop/pull/150) 将这些改动发布为正式 Latest [`v0.3.18`](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.18)，固定提交 `51ec9c627232bafedcfbc617ef90d2904593a013`。Workflow [35048349842](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/35048349842) 三平台全部成功：Linux 14分56秒、macOS 15分10秒、Windows 22分17秒；最终 Release 有 11 项资产，`latest.json` 提供 7 个签名平台键，组件清单和 updater 均为 `0.3.18`。
- 当前运行中的单一 `/Applications/EduPi.app` 仍为 `v0.3.17`；真实强制检查已返回 `latestVersion=0.3.18`、`updateAvailable=true`，随后的普通缓存读取也保持该结果。本轮没有替用户安装或重启，升级后版本、教师数据、模型配置和权限状态由用户验收。

## 2026-09-16 `v0.3.15`–`v0.3.17` Core 中心与发布收口

- `v0.3.15` 的第一次 workflow [35011859045](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/35011859045) 因版本脚本误改 Cargo.lock 中无关的 `errno` 依赖而在三平台提前失败，没有创建 Release。Desktop [#133](https://github.com/PIGU-PPPgu/edupi-desktop/pull/133) 恢复 `errno 0.3.14` 并给每个平台增加 `cargo metadata --locked` 前置检查；workflow [35013486688](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/35013486688) 随后成功发布 11 项资产的 `v0.3.15`。
- Desktop [#134](https://github.com/PIGU-PPPgu/edupi-desktop/pull/134) 将 Core [#122](https://github.com/PIGU-PPPgu/edupi/pull/122) 与 [#123](https://github.com/PIGU-PPPgu/edupi/pull/123) 的稳定失败键和旧记录折叠带入桌面；[#136](https://github.com/PIGU-PPPgu/edupi-desktop/pull/136) 让“测试通知跳转”经过与生产提醒相同的原生命令和点击回调。`v0.3.16` 三个平台均构建成功，但 manifest job 因并行 runner 产生两个同名草稿、只读到部分 `latest.json` 而失败；已将同一批构建资产合并为一个固定到 `06f167a1db94a1b28f076b45d213fd1d23630263` 的正式 Release，删除重复草稿。公开包有 11 项资产、7 个签名平台键，macOS updater SHA-256 为 `3b5572a2a520b632f527970c571bfb963f87d9505b7a954e497e72999b9cac69`。
- Desktop [#138](https://github.com/PIGU-PPPgu/edupi-desktop/pull/138) 将发布改为先创建一个绑定提交的草稿，三个 runner 共用同一 Release ID，只上传安装包和签名，最终再从四份签名集中生成 `latest.json`；缺平台、重复资产、旧草稿或提交不一致都会阻止公开。`v0.3.17` 实际运行证明唯一草稿和 9 个平台资产正确；manifest 首次收尾又暴露轻量 job 不应重新运行依赖型组件生成器，Desktop [#141](https://github.com/PIGU-PPPgu/edupi-desktop/pull/141) 改为直接校验已由三个 build 验证的提交内组件清单。
- `v0.3.16` 公开包的真实数据副本进一步暴露：课次缺材料会让系统页把健康 Core 显示成“重新连接”，并泄漏 `source_unavailable`。Desktop [#139](https://github.com/PIGU-PPPgu/edupi-desktop/pull/139) 把运行时健康与任务级失败分开；真实 Core 定时器返回该错误后，API 仍为 ready，自动运行显示“有课前任务缺少可用材料”，任务行保留“缺少可用材料 / 补充材料”，系统行显示“EduPi Core · 已就绪 · 已连接”，内部错误码不再出现在页面。
- Desktop [#140](https://github.com/PIGU-PPPgu/edupi-desktop/pull/140) 已将该修复发布为正式 Latest [`v0.3.17`](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.17)，固定构建提交 `dd5bce96bb0e1bfdf3f117cae4a7d88994b54bc0`。Release 含 11 项资产，`latest.json` 有 7 个签名平台键；公开 macOS updater SHA-256 为 `d4f88cae3e5eb96dd0b97b2f45cb188b7478726c5a097f5adfd2aa1ce09f612a`，安全解包后的 Info.plist 为 `0.3.17`。
- 原样 `v0.3.17` server、内置 Node/Pi 与固定 Core `19c0fd5182c6c20d6534973e506d6fa36acc1b06` 在真实教师数据副本启动；50 名学生、9 条课表、43 个校历节点、240 个任务和四组兼容身份均正确。旧版已把 500 条 ring 全部挤成 13 个课次的重复缺材料失败；新版投影仅保留 13 条逻辑失败，连续两次 `prepare_due` 后原始 500 条不增长。自然五分钟检查再次得到 `source_unavailable` 后，Core 仍 ready，管理中心仍显示已连接且无原始错误码。
- R14 同机公开包基准使用 `v0.3.13` 与 `v0.3.17` 原样 updater、独立空数据和交替冷进程启动。每版 5 次中，暖缓存 server ready 中位数为 240.6ms / 241.1ms，Core ready 为 1114.1ms / 1115.3ms，`v0.3.17` 差异为 +1.2ms（+0.1%）；各自首次读取为 5.57s / 2.48s，只记录观测，不归因于代码。三次新浏览器上下文的页面就绪中位数为 864.3ms / 866.6ms，管理中心为 819.2ms / 819.7ms，系统、自动运行和材料切换均在 18–38ms，失败请求与 page error 为 0。该证据不替代 Tauri 原生窗口或 Windows 实机冷启动。
- 已安装的 `v0.3.13` 真实更新接口现返回 `latestVersion=0.3.17`、`updateAvailable=true`、`releaseStatus=available`。本机仍只有 `/Applications/EduPi.app` 一个安装副本和一组主进程/server/Core 子进程；本轮没有替用户安装，最终原生文件按钮、OCR 文件打开、首配、睡眠唤醒、通知点击和本机升级数据回读由用户验收。Windows/Linux 应用内升级、Apple 稳定签名/公证、真实课堂内容质量及 R16 外部账号/学校环境继续明确保留为外部验收项。
- 外部阻塞于 2026-09-16 重新读取：GitHub Actions 仅配置 `EDUPI_CORE_DEPLOY_KEY`、`TAURI_SIGNING_PRIVATE_KEY`、`TAURI_UPDATER_PUBLIC_KEY`，没有 Developer ID 证书或 Apple 公证所需的任何 Secret；连接器为飞书未配置、钉钉仅凭据已验证、邮箱/教务/云盘未配置；学校平台仅有 `local-school`、0 台设备、1 个 Harness，`multi_harness_ready=false`。这些项目缺真实账号、设备、第二租户和签名身份，不能用 mock 或本机单租户勾选完成。

## 2026-09-16 `v0.3.14` 公开包与 Core 恢复入口

- `/Applications/EduPi.app` 已从 `v0.3.11` 经应用内更新原位升级到 `v0.3.13`：旧 PID 被新 PID 取代，磁盘仍只发现一个安装副本。升级前后 Core、教育投影和 Kernel 均可重新就绪，50 名学生、240 个任务、43 个校历节点、9 个课表、45 条记忆、9 个自定义模型、默认模型、模型配置哈希和认证文件保持。
- 升级暴露了真实旧数据兼容缺口：一个 attempt 2 且没有历史数组的旧课前执行在启动迁移后被严格校验拒绝，桌面只看到 workspace 503。Core [#121](https://github.com/PIGU-PPPgu/edupi/pull/121) 用中性 stale/queued 边界补齐旧尝试，不伪造失败原因；真实数据迁移只改执行状态与 rhythm 的主文件/备份，随后六轮 Core、教育投影和 Kernel 读取全部 ready。Desktop [#125](https://github.com/PIGU-PPPgu/edupi-desktop/pull/125) 精确 pin Core `e6cc4f23ebc1d4a240e1ef9cb1818720e1a1b21f`。
- Desktop [#126](https://github.com/PIGU-PPPgu/edupi-desktop/pull/126) 已发布 `v0.3.14`。Release workflow [35002520172](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/35002520172) 三平台并行完成，整轮约 22 分钟；11 项公开资产和 `latest.json` 七个平台键齐全且带 updater 签名。公开 macOS updater SHA-256 为 `8921b36e29b0ed79f5270136d4a363240987dcb6267e8fcea89e7207028e24c8`，与 Release digest 一致。
- R01/R02 公开包 E2：从 `v0.3.14` 公开 updater 解出的原样 server 与 bundled Core 启动隔离环境，真实模型会话 `01a0a63d-1f70-7fbf-a21d-63f568b0b646` 通过 `write` 生成 `.edupi/output/chat-file-check.md`；Core 自动登记产物 `40aa911b-62f8-4e94-8672-24c0ef19bcd0` 并绑定会话。服务重启后会话仍在、产物仍 available、同一路径只有一条登记；`/api/files` 的 read/meta 重新读取 60 字节 Markdown 正文、语言与 MIME 成功。隔离数据和临时凭据副本已删除。
- R13 公开包 E2：同一公开包完成中文图片 OCR 后台任务 `agent_job_d34fc703130ecca83c82ada39bdb9023`，首次尝试即 completed、error 为空，登记 176 字节可编辑 Markdown；日期、班级、两条数学结论、数轴原点和验收标记 7/7 核对通过。服务重启后任务仍 completed、产物仍 available；隔离数据与临时凭据副本已删除。
- Desktop [#127](https://github.com/PIGU-PPPgu/edupi-desktop/pull/127) 将 Runtime 启动失败收敛为数据库、状态、写入占用和数据根四类有限错误；[#128](https://github.com/PIGU-PPPgu/edupi-desktop/pull/128) 在管理中心提供明确恢复动作。[#129](https://github.com/PIGU-PPPgu/edupi-desktop/pull/129) 进一步把原先只刷新页面的“重新连接 Core”改为真实的受控进程重启与健康检查。隔离页面实际经历 `runtime_root_invalid` → 点击重连 → Core/教育投影/Kernel 全部 ready；第二次重连确认旧 Core PID 退出且只留下一个新实例，跨站请求为 403。
- Desktop [#130](https://github.com/PIGU-PPPgu/edupi-desktop/pull/130) 将系统页的 Desktop/Core/教育投影/自动内核与更新操作移到兼容详情之前，运行状态统一为中文；Runtime 断开显示“未连接”，版本身份不一致才显示“版本不匹配”。1280×720 实际页面中 Core 操作位于首屏，四项身份完整排布，能力详情默认收起，console/page error 均为空。
- R06 公开包完整首配：隔离用户从 0 个模型开始，在引导页填入真实 DeepSeek Key，自动发现 2 个模型；错误模型名先被明确拒绝，改用 `deepseek-flash` 后连接测试、保存和默认模型设置成功。教师五项资料经 Core 回执保存，名单步骤按界面跳过；校历、课表经当前 Desktop intake 入口写入，真实 PDF 经暂存、接入和正文确认后成为可用材料。公开 `v0.3.14` server 重启后同一 Core 任务生成本节教案、学生学案、练习与参考答案、材料准备清单 4 份文件，页面打开教案并核对 `2x+3=7 → x=2`、`x-5=9 → x=14`；再次重启后资料、模型、来源和产物均保留，引导完成并把进度复位。
- 该流程同时复现首配竞态：配置页会在选中模型测试成功后把默认模型改成另一项；教师资料成功提示会被刷新清掉；展开的引导条会盖住文件侧栏关闭键。Desktop [#131](https://github.com/PIGU-PPPgu/edupi-desktop/pull/131) 保存全部发现模型并在详情挂载前同步已测试配置，绑定“已保存”提示到可信刷新快照，同时给右上角控制留出点击区域。干净源代码页面复测默认仍为 `deepseek-flash`、2 个模型都在、“已保存”稳定可见，教师资料和文件侧栏均可真实点击关闭，console/page error 为空。
- R03 真实数据诊断发现 `g1_prepare_due` 为同一缺材料课次每五分钟生成新的 UUID 失败 run；只读副本已累计 421 条 run，其中 325 条是 13 个逻辑课次的重复 `source_unavailable`。Core [#122](https://github.com/PIGU-PPPgu/edupi/pull/122) 使用任务/错误稳定键并在投影中折叠旧 UUID 记录；[#123](https://github.com/PIGU-PPPgu/edupi/pull/123) 保证升级首轮直接复用旧失败，不再额外生成一套稳定记录。两轮真实数据副本扫描后原始 run 均保持 421，页面投影为 13 条逻辑失败；来源恢复测试把同一 run 改为 succeeded，原审计记录没有删除。
- Desktop [#134](https://github.com/PIGU-PPPgu/edupi-desktop/pull/134) pin Core `19c0fd5182c6c20d6534973e506d6fa36acc1b06`，把自动运行记录从 `g1_prepare_due / source_unavailable` 改为真实任务标题、“缺少可用材料”和“补充材料”动作；模型错误进入模型设置，其他失败进入教学或任务。真实数据副本页面显示 12 条最近记录、13 条总逻辑失败，点击“补充材料”进入材料页，console/page error 为空。
- R05 原“测试通知”只调用通用通知插件，点击后不会经过生产提醒的对象跳转，无法用于验收。Desktop [#136](https://github.com/PIGU-PPPgu/edupi-desktop/pull/136) 改为调用同一原生提醒命令和 `edupi://reminder-open` 回调；设置页显示“测试通知跳转”，点击测试通知应打开提醒收件箱。空目标、具体任务、失败任务、到期任务和简报的 JS 路由与原生目标边界均有回归；实际系统通知点击仍留给安装版人工验收。
- 本节记录的是 `v0.3.14` 当时边界；#127–#136 已进入上方 `v0.3.17` 公开版本。安装后的原生文件按钮、OCR 文件打开、R06 原生壳首配、真实睡眠唤醒、系统通知点击、Windows/Linux 应用内升级、Apple 稳定签名/公证、真实课堂质量和外部账号/学校部署仍按上方当前边界验收。

## 2026-09-16 `v0.3.13` 设置与更新热修

- Desktop [#121](https://github.com/PIGU-PPPgu/edupi-desktop/pull/121) 已修复管理中心覆盖设置、更新区与内容重叠、更新入口不明确以及桌面权限无法重新检测；1280×720和700×600实际页面操作均无重叠，“检查更新”可见可点。全量 1222 tests 为1197 passed、25 skipped、0 failed，TypeScript、ESLint和安全审计通过。
- Desktop [#122](https://github.com/PIGU-PPPgu/edupi-desktop/pull/122) 和 Release run [34995513104](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/34995513104) 已把修复发布为正式 Latest `v0.3.13`；11项资产和7个签名平台键齐全，三平台并行后整轮约22分钟。已安装 `v0.3.11` 的接口与原生界面均检测到 `v0.3.13`，尚未点击安装。
- 本机只存在 `/Applications/EduPi.app` 一个安装副本；应用内更新按当前 bundle 路径原地替换，不新建版本副本。升级前教育对象、记忆和模型基线已保存，R15 的本机升级重启与数据回读仍待最后安装操作。
- Desktop [#123](https://github.com/PIGU-PPPgu/edupi-desktop/pull/123) 已接入稳定 Developer ID 与公证 Secret；当前仓库尚未配置 Apple 凭据，`v0.3.13` 仍为临时签名。R15 的 Apple 公证和 TCC 权限跨版本保持继续列为外部阻塞，不以权限界面修复冒充签名完成。

## 2026-09-15 `v0.3.12` 发布收口

- Desktop [#119](https://github.com/PIGU-PPPgu/edupi-desktop/pull/119) 和 Release run [34983508483](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/34983508483) 已把当前 main 发布为正式 `v0.3.12`；三平台安装/更新资产、签名、`latest.json` 和组件清单完整，固定 Core 仍为 `f6145130dad4250864a3c6cd404f121be08fad17`。
- 已安装 `v0.3.11` 在本机真实回读 `latestVersion=0.3.12`、`updateAvailable=true`，应用内检测更新链成立；未点击安装，不替代本机升级重启验收。Windows/Linux 应用内升级和人工优化按用户要求后置。
- Desktop [#120](https://github.com/PIGU-PPPgu/edupi-desktop/pull/120) 将后续三平台发布改为并行，保留全平台成功后才公开的 manifest gate；预计完整发布由约55分钟降至22–25分钟。

## 2026-09-15 桌面聊天、提醒与 Core 权限收口

- Desktop [#117](https://github.com/PIGU-PPPgu/edupi-desktop/pull/117) 已合并，合并提交 `22b014d83cd874d5e73d806dc080ad45fa98640b`。提醒从 Chat 顶层移到独立提醒页，聊天滚动层补齐嵌套 flex 的最小高度约束，composer 左下提供“请求批准 / 帮我批准 / 完全访问”。
- 权限模式写入 Agent session；完全访问启动完整内置工具集，并在 Core 项目根使用 Desktop bridge 工具，避免旧 direct writer 直接触发 `Core Runtime writer admission is required`。隔离数据根中 `memory_write` bridge 实际返回 Core 成功 receipt，未写真实教师数据。
- Desktop `npm test` 为 1220 tests、1195 passed、25 skipped、0 failed；TypeScript、ESLint、`npm audit --audit-level=high` 和 `git diff --check` 通过。隔离开发版实际操作提醒入口→独立提醒页→返回对话、完全访问菜单和 session `accessMode=full` 回读。
- 安装版、Windows 实机以及真实教师数据上的权限选择仍归发布验收；本条不把源码开发版证据当成跨平台安装完成。

## 2026-09-15 R12/R17 学生双网络收口

- Desktop 当前提交完成学生详情的知识图谱与人际互动网络：稳定学生 ID、同名分离、互动事件节点、20 条分页、60 条图谱窗口、加载更多、学期/自定义时间筛选、缩放、键盘边线选择、节点居中和关联记录聚焦。
- 在隔离数据根实际创建 63 名学生（含两个不同班级的同名学生）、45 条学习记录和45条互动记录。页面确认同名不串档；图谱按20→40→45加载；点击知识点显示关联记录；“本学期”由导入周次得到 `2026-09-07` 至 `2027-01-31` 并过滤为29条；互动网络显示“学生 / 互动事件 / 活动主题”，三人同场保留一个事件节点；61人名单可翻到第3页。
- Desktop `npm test` 为 1218 tests、1193 passed、25 skipped、0 failed；`node_modules/.bin/tsc --noEmit`、`npm run lint`、`npm audit --audit-level=high` 和 `git diff --check` 通过。测试数据为隔离数据，未写真实学生档案。
- 当前仍未把 R12/R17 标为发布完成：Windows/安装版和真实课堂数据验收待发布闭环；源代码页面交互验收已完成。

## 2026-09-15 R11 教学方法与教师成长闭环

- Core [#111](https://github.com/PIGU-PPPgu/edupi/pull/111) 新增受 writer admission 保护的教学方法账本，旧 evolution 和 `SKILL.md` 自修改入口继续只读冻结。方法按草稿、真实任务试用、教师验证、发布、修订失效和停用推进；请求幂等、对象 revision、正文 revision、任务/产物绑定、停用原因、历史和教师反馈均有界保存。
- 已发布且教师验证的方法会以独立 `teaching_methods` 数据进入后续 G1 备课模型输入。方法标题、正文、哈希或发布状态变化会更新任务来源证据；执行时再次核对证据集合，不允许并发修订后的正文进入旧任务。Core 完整测试、写入 C2/C3、安全存储、bridge 固定入口和 localhost 真实模型回归均通过。
- Desktop [#115](https://github.com/PIGU-PPPgu/edupi-desktop/pull/115) 固定 Core merge commit `f6145130dad4250864a3c6cd404f121be08fad17`，在 EduPi 能力成长同页提供新增、修订、选择教学任务记录试用、验证、发布和停用。每次写入用确定性请求 ID 对账 Core 回执及最终投影；旧页面得到 409，不覆盖新状态。教师专业成长显示实际输入的反馈并可打开同一任务，计数同步。
- 隔离页面完成两轮 create → trial → validate → publish，并实际重启服务；修订后自动回草稿，旧试用留存但不能验证新正文，第二次试用后重新发布。并发旧草稿提示刷新，持久化文件确认未写入旧内容。页面控制台无错误；最终 Desktop 为 1213 tests、1188 passed、25 skipped、0 failed，TypeScript、ESLint、依赖审计和精确 Core/打包闭包检查通过。测试反馈明确是隔离验收数据，不冒充真实课堂效果。

## 2026-09-15 R08 共享任务联动与教师可读状态收口

- Desktop [#114](https://github.com/PIGU-PPPgu/edupi-desktop/pull/114) 让 Today、工作区、教学、日程和统一任务详情共用任务分类、搜索与当前状态规则。Core 正在执行的工作与老师较新手动推进的普通任务都会进入 Today“正在进行”；手动重开优先于旧审核结果，真实排队、执行、已准备和失败状态仍优先显示。`teaching_node_preparation`、课前准备、校历准备、假期和月度班级活动按明确 Core 触发类型进入同一教师分类。
- “待你决定 / 稍后处理 / 已记录”保留为审核生命周期，但接受、暂缓、稍后、拒绝和停止提示均说明提交后的去向。接受后显示结果并移到已记录；暂缓与指定日期稍后进入稍后处理；修改决定可重新处理。默认页面不再显示回执 ID、课表内部 ID、`Core 回执流转`、`timetable_class`、`confirmed` 或 `v0`；技术来源只留在显式展开的“来源与依据”。
- 每张工作候选标题都能打开统一任务详情，包括暂未形成 WorkCase 的候选。任务详情使用“任务进度”和中文记录类型、推断状态、审核人及本地时间；教学“备课任务”、任务侧栏与工作区使用同一查询字段和状态。二级分类继续作为主标题，教学子页可返回教学首页，主导航折叠后图标与偏好保留，对象列表折叠后保留展开入口。
- 实际隔离副本中，接受使待决定 18→17、已记录 0→1；暂缓使待决定 17→16、稍后处理 12→13；指定 2026-09-16 后稍后处理增至14。工作区把已接受任务从已完成重开为进行中后，Today 出现同一“正在进行”任务，教学“备课任务”搜索得到 1 条并显示进行中，进入完整任务页仍为进行中；服务重启后三入口保持。30/30 张候选卡可打开详情，无 WorkCase 候选也实际打开；各数据库二级标题、侧栏选中、教学返回、导航折叠均完成页面操作，控制台无错误，临时副本已清理。
- 最终 Desktop 回归为 1205 tests、1180 passed、25 skipped、0 failed；TypeScript、ESLint、npm audit、精确 Core bridge/manifest 检查通过。独立审查发现并修复不可点击卡片、技术文案、人工重开状态冲突、Today 漏进行中任务、Core 触发类型漏分组、跨入口搜索字段不同和无 WorkCase 任务遗漏，复审无 P1/P2。R08 验收通过。

## 2026-09-15 R10 Core 事实生命周期与证据数据库收口

- Core [#107](https://github.com/PIGU-PPPgu/edupi/pull/107)、[#108](https://github.com/PIGU-PPPgu/edupi/pull/108)、[#109](https://github.com/PIGU-PPPgu/edupi/pull/109)、[#110](https://github.com/PIGU-PPPgu/edupi/pull/110) 已合并，最终 commit 为 `9a969879c7cb7a45ce180a6e725188dfa377b244`。`education-facts` 统一承担候选接受/暂缓/拒绝、已确认事实修改、删除、分页恢复和响应丢失重放；接受与恢复同时核对目标和被替换事实的 revision，已有前序版本的事实只恢复为待确认，避免形成两条已确认谱系。公开投影只新增 `has_predecessor`，私有删除列表返回权威冲突和恢复模式。
- Desktop [#113](https://github.com/PIGU-PPPgu/edupi-desktop/pull/113) 精确 pin 最终 Core，在待我确认、学生档案、教学依据和观察与洞察中复用同一事实操作。接受、修改、删除或恢复后统一应用 Core 刷新快照；浏览器内事实 mutation 全局串行，旧响应不能覆盖新结果。替换操作确认旧事实已从公开投影消失；多冲突或第二次替换会禁用接受并显示处理当前事实的下一步。
- 观察与洞察现按学情、班级、教学和 EduPi 类别及已确认、待确认、已暂缓状态统计、筛选与分页，显示事实对象、置信度、关联对象、原始教师话语和来源 ID。删除记录从 Core 按 20 条分页读取，服务端删除对账可跨过首 100 条且不设 2000 条总量上限；恢复按钮由 Core 的 direct/replace/pending_review/blocked 模式决定，不在 Desktop 猜冲突。
- 实际隔离页面完成冲突接受、暂缓再接受、修改、删除、直接恢复、冲突恢复为待确认、处理当前事实后再次接受，并在待确认、学生、教学、洞察四个入口往返；刷新后状态和来源保持。最终页面显示“事实”“学习事实”“教学依据”，来源展开为原始教师话语，控制台无错误。未改动真实教师或学生数据。
- Desktop 最终回归为 1201 tests、1176 passed、25 skipped、0 failed；TypeScript、ESLint、npm audit、22 项 Rust 测试、精确 bridge/manifest、事实生命周期 E2 以及 C2/C3 均通过。独立审查发现并修复并发旧快照、猜测恢复冲突、只查首 100 条、总量硬上限、替换后未核对旧事实和多冲突仍可点击六类问题，复审无 P1/P2。R10 验收通过；R08 继续按完整对象联动矩阵逐项验收。

## 2026-09-15 R09 材料元信息版本与统一编辑收口

- Core [#105](https://github.com/PIGU-PPPgu/edupi/pull/105) merge commit `75cba8d4a331722ea2b34fb78e4e1943d02b79fb` 为材料名称、类型、学科和班级建立私有有界版本链；公开投影只携带 revision、历史数量和更新时间。修改、版本恢复、删除和 tombstone 恢复均在 Core 锁与幂等边界内完成，并立即刷新材料范围和课前准备来源；材料原文件不随元信息修改。
- Desktop [#112](https://github.com/PIGU-PPPgu/edupi-desktop/pull/112) 精确 pin Core #105，在材料详情提供直接修改、取消、保存、AI 协作、完整前后值历史和双向恢复。Core 明确类型优先决定分类；标题、学科、班级及课前准备摘要使用同一刷新投影。旧草稿绑定打开时 revision，只提交实际变化字段；其他入口更新后旧草稿关闭并要求重新打开，不能借用新 revision 覆盖新值。
- 隔离 E2 覆盖修改/恢复重放、旧 revision、统一删除、tombstone 恢复、备课范围移出与重新进入、重启重读和文件字节保持。实际浏览器完成修改、分类移动、取消、历史恢复、刷新、教学页联动、删除确认取消和外部并发更新；并发修复复审无 P1/P2，新标签页无 console error/warning。
- Desktop 全量为 1188 tests、1163 passed、25 skipped、0 failed；TypeScript、ESLint、npm 审计、精确 Core bridge/manifest 和22项 Rust 测试通过。教师资料、偏好/记忆、学生记录、教学重点、日程/课表、材料元信息与统一软删除现均有对应编辑、AI 协作、历史或恢复能力，R09 验收条件完成。

## 2026-09-15 R09 教学重点生命周期

- Core [#100](https://github.com/PIGU-PPPgu/edupi/pull/100) merge commit `9b79a1ce8f39980291cd1b25c8d54d77e989952f` 建立独立的 `teaching_priorities.json` 权威存储；教师重点与只读学科知识、教育事实保持分离。每条重点绑定稳定 ID、学科、可选班级、主题、说明、状态、revision、内容哈希版本链和语义幂等回执；200 条总量、50 条单对象历史与文件大小边界均由 Core 执行。统一删除扩展到第七类 `teaching_priority`，恢复保留原 ID 与全部版本。
- Core [#101](https://github.com/PIGU-PPPgu/edupi/pull/101) merge commit `1770bf759fd3f48b2f695d339d0a92c4c02cbe56` 在重点创建、修改、恢复、删除和 tombstone 恢复后立即重算课前节奏。只有 `active` 重点按学科与班级进入备课摘要；重点 ID/revision 进入证据，内容变化改变来源 fingerprint 但不改变课次 task ID，暂停、完成或删除会从摘要移除。
- Desktop [#111](https://github.com/PIGU-PPPgu/edupi-desktop/pull/111) 精确 pin Core #101，在“教学重点”中新增教师维护区，提供直接新增、取消、保存、修改、暂停、继续、完成、AI 协作、完整前后值历史恢复和统一删除。历史仅按需读取；GET 同时核对同 revision 的公开教育快照与私有版本链，外部更新会一次推进页面而不会循环启动 Core 进程。重复创建已演进的同一重点返回 409，不再误报 502。
- 教学首页优先显示 active 教师重点，本周课前准备读取同一 Core 摘要；侧栏“教学重点”计数为教师重点与只读知识条目的合计，并与学科、班级、主题、说明和中文状态筛选保持一致。AI 协作继续使用全局会话草稿并保留明确教师输入位置，不恢复已退役的 `subject_knowledge` 直写扩展。
- 隔离 Core E2 完成创建、同意图重放、同主题跨班、修改、重复创建冲突、暂停、历史恢复、完成、统一删除、tombstone 恢复、重新激活、过期 revision 拒绝和重启重读。实际浏览器完成新增、修改、暂停、历史两侧恢复、完成、删除确认、删除记录恢复和刷新；Core 删除由同一受限 API 提交，页面恢复后保留全部历史。旧 revision 页面遇到外部更新时只发出一次历史 GET，并从 revision 6 同时推进当前值与历史到 revision 7；教学首页和课前准备随即显示新重点。
- Desktop 全量为 1175 tests、1150 passed、25 skipped、0 failed；TypeScript、ESLint、npm 高危审计、Rust `cargo check`、22 项原生测试及 C2/C3、六类既有删除、教师资料版本、学生档案版本 E2 全部通过。独立审查发现并关闭历史重读循环 P2，复审无 P1/P2。R09 现只剩材料元信息版本，整体仍保持部分实现。

## 2026-09-15 R09 学生档案版本

- Core [#97](https://github.com/PIGU-PPPgu/edupi/pull/97) merge commit `0d1e2e243cbd996f0c101db0d2038247bda7cf09` 为班级、学生特征和家校备注建立同一条有界版本链。名单导入、教师修改、Agent 更新与历史恢复共用写入边界；每条版本绑定学生稳定 ID、revision、前后值、来源、请求 ID 和内容哈希。旧学生 ID、旧删除指纹、同名跨班、500 人/1 MiB 容量、版本裁剪、删除后重放和非编辑字段保持均通过 Core 全量与独立审查。
- Desktop [#110](https://github.com/PIGU-PPPgu/edupi-desktop/pull/110) 精确 pin Core #97，在学生抽屉按需读取“档案历史”，显示来源、受影响字段以及修改前/修改后的班级、学生特征和家校备注。按钮明确为“恢复修改前/恢复修改后”，并说明恢复会同时替换三个可编辑字段；当前档案一侧不显示重复恢复操作。
- 手动保存同时绑定稳定学生 ID、`updated_at` 和 `profile_revision`，请求 ID 由完整编辑语义确定；相同请求在响应丢失后重试不会增加版本。恢复只提交学生 ID、版本 ID、方向和当前 revision；Desktop 严格校验版本内容哈希、连续链、Core 回执和刷新后的投影，伪造版本、跨学生历史、同名错误路径、过期 revision 与同请求改意图均失败关闭。
- 隔离进程 E2 完成 legacy revision 0 → 手动修改 revision 1 → 恢复 revision 2 → 重放与重启重读；恢复后学习模式和成长轨迹保持不变。实际浏览器把李四从 703/认真改为 704/主动提问/愿意表达，历史显示完整前后值；点击“恢复修改前”后回到 703/认真、版本数从1变2，刷新后当前值、两条历史、学习模式和成长节点仍在。
- Desktop 当前全量为 1162 tests、1137 passed、25 skipped、0 failed；TypeScript、ESLint、npm 高危审计、C2/C3、教师资料版本、六类删除恢复和学生版本 E2 全部通过，独立只读审查无 P1/P2。验收使用 macOS 源码开发版和隔离数据，未修改真实学生档案；该功能尚未进入下一公开安装版。
- R09 的学生档案版本已验收。剩余教学重点生命周期与材料元信息版本继续沿原编号完成，R09 暂不整体勾选。

## 2026-09-14 R09 教师资料字段版本

- Core [#95](https://github.com/PIGU-PPPgu/edupi/pull/95) merge commit `76f1c9f6ef2393f96e789023e45c6dc86eac4b72` 在现有教师审核事务中保存有界的字段前后值。旧值不进入公开 v1.1 projection；生产快照通过教育工作区 source hash 绑定私有版本摘要，历史值被改动会改变快照身份。
- Desktop [#109](https://github.com/PIGU-PPPgu/edupi-desktop/pull/109) 按需读取字段版本，显示每次变更的原值和新值。恢复只提交 Core 版本、方向和字段，Core 在写锁内基于最新生效资料生成待确认提案，再走现有 `review_teacher_context` 回执形成更高 revision；缺失历史值可把单个字段恢复为“未设置”，其他字段保持不变。同一请求不能改指另一版本，旧 revision、旧来源和超时重放均不会重复恢复。
- 隔离进程 E2 完成“七年级 / 703 → 八年级 / 703 → 只恢复班级为未设置”：最终 revision 3，年级仍为八年级、称呼和学科不变，重复请求由 Core 对账为同一次恢复；刷新后教师资料和后续协作提示仍读取八年级。实际浏览器显示2个字段版本，恢复班级后当前值变为“未设置”、年级保持八年级，字段历史增至3；随后往返恢复再次证明原值/新值均可点击，中文操作说明不暴露内部字段名。
- 升级前的旧审核回执没有字段快照，继续保留为“操作历史”，不伪造旧值；从本版本起的新接受和修改才进入“字段历史”。R09 的教师资料字段版本已验收，教学重点生命周期、学生资料版本和材料元信息版本仍待完成。

## 2026-09-14 R09 Core 统一删除与恢复

- Core [#85](https://github.com/PIGU-PPPgu/edupi/pull/85) merge commit `ab1aa67293f8d75fb4f108994f494d21a1480a2c` 为校历、课表、记忆、学生、任务和材料建立同一套 tombstone、全局单调版本、幂等回执与有界操作历史；[#90](https://github.com/PIGU-PPPgu/edupi/pull/90) merge commit `93b191bfdbca74a6c7349594051225496a29c7f6` 将材料恢复绑定到 `O_NOFOLLOW` 文件描述符，并在提交恢复前再次核对路径、inode、单链接、大小和哈希。删除不改写原始对象；来源缺失、变化、身份冲突或材料文件不可验证时拒绝恢复。
- Desktop [#108](https://github.com/PIGU-PPPgu/edupi-desktop/pull/108) 只在正常工作区读取删除数量；老师点击“已删除”后才按需读取完整记录。恢复请求只携带对象类型、Core 正式 ID、由当前 tombstone 派生的稳定请求标识和备注，服务端重新读取 Core tombstone，浏览器不能提交删除版本、指纹或对象副本。恢复响应超时后按同一请求标识核对 Core 历史，不能误恢复后来再次删除的同名对象。恢复成功后刷新同一 Core 快照并进入对应模块；任务进入原任务详情，材料仍核对实际文件可见。
- 隔离 E2 依次删除并恢复六类对象，重读后原对象、来源字节和任务阶段保持，历史为 16 条；材料文件变化时恢复返回冲突，补回原字节后成功。Core 另覆盖缺失文件仍可删除、ID 命名空间碰撞、同名学生、旧 tombstone 迁移、500 条容量和 2 MiB bridge 响应边界。实际浏览器逐项恢复六类对象：课表定位周一第 7 节；记忆从错误的“学校”分类切到“教师偏好”并展开目标；学生从错误的 704 班筛选切回全部班级并打开 703 班目标；材料从错误的“测验与评估”切到全部材料并打开目标；任务进入目标详情；校历跳到 2026 年 12 月并打开 12 月 20 日目标。刷新后对象仍在，删除记录为 0，Core 历史为 12 条。
- 该批完成六类 Core 对象在 Desktop 的统一软删除、按需历史、安全恢复和页面定位验收。教学重点生命周期、学生资料版本和材料元信息版本还需要后续 Core 命令与存储，R09 保持部分实现。

## 2026-09-14 R09 现有历史与恢复入口

- 教师资料现在显示 Core 审核决定历史；校历、课表和已接入材料按 receipt 的 `appliedIds` 关联目标对象并显示操作历史，明确不冒充字段版本。隔离页面中教师资料显示2次接受记录，校历“教研会”显示2次写入记录。
- 学生学习/互动记录显示历史正文、知识点、观察日期和总版本数；点击“恢复此版本”仍调用 Core `update_event` 并携带当前 revision，因此恢复本身形成新版本。页面从“当前：移项已经掌握”恢复为“原始：移项仍需练习”，API 重读 revision 2、history_count 2；刷新后的列表同步显示旧日期和知识点。
- 该批复用了当时已有的 Core 历史与更新能力，没有伪造无法恢复的快照；后续 Core #85/#90 已补统一软删除，Core #95 已补教师资料字段版本。教学重点生命周期、学生资料版本和材料元信息版本仍需 Core 新命令与存储，R09 不整体勾完。

## 2026-09-14 R04 自建教学任务进入 Core 托管

- Core [#69](https://github.com/PIGU-PPPgu/edupi/pull/69) 已合并，merge commit `2be918baed1102133d7f22f2292a2bb41edb9781`。`create_task` 可携带受限的课表 slot、上课日期、材料 ID 和产物清单；Core 将它持久化为 source-backed manual task，再并入权威 rhythm/G1 候选，不新增旁路执行器。
- Core [#73](https://github.com/PIGU-PPPgu/edupi/pull/73) merge commit `2d310b5dd317db714d3fd9112ce7979d2eaa90b7` 保留 manual task 与 work candidate 合并后的材料关联。Desktop 创建请求使用稳定客户端 UUID 派生 task ID，同一请求可安全重放；服务端收到已绑定回执后立即启动 Core 准备，浏览器中断不会再要求重新创建。回执 target 和 applied IDs 必须与本地 task ID 完全一致。
- Core [#74](https://github.com/PIGU-PPPgu/edupi/pull/74) merge commit `a180f1c70bb9c2e6c63bb5a6e2b25499f715130b` 将显式准备的来源预检失败按 task ID 与 candidate revision 写入 Kernel。Desktop 重新打开任务或 Runtime 重启后仍显示“请先确认材料内容/请关联可用材料”，来源修复产生新 revision 后旧失败不再覆盖新执行。
- Core [#76](https://github.com/PIGU-PPPgu/edupi/pull/76) merge commit `ab0717f04cbfc747e8172cc7fcf033943622d36b` 让同 revision 来源恢复后结清原 Kernel 失败；重复失败只记一次，不耗尽重试。任务创建/启动已经持久化但最终页面刷新失败时，服务端返回 HTTP 202 与真实 preparation 状态，页面后台重读，不再谎报“任务创建失败”。
- Core [#78](https://github.com/PIGU-PPPgu/edupi/pull/78) merge commit `bf42f89227a48cdf2bfd94a636c4268d3da10759` 将任务幂等判断改为稳定命令语义：请求 ID、时间和快照变化仍可返回原回执，第二项及后续材料变化会返回冲突；旧版创建记录只在完整持久任务与原来源哈希一致时迁移。同 revision 来源“失败→恢复→再次失败”会重新打开同一 Kernel 诊断，恢复后再次结清且不增加执行次数。
- Core [#81](https://github.com/PIGU-PPPgu/edupi/pull/81) merge commit `af38213333bffcda89b3b12c3d85151861328923` 将课次存在性和星期校验放进 Core 新建事务，并位于幂等重放之后。新任务无法绕过当前课表约束；已提交任务即使随后课表被修改或移除，丢失响应后的重试仍返回原任务，不会误报创建失败。
- Core [#83](https://github.com/PIGU-PPPgu/edupi/pull/83) merge commit `9235cb5b577882bbb114ee71a713e01d87efe6c5` 在同一新建事务中逐项核对材料仍未删除、文件可读且班级/学科匹配；依赖在提交前再次比对。桌面表单刷新时同步剔除已失效的隐藏选择，不能把旧 material ID 带进新任务。
- 同一课次由老师明确创建后会取代该课次的自动候选。G1 继续核对班级、学科、已确认材料摘录和 source revision；来源移除在模型调用前失败，恢复来源后按新 revision 重生成，随后重启只重放，不重复产物。
- 实际桌面页面完成“新建任务 → 由 Core 准备教学产物 → 选择课次/日期/材料/产物 → 创建并准备”；课次显示星期，日期必须匹配课表星期，自动截止日期随课次日期变化直到老师手动修改；材料与产物在提交前执行 Core 的 20 项、唯一值和单项长度边界。任务板保持按 task ID 轮询，自动从进行中进入待我确认，无需切页或手动刷新。
- 教育工作区经过 Core 校验后只替换授权 `.edupi/output` 与 `.edupi/inbox/teacher-materials` 两个受管只读根，逐级拒绝符号链接并撤销旧数据根；不再授权整个数据目录。任务详情合并 generated index 与权威 work-case artifacts，任一索引暂缺时仍可逐份打开；索引已明确标记不可用的文件不会被 work case 重新伪装成可点击产物。该证据使用隔离 localhost 模型与测试材料；真实教学内容质量和下一安装版仍单独验收。

## 2026-09-14 Core 事实脊柱进入桌面教学流

- Desktop 现在严格读取 Core `education_fact_v1` 投影；无效投影只隔离事实区，不会清空其余教育工作区。学生档案按稳定 `student_id` 显示已确认、待确认和暂缓事实，并保留原始观察与来源；教学重点消费 Core `teaching_view`，同一事实 ID 会标出是否供下一节课采用。
- Core [#71](https://github.com/PIGU-PPPgu/edupi/pull/71) 已合并，merge commit `145875575245335f82297a46c70fd3746a4fe9f3`。事实实体投影携带受限 `school-roster` 外部标识；Desktop 先由名单 ID 映射到 fact entity ID，再核对每个学生视图、教学视图和下节课引用的事实归属，禁止按姓名猜测或跨学生引用。直接 ID 兼容只允许没有 roster 外部标识的旧实体，显式冲突不会回退。Core #74/#76 只投影仍指向当前可见事实的 use 与 observation 完整的 hypothesis；Desktop 同时核对实体归属。当前精确 pin 为 Core `9235cb5b577882bbb114ee71a713e01d87efe6c5`。
- 实际页面以名单 ID `student-roster-ui` 打开林晓档案，对应 Core entity `entity_411bafd9fcea085b81b050a48a97e8db`，两者明确不同；页面仍显示该生“移项符号仍需练习”和原始教师观察。缺失的观察投影不再吞掉其他 source ID。
- 隔离 Core 通过正式 fact store 建立学生、教师原话和已确认错因事实。实际页面在“教学重点”显示“移项符号仍需练习 · 林晓 · 下节课采用”，展开后显示原始教师话语；同一学生档案显示同一事实和来源。测试目录已清理，真实教师数据未改动。
- R10 的跨模块读取与来源追溯已补齐一段，R14 的任务抽屉和教学上下文弹窗统一使用共享 Escape/焦点恢复栈。事实修改、审核、删除、恢复和后续备课使用回执仍未全部接到桌面端，因此 R09/R10 继续保持部分实现。

## 2026-09-14 `v0.3.11` 安装验收与 Core Runtime 对齐

- `v0.3.11` Release workflow `34765761183` 的 macOS、Linux、Windows 和 manifest 全部成功；macOS updater SHA-256 为 `d90947b7cf3bd0b2d6907020e45e6f521e3eca9b072265c75eb3698ae7438a37`，与 Release digest 一致，本机 updater 公钥复核 Minisign 签名成功。
- `/Applications/EduPi.app` 已由 `v0.3.10` 备份后替换为 `v0.3.11` 并启动，原生页面显示 `v0.3.11`，原教师工作区与 Today 数据保持可读。Windows published-install run `34770908602` 与 Ubuntu 24.04 published-install run `34770910836` 均通过。
- 安装包内置 server、Node、Pi 与 pinned Core 在临时数据根完成 R03/R13 验收：启动 ensure 立即新增一次 `g1_prepare_due`；后台任务在工具执行中停止 server，旧工具进程退出，重启后同一 job 由 attempt 2 自动领取并生成、登记 `recovery.txt`。该证据明确是 packaged-server recovery，不冒充 Tauri 睡眠事件。
- Core [#66](https://github.com/PIGU-PPPgu/edupi/pull/66) 持久化后台任务阶段，Desktop [#102](https://github.com/PIGU-PPPgu/edupi-desktop/pull/102) 显示真实进度和恢复次数，并使后台恢复不受 `prepare_due` 失败影响。原 `RunEvent::Resumed` 在当前 Tao 桌面端不提供真实系统唤醒，已改为跨平台时钟间隔监测；重叠的 resume/online/visibility 触发会尾随执行，不再丢失。
- Core [#67](https://github.com/PIGU-PPPgu/edupi/pull/67) 将 Runtime lifecycle、G1/G3 激活、真实 timer interval、上次/下次检查和 timer error 纳入受验证 health；Desktop [#103](https://github.com/PIGU-PPPgu/edupi-desktop/pull/103) 删除硬编码八项计划，分别显示 Runtime、教育投影和 Kernel 状态，并同时核对 Desktop/Runtime 两份组件清单。当前 pin 为 Core `7c92b1e6dd7ec35aab7201c5565bd00c10875e51`、Desktop manifest `sha256:3e46e118acf493cbb64e24384ac3bc6c2a10733b697a965ef23ce5707642bf42`、Runtime manifest `sha256:5f52b2727926aaadf0e8c3c48c0837839a0bf5a3186d2109a0e66960ec17889f`。
- Desktop 已消费 `capability_package` 与完整 artifact 元数据；单个坏 case 不再清空其他任务。日历/课表编辑只向 Core 提交目标对象；隔离流程中三条不同来源日历只修改中间一条，另外两条逐字段不变。材料上传改为暂存后确认名称、类型、学科和班级，API 使用教师标题；提醒的本地动作明确为“从提醒中移除”，不再冒充完成 Core 任务；平台四个投影可分别失败，连接器“已配置”和“已连接”不再混用。
- 本轮 Desktop 全量为 1098 tests、1073 passed、0 failed、25 skipped，TypeScript、ESLint 通过；Core 全量 `npm test` 通过。隔离浏览器实际显示 Core 返回的下一次课程准备检查时间和材料范围表单。
- 仍未完成：把上述 #102/#103 代码打入下一安装版后的真实睡眠唤醒；干净安装 OCR；系统通知点击；R04 自建教学任务受管执行；事实脊柱在学生/教学页面的完整读写；对象历史矩阵；Windows/Linux 应用内升级、Apple 公证和 R16 外部账号/学校部署。

## 2026-09-13 Windows 修复与 `v0.3.10` 发布收口

- `v0.3.10` 已发布并完成三平台签名构建；Windows published-install 与二次启动单实例验收均通过。
- 模型配置现在清理缺失 `cacheWrite` 的价格对象，保存和连接测试不再生成无效 `models.json`；Tauri 单实例插件阻止重复启动客户端。
- 本机安装版已验证缺失 `cacheWrite` 的模型测试返回 OK，正式账户和真实 Provider Key 未被测试。

## 2026-09-13 `v0.3.9` 发布与安装版收口

- Provider/API Key 自动模型配置已合并主线并进入 `v0.3.9`；Release workflow `34738213112` 三平台和 manifest 全部通过，安装资源与签名元数据完整。
- 本机已安装并启动签名 `v0.3.9`，更新检查为 up-to-date，Core/projection ready，真实工作区 50/237/43/9 保持可读；安装版模型列表与默认模型仍可读取。
- 本轮发布边界：源码和安装包内置 server 均已验收保存 Key→自动模型→同面板自定义模型；安装版完成启动、版本、模型读取和 Core 复核，测试只使用临时 HOME/临时 Key，未接触正式账户。Apple 公证、跨平台应用内升级、通知/睡眠唤醒继续保留未验收状态。

## 2026-09-13 Provider/API Key 到模型配置收口（取代 R06/R16 旧的手动模型入口描述）

- Desktop 提交 `6541524` 为受管 Provider 增加统一模型入口：保存 API Key 后在同一 Provider 面板自动读取运行时模型目录；运行时没有模型时回退 `models.dev`，仍可在同一面板添加自定义模型。
- 首次配置新 Provider 且没有可用模型时，自动把首个匹配厂商提示的模型设为默认；已有模型配置不覆盖教师当前模型顺序和字段。模型元数据接口只返回模型字段，并递归过滤 API Key、Authorization、headers、token 等敏感键。
- 隔离浏览器真实操作：打开“添加 Provider”→选择 DeepSeek→提交临时测试 Key，页面实际显示“已自动加载 2 个”；点击“+ 自定义模型”后仍停留在 DeepSeek 面板，模型数变为 3 个，未再进入旧的独立“配置模型名称与连接测试”入口。临时 HOME、Key 和配置已清理，正式配置仍为 `zai-coding-cn / glm-5.2`。
- 定向 Provider 路由、ModelsConfig onboarding/embedded 回归、`tsc --noEmit`、ESLint 和全量 `npm test` 通过；全量结果为 1053 passed、0 failed、25 skipped（1078 tests）。
- 当前边界：该功能已在源码开发版和 `v0.3.9` 安装包内置 server 的隔离数据完成页面验收；正式账户的 Key 未被测试，外部 Provider 动态目录和真实模型内容质量仍按独立条件验收。

## 2026-09-12 发布风险收口（取代前述旧阻塞状态）

- 本机 updater 密钥对已找到并验证可签名；GitHub 的 `TAURI_SIGNING_PRIVATE_KEY`、`TAURI_UPDATER_PUBLIC_KEY` 已存在。未设置 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` 不构成阻塞，因为私钥未加密；私有 Core 的 Actions 读取当前使用仓库专属只读 deploy key `EDUPI_CORE_DEPLOY_KEY`，旧宽权限 `EDUPI_CORE_READ_TOKEN` 已删除。
- Desktop 发布版本已推进到 `0.3.7`，组件清单和 Cargo 版本已同步；Core 修复提交 `6b1d0cf74d7a1344c881da8e34a857243e315fdb` 已通过本机全量回归并合并到公开 Core `main`（PR #58，合并提交 `ea3b1dd175d3521546cc2b3ff685f6c9c7a360c6`），Desktop 已具备按精确 pin 运行正式 Actions 的条件。
- 本轮可在本机、正式 CI 和 Windows runner 闭合的发布风险已处理；剩余未验证项明确为 Linux 实机安装升级、Apple 公证，以及真实课堂内容质量与系统通知/睡眠唤醒场景。

## 2026-09-13 正式发布验收

- 首次 run `34701579391` 因私有 Core checkout 缺少 `EDUPI_CORE_READ_TOKEN` 失败；补入 Secret 后重跑 `34702177745` 成功，macOS、Linux、Windows 与 manifest jobs 全部通过。
- `v0.3.7` 已发布为非草稿，远端资产包含 DMG、AppImage、deb、Windows NSIS、macOS updater tar.gz、三个 updater 签名文件、`latest.json` 和 `component-versions.json`。远端 `latest.json` 三个平台条目均有签名，清单版本为 `0.3.7`。
- Windows run `34705099213` 的 published-install、native source check、私有 Core diagnose、stray-scan 和原生命令检查全部通过；Linux Ubuntu runner 的 `.deb` 安装与启动也已通过，其他 Linux 发行版仍未验收。
- 已从本机已安装 `v0.3.6` 实际执行应用内升级；首次网络响应解码失败后重试成功，重启显示 `v0.3.7`，更新状态为 up-to-date，50/237/43/9 工作区计数保持可读。Linux 主机安装、Apple 公证和通知/睡眠唤醒仍未验收。
- 私有 Core 读取已改用仓库专属只读 deploy key，旧宽权限 token 已删除；preview run `34710502746` 和 Linux `.deb` 安装 run `34711422997` 均成功。

## 2026-09-13 Desktop/Core 匹配与交互复核

- Desktop 提交 `e01bab9` 纠正了能力投影：pinned Core 声明的 `import_calendar`、`import_timetable`、`intake_material` 现在在教育合同中显示为 `canonical_safe_store`，只有 manifest 与 snapshot 能力清单完全一致时才启用；日程、课表和材料入口按同一能力结果显示可用或只读原因。
- 管理中心新增 Core 兼容性面板：显示 Core commit、合同版本、组件清单摘要、投影和 11 个可交互命令；每个已启用命令可跳到对应桌面入口，未接入命令保留 Core 原因。隔离源码版浏览器实测显示“已匹配”、`11 / 11`，点击“写入校历”实际进入日程。
- Desktop 提交 `6b645ec` 修复 Next 服务端加载材料识别模块时的动态 `createRequire` 解析问题。最终 pinned Core + 隔离数据的源码版实际通过页面写入临时校历，显示“日程已写入 EduPi 行事历”；Core receipt 为 `accepted`，教育工作区重新读取到对应校历对象。课表导入接口同样返回 `accepted`。测试数据只写入隔离目录，随后删除临时校历。
- 学生记录刷新事件统一为 `edupi-student-records-updated`，对话工具写入、页面编辑/删除和观察数据库使用同一事件，避免跨入口显示旧记录。
- 管理中心的模型读取在项目 cwd 端点不可用时回退全局模型端点；基础 Core/教育数据可用时不再把单独的模型配置缺失误报为整页“数据读取失败”。隔离源码版管理中心实测为 `7/7`、`100%`。
- 当前 pinned Core 与 Desktop 兼容性证据：Core `6b1d0cf74d7a1344c881da8e34a857243e315fdb`、组件清单 `sha256:9f28910f0886fcfed4509729af8361749cbd0f0cf3b48df4093db34fed6728b5`、合同 `1.1`、投影 `education_workspace`；状态接口实际回读与 Desktop expected identity 完全相同。
- 本轮仍未把系统通知点击、睡眠唤醒、Apple 公证、Linux/Windows 应用内升级、零 API 首次完整备课、真实课堂质量和外部连接器账号闭环标为完成；这些需要目标系统、账号或人工内容核对。

## 2026-09-13 v0.3.8 发布与本机包复核

- 主线已发布 `v0.3.8`，Release workflow `34714343043` 的 macOS、Linux、Windows 和 manifest jobs 全部成功；Release 为非草稿、非预发布。
- 远端资产包含 DMG、AppImage、deb、Windows NSIS、updater tar.gz、三个签名文件、`latest.json` 和 `component-versions.json`；`latest.json` 三个平台均指向 `v0.3.8`，组件清单 `appVersion=0.3.8`。
- 使用本机 updater 公钥对远端 macOS tar.gz 签名复核成功；旧安装 `v0.3.7` 已备份后替换为 `v0.3.8`，启动后 Core/projection ready，工作区回读 50 名学生、237 个任务、43 个校历、9 个课表，更新检查为 up-to-date。
- 当前 macOS 处于锁屏状态，无法通过原生 CUA 再次点击设置页的“安装更新”按钮；本次记录是签名 updater 资产验证加本机包替换/启动证据，不把它写成新的应用内点击验收。此前 `v0.3.7` 应用内升级点击链已有独立证据。

## 2026-09-12 Today 审核交互与 Core 写入锁修复（取代本页旧 pin/Today 状态）

- 根因已确认：旧版钉钉桥接进程会在整个进程生命周期持有 Core writer admission SQLite 锁，导致 Today 的接受、调整、暂缓、稍后、停止提示、拒绝全部在提交阶段返回 `writer_admission_unavailable`，页面只显示笼统的“暂时无法提交”。Core 行为修复提交为 `5650151`，桥接清单提交为 `7e6a99ff500483a199793f4175d1e1eeaf413ae0`，writer 矩阵提交为 `94c3c3b`，最终审计断言提交为 `6b1d0cf`，配套 pin 为 `6b1d0cf74d7a1344c881da8e34a857243e315fdb`。
- 修复后钉钉桥接按连接、消息和状态写入短暂取得准入，空闲时释放；加入并通过桥接排队/释放回归。最终桌面包运行时实测：钉钉状态 `ready`，同一真实工作区 writer admission 探针成功取得并释放，进程空闲时不再占用 SQLite 文件。
- Today 页面已把列改成“待你决定 / 稍后处理 / 已记录”，列头写明进入条件和可逆性；动作按钮有明确去向与处理中状态，成功反馈包含实际状态变化和回执；快照过期会说明“本次没有写入”并提供“刷新待办”，普通暂时不可用提供“重试”。
- 最终打包隔离 E2 使用同一 `EduPi.app` 资源服务和临时数据根，真实 POST `review_work_candidate/accept` 返回 HTTP 200、回执 `accepted`；重新读取后候选为 `accepted / closed_accepted`，待决定 14→13、已记录 0→1，临时数据已清理。
- 最终桌面包由 `npm run desktop:prepare` 与 `tauri build --bundles app` 生成；包内 Core/projection/Kernel ready，真实工作区 50 名学生、9 个课表、43 个校历、237 个任务，Desktop manifest 为 `sha256:9f28910f0886fcfed4509729af8361749cbd0f0cf3b48df4093db34fed6728b5`。原生窗口截图已核对新列名、动作说明和无红色失败条。
- 追加实际浏览器验收：Today 三列和动作标题可读；点击“接下来”日程项后进入日程详情并带真实对象路由；观察记录展开后“打开来源对话”进入对应 session；从班级点开程天乐档案后，知识图谱/人际互动网络两个切换入口均可用，网络图与列表空态按当前真实记录显示。上述操作为只读页面验收，未改教师数据。
- 追加 R14 页面交互复核：学生详情抽屉打开后按 Escape 会关闭并清除 URL 选中项；768px 视口下文档宽度不溢出（scrollWidth=clientWidth=768），移动布局可读。Windows runner published-install 已验收，真实 Linux 主机仍未验收。
- 追加安装资源闭包复核：最终 bundled Core 的 clean profile loader 实际加载 7 个允许教育扩展且 `errors=[]`；测试同时确认已退休的直接写入扩展不进入包。此前失败的测试要求与当前 architecture ledger 冲突，已修正为当前闭包契约。
- 追加 R01/R02 页面只读复核：最终包材料页真实显示对话生成文件，点击 `展开与折叠学案.md` 打开材料详情抽屉，状态、来源、日期、预览和“补充 / 修订”入口均可见；未在正式数据上执行修改或删除。
- 最终 Core bundle closure 定向测试 3 项全部通过：临时复制包无 `.git` 可验证、篡改/缺失 runtime dependency 会拒绝、bundled 模式不依赖 Git；Desktop bridge transport parity 也通过。
- 配套 Core `npm test` 最终全量通过（含 live model、writer admission/enforcement/C2/C3、daemon、学生、closure 和 scoped memory runtime）；此前 writer detector 与 Desktop manifest SHA 漂移已同步并复跑通过。
- 签名风险已复核：本机永久 updater 密钥对存在，空密码签名探针和最终 `.app.tar.gz.sig` 均成功；GitHub 私钥、公钥和私有 Core 读取 Secret 均已配置。正式 `v0.3.7` Actions Release 已完成，三平台资产、签名和组件清单均已发布。
- 验证结果：Desktop 全量 1069 tests、1044 passed、0 failed、25 skipped；`tsc --noEmit`、`npm run lint`、Core live model、桥接清单和传输一致性均通过。本机包与远端 `latest.json` 均已核对为 `0.3.7`。
- 状态边界：真实教师数据没有被测试接受动作改写；真实包写入在隔离数据根完成。原生自动化当前仍不稳定，因此没有把真实工作区的鼠标点击或系统通知点击记为通过；R15/R17 跨平台安装升级、签名、公证和真实课堂内容质量继续保留外部/人工验收状态。

## 2026-09-12 R03–R17 续接验收

- R03 Core 调度修复已在独立配套 worktree 完成并固定为 `deda34d7523b5267602a5629027c367a91acaa7a`；`rhythm_heartbeat` 只把当前周期实际同步的候选传给 authoritative 列表，避免真实 238 项学期计划撞上 canonical work-candidate 200 项容量。另补齐后台 loopback 模型的 IPv6 `::1` 和 symlinked `node_modules` 运行时授权，并刷新运行时清单；205 项未来计划回归、节奏生命周期、Core live G1 与 Desktop bridge/manifest 检查通过。
- R03 管理中心现在显示与 Core 调度表对齐的下一次计划检查，并保留最近运行/失败摘要；纯显示计算有固定北京时间边界回归，未改变 Core 的实际调度权。
- R01/R03 冷启动读路径已延长只读 Core 请求窗口至 15 秒，覆盖打包 runtime 首次启动的实际耗时，避免首个状态请求在 runtime 尚未热起时提前报 process unavailable。
- 最终包冷启动序列复测：首次观察到的 `/api/edupi/status?summary=1` 响应在约 2.4 秒直接为 Core/projection `ready`，没有先返回 unavailable；工作区计数和 manifest pin 正确。
- R01/R02 追加打包隔离 E2：用临时数据根、临时 Pi 会话目录和最终 `EduPi.app` 启动 38471 实例，历史 `write` toolResult 补录返回 `registered=1, failedCount=0`，资源列表只含 `.edupi/output/package-e2.md`；临时实例关闭后正式包恢复为 ready，未写入教师数据。
- 冷启动修复后的全量 Desktop 回归为 1067 tests、1042 passed、0 failed、25 skipped，TypeScript 与 ESLint 继续通过。
- Desktop 配套修复已提交为 `50153d6`，R14 状态摘要优化提交为 `6712d50`；包含 bundled Core 根目录隔离、Core pin 同步、产物登记任务绑定、聊天文件刷新和 C1–C3 E2 admission 生命周期修正。
- 新配套 Desktop pin 的组件清单为 `sha256:b29eb3ef9a9133de6d0d3c6528197d9bd13359ab4bd6ecf75c9d675e0845ddb7`。C1/C2/C3 E2 均 GREEN：C1 为 1 observation/1 candidate/1 memory/2 receipts，C2 为 4 条教师上下文审核历史，C3 为 9 个工作候选/7 条工作审核回执；均覆盖重放、重启读回、过期快照或版本无写入、`external_send=false`。
- 最终 `deda34d7523b5267602a5629027c367a91acaa7a` pin 复跑的定向命令均通过：`EDUPI_CORE_ROOT=... npm run test:edupi-c1-e2`、`test:edupi-c2-e2`、`test:edupi-c3-e2`；C1/C2/C3 分别确认 canonical store、回放幂等、重启读回、过期快照/版本无写入，核心统计为 1/1/1、4 条上下文历史、9/7 条工作候选/回执，`external_send=false`。
- 最终 pin 下的 R09/R11/R13 定向回归也通过：记忆更新、学生资料与事件编辑/删除、实体删除、任务板直达完成、living-flow、教学能力五态、早安简报对象链接、持久后台任务均返回通过；仍未把开发隔离证据当作安装版或真实课堂质量验收。
- R04 课前准备 E2 通过 6 个课次、4 个 `draft_ready` 工作包、每包 4 份产物；chat-capture 与 living-flow 通过。C6 材料 intake/识别、任务板直接完成、记忆更新、学生资料/事件、实体删除 E2 也通过。任务历史现在保留真实审核回执，直接待处理→完成符合已确认的教师看板规则。
- R01/R02 隔离开发版真实 Agent 工具矩阵通过：同一 Session 通过 `write`、`bash`、`edupi_make_document` 生成 3 份文件，任务绑定后历史补录将 3 份文件全部关联同一 task；再次补录仍保持 3 条、无重复。安装版文件入口和真实页面冷启动仍待验收。
- R11/R13 本地 Core 生命周期和 Desktop 后台边界回归通过：教学方法 5 种生命周期、冻结 mutation/trial、发布方法读取与来源变更失效通过；后台任务取消/跨任务文件隔离/不可用产物不误报完成通过；方法反馈保存后页面显示回执状态。真实课堂效果、干净安装依赖和安装版恢复仍未验收。
- R13 隔离开发版真实后台任务再跑通：提交 `document` job 后 worker 从 queued→running→completed，生成并登记 1 份 `.docx` 产物，状态无 error、产物可定位；后台管理界面现在逐份列出同一任务的所有产物，可在 Tauri 中分别打开。安装版重启恢复仍待验收。
- R13/R16 Core live runtime 追加通过：`npm run test:core-runtime-live-model` 完整跑过隔离 SDK、父进程退出回收、取消/超时、生产 G1 备课产物读回、重放/重启、显式重试、来源失效和 artifact CAS；此前 symlinked `node_modules` 的权限误报已消除。该证据仍是隔离开发运行，不替代安装版恢复。
- R06 本地模型配置补齐无 API key 的 loopback 测试路径：隔离 mock 流式模型测试、真实 RPC Session prompt 均成功，外部 URL 仍拒绝无凭据；零 API 首次完整备课和安装版配置续接仍需单独验证。
- R06/R16 追加 IPv6 loopback：模型测试路由在 `http://[::1]` 上真实返回 OK，隔离后台 Host 与 Core 运行时清单同步允许 `::1`；外部 URL 仍要求凭据。零 API 首次完整备课和安装版配置续接仍需单独验证。
- R06/R13 材料识别兼容性已补齐：真实 C6 recognition E2 对模型省略可选 `end_date`/`notes` 的输出完成接入，3 个校历事件和 1 个课表项写入、3 个待确认校历保留、暂存清空；解析器仍拒绝未知字段。该项使用隔离开发数据，安装版和内容质量仍待验收。
- R06 最终打包路由补验：临时 localhost mock 模型通过最终 `EduPi.app` 的 `/api/models-config/test`，无 API key 返回 `ok=true`、HTTP 200、响应 `OK`；mock 服务和配置均已清理。
- R10 来源追溯界面已补齐一条可走通的入口：原始观察显示 Core provenance、可打开 C1 审核；学生学习/互动记录显示来源会话和原文，并可返回来源对话；混合本地记录与学生记录时分页会按本地行数预取服务端前缀，避免后页漏项。组件静态回归、TypeScript、ESLint 通过；浏览器实际点击、编辑后刷新同步和分页端到端仍待验收，故 R10 继续保持部分实现。
- R05 今天页对象跳转已收口：日程事项点击先建立对应校历对象，再进入日程详情；洞察点击带上真实类别与“已浮出”筛选，简报仍打开实际文件。组件回归、TypeScript、ESLint 通过；安装版原生点击仍受当前桌面自动化权限限制，R05 保持部分实现。
- 新打包 `EduPi.app` 冷启动首个状态请求约 8.3 秒；Core、教育投影、Kernel 均 ready，真实工作区为 50 名学生、9 个课表、43 个校历节点、237 个任务，原生窗口可见。构建未生成签名 updater，因为环境没有 `TAURI_SIGNING_PRIVATE_KEY`；未发布。
- R14 同机补测：工作台首页改用 `/api/edupi/status?summary=1`，新包冷启动到 summary 响应约 2.3 秒，响应体约 1.1KB；完整管理中心状态仍保留约 55.7KB、50 条 Kernel run。新包 Core/projection 仍 ready；这只是 macOS 本机基线，未替代 Windows 或浮层交互验收。
- 最新打包验收已切换到 Core `deda34d7523b5267602a5629027c367a91acaa7a` / Desktop component manifest `sha256:b29eb3…`：Tauri app bundle 构建完成，重启后原生 `EduPi` 窗口可见，38472 服务的 Core、projection、Kernel 均 ready，summary 响应 1066 字节；打包 JS 含 R05/R10 来源入口。updater 签名仍因缺少 `TAURI_SIGNING_PRIVATE_KEY` 未生成，未发布。
- R01/R02 安装版文件操作和简报对象的原生点击仍待验收；R03 真实休眠/唤醒和安装版定时补跑、R04 内容质量人工核对、R05 系统通知点击、R06 零 API 首次备课，以及 R12/R17 安装版/大班交互仍未勾为完成。R07 依用户确认跳过，R15/R16 外部账号与跨平台发布继续保留外部阻塞。

## 2026-09-11 桌面启动故障续接

本节的 Core pin、E2 状态和打包结果已由上方 2026-09-12 记录取代；以下保留故障定位过程。

- 桌面启动故障已复现并定位为三处配套漂移：开发启动脚本把默认旁路 `edupi` 数据目录误当成 Core 代码目录；被 `.gitignore` 忽略的 `src-tauri/resources/edupi-core` 仍是旧清单；Desktop 健康能力清单漏掉 Core 已提供的 `workspace-resources` 与 `generated-artifacts`。
- 已修复 `scripts/desktop-dev.mjs` 的默认根目录映射，默认数据根与锁定的 bundled Core 分离；显式 `EDUPI_CORE_ROOT` 仍保留为外部开发覆盖。已补启动根目录回归测试。
- 已用锁定 Core `1630ebcbf358b673379f67cfa6ec2525e0b43ba7` 重新生成本地桌面资源，组件清单哈希与 `contracts/edupi-core-compat.json` 的 `sha256:5a4d…` 一致；已补健康能力清单并加回归测试。
- 开发版实际重启后，`/api/edupi/workspace`、`/api/edupi/kernel`、`/api/edupi/platform`、`/api/edupi/memory-scopes` 连续返回 200；本地打包的 `EduPi.app` 通过 `open` 启动，内置服务监听 38472，原生窗口可见，以上四个接口及 `/api/edupi/status` 返回有效工作区/投影。
- 本地已生成 `EduPi.app`、DMG 和 updater tar.gz；构建末尾因当前环境未提供 `TAURI_SIGNING_PRIVATE_KEY` 未生成签名 updater 产物，未发布。Windows/Linux 实机安装与升级仍未验收。
- R01/R02 续接：产物登记在缺少显式 `task_id` 时现在读取 Desktop 任务会话绑定，并按 canonical data root 定位绑定索引；真实 Core 分进程测试验证了“绑定任务 → 登记文件 → 列表回读”的 `task_id` 保留，覆盖 macOS `/var` 与 `/private/var` 路径别名。聊天文件面板在 Agent 完成后自动刷新。普通工具完整矩阵、冷启动页面刷新和安装版文件入口仍待验收。
- R03/R04 配套 E2：聊天捕获、课前准备和 living-flow 隔离验证均通过，使用 Core `1630ebc`；课前准备覆盖 6 个课次、4 个 draft_ready 工作包和每包 4 份产物，聊天捕获为 1 条 observation/1 条 candidate。旧 C1 review E2 入口仍返回 `C1ReviewError(unavailable)`，不将其标为通过。

## 2026-09-10 续接

- R01/R02：历史补录漏掉仅在工具结果中返回路径的产物，已复现并修复。补录读取成功工具结果的实际路径，覆盖教学方法工具，排除失败及无关工具结果。7项定向检查全部通过，包含真实Core分进程登记、回读、重复补录去重；不代表普通工具完整矩阵或安装版已验收。
- R15：再次查询发布仓库，仍无EDUPI_CORE_READ_TOKEN，最新公开版仍v0.3.6；未发布新包。正式应用实际界面仍显示教育工作区503，开发修复未装入该版本。
- 系统通知：临时原生开发窗口加载隔离工作区并新增到期事项；通知中心未找到通知，系统UI查询超时，窗口恢复后的点击无变化。因此点击跳转未通过。临时应用已停止并移入废纸篓，正式应用未覆盖；本地开发服务恢复真实工作区。

## 最新验收状态 · 2026-09-09

### 新增：计划重叠与任务完成联动

- R04/R08：工作区显示AI重复计划/日期重叠建议，老师选择保留计划后合并备注；分别保留与忽略可持久化。先覆盖导入校历计划，不把正常每周课程合并掉。确认前校验来源未改变，合并部分失败可重试，不删除上传原文件。
- R08：允许待处理、进行中直接拖至已完成；完成后刷新与重启保持。人工完成仅更新工作进度，不伪造内容审核。
- R08：已确认工作自动反映在看板，较新的人工重开保持；对话提供正式任务状态工具，老师说已完成时可写回同一任务，生成候选与内容审核分开。
- 开发验收通过：页面待处理直接拖至完成、会话任务人工移回待处理、真实模型对话完成/重开、跨页面自动移列、真实模型重叠建议、页面合并中断后恢复、重启回读。Core `1630ebc`；细节见实际流程验收文档。分批/跨班/忽略/保留/并发变化另有定向行为测试。此项不代表历史路线图整体完成，安装版未更新。

### 已合并与当前限制

- Core #36/#39、Desktop #72/#75已合并。最新配套Core `8cad4b4`；Desktop合并提交 `dbb5b8e`。
- 本地30141已恢复为真实工作区的开发服务，237条任务、50名学生，workspace HTTP200。只读验证与开发服务没有改写教师任务或原文件；安装版仍是v0.3.6，尚未替换。
- 已追加实际验收：新手模型配置/重启、产物手动与AI修订/历史、课程备注重准备、学生事件到观察数据库联动、自动简报、完整资源包启动及Excel预览。细节见实际流程验收文档。
- 通知点击已有原生实现；macOS和Windows原生编译通过。临时macOS开发进程实际发起通知，但自动化无法定位系统通知条目，点击跳转仍未验收。QA程序已停止并移入废纸篓，测试凭据副本已清除，正式应用未覆盖。
- 新版远端完整构建缺少`EDUPI_CORE_READ_TOKEN`，因此未发布安装包。Windows公开v0.3.6在干净runner安装/启动通过，用户本机失败仍缺系统信息和错误日志。学校部署/其余连接器仍缺目标环境；自动能力演进仍受现有Core冻结规则约束。以上不标为完成。
- 最后继续检查原生通知入口时，工具明确返回Mac已锁定且不能自动解锁。后续原生界面验收需要用户解锁；不绕过锁屏。

通知历史诊断：原封装只发送聚合通知，没有对象点击回调。后续已使用底层平台库接出回调，未升级Rust最低版本；状态以上方最新记录为准。

### 2026-09-09 11:30 续接记录

后续取代：Core `182cd4e`、Desktop `708c47a` 加配套pin。产物手动正文修改、历史恢复、AI修订至第5版、重启回读及材料入口通过实际验收；生成来源变更后拒绝旧修订有生产回归。新Runtime早安简报漏接已修，干净目录启动自动生成且页面可打开；真实休眠/安装版仍待验收。运行日志中的重复signal listener定位到webpack重复加载proper-lockfile，改为server external；重启后的相关页面与接口未再出现该警告。

以下取代下文同项旧状态；完整操作见 `docs/acceptance/2026-09-08-live-workflows.md`。

- R03/R04：Core `00cbb93` 已接确认校历来源及未来任务手动准备。页面真实生成未来会议3份材料，课前任务4份材料；新摘录使旧产物和审核失效，重新生成后使用新来源。几何表格已正确展示，但学案仍有“相对面是否贴合”的内容错误，保持未审核，正在接正文修订和历史恢复。不能将生成成功记为教学质量全部通过。
- R09：受管记忆的对话写入、页面可见、新会话召回、删除及重启后不再召回已实测。class 仍遵循学生事件边界。
- R13：真实后台任务在 sleep 工具执行期间停止服务，重启后自动重新领取为第2次尝试，完成并登记文件，材料页打开“重启后恢复成功”。安装版恢复仍待验收。
- R06/R16：空模型目录中自定义URL、手填不公开模型名、测试、设默认、首次聊天与重启后再次聊天已完成页面验收；错误模型名可见失败，修正后成功。新手教程补上一步，教师资料保存后推进至学生名单步骤，重启续接位置正确。本地测试模型只证明配置链，首次真实备课、安装版及其他认证方式仍独立验收。
- Desktop #72、Core #36 保持实现PR；尚未发布或替换 `/Applications/EduPi.app` v0.3.6。

### 2026-09-09 运行接线进展

R03-a/b 已实现待完整页面验收。Core 生产入口支持准备、显式重试与取消；Desktop 已接私有模型进程。失败重试与已完成不重复生成测试通过。任务状态改为按 taskId 读取，避免等待其他任务；执行进程断开不再沿用旧运行状态。

隔离 localhost 模型服务验证命令：`EDUPI_CORE_ROOT=<Core 工作树> node --test lib/edupi-runtime-model-host.test.mjs scripts/runtime-model-host-files.test.mjs`，4 passed、0 skipped。包含实际 SDK 子进程、取消关闭连接、复制后的 Host 依赖执行；不代表外部教学模型、浏览器或安装版验收。

补充真实模型验证：使用隔离 agent 配置，通过 `createRuntimeModelHost.run` 生成方程 `2x+3=7` 的练习与答案，返回正确的减3、除2、代入检验及材料来源。此检查只证明私有 Host→模型→结果链，尚未经过 Core 入队和页面产物登记。

R01/R02 迁移欠项：Runtime 活跃时，聊天 `memory_write` 的新建/合并/取代目前无等价公开受管入口；`update_memory` 仅支持已有记录，不能替代。`memory_recall` 补向量也是隐式写入。需保留原语义并接入受管调用，验证重启回读和重复消息去重。学生学习/互动记录已有 `students.record_events` 路径；行为记录不能误映射成学习记录。

独立审查复现 Host 被强制结束后留下模型子进程，Core 正在补自身退出监控；修复与验证前不合并发布。最终配套版本尚未固定，完整材料→准备→跨模块产物及重启验收仍未完成。

后续取代：Core `b6ed874` 已修复孤儿进程与自身 deadline，退出及旧 G1 回归通过。Desktop 已配套启动受管 Runtime；实际打包闭包测试3 passed、0 skipped，尚未生成安装包。

实际页面材料验收：Word 上传后原先错用审核 target ID，造成预览缺失和摘录404；现按持久材料ID映射，Word正文已实际打开。重新上传带入数学/703，摘录通过页面确认并读回版本1。不支持Markdown上传现在明确提示支持的类型，不再误报服务故障。随后指定课前任务仍报 `stale_source`，该端到端流程继续保留未通过，正在定位来源匹配。

后续取代：Core `df17267` 修正精确材料范围及手动准备前同步。实际页面生成4份产物，任务与材料分别打开同一份练习，答案核对正确；重复点击不重复生成；升级依赖并重启后4份文件和教师/模型配置保留。仍待完成：几何图排版、更多教学质量样本、安装版恢复和自动通知；不整体勾完R03/R04。依赖审计已清零。

R16后台模型兼容欠项：当前私有Host仅支持API-key执行，OAuth与额外认证请求头明确返回不可用；本地模型地址尚未按用户配置实测。聊天可选择模型不能替代后台执行的供应商兼容验收。

R16后续：已修默认Host对本机可信配置localhost/127.0.0.1模型的支持，实际localhost SDK、取消及payload不能覆盖地址测试通过。零API页面配置流程、OAuth、额外认证头及IPv6仍未完成。

R02追加：Core f954af0下，真实GLM-5.2对话写偏好→教育记忆页面→新会话查询→对话删除→第三会话不再召回通过。四类受管记忆写入与只读查询已接入，class仍沿学生事件/fact体系；新记忆流程重启和安装版未验收。

R03改版发现：确认摘录新版本后，旧draft_ready仍可审核；新的排队事件又复用旧执行身份。该项已独立复现，正在修即时失效与重生成，未勾为完成。

### 新 Core 主分支整合

Core PR #37 已进入主分支，本轮 PR #36 正在合入。新增单一写入 Runtime 与 fact/capability 契约，evolution 写入入口冻结。整合前开发版实测保留为历史证据，不能直接认定新 Runtime 已通过同样流程。安装版尚未替换。

- R03/R04：生产 `prepare_task` 与私有模型执行通道尚未接通，旧 Desktop worker 不得取得绕过权限继续写 canonical 数据。沿 Core 读取任务/来源、持久化入队、lease 执行、提交前再次核验来源的路径实现。
- R03-a：Core 生产 factory 与 `prepare_task(task_id, expected_revision)`，独立于 deterministic test injection；复用已有 G1 live request/result，验证重复请求、失败、取消及来源变化。
- R03-b：NodeHost 私有模型通道，使用已配置默认模型，凭据只留在 Host/隔离模型进程；Core 保持提交权。没有活跃 Chat 也应执行。
- R03-c：Desktop 准备 API 和状态展示改走受管入口，Tauri 生命周期/恢复接线，重新跑真实材料→文件→跨模块验收。
- R11：冻结入口在桌面明确只读，旧方法正文/历史仍可查看；本轮不解除主分支的冻结政策。之前试用至晋级实测属于整合前版本。
- 合并检查：保持双方身份、删除、简报、审核修复与新 writer admission；契约镜像精确同步。未通过的 Runtime/安装验证继续保留，不因 Git 合并而勾选完成。

### 整合前开发版证据

R12/R17 身份兼容、学生删除及61人名单分页已完成开发版实测。教学页审核使用同一 Today 状态，接受、拒绝、再接受的页面往返通过。各项剩余条件按下表保留。

本节取代下方历史记录中的同项待验收描述。完整证据见 `../acceptance/2026-09-08-live-workflows.md`。环境为隔离数据的 macOS 开发版，未更新安装包。

| 范围 | 当前状态 | 已验证与剩余条件 |
| --- | --- | --- |
| 提醒续聊 | 部分验收通过 | 实际发送、绑定、离开返回、重启恢复通过；系统通知点击、精确日程提前量和安装版仍未验收 |
| 学生双网络 R12/R17 | 部分验收通过 | 同名独立选择、模型按 ID 记录、双节点图、转班、应用内删除确认、61人名单三页与筛选通过；大规模关系图与安装版未验收 |
| 首次对话 | 部分验收通过 | 已有模型配置首次发送、手填资料、教程续步、新对话直接读取资料、XLS/XLSX预览导入通过；零 API 新手流程仍待验收 |
| 简报提醒 | 部分验收通过 | 注入早上时钟实际生成简报，提醒打开正文、实际发送续聊、重启恢复通过；真实定时唤醒和系统通知仍待验收 |
| 材料驱动备课 | 部分验收通过 | Markdown/PPT 真实备课、材料改版和跨模块打开通过；PDF 本机文字提取通过；扫描件、跨平台 PDF 组件、广泛教学质量及安装版仍未验收 |
| 后台 R13 | 部分验收通过 | Word与中文OCR生成登记、Word页面预览、立即取消、开发进程恢复、双任务归属通过；干净安装OCR和安装版恢复仍待验收 |
| 教学方法 R11 | 部分验收通过 | 实际试用、评分、人工内容核对、测试审核、晋级重载、下一课采用方法、页面来源预览通过；错误候选拒绝留痕。方法修订失效已有存储回归，真实模型重备课和课堂效果未验收 |

定位并修复的实际问题：提醒首发后模板重新出现、跨日未处理提醒撤下、数据目录别名导致教育工具未加载、无历史会话无法初始化工作区、备课只拿到材料标题、模型 JSON 转义错误。未用这些局部修复替代 R01–R17 全部验收。

## 用户正式执行指令 — 2026-09-06

- R01–R17 正式启动，连续执行并逐 PR 记录证据。
- R07：用户确认飞书、钉钉已正式验收；本轮跳过，不重复验收。此状态依据用户反馈，不冒充本轮工具验证。
- R16 增补模型管理：保存 API 后在管理中心手动输入自定义模型名称/ID，选择默认使用模型，执行测试连接并显示结果。厂商不开放模型列表时也必须能完成配置，聊天选择器同步；先交付这项可独立实施的子 PR。
- 新增 R17：班级 → 学生详情直接可见两个可视化入口，分别为知识图谱与人际互动网络。展示该学生关联知识点、学习证据和同伴互动事件，可筛选学期/时间、点击查看来源；没有记录时提供添加记录入口。复用 R12 图数据，不能仅在其他页面有一个图就算完成。
- R01 状态：in_progress；正在追踪普通文件工具完成到 Core 登记及 Desktop 刷新的缺口。

### 当前实现与验收记录

班级证据贯穿修复：发现 heartbeat 会覆盖事件已保存的班级，现优先保留事件归属，仅旧记录沿用兼容推算。新增隔离测试从事件写入开始，再修改学生当前班级，验证原班备课保留旧事件、新班不误用。事件存储、班级证据、指定任务重放测试通过。学生记录页同步显示已记录班级；未把这项修复等同跨班同名支持完成。

连续实施追加：通知调用返回 attempted/skipped/failed，跳过或失败时按领取时间释放记录，过期释放不会覆盖新领取；测试通过。提醒续聊改用任务真实字段构造上下文，不再读取不存在的 summary。Core 新学生事件保存同班归属，跨班事件不强行归班，旧事件班级不随档案变化；事件存储与班级证据测试通过。Core 版本 4120676 已提交，配套桌面类型与测试通过。通知点击跳转经源码确认不能直接套用移动端 onAction，桌面原生接入仍未完成。

提醒追加验收：已接受、暂缓、拒绝、已完成或移除任务的提醒会撤下并保留历史，不再领取系统通知；列表每页 8 条。新提醒对话按任务保存独立草稿，普通工作区草稿保留，已有会话沿用会话草稿。隔离工作区接口测试通过：创建真实到期任务、提醒生成、重复读取去重、处理后持久化。936 项全测中 918 passed、18 skipped、0 failed；类型/lint 通过。未更新安装版，Windows 安装反馈仍待截图和环境信息。

用户新增：Windows 安装失败列入 R15，待复现和修复；每次公开发布后必须在旧桌面版本实测检测、下载、安装、重启和数据保留。详见 `2026-09-07-signed-updates.md`。当前继续功能实现，暂不构建新安装版。

提醒续聊追加：新会话创建后调用原任务会话接口进行绑定；失败保留对话并提供重试关联。手动新建对话清除旧提醒 task 参数，避免误关联。绑定请求和失败回归通过；全测 935 项，917 passed、18 skipped、0 failed，类型/lint 通过。真实发送后再从提醒返回同一会话尚需浏览器验收。

### Archify 图谱与执行进度

用户指定参考 https://github.com/tt-a1i/archify 。源码固定为 c6519401f7b91b9d43011657880893b0a8955548，MIT 许可。首批改编 assets/template.html 的 edge-flow 动画，用于学生选中记录的有限连线动画和真实运行状态指示；署名和许可证随桌面包分发，不安装全局技能，不向 Archify 发送数据。

已通过组件状态和减少动画测试；类型/lint 通过。未完成：浏览器动态验收、图谱缩放/聚焦增强、Pi 工具级事件节点。不得将有限连线动画视作已经移植整个 Archify 渲染器或完成学生网络数据闭环。

追加实现：图谱 75%–200% 缩放、复位、选中学生/知识点关联线聚焦；修复连线点击点硬编码宽度。Pi 动态状态接入 running_tools 的真实工具名，结束后隐藏。全测 934 项，916 passed、18 skipped、0 failed；类型检查通过。浏览器缩放与动态运行视觉验收尚未完成，未发布安装版。

#### 最新执行入口：2026-09-07，v0.3.6 后续闭环

### 主动提醒与续聊

用户补充：需要专门的提醒入口，AI 对话中也要显示主动提醒，老师可以接着聊。并入 R03/R05/R08，优先于其余界面调整。

交付范围：

- AI 对话固定显示“提醒”入口和未读数量；主导航可进入同一提醒列表。
- 提醒类型包括课前准备、日程临近、准备完成、执行失败和早安简报。每条关联真实任务、日程或产物，不把普通聊天回复当作提醒。
- 展开提醒显示事项、时间和必要摘要；提供“继续聊”“查看事项”“稍后提醒”“已处理”。
- “继续聊”优先进入该事项已有协作会话；没有会话时创建关联会话，自动带入教师和事项上下文，输入框留给老师填写，不自动发送空泛模板，不覆盖当前未发送草稿。
- 系统通知与应用内提醒共用持久化记录。系统通知失败仍能在列表找到；前台显示应用内提醒，后台按权限发送系统通知。
- 同一事件不重复创建，已读和已处理分开；重启保留状态。离线恢复补充未处理事项，避免重复弹出。
- 当前窗口内轮询不能保证应用彻底退出后通知；后台常驻或远端渠道另记运行条件，不能宣传全天提醒已支持。

验收条件：真实任务完成产生一条提醒；前台/后台各验证一次；点击继续聊能读到同一事项与教师上下文；老师回复后会话持久化；重启不丢提醒且不重复；拒绝系统通知权限仍可在应用内处理；稍后提醒按时间再次出现。

现状：已有任务完成/失败轮询和系统通知调用；尚无统一持久化提醒收件箱、未读状态及提醒续聊链路。设置“测试通知”已实现并通过类型/lint，未发布。不得把该按钮视作本功能完成。

本批进展：收件箱持久化、已读/已处理/一小时后提醒、完成/失败/今日到期事件、并发通知领取已实现。AppShell 全局轮询提醒记录，后台系统通知使用同一记录，旧完成监控只保留刷新，避免双重通知。通知领取仅表示尝试发送，不代表操作系统实际展示；系统通知失败时应用内记录仍保留。

浏览器实测读取 5 条真实提醒，展开后未读数减少；“继续聊”直接进入关联任务的聊天页面，保留已有未发送草稿、不自动发送，并显示事项标题。已有会话恢复和新会话后续绑定还需补验；当前未发送测试消息。931 项测试中 913 passed、18 skipped、0 failed，类型检查通过。

仍未完成：全局导航独立入口、日程精确时间提前量、早安简报提醒、系统通知点击返回事项、应用彻底退出后的提醒、安装版系统通知实测。新增提醒功能不因本批测试通过整体标完成。

后续浏览器验收：主导航“提醒”已加入，实测打开同一收件箱；“继续聊”已从任务执行页跳转修正为直接聊天页，事项标题可见，原未发送草稿保留。全局导航入口不再待实现。新会话发送后绑定、系统通知点击跳转、精确日程提前量及安装版通知仍待完成。当前 README 文件有其他并发改动，本批未纳入提交。

用户已确认连续完成剩余范围，不在每个 checkpoint 等待再次授权。当前分支 `codex/teaching-closure-next`。以下状态优先于下方历史记录。

- macOS 自动更新已真实完成并由用户验收，记录见 `2026-09-07-signed-updates.md`；Windows/Linux 仅构建与发布通过，尚无实机升级证据。原 R15 不整体勾完。
- 第一批：课前准备与内容质量。核对任务、课程、材料、班级证据关联；生成与教学审核分离；保留错误展开图答案作为回归案例。验收为真实材料可打开、答案复核正确、跨模块状态一致。
- 第二批：学生双网络。完成跨班同名并存、对话录入后图/表同步、编辑删除及时间筛选。仅用隔离测试档案验收，不向真实学生添加假记录。
- 第三批：日常操作。盘点资料/记忆/教学重点/日程/材料的手动修改、AI 协作、删除与历史；逐对象记录缺口及操作结果。
- 第四批：后台与新手闭环。图片 OCR、Word、PPT、取消重试与重启恢复；干净配置从 API 到首份材料。已有通过证据复用，不重复造界面。
- 第五批：成长和调度。方法试用反馈后复用、简报对象跳转、休眠唤醒补跑。真实课堂效果与自动化测试分别记录。
- 第六批：平台接入与发布。邮箱/云盘/教务和学校部署缺实际账号/目标环境；先完成可独立实现的配置与适配，不虚构已部署。R07 按用户验收跳过。
- 每批使用实现 PR 和验收记录；完成后更新安装包。未覆盖的条件保持未完成，不因已有界面或单元测试通过而勾选。
- 当前实现：[Desktop #72](https://github.com/PIGU-PPPgu/edupi-desktop/pull/72)、[Core #36](https://github.com/PIGU-PPPgu/edupi/pull/36)。课前任务旧产物只有核对清单/策略，没有教案学案；现改为本节教案、学生学案、练习与参考答案、材料准备清单。规划、学生证据筛选、指定任务重放测试通过。提示词明确学生学案不含私密观察、参考答案提供解题过程、不伪称读取未提供正文的材料；真实模型答案正确性仍待验收。
- 追加真实质量测试：会话 `01a07a4c-4d85-7a75-b842-ed75b9d54da4` 使用原默认 zai-coding-cn/glm-5.2、禁用工具，运行新版四份交付提示词和展开图回归题。持续生成但未输出正文，已主动 abort；结果为 inconclusive，不能记为质量通过。未修改默认模型或学生数据。固定样例见 `fixtures/education-quality/cube-net.json`。

#### 2026-09-07 集成检查点（优先于下方历史记录）

- 当前分支 `codex/closure-integration`；配套 Core `codex/r03-active-scheduler` 已推送至 `bf047b3`。尚未合并、发布或替换已安装的 v0.3.4。
- 配套集成草稿：[Core #34](https://github.com/PIGU-PPPgu/edupi/pull/34)。最新绑定版本的打包闭包测试 3/3 通过；以全新 agentDir 加载打包扩展测试 1/1 通过（6 个教育扩展）。`npm run security:audit` 通过 high 阈值，仍有 4 项 moderate，未声称零漏洞。
- 本次复跑：`npm test` 共 925 项，907 passed / 0 failed / 18 skipped；`node_modules/.bin/tsc --noEmit`、`npm run lint`、`git diff --check` 通过。跳过项不视为通过。
- 启动实测补抓动态路由 `[id]` / `[memoryId]` 冲突，已统一到原有 `[memoryId]` 并新增路由参数一致性测试。修复后服务可运行；再次全测 926 项，908 passed / 0 failed / 18 skipped，类型检查通过。
- R13 追加真实验收：`agent_job_1b92c57596d77d9b3ef460f32014f056` 从既有测试教案生成 Markdown 学案，状态 completed、error=null，自动登记 1 份文件。测试内容明确标注，不写学生观察或成长数据；该证据不替代 OCR 与安装版重启恢复验收。
- 上述学案内容复核失败：一排四面、上下附于第二面的展开图，相对面应为①/③、②/④、⑤/⑥；生成答案错误地给出②/⑥、③/⑤。仅交付与登记链路通过，教学正确性未通过。保留测试原文作为内容质量回归案例，不将后台 completed 等同教师审核通过。
- R01/R02：真实 write 会话已自动登记两份测试教案/学案；材料与会话文件入口可见。任务关联产物、历史成功写入补录、登记去重和软删除恢复已有回归。安装版冷启动仍待验收。
- R03/R04/R05：真实工作区异常执行记录已备份修复，原文件保留；课前准备一次返回 ready，2026-09-06 简报已生成并记入 Kernel。长期调度、休眠唤醒与升级后续跑仍待验证。
- R06：打包资源补齐 Core 扩展及内置技能；独立新配置加载测试在旧包失败、新测试包通过。最新集成包与完整首次配置流程仍待验证。
- R08/R09/R10：材料侧栏与主表共用数据；上传原文件路径接入；记忆手动编辑与历史恢复、学生记录筛选和知识点别名已接入。全对象编辑删除覆盖仍未全部验收。
- R11：方法草稿、试用输出、教师反馈接入真实存储。确定性生命周期测试通过；真实课堂效果及验证后复用仍未验收，不生成模拟成长证据。
- R12/R17：学生详情双网络、时间筛选、自适应布局及班级信息已接入。稳定 ID 保留有回归；跨班同名目前阻止覆盖，尚未完成同名并存。真实学生空图不得用虚构记录填充。
- R13：后台队列已接执行、取消、重试与失联恢复；真实 PPT 测试任务完成并登记文件。图片 OCR、文档任务和重启恢复的安装版闭环仍待验证。
- R14：资源验证缓存已实现；同一测试包暖检查约 82ms→59ms。该结果不代表整机冷启动提升；Windows 实机仍未验证。
- R16 模型：自定义模型测试实际返回 HTTP 200，教育工具通过会话模型运行有真实验证；原默认模型已恢复。邮箱、云盘、教务和学校部署仍缺目标账号/环境，不标完成。
- R07 按用户要求跳过；R15 签名、公证、升级与新版安装包未完成。下一入口：先验最新打包资源与尚未覆盖的闭环，再整理可审阅提交和 PR；不要从历史“待开始”重做已有实现。

- R01：Core [#33](https://github.com/PIGU-PPPgu/edupi/pull/33)、Desktop [#56](https://github.com/PIGU-PPPgu/edupi-desktop/pull/56)，草稿。去重/持久化/关联字段、独立 Core 进程登记后重新读取通过；真实对话、自动任务关联、重试和安装版仍待完成。
- R16 模型子项：Desktop [#58](https://github.com/PIGU-PPPgu/edupi-desktop/pull/58)，草稿。手动模型 ID、默认选择与配置入口已实现；9 项定向回归、类型与 ESLint 通过；浏览器点击已有自定义模型的测试，得到 HTTP 200 / OK。首次空配置全过程与安装版仍待验收。
- R17：Desktop [#57](https://github.com/PIGU-PPPgu/edupi-desktop/pull/57)，草稿。学生详情默认显示网络，提供知识图谱/人际互动网络切换；类型和 ESLint 通过；筛选与视觉验收待完成。
- 其他项目仍按原表待开始；R07 按用户反馈已验收，本轮跳过。以上草稿不改变 v0.3.4 已安装版本，也不代表整项完成。
- 真实工作区诊断新增：Core `buildEducationWorkspace` 成功，但 `buildSnapshotForState` 报 `invalid_state: state.executions[1].artifacts path is not deterministic for its task`，导致 workspace 返回 503。不得覆盖教师数据或简单放宽所有写入校验；先复现异常产物记录的读取影响，再补局部故障可见性与可恢复的迁移。此项与 R01 一起优先处理。
- 模型浏览器验收已得到 `已连接 · 5427ms · HTTP 200 · OK`，证明现有自定义模型测试入口可实际调用；尚未声称全新用户配置或默认模型切换已验收。
- R01 追加真实证据：只开放 write 工具的模型会话 `01a0759a-dbaa-700b-af2e-71741b9f870f` 自动生成两份标注测试的教案/学案，无手动登记和新建任务；Core 索引与材料页面均出现两条“对话生成”记录，预览入口可打开。工作区 503 的读取隔离修复使用真实原数据返回成功，浏览器今天页恢复。原执行记录保持未改写；写操作对原异常记录仍严格校验，后续需可恢复修复流程。

| 完成 | 新增编号 | 验收条件 | 实现 PR / 状态 |
| --- | --- | --- | --- |
| [x] | R17 学生详情双网络可视化 | 从班级点击学生即可找到知识图谱与人际网络；两种网络有真实来源、时间筛选、详情与空态录入入口；记录修订后同步 | 功能验收通过并已进入公开 `v0.3.17`；同名/转班、两种图网络、学期/时间筛选、关联详情、分页和大班图分层加载均有隔离页面证据，安装后的真实课堂数据复核归用户验收 |

用户已确认规划；本 PR 交付执行清单，不代表下列功能已完成。基线为 Desktop v0.3.4 / d74123d。

## 目标与状态规则

老师通过对话或文件交代工作，EduPi 结合教师、班级、学期与课程上下文提前准备；结果自动出现在任务、材料、日程和今天，老师可以打开、修改和确认。

下面 R01–R16 是稳定工作编号，不预占 GitHub PR 号码。开实现 PR 后在“实现 PR”列填真实链接；跨 Core/Desktop 的工作填两条链接。每个实现 PR 同步更新本表。代码合并、测试通过、真实运行验收分别记录；只有验收条件全部满足才勾选完成。需账号或部署环境的项目保留待验收，不能用模拟数据宣称上线。

## 已交付基线

- Desktop #48：数据源状态；#49：材料与已登记产物汇总；#50：审核决定收起与修改入口。
- Desktop #51：真实技能生命周期读取；#52：简报与 Kernel 状态展示；#53：抽屉关闭和桌面控制浮层调整；#54：v0.3.4 版本发布。
- 既有局部学生证据图和课前证据检索见 `2026-09-05-local-graph-preparation.md`；既有七步入门见 `2026-09-05-first-run-checkpoint.md`。
- 六层平台已有基础代码，见 `2026-09-03-six-stage-platform-foundations.md`。本计划补齐实际使用闭环，不重新实现所有基础。
- v0.3.4 抽屉最后一轮视觉验收因锁屏未完成；Windows 安装包构建通过，不代表 Windows 实机验收通过。
- 早安简报没有运行记录是待诊断现象，不能单独证明调度代码不存在或失效。

## 连续实现队列

| 完成 | 编号 / 拟用 PR 标题 | 本 PR 完成什么 | 验收条件 | 依赖 | 实现 PR / 状态 |
| --- | --- | --- | --- | --- | --- |
| [ ] | R01 fix(artifacts): 对话生成文件自动进入材料与任务 | 复现普通 write/bash/文档工具生成教案、学案后未登记的问题；沿实际工具完成路径接入 Core 产物登记，关联会话、任务、文件、已有任务和材料分类；无需老师再说“注册”。允许独立材料，不强制为每个文件新建任务。 | 对话生成教案和学案后材料页自动出现；有关联任务时任务可打开两份文件；重复保存不重复入库；刷新和冷启动仍在；登记失败显示可重试状态，不伪报成功。 | 无 | 部分验收通过；公开 `v0.3.14` 包的真实 write→Core 登记→重启去重与会话保持通过，安装后的原生文件入口待用户验收 |
| [ ] | R02 feat(files): 对话内文件入口与已有产物补录 | 对话结果显示文件卡片、预览、打开文件、所在文件夹、另存为；补录用户指定目录或已有会话中可确认的教育产物；源文件移动/删除后标记状态。 | 普通老师无需复制路径即可打开教案；历史文件补录可预览并去重；无关目录不被全盘扫描；上传文件与生成文件可区分。 | R01 | 部分验收通过；公开 `v0.3.14` 包重启后 read/meta 预览与历史补录去重通过，安装后的打开/所在文件夹/另存为待用户验收 |
| [ ] | R03 fix(scheduler): 安装版自动调度与重启恢复 | 核查 Kernel 实际启动、触发器启用、时区、休眠唤醒和任务执行入口；将早安简报、课表和校历准备接到真实执行器；显示下次运行和失败原因。 | 安装版在指定时间触发一次；重启/唤醒按规则补跑，不重复产物；失败可重试；运行记录能对应具体任务和文件。 | R01 | 部分验收通过；公开 `v0.3.17` 包连续 due-scan 与自然五分钟检查均不增加 13 个逻辑课次，Core #122/#123 停止重复失败，Desktop #134/#139 显示任务/原因/处理入口且不误报断连；待用户安装后做真实睡眠唤醒 |
| [ ] | R04 feat(teaching): 课程与校历提前准备闭环 | 教师口述/上传教学重点，结合课程、班级证据、材料和提前量生成备课工作；支持老师自建任务；修订来源后标记需更新。 | 一次导入课表和教学重点后，临近课次自动产出可打开教案/学案；今天、教学、日程、工作区显示同一任务与状态；缺材料有明确下一步。 | R01、R03 | 部分验收通过；自建任务已完成 Core 托管、去重、来源失效/恢复和双产物页面读回，公开 `v0.3.17` 包能显示 240 个真实任务及缺材料动作；#462 Core 与本轮 Desktop 隔离配对的周期内部材料两期脚本跨入口路径、大小、哈希及重启回读通过，旧版大小元数据失败保留。自然到期、最新配对浏览器流程、安装版及真实课堂内容质量未验收，见顶部记录  2026-11-17隔离Mac116→117中G3产物接受、G5收件人精确确认、材料/任务互返及冷启保持通过；真实模型/教学质量与周期Main4门禁仍未验收，完整L4不勾选。 |
| [ ] | R05 feat(brief): 可操作早安简报 | 将真实当日课程、待确认事项、已准备材料和失败任务组织为简洁简报；历史可查看；如配置推送则记录渠道送达结果。 | 当日自动生成；日期正确；点击事项直接进入对象；旧简报不冒充今天；重复运行不重复推送；渠道发送遵循已配置授权。 | R03、R04 | 部分验收通过；日期/去重/续聊和对象路由通过，公开 `v0.3.17` 已包含 #136 的真实提醒点击测试路径；待用户点击系统通知并核对收件箱/任务跳转 |
| [ ] | R06 fix(onboarding): 首次配置到首次成功备课 | 补齐已有七步引导中的 API 获取链接、厂商/URL/模型配置、连接测试和错误定位；首次启动与手动重开均能续接；删冗余说明。 | 干净用户配置从无 API 到首次真实备课文件可打开；无效 key/URL/模型时能修正；跳过、返回、重启状态正确。 | R01 | 公开包 server 验收通过；真实 DeepSeek 从零配置到 4 份备课文件、打开、返回/跳过/两次重启续接均通过，#131 修复已进入 `v0.3.17`；待用户在原生壳验收首配 |
| [x] | R07 fix(connectors): 飞书钉钉真实收发验收 | 复核外链、机器人注册、权限模板、回调/长连接和多轮回复；可见连接状态、重连与测试入口。权限以供应商实际支持为准。 | 两平台分别完成配置、连续三轮回复、重启重连、文件接收及约定推送；记录真实回执；缺账号标待验收。 | R06 | 用户已验收；本轮跳过 |
| [x] | R08 refactor(workspace): 模块分工与共享对象联动 | 明确今天=当前行动、工作区=全部任务、教学=课程/重点/备课、观察=记录与洞察、成长=长期变化、材料=文件；统一对象详情与返回路径、数量和状态。 | 同一任务在各入口修改后同步；教学详情可回课程主页；删除/审核后计数一致；二级分类作为页面主标题；侧栏折叠保留图标。 | R01、R04 | 验收通过；Desktop #114 完成共享任务分类、搜索、状态与详情，Today 六种判断、人工重开、三入口同步、二级标题、返回路径和折叠导航均有实际页面与重启证据 |
| [x] | R09 feat(editing): 教育对象统一编辑删除与历史 | 盘点并补齐教师资料、偏好、记忆、学生记录、教学重点、日程、材料元信息的手动编辑/AI 协作/删除/历史入口；AI 模板提供明确输入位置。 | 每类对象完成保存、取消、删除、历史查看及支持对象的恢复；重启保持；改几个字不强制开 AI；变更传入后续协作上下文。 | R08 | 验收通过；Core #85/#90/#95/#97/#100/#101/#105 与 Desktop #108/#109/#110/#111/#112 完成统一删除、字段/对象版本、恢复、重启保持及后续备课同步，详见 2026-09-14/15 实际流程记录 |
| [x] | R10 feat(insights): 分类筛选与证据数据库 | 学期下按学生学习、教学、教师偏好等类别显示记忆；观察/洞察分层分类、筛选、分页、来源与详情；显示真实空/加载失败。 | 类别切换只显示该类；分页与筛选正确；对话新增记录可见；洞察可追溯到原始观察，编辑记录后视图同步。 | R08、R09 | 验收通过；Core #107–#110 与 Desktop #113 完成事实分类/状态筛选、来源追溯、审核、编辑、删除、分页恢复及学生/教学/洞察同步，详见 2026-09-15 实际流程记录 |
| [x] | R11 feat(growth): 教师成长与 EduPi 能力成长 | 教师成长展示真实教学实践、反馈和改进；EduPi 成长展示技能草稿/试用/验证/复用及证据，中文命名；接通生成与使用入口。 | 一次教学反馈产生可追溯成长记录；一种方法经历试用与验证后在后续备课复用；没有证据不填模拟成长；两类页面含一句必要定义。 | R04、R10 | 验收通过；Core #111 与 Desktop #115 完成受管方法生命周期、任务反馈成长、后续 G1 复用、修订失效、并发对账、重启保持和真实页面联动，隔离反馈不冒充课堂效果 |
| [x] | R12 feat(graph): 学生知识与互动网络扩展 | 扩展既有局部图：稳定学生身份与跨班同名处理、学期/时间筛选、知识点别名、记录来源、图与列表切换；互动关系保留事件含义。 | 同名学生不串档；对话记录后图中可见；修订/删除同步；多人同场事件不自动推断好友；较大班级数据可操作且可分页/分层加载。 | R09、R10 | 功能验收通过并已进入公开 `v0.3.17`；45条以上记录按20→40→45分层加载，节点聚焦、学期/时间筛选、互动事件语义、同名和61人分页均通过隔离页面证据，安装后的真实课堂数据复核由用户完成 |
| [ ] | R13 feat(background): OCR 文档 PPT 长任务交付 | 让现有后台队列实际执行 OCR/文档/PPT 任务，展示进度、取消、失败重试与恢复，并统一登记产物。 | 图片→可编辑文本、材料→教案、教案→PPT 各跑一次；重启恢复；文件可打开且内容可核对；失败不留“已完成”假状态。 | R01、R03 | 部分验收通过；公开包的干净隔离 OCR、正文核对、登记和重启保持通过，相关实现已发布到 `v0.3.17`；安装后的原生文件打开待用户验收 |
| [ ] | R14 perf(desktop): 启动性能与发布交互验收 | 测量冷启动、会话/模块切换，优化已确认瓶颈；验收关闭/Esc/焦点返回、拖动区域、响应布局；活动与记住动画绑定真实事件。 | 给出同机前后耗时；常用模块无卡死；浮层关闭无多层误关闭；动画运行/完成与真实状态一致；macOS 与 Windows 验收分别记录。 | R08–R13 | 部分验收通过；公开 `v0.3.13`/`v0.3.17` 同机基准中暖启动与页面/管理中心无性能回归，系统、自动运行、材料切换均低于 40ms；1280×720 交互通过，Tauri 原生窗口冷启动、拖动/焦点和 Windows 实机待用户验收 |
| [ ] | R15 feat(updates): 可验证安装升级 | 完善签名/公证与更新元信息，版本展示、检查/下载/安装及失败恢复；保留同一 Release 仓库与独立 Pi 配置。 | macOS/Windows 从旧版升级到新版；教师数据、API 设置与原 Pi 配置保留；更新失败可继续用旧版；无签名凭据则明确待完成，不能称静默更新已上线。 | R14 | 部分验收通过；`.117` 已签名公开为预发布，Mac公开DMG二冷启、本机隔离116→117原生升级/G3/G5冷启回读及Linux AppImage隔离原生升级通过。正式Latest70/feed792保持；本机普通安装115、正式通道与真实教师迁移未验。Windows构建与runner因用户费用要求暂停，历史安装/Core smoke不替代GUI升级，完整R15不勾选。详见顶部及2026-11-17未验收项收口。 |
| [ ] | R16 feat(platform): 其余连接器与学校部署 | 将邮箱、云盘、教务适配器逐个接入真实账号；基于既有 hosted/multi-harness 基础完成学校部署、身份与数据隔离、备份恢复、Harness 能力路由。实现时拆成有独立验收的子 PR，并在本行列出全部链接。 | 每个连接器至少一条真实数据闭环；两个学校隔离验证；备份恢复演练；两个 Harness 执行同类任务并回传同一产物格式；实际目标环境未提供则保留待部署状态。 | R07、R13、R15 | 部分实现；模型配置已实现；当前飞书/邮箱/教务/云盘未配置，钉钉仅凭据已验证，学校平台为 1 个本地租户、0 设备、1 Harness 且未达到 multi-harness，缺真实账号和目标部署环境 |

## R01 故障证据与实施边界

用户在 Desktop 中要求写教案和学案，AI 写文件后材料/教学入口未出现。AI 回复称“桌面端只认它自己注册过的产物……现在正式注册……再建一个教学任务”。该回复是故障线索，不是已证实根因。

先追踪：文件工具成功 → Core 产物登记 → 会话/任务关联 → workspace/material projection → Desktop 刷新。分别测试普通文件工具、后台准备 worker 和手动上传。复用 Core 现有存储和登记接口，不能再建立 Desktop 私有材料数据库。工具写入成功与材料登记成功分别记录；无法定位文件时不能靠助手文字宣布完成。禁止为解决显示问题批量创建无意义任务。

## 每个实现 PR 的交付记录

- 对应 R 编号、用户触发场景、修复后的行为。
- Core/Desktop 实际 PR 链接、必要的兼容版本更新。
- 验收条件逐项勾选，列出实际操作与结果；区分确定性测试、真实模型、安装版验证。
- 未完成条件、需要的账号/凭据/环境、下一入口。
- 回退方法与数据兼容说明，仅记录本变更实际需要的内容。

执行顺序先 R01–R05，再配置与模块收口；R06 可在产物接口稳定后提前。R16 为后续部署阶段，不阻塞本地教师版本。每完成一个 PR 更新本表和规划 PR 的状态；后续对话从本文件恢复。

## 2026-10-25 R18 设置结构重排

R18 本机界面验收通过：原任务继续于 `f7224b98` 完成统一设置入口、个人/AI 与服务/本机分组、搜索定位、模型服务列表、统一品牌连接目录和页内往返；已装唯一 `/Applications/EduPi.app` 的 `.77` 本地预览。JEV 与模型同页，概览与自动运行同页，诊断和工程字段按需展开。真实 macOS 操作包含代理草稿切页保留、原生目录选择取消、外观还原、较窄窗口及冷启；51/160/24/6和317个受保护文件保持。

最终2561通过、40环境跳过、0失败，类型/lint/strict签名通过；已清理6个生成目录和3个临时App，原回退及用户数据保留。未发布或合并，Windows/Linux未复验，用户观感不计自动通过。R23的通用受管浏览器、Core grant/Receipt和其他服务执行不因此变成完成；原GitHub #379回执保留，本轮无新授权或外部写入。[官方参考、实机发现及逐项证据](../acceptance/2026-10-23-admin-settings-redesign.md#2026-10-25-设置结构重排)。

## 2026-10-26 R18 设置间距

R18的历史紧凑版为 `25f799bd`，该方向现已被用户纠正，由同日自适应居中版取代；原23项检查和清理仅为历史证据。[历史验收](../acceptance/2026-10-23-admin-settings-redesign.md#2026-10-26-设置间距收敛)。

## 2026-10-26 R18 自适应居中

布局子项本机验收通过：最终源码 `cd14396d` 安装唯一.77预览；三组分区保持、正文最大896px居中、恢复正常行距，模型详情/密钥与高级参数按需展开，自动运行、设备和数据页重新分级。macOS宽窄窗、深浅色、键盘、草稿切页保留/放弃、连接中文查找和JEV定位完成；38项针对性与另14项重叠模型检查、类型/定向lint/CSS/diff和strict签名通过。314保护文件无增删，业务记录和配置保持；运行态与custom追加分列。6个生成目录与2个旧App已清理，约5.13GiB，临时App副本0。

既有Runtime/用量校验异常仍单列，用量正常分支本机验证受阻；投影温读51/160/24/6保持，冷读503未算成功。Windows/Linux、全套和公开升级未复验，未合并/公开发布/公证，用户观感待判断。R23通用权限和执行边界仍部分实现。[逐项证据与官方参考](../acceptance/2026-10-23-admin-settings-redesign.md#2026-10-26-自适应居中与页内布局复核)。

## 2026-10-26 R18 主导航与全应用折叠

本机子项验收通过：`cafce3a4`已安装，97个原生披露站点及聊天自定义展开按钮共享新样式；主导航采用中性选中，二级栏整列收起、标题栏恢复。真实宽窄窗、查询/滚动/焦点、学生和日程详情、跨模块、代表性披露、模型草稿和冷启动通过；2575通过/40环境跳过/0失败，类型及完整lint通过。314保护文件无增删，业务与配置保持，运行态和custom追加单列；6生成目录与2临时App清理约5.12GiB。既有Runtime/用量异常、跨平台、全部数据分支和公开升级不计通过；用户视觉认可待判断，R23仍部分实现。[完整实机与清理证据](../acceptance/2026-10-23-admin-settings-redesign.md#2026-10-26-主导航与全应用折叠重做)。

## 2026-12-01 M51 桌面端 Agent 主控 × 零学习成本 × 提前做完（开发版验收通过，待打包发布）

- **代码范围与分支**：基于 `origin/main`（`0fac80f2`）的独立工作树 `codex/desktop-agent-ux-20261201`（主仓库脏分支与真实教师数据零改动）。
- **核心改动**：
  1. **Agent 桌面主控总线升级**（`lib/edupi-desktop-control.ts`、`lib/edupi-desktop-tool.ts`、`components/AppShell.tsx`、`components/EduPiEducationPanel.tsx`、`components/EduPiAgentActionToast.tsx`）：补齐 `open_document`、`open_file`（严格限定 `.edupi/` 内相对路径）、`open_student`、`open_proactive`、`open_reminders`；工具提示引导 Agent 生成产物后主动直开预览；新增悬浮操作 HUD 与「返回上页」一键撤销回退。
  2. **全局 `⌘K` Agent 万能指令面板**（`lib/edupi-quick-entry.ts`、`components/EduPiQuickEntry.tsx`、`components/EduPiNavigationRail.tsx`）：支持学生档案、简报文档、页面视图直达，输入任意自然语言直接以「AI 执行」置顶并回车直发对话（`ChatWindow` 新增 `quickCommandText` 直发通道），主导航新增 `快速指令 ⌘K` 入口。
  3. **首页一句话主控框 ×「已替你备好」交付托盘 × L4 可直开**（`lib/edupi-ready-deliverables.ts`、`components/EduPiHomeCommandCenter.tsx`、`components/EduPiWorkspaceViews.tsx`、`components/EduPiTodayWork.tsx`）：首页首屏置顶直发主控框与基于真实上下文的 3 个快捷指令胶囊；自动聚合今日简报与已就绪备课产物，提供一键「直接打开 / 让 AI 微调」；修复 L4 自动准备条目无法点击问题，支持直开对应产物或任务。
  4. **体感与零打扰闭环**（`lib/edupi-reminder-action.ts`、`lib/edupi-reminder-store.ts`、`components/EduPiProactiveHub.tsx`、`components/EduPiReminderInbox.tsx`、`app/edupi-home-launchpad.css`、`app/edupi-workbench.css`）：新增原子幂等 `read_all` 接口并在提醒中心与主动协作浮层提供「全部已读」一键清零呼吸灯；消除主动协作 30 秒轮询时的白屏加载闪烁；补齐亮/暗双色原生样式与减弱动效降级。
- **验证证据（2026-12-01，隔离开发版 + 合成测试数据）**：
  - 静态检查：`node_modules/.bin/tsc --noEmit` 0 错误；`npm run lint`（ESLint + `check:branding` 2/2）0 错误。
  - 自动化单测：16 个测试文件 **98/98 通过**（含 `edupi-desktop-control` 路径穿越拦截、`edupi-desktop-tool` 新动作、`edupi-quick-entry` 学生/简报/视图/AI 执行、`edupi-ready-deliverables` 聚合去重、`edupi-reminder-read-all` 原子幂等，及全套 `EduPiWorkbench`/`EduPiTodayWork`/`EduPiHomeLaunchpad` 回归）。
  - 隔离真实浏览器端到端操作（`127.0.0.1:30199` + 隔离 Core `fc89b3bc` + `/private/tmp/edupi-data-m51-e2e` 合成数据，Chromium `1440×900`）：验证亮/暗双色首页首屏双卡托盘渲染、点击「直接打开」实时渲染教案 Markdown 与公式、全局 `⌘K` 搜「王小明」直达档案与自然语言回车直跳干净 `view=chat`、提醒中心 3 条未读点击「全部已读」（HTTP 200）后清零且整页刷新持久化为 0、首页主控框提交直达对话；全程 0 控制台错误、0 页面异常、0 个 5xx。
  - 本地产物清理：已停止隔离开发服并删除工作树 `.next/` 及 `/private/tmp/edupi-{core,data,state}-m51-e2e`，执行 `edupi` `git worktree prune`。
- **未验证条件（明确边界）**：未打包或安装 macOS `.app` / Windows / Linux 安装包，未在真机登录真实 LLM 执行完整端到端模型生成，未合并至 `main` 或公开发布；用户主观观感待亲自试用确认。

## 2026-12-01 M52 菁优网（yoyoai）& 21世纪教育（21cnjy）题库 MCP 接入（开发版实时 DCR 验收通过，待真账号授权与打包）

- **代码范围与分支**：独立工作树 `codex/desktop-agent-ux-20261201`（主仓库脏分支与真实教师数据零改动）。
- **核心改动**：
  1. **通用 MCP OAuth 2.1 + PKCE S256 + RFC 7591 DCR 引擎**（`lib/edupi-question-bank-mcp.ts`、`lib/edupi-question-bank-mcp.test.mjs`）：覆盖 `https://api.jyeoo.com/mcp` 与 `https://mcp.21cnjy.com/mcp`；自动完成 `/.well-known` 发现、动态客户端注册、本机临时 `127.0.0.1:0` 回调监听、PKCE 换码、到期或 HTTP 401 自动 `refresh_token` 轮换、21世纪教育 `X-Api-Key` 直连校验、Streamable-HTTP JSON/SSE 响应解析、HTTP 429 保留凭证与 `.edupi/connectors/question-banks.json` 原子 `0600` 持久化（API 与状态返回零令牌泄露）。
  2. **桌面端接口、Agent 工具与设置页连接 UI**（`app/api/edupi/question-banks/route.ts`、`lib/edupi-question-bank-tools.ts`、`lib/edupi-question-bank-tools.test.mjs`、`lib/rpc-manager.ts`、`components/EduPiQuestionBankCard.tsx`、`components/EduPiAdminPanel.tsx`、`app/edupi-admin.css`）：向 Agent 注册 `edupi_jyeoo_mcp` 与 `edupi_21cnjy_mcp`（内置官方 SKILL 搜卷/组卷细目表/21cnjy GBK `ditto -x -k` 与安全红线规范）；「设置 → 应用连接」新增题库与教学资源双卡片，支持一键打开浏览器微信扫码授权、实时二维码展示、复制链接/复制二维码图片/保存二维码、2 秒状态轮询自动完成、测试连接、断开及 21世纪教育校网通密钥直连。
- **验证证据（2026-12-01，隔离开发版 + 真实线上 DCR 端点）**：
  - 静态检查与单测：`node_modules/.bin/tsc --noEmit` 0 错误；`npm run lint`（ESLint + `check:branding` 2/2）0 错误；`node --test lib/edupi-question-bank-mcp.test.mjs lib/edupi-question-bank-tools.test.mjs components/EduPiAdminPanel.test.mjs` **6/6 通过**。
  - 隔离浏览器端到端操作（`127.0.0.1:30199` + `/private/tmp/edupi-data-m52-e2e`，Chromium `1440×900`）：打开「设置 → 应用连接」渲染双题库卡片；分别点击菁优网和 21世纪教育「打开浏览器扫码授权」，实时触发两家线上 DCR（返回真实 `https://api.jyeoo.com/oauth/authorize` 与 `https://www.21cnjy.com/oauth/authorize`）并渲染二维码与 4 项操作按钮；验证亮/暗双色视觉（截图 `m52-desktop-connections-light.png` / `m52-desktop-oauth-light.png` / `m52-desktop-oauth-dark.png`）并点击「取消」回收临时回调监听；全程 0 页面异常、0 个题库 API 5xx。
  - 本地产物清理：已停止隔离开发服并删除工作树 `.next/` 及 `/private/tmp/edupi-data-m52-e2e`（根分区剩余 `661 GiB`）。
- **未验证条件（明确边界）**：未使用真实教师微信/校网通账号走完网页扫码登录后的真实题库搜题与 zip 解压下载；未打包签名 `.app` / Windows / Linux 安装包；未合并至 `main`。

## 2026-12-01 M53 & M54 Living π 教师主控首页重构 × Core `88464227` 对齐 × `v0.3.126` 发版准备

- **代码范围与分支**：独立工作树 `codex/desktop-agent-ux-20261201`（基于 `origin/main` `0fac80f2`，将合入 `main` 并触发 Apple Silicon macOS `v0.3.126` 签名公证发布）。
- **核心改动**：
  1. **Core `88464227` 运行时契约与自主引擎闭环**（`contracts/edupi-core-compat.json`、`lib/edupi-bridge-manifest.ts`、`lib/edupi-core-autonomy.ts`、`app/api/edupi/{web-intel,l5-workspace,rsi}/route.ts`、`components/EduPiCoreAutonomyPanel.tsx`）：对齐已合入 `PIGU-PPPgu/edupi` `main`（PR #482）的精确提交 `88464227bb23864463059903e3bd133809610d88`，接入 L4-W 合规公网教研情报、L5 主动工作区与 RSI v2.1 本地习惯演化路由（严格遵守 `external_send=false`、`fact_write=false` 与 RSI 默认未开启）；自主运行面板状态与建议文案全面人话化。
  2. **Living π 编辑美学首页与首页实时 L5 主动感知台**（`components/EduPiHomeCommandCenter.tsx`、`components/EduPiHomeLaunchpad.tsx`、`app/edupi-home-launchpad.css`、`lib/edupi-brief-preview.ts`、`lib/edupi-ready-deliverables.ts`）：彻底移除陈旧浅蓝块与大体积剪贴画图标，重塑暖纸/曜石黑 Living π 呼吸主控台，支持 `/` 键秒聚指令栏、首屏实时展示 Core 自主感知/教研情报/已习得习惯脉搏条，并将真实 Core L5 主动建议直接推演到首页卡片（支持「交给 AI 办」「记下了」「暂不打扰」回写）；彻底修复首页卡片裸露 `**` / `__` Markdown 符号问题。
  3. **桌面端升版 `v0.3.126`**：更新 `src-tauri/pi-agent-desktop-package.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/resources/component-versions.json` 与 `scripts/release-notes.md`。
- **验证证据（2026-12-01，隔离真实 Core `88464227` 开发版实测）**：
  - 静态与契约检查：`node_modules/.bin/tsc --noEmit` 0 错误；定向 `eslint --max-warnings=0` 0 错误 0 警告；28/28 针对性单测（含真实 Core `88464227` 契约校验、L4-W/L5/RSI 全链路路由、Markdown 清洗回归与 `EduPiHomeLaunchpad` 全套回归）全部通过。
  - 真实 Core 隔离浏览器 E2E 与视觉复核（`127.0.0.1:30199` + Core `88464227` + `/private/tmp/edupi-data-m54-e2e`，Chromium `1440×900`）：真实写入 2 条 L5 主动建议与 1 轮 RSI 闭环（2 项已习得习惯），验证零裸露 `**`、Living π Orb 渲染、`/` 快捷键聚焦、首页 L5 卡片「记下了」写回，并逐张目视确认亮/暗双色实机截图（`m54-home-light.png` / `m54-home-dark.png`）。
- **发版门禁**：将在合并 PR 后运行 GitHub Actions `release.yml`（`platform=macos`, `phase=draft` → 验签核对 → `phase=publish`），Windows 构建继续按用户要求暂停。

## 2026-12-04 L5 演进 Wave A：开机真常驻、4 协议模型路由、意见即重写与工作区闭环（主线已合入，待后续 Wave B/C 与新版签名发版）

- **状态**：开发与契约/Rust/构建验收通过（`已实现并合入主线`）；Wave B（飞书/钉钉/智学网等真实外部感知生产者接入）、Wave C（全场景高价值产物与语义记忆）及新签名公证 macOS 安装包（`v0.3.130`）**尚未执行**（当前最新公开 Release 仍为 `v0.3.129`）。
- **代码版本**：
  - Core：`PIGU-PPPgu/edupi#491` 已合入 `main` → `73661d23cb569aaf60e249e4e095472ee5e0ff90`（`Core Quality` Run `#47260551211` 全绿 `success`，57m46s；含 `d74cd4f0` 与 `bfaa6b04` 两轮提交及 2 条 Codex P2 修复）。`runtime_component_manifest_hash` 保持 `sha256:7d59314a5a8ef0c9af546e6f04f9daf55342084ab365b6f0d5b243b6bdb58dfb`，`component_manifest_hash` 保持 `sha256:3c83ab5a085ba4dbd772f2af38c3fe17029aab368c207fac1a3e30b83860816f`。
  - Desktop：分支 `codex/l5-wave-a-desktop-20261204`（PR #536），固定 Core Pin 至 `73661d23cb569aaf60e249e4e095472ee5e0ff90`（8 处引用全同步，0 残留 `2f89375c`）。
- **核心改动（保持 L5 守护进程 `external_send=false`、`fact_write=false`）**：
  1. **Core 4 协议 `LanguageModelV4` 路由与安全自定义头**（`packages/l5-engine/src/model_router.ts`）：零新增 npm 依赖支持 `openai-completions`、`openai-responses`、`anthropic-messages`、`google-generative-ai`（Gemini key 仅走 `x-goog-api-key` 请求头；`thoughtsTokenCount` 计入 `outputTokens.total` 与 `reasoning` 明细），严格清洗 hop-by-hop/认证/CRLF 请求头。
  2. **Core 意见即重写与开机宽限巡航**（`packages/l5-engine/src/l5_daemon_host.ts`、`anticipatory_engine.ts`、`facade.ts`）：`POST /approve` 在 `modify` 时先原子预占 `inFlight` 锁（并发冲突返回 `409 retryable:true` 不消费原待审卡片），立即生成 GVR 核验的 `vN+1` `.md`/`.docx`；暴露诚实 `modelInfo`（含 `apiProtocol`、`hasCustomHeaders`、`fallbackReason`）与上海 `quietHoursActive`（`21:30–07:00`）。
  3. **Desktop 冷启动唤醒、多协议透传与任务产物关联**（`desktop/server-launcher.cjs`、`lib/edupi-l5-daemon-supervisor.ts`、`lib/edupi-l5-task-link.ts`、`app/api/edupi/l5-engine/route.ts`）：打包冷启动 Core 就绪后自动调用 `GET /api/edupi/l5-engine?wake=1`；透传 4 协议与安全 headers（遇受限 header fail-closed 并返回明确 `EDUPI_L5_FALLBACK_REASON`）；采纳建任务严格经 `issueTaskBoardCommand` 单写者幂等创建，并通过 `registerApprovedL5TaskArtifacts` 将批准的 `.docx`/`.md` 防符号链接/按 UUID 前缀隔离写入 `.edupi/output/l5-ready-packs/` 后经 Core `generated-artifacts` `register` 绑定，使 `taskPreparedArtifacts()` 直接展示成品。
  4. **Desktop UI、跨平台原生通知点击直达与「带入对话」**（`components/EduPiL5ReadyInbox.tsx`、`components/EduPiProactiveHub.tsx`、`components/AppShell.tsx`、`components/ChatWindow.tsx`、`lib/desktop-native.ts`、`lib/desktop-notify.ts`、`src-tauri/src/reminder_notification.rs`、`src-tauri/src/lib.rs`、`src-tauri/permissions/desktop-shell.toml`、`src-tauri/capabilities/desktop-dialog.json`）：显示模型/「规则兜底」原因徽章、安静时段、`vN` 版本号、`提交并重写` 状态反馈与 `查看任务` 跳转；`AppShell` 根部独立后台轮询 L5 通知（窗口隐藏/最小化或非对话模块均生效），`in-flight` 占位在 `skipped`/`failed` 时释放；新增独立 Tauri 命令 `send_l5_ready_notification`（不削弱提醒 `notification-proof` 强校验）与 ACL 授权，点击系统通知直达 `openEduPiProactive()`；「带入对话」经 `ChatInput.offerTeacherDraft` 填入草稿不自动发送。
- **验证证据（全部零跳过）**：
  - Core 本地：`npm run typecheck`（0 error）、`npm run test:l5-engine`（**14/14 PASS, 0 skipped**，含受控 HTTP 闸门 409 重试与 Gemini `thoughtsTokenCount` 断言）、`test:core-runtime-writer-c3`（`672` findings 无新增写者）、`check:core-runtime-manifest`、`test:package-boundaries`（**4/4 PASS**）、单文件 bundle（`9,896,762 B`）经 `/Applications/EduPi.app` 内置 **Node `v22.23.5`** 冒烟通过（`NODE22_BUNDLE_SMOKE_OK`）。
  - Core CI：`Core Quality` Run `#47260551211` **18/18 步 `success`**（57m46s）。
  - Desktop 单测与静态检查：`node --test` L5 后端/UI 套件 **31/31 PASS（0 skipped）**、`AppShell`/工作台套件 **48/48 PASS（0 skipped）**、任务产物绑定与通知链路套件 **54/54 PASS（0 skipped）**、Tauri ACL/通知哨兵套件 **15/15 PASS（0 skipped）**、Core Pin 与 `packaged-core-bundle.test.mjs` **65/65 PASS（0 skipped）**；`tsc --noEmit` 0 error；修改文件 `eslint` 0 error / 0 warning；`check:branding` **2/2 PASS**。
  - Desktop Rust 单测：`TAURI_CONFIG='{"bundle":{"resources":[]}}' cargo test --offline --locked --manifest-path src-tauri/Cargo.toml --lib reminder_notification` → **23/23 PASS（0 failed, 0 ignored）**，含 `l5_ready_target_is_isolated_from_reminder_validation`。
  - Desktop 独立生产构建：`NEXT_TELEMETRY_DISABLED=1 PI_WEB_DESKTOP_BUILD=1 next build --webpack` → **PASS**（生成 `standalone/server.js`）。
  - 隔离 E2E 与重启持久化：隔离 `/tmp` 数据/状态目录 + 单文件 bundle，验证 `?wake=1` → `run_cycle`（`v1.docx`）→ `modify` 即刻重写 `v2.docx`（`3077 B` 有效 OOXML，`S01/S02` 提纲 ≤ 3 条，GVR 通过）→ `approve` → 进程重启后 SQLite 复读 `recentCompleted: 2`、`maxParentOutlineBullets: 3`、`traces: 2`（7 spans）。
  - 本地产物清理：已清理 `.next-desktop/`、`src-tauri/target/`、Core `dist/l5-engine/` 及所有 `/tmp` 临时目录。
- **未验证条件（明确边界）**：尚未打包签名公证新版 macOS `.app`/`.dmg`（未执行 `v0.3.130` 实机点击系统通知弹窗验收）；Windows/Linux 构建继续按要求暂停；真实外部云端 LLM API 端点及飞书/钉钉/智学网线上推送属于后续 Wave B 实测范围。

## 2026-12-04 L5 演进 Wave B：真实外部感知生产者接入、幂等批量入队与防抖事件驱动巡航（主线已合入，待 Wave C 与新版签名发版）

- **状态**：开发、契约、对抗式双轮复审、零跳过套件、四源隔离 E2E 与 `next build --webpack` 验收通过（`已实现并合入主线`）；Wave C（高频教师交付物与语义风格记忆）、真实线上飞书/钉钉/智学网外网账号联调及新签名公证 macOS Release（`v0.3.130`）**尚未执行**（当前最新公开 Release 仍为 `v0.3.129`，Windows/Linux 构建继续按要求暂停）。
- **代码版本**：
  - Core：`PIGU-PPPgu/edupi#492` 已合入 `main` → `f3e4adf656638f35ea40b3768fad3cbca24484ac`（`Core Quality` Run `#47292914410` **19/19 步 `success`**，59m21s；含初始提交 `f2b6773b` 与对抗审查加固提交 `11e24098`）。`component_manifest_hash` 更新为 `sha256:250939a63f78c9779ebb8c3758dd9f2208466e16f852151e4ace733fcfb02f86`（文件 SHA-256 `sha256:dd9d2b4e...`），`runtime_component_manifest_hash` 更新为 `sha256:ae749a690af9c9943fc472519f0ab26ce4a4c755343479adbcb7b692f047ddcf`（文件 SHA-256 `sha256:18ae3b67...`）；`runtime_schema_hash` 保持 `sha256:7160b2be...`。
  - Desktop：分支 `codex/l5-wave-b-desktop-20261204`（PR #537，含 `b5034d6d`、`4bfd3fdc`、`6fc8fff3` 及本次 Core Pin 同步提交），精确固定 Core Pin 至 `f3e4adf656638f35ea40b3768fad3cbca24484ac`（8 处 Pin + 2 处 manifest 原始 SHA-256 全同步，0 残留 `73661d23`）。
- **核心改动（严格保持 L5 守护进程 `external_send=false`、`fact_write=false`、零 Core Main4 写盘）**：
  1. **Core 智学实时快照与记忆库只读融合**（`packages/l5-engine/src/perception_feed.ts`、`core_snapshot_bridge.ts`）：以 `O_RDONLY | O_NOFOLLOW` 有界只读接入 `.edupi/zhixue/sync-snapshot.json`（≤8 MB）、`.edupi/memory/zhixue_insights.json`（≤4 MB）与 `zhixue_store.json`（≤8 MB，兼容 `wrong_hotspots.students` 数组与数字+`per_student` 映射）；支持 `0..1` 比例（含加分项 `1.05` 容差）与显式 `%` / `0..100` 识别、14 天陈旧标记（`zhixueLiveSyncedAt`/`zhixueLiveStale`/`zhixueMemoryAsOf`/`zhixueMemoryStale`）、`得分率 XX%` 与原子同满分制原始分对隔离（杜绝跨满分制 `18/20→50/100` 误报进步）、无 `target_label` 墓碑反查 `student_profiles.json`/`student_roster.json` 防复活、洞察正文删生名围栏、同快照同名防串档与 `web-intel` 去重。
  2. **Core 幂等去重、批量入队、防抖巡航与端点发现**（`perception_feed.ts`、`l5_daemon_host.ts`）：按 `eventId` + 规范 payload 指纹去重（排除 `receivedAt`）、支持 `1..50` 批量 `POST /perception/ingest`（上限 256 KB）、悬空软链 `lstatSync` 拒绝与 >2 MB 压缩防清空保护；5s 默认防抖事件驱动巡航（支持注入 `isQuietHours`、长 `inFlight` 周期结束后经 `ingestCruisePendingAfterFlight` 确定性补跑、完整消息正文与观察指纹）；原子 `0o600` `flag: "wx"` 写入 `stateDir/daemon-endpoint.json`（含 `instanceId`/`pid`/`url`/`token`），退出仅删自身实例文件。
  3. **Core 飞书/钉钉入站零写盘转发**（`scripts/application_runtime.mjs`）：仅针对 `feishu`/`dingtalk` 入站消息做 1.5s 超时、`redirect: "error"` 回环转发；从 `message.raw` 恢复归一化剥离的 `chatType`/`conversationType`/`senderNick`（`parent_dm` 可达）；脱敏 `sk-`/`AIza`/`gh*_`/`xox*-`/`Bearer`/JSON 引号与全角冒号密钥；显式无效 `EDUPI_L5_ENGINE_URL` 失败关闭，严格要求存活且同用户的正整数 `pid`。
  4. **Desktop 本地感知发射、端点透传与来源明细 UI**（`lib/edupi-l5-perception-emitter.ts`、`lib/edupi-l5-daemon-supervisor.ts`、`lib/edupi-l5-engine-client.ts`、`lib/edupi-core-process-client.ts`、`lib/edupi-runtime-supervisor.ts`、`lib/edupi-zhixue-bridge.ts`、`app/api/edupi/{intake,classroom,web-intel,proactivity/messages,l5-engine}/route.ts`、`components/EduPiL5ReadyInbox.tsx`）：仅在本地模式（云端写作用域提前返回后）非阻塞发射 5 类生产者事件；严格校验 `receipt.status`（`accepted|modified`）与 `applied_ids`/`rejected_ids`、屏蔽 `held|pending_review|cancelled|deleted|rejected|inferred`、成绩下滑优先使用 Core 共同科目 `percent_delta / 100`（兼容 `MAX_SCORE_CHANGED` 与新增科目）且不伪造缺考 0 分、`web-intel` 仅从 `note` 或显式截止语提取 `dueDate`；向 Core/Connector 子进程透传 `EDUPI_L5_ENDPOINT_FILE`；`EduPiL5ReadyInbox` 新增克制 `外部感知 N` 来源明细悬浮提示与 14 天陈旧样式。
- **审查与验证证据（全部零跳过）**：
  - 独立双轮对抗式只读审查 + Codex 审查：捕获并全部修复 **4 P1 + 7 P2**（含无标墓碑复活、同快照同名串档、跨满分制原始分混算、校历 `rejected_ids` 冲突升格、`message.raw` `parent_dm`、`inFlight` 丢防抖、`redirect: "error"`、悬空软链、`web-intel` 重复计数等），Desktop PR #537 两条 `chatgpt-codex-connector` P2（`PRRT_kwDOUJaiYs6_lwpn` 经 `4bfd3fdc`、`PRRT_kwDOUJaiYs6_l5Od` 经 `6fc8fff3`）均已修复验证并 resolve（0 未解决线程；Core PR #492 0 未解决线程，首次开 PR 时 Codex bot 返回额度上限提示）。
  - Core 本地：`npm run typecheck` 0 错、`npm run test:l5-engine` **17/17 PASS（0 skipped）**、`test_application_runtime.mjs` / `test_application_runtime_deterministic.mjs` / `test_dingtalk_bridge.mjs` 通过、`test:package-boundaries` **4/4 PASS**、`test:core-runtime-writer-c3` **679** 条 findings 双向一致（`application_runtime.mjs` 0 新增写盘）、`check:core-runtime-manifest` 通过、单文件 bundle（`9,910,303 B`）经 `/Applications/EduPi.app` 内置 **Node `v22.23.5`** 构建冒烟通过。
  - Core CI：`Core Quality` Run `#47292914410` **19/19 步 `success`**（59m21s）。
  - Desktop 静态检查与零跳过单测：`tsc --noEmit` 0 错、修改文件 `eslint --max-warnings=0` 0 错 0 警、`check:branding` **2/2 PASS**、L5/emitter/路由/云端边界套件 **50/50 PASS（0 skipped）**、Workbench/智学状态/RPC 套件 **55/55 PASS（0 skipped）**、Core Pin 与 `packaged-core-bundle.test.mjs` 对齐 `f3e4adf6` **65/65 PASS（0 skipped）**、`edupi-l5-perception-emitter.test.mjs` 修复复验 **5/5 PASS（0 skipped）**。
  - Desktop 独立生产构建：`NEXT_TELEMETRY_DISABLED=1 PI_WEB_DESKTOP_BUILD=1 next build --webpack` → **PASS**（`.next-desktop/` 构建后立即清理）。
  - 四源隔离实时 E2E（Node `v22.23.5` 单文件包，未手动调 `/cycle`）：首轮 `WAVE_B_4SOURCE_LIVE_E2E_OK`（5s 防抖自动巡航产出 `gvrVerified=true`/`docxVerified=true` `.docx`、冷重启持久化 `l5-cycle-1796368482481-1c6b4e`）；修复后复验 `WAVE_B_V2_POST_FIX_E2E_OK`（`web-intel` 去重为 1、无标墓碑零泄漏、跨满分制 `18/20→50/100` 未误报进步、`message.raw` `parent_dm` 生效、`rejected_ids` 冲突日程拦截、`AIza` 密钥脱敏）。
- **未验证条件（明确边界）**：未连接真实线上飞书/钉钉机器人与真实教师智学网账号进行公网推送联调；未实施 Wave C；未打包签名公证新版 macOS `.app`/`.dmg`（`v0.3.130`）；Windows/Linux 继续暂停。

## 2026-12-04 L5 演进 Wave C：6 大高频教师交付物、OOXML 表格与离线语义风格记忆（已随 Apple Silicon macOS `v0.3.130` 正式发布）

- **状态**：开发、契约、3 轮独立对抗式只读复审、Codex 复审收敛（Core PR #493 获 `chatgpt-codex-connector` `👍`）、零跳过套件、6 场景隔离 E2E、`next build --webpack` 及 **Apple Silicon macOS 签名公证正式版 [`v0.3.130`](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.130)**（合并 Wave A + B + C）均已完成发布（`Release ID 469340225`，`Latest`，Desktop `3c70052eb530542d8393d4aeb9a65f7a2cab5e2a` / PR #539，Core `895a148032c197404ff0649ec2112559c1710812`，Draft Run `#47363878287`，独立双冷启安装验收 Run `#47381445717`，Publish Run `#47384400284`，`updater-feed` `92f8945418148b04de82ae18560bd1c67faef19d`；完整资产 ID/SHA-256、公证 UUID 与未验证边界见 [2026-09-07-signed-updates.md](./2026-09-07-signed-updates.md) 顶部 `2026-12-04 0.3.130` 记录）。Windows/Linux 构建继续按要求暂停。
- **代码版本**：
  - Core：`https://github.com/PIGU-PPPgu/edupi/pull/493` 已合入 `main` → `895a148032c197404ff0649ec2112559c1710812`（树对象 `e75afc71d472b59f11f43525c62436ddadbeefbd`；head 提交 `7c76ca94e88f29ae22f3e90d2b8a62da11ff5ce0`，`Core Quality` Run `#47345191031` **19/19 步 `success`**，耗时 `1h3m5s`）。两大运行时组件清单**零变更**：`component_manifest_hash` 保持 `sha256:250939a63f78c9779ebb8c3758dd9f2208466e16f852151e4ace733fcfb02f86`（文件 `sha256:dd9d2b4e...`），`runtime_component_manifest_hash` 保持 `sha256:ae749a690af9c9943fc472519f0ab26ce4a4c755343479adbcb7b692f047ddcf`（文件 `sha256:18ae3b67...`），`runtime_schema_hash` 保持 `sha256:7160b2be...`。
  - Desktop：[`PR #538`](https://github.com/PIGU-PPPgu/edupi-desktop/pull/538) 已合入 `main` → `7376ea493d5f90ee6bf711ab6149cd3d62515950`（含 `e473e832`、`1daf6bde` 及 Core Pin 同步提交 `1b8ed19e`），精确固定 Core Pin 至 `895a148032c197404ff0649ec2112559c1710812`（8 处 Pin 全同步，0 残留 `f3e4adf6`）；后续发版准备 [`PR #539`](https://github.com/PIGU-PPPgu/edupi-desktop/pull/539) 合入 `main` → `3c70052eb530542d8393d4aeb9a65f7a2cab5e2a` 并打标 `v0.3.130`。
- **核心改动（严格保持 L5 守护进程 `external_send=false`、`fact_write=false`、零 Core Main4 写盘、零新增 npm/原生依赖）**：
  1. **离线语义风格记忆与偏好 CRUD**（`packages/l5-engine/src/deliverables_and_style.ts`、`node_sqlite_storage.ts`、`index.mjs`）：纯 JS + `node:sqlite` 新增 `edupi_l5_style_memories` 表及 `edupi_l5_teacher_preferences.memory_id` 幂等迁移，支持中文字符二元组 + 概念词 BM25 语义检索、`TeacherStyleProfile` 结构化画像、按 `(pref_key, pref_value, memory_id)` 多记忆溯源建链；抽取共享 `deleteStructuredPreferenceInTx` / `reconcileSupersededScalarsInTx`，在显式删除、标量 `null`/`""` 重置/覆写与反馈学习（`recordDecision` / `feedback_note`）覆写时对称删除或按精确子句改写关联记忆及 `raw_feedback_note`（保留无关自由文本，无法安全剥离时 fail-closed 删除）；`extractStructuredStyleFacets` 与 `revisionFeedback` 语气解析全面支持按子句否定前缀与引号/禁用词表过滤。
  2. **4 类新高频交付物与强类型确定性 GVR**（`deliverables_and_style.ts`）：在既有 `parent_meeting_pack` 与 `admin_followup_table` 基础上新增 `exam_prep_review`、`lesson_prep`、`parent_dm_reply`、`weekly_class_brief`；公开周报与复习单执行零学生姓名硬闸门；删除裸数字提取器 `addDigitsFromText`，将全部 4 类 Wave C 校验器升级为强类型独立证据分桶（`class_avg` / `class_avg_delta_{up,down,neutral}` / `class_max` / `class_min` / `class_median` / `score` / `score_delta_{up,down,neutral}` / `rank` / `rank_top` / `rank_bottom` / `rank_delta_{up,down}`），班级聚合统计仅在全体在读生均有实测分数时 fail-closed 计算或采信权威非家长同步消息（绝不混入个人分数或家长私信传闻）；`containsStandaloneDeletedLabel` 仅对严格更长的在读全名超串（如 `陈思远` 相对已删 `陈思`）掩码，绝不放行独立已删名或更长已删名（`张伟明`）。
  3. **6 场景保守巡航、纯 JS OOXML 表格与偏好控制面**（`anticipatory_engine.ts`、`core_snapshot_bridge.ts`、`facade.ts`、`l5_daemon_host.ts`）：按 `parent_meeting` > `admin_deadline` > `exam` > `parent_dm_reply` > `lesson_prep` > `weekly_class_brief` 巡航；按每个实际备货类别独立检索语义风格记忆（`styleBlockFor(category)`）并合并去重 `appliedStyleMemoryIds`；纯 JS OOXML `<w:tbl>` 与分节 `sectionForbiddenChecks` 读回校验、`.md`/`.docx` 复用 `writeAtomicArtifactNoSymlink`（writer 矩阵降至 **678** findings）；`sanitizeArtifactChrome` + 多候选 `SAFE_SYNONYM_MAP` 仅规范化固定 MD/DOCX 标题/表头/标签/页脚与确定性私信 `toneLabel`（正文内容仍严格 fail-closed）；新增鉴权回环接口 `POST /preferences`（`upsert`/`delete`/`restore_category`，兼容恢复历史遗留屏蔽类别标识）并在 `/inbox` 返回 `styleProfile` 与 `styleMemories`。
  4. **Desktop 偏好管理与一键复制草稿**（`lib/edupi-l5-engine-client.ts`、`app/api/edupi/l5-engine/route.ts`、`components/EduPiL5ReadyInbox.tsx`、`app/edupi-workbench.css`）：接入 `manage_preference` 严格校验转发（含遗留类别正则 `/^[a-zA-Z0-9_:-]{1,80}$/` 与 `parseStrictSafeInt`）、6 类交付物徽标、基于 `@/lib/clipboard` `copyText` 的 `runId:draftId` 作用域本地一键复制草稿、默认折叠的「偏好记忆」抽屉、`latestInboxRef` 防过期闭包与 `Object.hasOwn` 标签查表。
- **审查与验证证据（全部零跳过）**：
  - 3 轮独立对抗式只读复审收敛 **PASS**（0 open P0/P1；首轮捕获并修复 2 P0 + 6 P1 + 7 P2，次轮捕获并修复 1 Core 超串掩码 P0）；Codex 自动化复审全部清零：Core PR #493 **16/16** 条审查线程已修复验证并 `resolved`（`7c76ca94` 获 `chatgpt-codex-connector[bot]` `THUMBS_UP`），Desktop PR #538 **1/1** 条（`PRRT_kwDOUJaiYs6_qcAQ` 经 `1daf6bde`）已修复验证并 `resolved`。
  - Core 本地（`7c76ca94`）：`npm run typecheck` 0 错、`npm run test:l5-engine` **22/22 PASS（0 skipped）**、`npm run test:package-boundaries` **4/4 PASS（0 skipped）**、`npm run test:core-runtime-writer-c3` **678** findings 双向一致（0 新增写盘）、`npm run check:core-runtime-manifest` PASS（`sha256:ae749a69...` 零变化）、单文件 bundle **`10,010,667 B`**（`sha256:cd143c9adf571d4e799f33f4fdfdbc5aa44ecfa86e9ab116e5a58bb6f89cd503`）经 `/Applications/EduPi.app` 内置 **Node `v22.23.5`** 导入烟测 `BUNDLE_IMPORT_OK` 并即刻清理。
  - Core CI：`Core Quality` Run `#47345191031` **19/19 步 `success`**（耗时 `1h3m5s`）。
  - Desktop 静态检查与零跳过单测：`tsc --noEmit` 0 错、`eslint --max-warnings=0` 0 错 0 警、`check:branding` **2/2 PASS（0 skipped）**、L5/路由/UI/supervisor/emitter/任务联动/云端边界套件 **42/42 PASS（0 skipped）** + 遗留类别回归 **16/16 PASS（0 skipped）**、Core Pin 与 `packaged-core-bundle.test.mjs` 对齐 `895a1480` **65/65 PASS（0 skipped，46.5s）**。
  - Desktop 独立生产构建：`NEXT_TELEMETRY_DISABLED=1 PI_WEB_DESKTOP_BUILD=1 next build --webpack` → **PASS**（生成 `standalone/server.js`，1.0G `.next-desktop/` 构建后立即清理）。
  - 隔离 E2E（Node `v22.23.5`）：`WAVE_C_V2_POST_HARDENING_E2E_OK`（6 类交付物 + 混合 `.docx` 分节零姓名校验 + 子串私信 + 级联遗忘 + 冷重启持久化）。
- **已知前置范围外限制**：既有 `packages/pedagogy` 中 `verifyStudentReportsDeterministic` 仍会在 `parent_meeting_pack` 中拒绝子串姓名（如 `陈思` 位于 `陈思远` 内）；为保持两大 Core 运行时组件清单零变更，本轮刻意未修改 `packages/pedagogy`。
- **未验证条件（明确边界）**：`v0.3.130` 已在独立 `macos-15.8.2` runner 完成签名 DMG 安装与双冷启（`#47381445717`）及匿名公开回读，但本机运行中的 `/Applications/EduPi.app`（`0.3.128`, PID `41907`）刻意未覆盖，真实 `0.3.128 → 0.3.130` App 内 GUI 自动升级与 `Cmd+Q` 留待用户自行触发验收；本机因代理单流 `87 KB/s` 未重复拉取完整 493 MB 大包（已完成 `.sig` 交叉验签与 64 KiB `206` 前缀校验）；Windows/Linux 构建继续按要求暂停；本轮未连接真实线上飞书/钉钉机器人、云端 LLM API 或真实教师智学网账号进行公网实机联调。

## 2026-12-05 L5 演进 Wave D：纯 JS PPTX/真公式 XLSX、双层数学验算与 47 教学技能/题库只读联动（已随 Apple Silicon macOS `v0.3.131` 正式发布）

- **状态**：`已随 Apple Silicon macOS v0.3.131 正式发布` — 开发/契约/CI 验收及 **Apple Silicon macOS 签名公证正式版 [`v0.3.131`](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.131)**（合并 Wave D + Wave E，`Release ID 470111992`，`Latest`，Desktop `81b38cce44d0ab178b82b8f48478c767e8efc956` / PR #549，Core `72e0df3e365ddc8c9c7283e1a33df3caec13c0a4`，Draft Run `#47493293412`，独立双冷启安装验收 Run `#47499251369`，Publish Run `#47499672821`，`updater-feed` `1855f5fea74a8d6b737f478c101083d1db3eb59e`；完整资产 ID/SHA-256、公证 UUID 与未验证边界见 [2026-09-07-signed-updates.md](./2026-09-07-signed-updates.md) 顶部 `2026-12-05 0.3.131` 记录）均已完成。零新增 npm 依赖、Core 两大运行时组件清单**零变更**、`packages/pedagogy` 零修改、`external_send: false`、`fact_write: false`；Windows/Linux 构建继续按用户要求暂停。
- **代码版本与 PR 合并记录**：
  - Core：[`PIGU-PPPgu/edupi#494`](https://github.com/PIGU-PPPgu/edupi/pull/494) 已 squash 合入 `main` → `3d728404c719a37ea4ef7652a1e050b41541757b`（树对象 `f5e22bd3344c69c944496a565963155a2e46b5d1`；最终 head `834df38f176966bd5809ac3ab3da6357d997a38a`；PR CI `Core Quality` Run [`#47473961701`](https://github.com/PIGU-PPPgu/edupi/actions/runs/47473961701) **19/19 步 `success`**，耗时 `57m39s`；合并后 `main` CI Run [`#47479277569`](https://github.com/PIGU-PPPgu/edupi/actions/runs/47479277569) **`success`**）。两大组件清单哈希零变更：`component_manifest_hash = sha256:250939a63f78c9779ebb8c3758dd9f2208466e16f852151e4ace733fcfb02f86`，`runtime_component_manifest_hash = sha256:ae749a690af9c9943fc472519f0ab26ce4a4c755343479adbcb7b692f047ddcf`，`runtime_schema_hash = sha256:7160b2be...`。
  - Desktop：[`PIGU-PPPgu/edupi-desktop#545`](https://github.com/PIGU-PPPgu/edupi-desktop/pull/545) 已 squash 合入 `main` → `85516bf123057afbd7da4f747932166dc01a8b3c`（head `bdd4a244`，8 处 Core Pin 全部对齐 `3d728404`，0 残留 `895a1480`）。
- **核心交付范围**：
  1. **纯 JS 16:9 `.pptx` 与真公式 `.xlsx` 引擎**（`packages/l5-engine/src/office_artifacts.ts`、`office_pack_builders.ts`）：原生 `<a:tbl>`、KPI 卡片、讲者备注与 ECMA-376 `docProps/app.xml` 顺序；真 Excel 公式白名单（`AVERAGE`/`MAX`/`MIN`/`MEDIAN`/`COUNTIF`/`RANK`/`ROUND`/`IF`/`COUNTA`/`SUM`/`COUNT`）、OWASP 公式注入中和与单遍词法校验；ZIP-bomb 分片限额 + `@xmldom/xmldom` 迭代 DOM 回读、逐页/备注/逐表零学生姓名门禁与 fail-closed `removeSafeArtifactNoSymlink` 清理；修复周报列表项前缀正则误剥离 `80%`/`2026年` 数字内容（`834df38f`）。
  2. **双层数学验算器**（`packages/l5-engine/src/math_verifier.ts`）：零 `eval` BigInt 精确有理数 + ≤2 次一元多项式验算（含千分位 `1,200+300=1,500` 修复 `9e8b4049`）+ 惰性探测 ADR-072 Python SymPy 隔离沙箱（`sympy_sandbox` / `pure_js_exact` / `skipped_no_math`），在写盘前统一写入 `gvrVerified` / `gvrIssues`。
  3. **只读教学技能与题库 MCP 桥接**（`packages/l5-engine/src/skill_catalog_bridge.ts`）：`O_NOFOLLOW` 无软链加载 Core 内置 **47** 份 `skills/<id>/SKILL.md` 及已审批 `crystallized-skills/`；按单次 cycle 隔离传入脱敏只读 `questionBankContext`（`jyeoo` / `yoyoai` / `21cnjy`，零密钥/Token）。
  4. **Desktop 接线与 UI**：`lib/edupi-l5-engine-client.ts`、`lib/edupi-l5-daemon-supervisor.ts`、`app/api/edupi/l5-engine/route.ts`（strict PK 魔数 + OOXML MIME + 路径脱敏）、`components/EduPiL5ReadyInbox.tsx`（PPT/Excel 按钮、数学验算徽标、已应用技能与题库提示）。
- **审查与验证证据（全部零跳过）**：
  - 2 轮独立对抗式只读复审收敛通过；Codex 自动化复审全部清零：Core PR #494 **6/6** 条审查线程已修复验证并 `resolved`（`834df38f17` 获 `"Didn't find any major issues"`）；Desktop PR #545 首轮获 `chatgpt-codex-connector[bot]` **零问题 `THUMBS_UP`**（0 线程）。
  - Core：`npm run typecheck` 0 错、`npm run test:l5-engine` **30/30 PASS（0 skipped）**（`834df38f` 追加验证 `test_l5_wave_d.mjs` **8/8 PASS, 0 skipped**）、`npm run test:package-boundaries` **4/4 PASS（0 skipped）**、`npm run check:core-runtime-manifest` PASS（零变更）、`npm run test:core-runtime-writer-c3` **679** findings 双向一致、单文件 bundle `10,237,602 B` 经内置 Node `v22.23.5` `verifyStagedL5EngineBundle` 启动通过并清理 `dist/`。
  - Desktop：`tsc --noEmit` 0 错、`eslint --max-warnings=0` 0 错 0 警、`check:branding` **2/2 PASS（0 skipped）**、L5 Wave D 套件 **31/31 PASS（0 skipped）**（`ba971fe9`，实载 47 份内置技能）、Core Pin + `scripts/packaged-core-bundle.test.mjs` 对齐真实 Core `3d728404`（tree `f5e22bd3`）**65/65 PASS（0 skipped，33.1s）**、隔离 E2E `DESKTOP_CORE_WAVE_D_E2E_OK {"slides":7,"sheets":3,"formulas":25,"skills":47}`、`next build --webpack` PASS（`1.0G` `.next-desktop/` 即刻清理）。

## 2026-12-05 L5 演进 Wave E：跨周事务链、4 档分级自治、Token 硬预算熔断、三角色审校、断点重放与审批门控 Skill 自沉淀（已随 Apple Silicon macOS `v0.3.131` 正式发布）

- **状态**：`已随 Apple Silicon macOS v0.3.131 正式发布` — 开发/契约/CI 验收及 **Apple Silicon macOS 签名公证正式版 [`v0.3.131`](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.131)**（合并 Wave D + Wave E，`Release ID 470111992`，`Latest`，Desktop `81b38cce44d0ab178b82b8f48478c767e8efc956` / PR #549，Core `72e0df3e365ddc8c9c7283e1a33df3caec13c0a4`，Draft Run `#47493293412`，独立双冷启安装验收 Run `#47499251369`，Publish Run `#47499672821`，`updater-feed` `1855f5fea74a8d6b737f478c101083d1db3eb59e`；完整资产 ID/SHA-256、公证 UUID 与未验证边界见 [2026-09-07-signed-updates.md](./2026-09-07-signed-updates.md) 顶部 `2026-12-05 0.3.131` 记录）均已完成。零新增 npm 依赖、Core 两大运行时组件清单**零变更**、`packages/pedagogy` 零修改、writer-matrix 净增量 **+0（保持 679 findings）**、`external_send: false`、`fact_write: false`；Windows/Linux 构建继续按用户要求暂停。
- **代码版本与 PR 合并记录**：
  - Core：[`PIGU-PPPgu/edupi#495`](https://github.com/PIGU-PPPgu/edupi/pull/495) 已 squash 合入 `main` → `72e0df3e365ddc8c9c7283e1a33df3caec13c0a4`（树对象 `da43b5725ac94b4cc3df6e34ee5b0d77f9e33c46`；最终 head `96ee334f2c9b6c8425b78d4f243574e2045da126`；PR CI `Core Quality` Run [`#47481382245`](https://github.com/PIGU-PPPgu/edupi/actions/runs/47481382245) **19/19 步 `success`**，耗时 `55m44s`；合并后 `main` CI Run [`#47489259217`](https://github.com/PIGU-PPPgu/edupi/actions/runs/47489259217) **`success`**）。两大组件清单哈希零变更：`component_manifest_hash = sha256:250939a63f78c9779ebb8c3758dd9f2208466e16f852151e4ace733fcfb02f86`，`runtime_component_manifest_hash = sha256:ae749a690af9c9943fc472519f0ab26ce4a4c755343479adbcb7b692f047ddcf`，`runtime_schema_hash = sha256:7160b2be...`。
  - Desktop：[`PIGU-PPPgu/edupi-desktop#547`](https://github.com/PIGU-PPPgu/edupi-desktop/pull/547) 已 squash 合入 `main` → `f91892de8ce3458559d7b6cc903d2ef63e1ec24c`（最终 head `76d83bbbe84182c7d1137e3561e1b54a9bb3743f`，8 处 Core Pin 全部对齐 `72e0df3e`，0 残留 `3d728404`）；后续发版准备 [`PR #549`](https://github.com/PIGU-PPPgu/edupi-desktop/pull/549) 合入 `main` → `81b38cce44d0ab178b82b8f48478c767e8efc956` 并打标 `v0.3.131`。
- **核心交付范围**：
  1. **跨周事务链、4 档分级自治、硬预算熔断与三角色审校**（`packages/l5-engine/src/autonomy_orchestrator.ts`、`model_router.ts`、`anticipatory_engine.ts`）：`exam_arc` / `parent_meeting_arc` / `weekly_rhythm`（按教师与班级/学科隔离；锚点事件离开前瞻 horizon 后继续刷新 `exam_t2_followup` / `pm_t2_followup` / 周一 `wk_mon_prep`；按实际 `preparedAnchors` 单赢家绑定避免多场考试串链；`advanceChainsOnDecision` 仅对绑定 `effectiveRunId` 的链做兜底）；4 档自治（`off`/`suggest_only`/`prepare_draft`/`auto_task_low_risk`），硬禁止 `parent_dm_reply` / `parent_meeting_pack` / `admin_followup_table` 开启 `auto_task_low_risk`；Asia/Shanghai 持久化日/月 Token 与强模型调用硬预算熔断（支持 `openai-responses` `reasoning_tokens` 扣重与 CJK 估算、服务器挂钟计量、周期中熔断平滑降级）；`Drafter → Verifier → Critic` 嵌套全字段三角色审校。
  2. **断点重放与审批门控零 PII Skill 自沉淀**（`packages/l5-engine/src/skill_crystallizer.ts`、`skill_catalog_bridge.ts`、`facade.ts`、`l5_daemon_host.ts`）：跨教师隔离的 `POST /replay`（附最新 tombstone 过滤与并发 409 锁）；`POST /skills`（`propose`/`approve`/`reject`/`disable`/`delete`）复用既有 `assertSafeArtifactWritePath` 与无软链删写（0 新增 `fs` 写点），NFKC + 隐形字符 + 手机号/身份证/HTML 事件/2 字符 ASCII 换行边界零 PII 硬门，绝不自动激活；按 `teacherId` `listApprovedSlugs()` 在 32 条扫描上限前白名单过滤，杜绝跨教师 Skill 泄漏与野文件加载；`parseSkillMarkdown()` 提取 `## 执行检查清单` 规则（排除 `## 安全边界` 模板句）直接进入生成 prompt `cue` 与检索 `tokens`；主对话习惯蒸馏（`distill`）保留原句不覆盖。
  3. **Desktop 控制面与 UI**（`lib/edupi-l5-engine-client.ts`、`app/api/edupi/l5-engine/route.ts`、`components/EduPiL5ReadyInbox.tsx`）：严格 `/^\d+$/` 预算整数校验、服务端 fail-closed `isServerVerifiedAutoTaskEligible`（云端工作区明确拒绝自动建任务，本地仅通过单写者幂等 `create_task` 可撤销写入）、运行时 `ALLOWED_L5_POST_PATHNAMES` 白名单、默认折叠自治/预算与技能审批抽屉、`重放` 按钮；`triggerCycle()` 通过 `buildL5RunCycleRequestBody()` 在低风险白名单类别启用 `auto_task_low_risk` 时显式透传 `autoCommitLowRiskTask: true`，并通过 `formatL5CycleStatusNote()` 展示创建/重放任务链接、成品关联告警与失败提示。
- **审查与验证证据（全部零跳过）**：
  - 独立对抗式只读复审 3 次收敛（Core Round-1 3 P0 / 7 P1 / 5 P2 全修；Core Round-2 0 P0 / 3 P1 / 4 P2 + caveat 全修；Desktop Verifier 0 P0 / 2 P1 / 6 P2 全修）；Codex 自动化复审全部清零：Core PR #495 **4/4** 条线程（`PRRT_kwDOTjI4ds7ABhQW`/`hQb`/`hQe`/`s7F`）全部回复并 `resolved`（`96ee334f` 获 `chatgpt-codex-connector[bot]` `THUMBS_UP`）；Desktop PR #547 **1/1** 条（`PRRT_kwDOUJaiYs7ACp-8` 经 `76d83bbb`）回复并 `resolved`（获 `THUMBS_UP`）。
  - Core（`96ee334f`）：`npm run typecheck` 0 错、`npm run test:l5-engine` **39/39 PASS（0 skipped，12.24s）**、`npm run test:package-boundaries` **4/4 PASS（0 skipped）**、`npm run check:core-runtime-manifest` PASS（零变更）、`npm run test:core-runtime-writer-c3` **679** findings（净增量 **+0**，双向一致、launcher 冻结、rollback 通过）、单文件 bundle **`10,316,402 B`**（`sha256:4c311125d9e86777def4659b69415f07a161887e93ffa44644465388aae16e21`）经内置 Node `v22.23.5` `verifyStagedL5EngineBundle` 启动通过（`WAVE_E_CODEX_R2_NODE22_BUNDLE_OK`）并即刻清理 `dist/`。
  - Desktop（`56d9d339` / `76d83bbb`）：`tsc --noEmit` 0 错、`eslint --max-warnings=0` 0 错 0 警、`check:branding` **2/2 PASS（0 skipped）**、5 套 Desktop L5 套件对照真实 Core `72e0df3e` **33/33 PASS（0 skipped，2.56s）**、Core Pin + `scripts/packaged-core-bundle.test.mjs` 对齐 `72e0df3e`（tree `da43b572`）**65/65 PASS（0 skipped，37.10s）**、隔离 E2E `DESKTOP_CORE_WAVE_E_E2E_OK {"acceptedCues":3,"rejectedCues":1,"sanitizedSkillPath":"teacher-weekly-class-brief-2bb542cb/SKILL.md","replayedFrom":"e2e-wk-1","autoTaskEligible":true,"criticVerdict":"pass"}`、`next build --webpack` PASS（生成 `standalone/server.js`，`1.0G` `.next-desktop/` 每次构建后即刻清理）。
  - 本地产物清理：两大隔离 worktree 下 `.next-desktop/`、`.next/`、`src-tauri/target/`、`src-tauri/resources/{server,Pi Web Server.app,Pi Agent Server.app,edupi-core,node,open-connector}`、Core `dist/` 与 `/tmp/edupi-w[de]-*` 均已逐项核验 `ABSENT`；未改动主仓库 `<workspace>/edupi-desktop`、真实 `~/.edupi`、`~/.pi/agent/` 及运行中的 `/Applications/EduPi.app`（`0.3.128`, PID `41907`）与 `dingtalk_bridge.mjs`（PID `4666`）。
- **未验证条件（明确边界）**：`v0.3.131` 已在独立 `macos-15.8.2` runner 完成签名 DMG 安装与合成数据双冷启（`#47499251369`，`e.JSON` `storage: synthetic_only`，`gui/normalCmdQ/teacherWorkflow/updater/modelGeneration: not_exercised`）、本机只读 Minisign 交叉验签及匿名公开回读（`#47499672821`），但本机运行中的 `/Applications/EduPi.app`（`0.3.128`, PID `41907`）刻意未覆盖/未杀进程，真实 `0.3.128 → 0.3.131` App 内 GUI 自动升级与 `Cmd+Q` 留待用户自行触发验收；本机因代理单流速率限制未重复拉取完整 494 MB 大包（已完成小文件全字节与 3 路 64 KiB 匿名 `206` 前缀校验）；Windows/Linux 构建继续按要求暂停；未连接真实线上飞书/钉钉机器人、公网云端 LLM API、真实教师智学网账号或外部题库 MCP 线上凭据执行公网实机联调；`v0.3.131` 打包版真实 Tauri GUI 窗口点击 `EduPiL5ReadyInbox` 未执行（仅完成零跳过单测、隔离 Desktop↔Core 路由 E2E 与生产 `next build --webpack`）。


## 2026-12-06 Core 守护进程内托管钉钉共存修复与 macOS `v0.3.132` 正式发布

- **状态**：**已实现并正式发布**（Apple Silicon macOS [`v0.3.132`](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.132)，Release ID `470498199`，`Latest`）；本机 `0.3.131 → 0.3.132` 安装与真实钉钉 30 秒心跳共存验收随发版后步骤继续执行，不提前勾为本机验收通过；Windows/Linux 继续暂停；飞书桥按用户要求跳过。
- **根因**：此前 `0.3.131` 修复 `.edupi/{output,memory,locks}` `0700` 权限后，`core_runtime_daemon` 正常启动并持有 `core-runtime-writer-admission-v1.sqlite` 未提交 `BEGIN IMMEDIATE` 单写者租约；独立 `dingtalk_bridge.mjs` 每 30 秒心跳调用 `withDingTalkAdmission()` 在 5 秒后超时报 `writer_admission_unavailable` 并退出。
- **代码版本与改动**：
  - **Core**（[PR #496](https://github.com/PIGU-PPPgu/edupi/pull/496) → `main` **`76816f787a99532cbc17bd55e9f0c5bc7a7e8f5d`**，`treeSha: 68d28f45452e8ea7a15927118a1401d28fe6b8e8`，`Core Quality` CI [`#47536986018`](https://github.com/PIGU-PPPgu/edupi/actions/runs/47536986018) **19/19 步 `success`**）：
    - `scripts/provider_config.mjs` / `scripts/model_client.mjs`：向后兼容增加可选 `env` / `config` 参数。
    - `scripts/dingtalk_bridge.mjs`：新增 `PROTECTED_RUNTIME_ENV_KEYS` 与只读隔离 `readRuntimeEnvironment(..., { mutateBase: false })`（跳过软链、`<=256 KiB`、禁止 `.env` 劫持核心运行目录与端点变量、不污染守护进程 `process.env`）；导出 `startManagedDingTalkBridge()`，复用唯一既有 `writeCoreRuntimeFile` 写点（零新增 `fs` 写点），支持 `shutdownSignal` 中止在途模型请求、追踪 `pendingChannelCancel` 与 `resourceCloseFailed`、先启动 `close()` 再触发 `onFatal`、心跳 `.unref()` 且绝不调用 `process.exit()`；独立 CLI `main()` 与 `ensureDingTalkRuntime()` 保持 fail-closed。
    - `scripts/core_runtime_daemon.mjs`：导出 `createDaemonHostedDingTalkController(state, deps)`，支持并发 `ensure()` 合并、`restart: true` 重配、5s `waitMs` 返回 `runtime_starting`、`retiringByEntry` / `drainRetiring()` 追踪并等待所有退出中桥接异步清理完成（清理失败时 `ensure()` fail-closed 返回 `runtime_failed`、`close()` 返回 `{ settled: false }`），并在 `state.close()` 释放 `state.store` 前优雅关闭；在 `bridgeCallResult()` 中直接拦截 `connector-setup` `dingtalk`（`start_runtime` / `configure`），保持冻结文件 `scripts/desktop_bridge_port.mjs`（`sha256:c6039eba...`）与 `runtime_schema_hash`（`sha256:7160b2be...`）零变更；writer matrix 保持 **679** findings（净 `+0`）。
    - `scripts/test_dingtalk_daemon_hosted.mjs`（接入 `test:dingtalk-runtime` 与 `npm test`）：4 套子进程隔离用例覆盖租约共存多心跳、`.env` 隔离防劫持、入站消息处理、瞬态 `channel_error` 恢复、重配重启、独立 CLI/supervisor 仍 fail-closed、关闭即时中止慢 LLM、真实 HTTP `bridge_call`，以及 `retire_cleanup`（慢关闭等待、清理失败拒绝替换、`settled: false` 保留）。
  - **Desktop**（[PR #552](https://github.com/PIGU-PPPgu/edupi-desktop/pull/552) → `ad960ea18e6d84d77327cc4054a593cdeeff61ce`；发版准备 [PR #553](https://github.com/PIGU-PPPgu/edupi-desktop/pull/553) → `56d5c9814d39a1e2b4cbbcfd1c1f1c29dd3e1d32`）：同步 Core Pin 至 `76816f78` 与双 manifest 哈希/文件 SHA-256；`desktop/core-runtime-host.mjs` 将 `ambient_planning_store_state_invalid` 映射为 `runtime_root_invalid`（不放宽 `0700` 校验）并补单测；`AppShell` 既有启动/恢复/唤醒自动 `ensure` 链路无需改 UI。同版包含移动端安全更新 [PR #542](https://github.com/PIGU-PPPgu/edupi-desktop/pull/542)（`cross-spawn` `7.1.2`）、[PR #543](https://github.com/PIGU-PPPgu/edupi-desktop/pull/543)（`node-forge` `1.4.4`）、[PR #551](https://github.com/PIGU-PPPgu/edupi-desktop/pull/551)（`minimatch` `11.0.10` / RLS）。
  - **工作区整理（D）**：将历史脏分支 `codex/desktop-ui-motion-20261028`（311 个改动文件）无损归档至本地分支 `archive/desktop-ui-motion-20261028-20261205`（未推送远端），主工作树切回干净 `main` 并原地保留未跟踪的本地素材与技能目录。
- **审查与发布证据**：Codex 在 Core PR #496 提出 2 条 P2 均修复关闭（复审零问题），Desktop PR #552（`👍`）与 PR #553 均零问题；macOS Draft [`#47545881176`](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/47545881176)、独立双冷启 [`#47554759142`](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/47554759142)（9/9 回读 `true`）、Publish [`#47555137270`](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/47555137270)（`updater-feed` `7babc0380ded0458e9d3ccac430c302fe32e3e83`）及完整资产摘要/公证 UUID/未验证边界见 [2026-09-07-signed-updates.md](./2026-09-07-signed-updates.md) 顶部 `2026-12-06 0.3.132` 记录。


## 2026-12-07 多源感知联动、L4/L5/RSI 算法与 `Bug #7` 修复及 macOS `v0.3.133` 发布与本机升级验收

- **状态**：**验收通过（仅 Apple Silicon macOS 安装版 `v0.3.133`）** — 公开 Release [`v0.3.133`](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.133)（ID `471264323`，`Latest`，`refs/tags/v0.3.133 = 4c160ad016673536955eaa0f446f72400a094d6b`，不含此后合入的 `PR #561` / `PR #562`）已完成签名公证、独立双冷启与本机 `0.3.132 → 0.3.133` 升级实测；外部/人工项（`ev-3` 独立双盲标注、`E-TEACHER` 真人教师计时、可选飞书用户态 `lark-cli auth login`）保持**外部阻塞/待人工**；Windows/Linux 继续按用户要求暂停。
- **代码版本与改动**：
  - **多源感知联动（跳过智学网扫码）**：Desktop [PR #556](https://github.com/PIGU-PPPgu/edupi-desktop/pull/556) → `main` **`fda77b5d142008e72d08d97201a2f0b5c23e91f8`**；本机 LaunchAgent `com.edupi.perception-feeder`（`StartInterval=1800`）已切至仓库脚本 `scripts/edupi-local-perception-feeder.py`（钉钉 + 智学本地缓存 + 飞书只读探测 + 桌面 L5 推送）。
  - **Core L4/L5/RSI 算法与评测诚实度**：Core [PR #497](https://github.com/PIGU-PPPgu/edupi/pull/497) → `main` **`61989e2120116295279d45710e93d3ce1bc9e2a9`**（6 项算法修复 + 3 项 eval 诚实度修复 + 钉钉 L5 环境变量转发 + `Main4` L2033 异步撤销竞态修复 + `swarm_skills` LIFO / 结构哈希回滚守卫；Codex `👍` `7/7` resolved；`Core Quality` PR `#47635558644` `55m53s` 与 `main` `#47640707867` 均 `success`）。
  - **Core SymPy 恒等式 `Bug #7` 修复**：Core [PR #498](https://github.com/PIGU-PPPgu/edupi/pull/498) → `main` **`f2a5292663ddb5d6c5733175b4bb755062ecffac`**（`treeSha: 8fd9f063...`；修复 `sympy.solve(0, x) == []` 恒等式误判，严格实数域 AST 推导、不可约三次实根保留、`10^-400` 任意精度符号判定、`math_equation_is_identity` 诊断码及 21 组新增断言；Codex `👍` `3/3` resolved；`Core Quality` `#47651481039` `57m5s` `success`；冻结 `scripts/desktop_bridge_port.mjs` 与 `runtime_schema_hash` 零变更，writer matrix `679` findings `+0`）。
  - **Desktop Core Pin 与发版准备**：[PR #559](https://github.com/PIGU-PPPgu/edupi-desktop/pull/559) → `1820190dbb5a3d04963206068d6aa2a51c07d6a8`（固定 Core `f2a52926` 与双 manifest 哈希/文件 SHA-256、升级 `0.3.133` 版本文件、清理 4 处既有 eslint 错误与补齐 `proactivity/prompt` emitter 桩；`Dependency security audit` `#47658278303` `3/3` `success`；Codex `👍`）；首次 Draft `#47659178950` 暴露 `lib/edupi-recall-raw-core.test.mjs:152` 缺同类 require 桩（`90/91`），由 [PR #560](https://github.com/PIGU-PPPgu/edupi-desktop/pull/560) → **`4c160ad016673536955eaa0f446f72400a094d6b`**（Codex `👍`）修复并重跑 Draft 通过。
- **发布、本机升级与清理证据**：macOS Draft [`#47662349819`](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/47662349819)（`Core host wiring` `91/91 pass`）、独立双冷启 [`#47671153223`](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/47671153223)（`9/9` 回读 `true`，`verifiedCoreFiles=13,431`）、Publish [`#47671532989`](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/47671532989)（`updater-feed` `55a6e307716c4a93062e7b214ee1673b4c89bbb2`）、Minisign Ed25519 交叉验签（`keyId=f2f7ec3ecc2b3fdd`）及本机 `0.3.132 → 0.3.133` 实机验收（`05:51` 零重启、钉钉 `daemon_hosted` 连续 **11 次** 30 秒心跳、`perception-feeder` 连续两次 `12/12` 幂等、包内 `runStemMathVerifier` `M18/M20=identity` / `V18 verified=false`、`149` 历史会话可读回、3 份配置 SHA-256 零变动、删除 `/tmp/edupi-install-v03133-Ss0YQR` 释放 `1.2G` / `1,248,996 KiB`、`/` 可用 `564 GiB`）详见 [2026-09-07-signed-updates.md](./2026-09-07-signed-updates.md) 顶部 `2026-12-07 0.3.133` 记录。
- **明确未验证项**：Windows/Linux（用户暂停）、App 内 GUI 自动更新弹窗与 `Cmd+Q` 升级、智学网实时扫码、飞书用户态 OAuth（`lark-cli auth login`）、实体 iPhone、以及论文人工双盲标注（`judge-pack-A/B.csv`）与真人教师省时对照实验（`E-TEACHER`）。


## 2026-12-07 L4 核心能力收口（去误杀 + 通知/周报/排座优化 + 全学科 G2 + 隔离全栈冷重启闭环）

- **状态**：**开发源码与隔离全栈闭环验收通过（已合并 `main`）；未重打 macOS 签名安装包**（本机已安装应用仍为 [`v0.3.133`](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.133)，Windows/Linux 构建继续按用户要求暂停；外部生产门禁 `E-BLIND` / `E-TEACHER` / `E-DESKTOP` 物理休眠唤醒与真机 GUI 仍为**外部阻塞/待人工**）。
- **代码版本与 PR 合并记录**：
  - **Core**（[PR #499](https://github.com/PIGU-PPPgu/edupi/pull/499) → `main` **`9575dccd6a3242b453b5b335c2bf31a3560bb763`**，tree `ba80c98ae9bd7e5664586bedbc7ce9215d4eacf7`，最终 head `b096763d9bae27664f74fbc0957fa22ca9ce9a39`；`Core Quality` CI [`#47786427898`](https://github.com/PIGU-PPPgu/edupi/actions/runs/47786427898) `success`，`windows-native-inspector` / `visual-latency-diagnostic` 均 `skipped`；Codex `👍` `has_any_findings: false`，7/7 审查线程全部修复关闭）：
    - **L4-A（安全门控去误杀与对抗加固）**：`scripts/ambient_safety_policy.mjs` 升级为线性时间 O(n) 最长优先右向左词尾剥离器（防 ReDoS），单字否定词（`别/非/勿`）采用严格前置白名单（自动拦截 `鉴别诊断` / `甄别多动症` / `除非` / `特别` 等非否定复合词），移除全部 8 个裸脱敏动词仅承认已完成体（`已脱敏/已删除/已隐藏/已脱敏去除/已经…`）并拦截将来时与再暴露（`将删除/稍后删除/恢复已隐藏/查看已屏蔽`），支持 `+86` 等国际区号/冠码手机号与分隔身份证号，保留括号/「在」/紧贴地址值告警，保留 `? / ？` 终止符并对疑问句/反意疑问/非相邻反问与条件句 fail-closed；新增严格防 accessor/稀疏数组的跨轮 `classifyCoreSafetyConversation()`（解决 `ev-3` `s021-t6` 历史正则粘滞，`high_risk` 与真实号码永不豁免）。
    - **L4-D（仅基于 `ev-5` `dev_50` 的三项质量修复，`sealed_test_110` 零接触）**：`packages/l5-engine/src/perception_feed.ts` 导出 `isPromotionalLureNotice()` 防止第三方广告/福利诱饵误入 `admin_deadline`（永不抑制 `academic_portal_notice` 与校内官方锚词）；`packages/l5-engine/src/deliverables_and_style.ts` 导出 NFKC 兼容 `INTERNAL_REVIEW_CHROME_RE` / `hasInternalReviewChrome()`（拦截周报 `publicCopyText` 泄露内部审阅/脱敏标签）并新增 `deterministicActionableNoticeBrief()` / `verifyActionableNoticeBriefDeterministic()`（生成可填报 Markdown 核对表并直接校验 `copyableNoticeText` 截止时间与地点）；`workers/edupi_science_worker.py` `handle_optimize_seating` 新增可选均值中心化线性各行成绩均衡软目标（零新增硬约束，12 人 3×4 全局最优极差 `0` / `~1.1s`，48 人 6×8 在 `5.0s` 预算内可行）。
    - **L4-B（Core 侧全学科 G2 观察 intake）**：`scripts/student_followup_observation_intake.mjs` 解除 `["math", "数学"]` 硬编码（允许非空、`<=64` 字符、非 `"administration"` 学科），扩展固定 K-12 学科白名单词表，保持零未知词防第三方姓名泄露且数学原有词表不变。
    - **清单与冻结守卫**：刷新 `edupi-desktop-component-manifest.json`（`sha256:8b1958c6...`，文件 SHA-256 `979c25ff...`）与 `edupi-core-runtime-component-manifest.json`（`sha256:ff8aa744...`，文件 SHA-256 `86ccbe0d...`）；`edupi-core-runtime-writer-matrix-v1.json` 保持 **`679` findings（`+0` 新增**，仅 `perception_feed.ts` 3 处既有写点行号顺延 `+27`）；冻结 `scripts/desktop_bridge_port.mjs`（`c6039eba...`）与 `runtime_schema_hash`（`sha256:7160b2be...`）零变更。
  - **Desktop**（[PR #566](https://github.com/PIGU-PPPgu/edupi-desktop/pull/566) → `main` **`67c99430aaa247acdbcd548e4a80f97dcac16a6b`**，首轮 Codex `👍` `has_any_findings: false`）：移除 `lib/edupi-proactivity-control.ts:120`、`lib/edupi-runtime-supervisor.ts:61`、`desktop/core-runtime-host.mjs:222` 3 处 `subject === "数学"` 硬编码并对齐 Core 校验边界（`<=64` 字符、`!== "administration"`，保留全部授权/`0700`/`fact_write=false`/`external_send=false` 守卫）；同步 7 处 Core pin 至 `9575dccd`。
- **验证与清理证据（全部隔离合成数据，0 付费模型调用，零跳过）**：
  - **Core**：`test:ambient-safety-policy`、`test:l5-engine`（40/40）、`test:l5-workspace`（8/8）、`test:core-v2`（3/3）、`test_l4_l5_algo_audit_fixes`（9/9 含语文 G2 观察与未知词拦截）、`test_student_followup_read_projection`、`test_student_followup_publication_recovery`（15/15 SIGKILL 恢复）、`test:l4-nonpaid-blind`（492 组）、`eval:autonomy-scorecard`（5/5 支柱满分）、`check:core-runtime-manifest`、`test:core-runtime-writer-c3`、`tsc --noEmit` 全部通过。
  - **Desktop（`EDUPI_CORE_ROOT` / `EDUPI_TEACHER_TEMPLATE_CORE_ROOT` / `EDUPI_R04_RAW_CORE_ROOT` 均指向 `9575dccd`）**：9 套定向测试 **`116/116`（0 失败 / 0 跳过）**（`edupi-bridge-contract` 12/12、`edupi-core-v2` 17/17、`edupi-proactivity-control` 10/10、`edupi-runtime-supervisor` 22/22、`edupi-teacher-template-runtime` 23/23 命中 tree `ba80c98a`、`edupi-recall-raw-core` 2/2、`supabase/contract-alignment` 10/10、`desktop/core-runtime-host` 15/15 含 Main4 冷重启、`public-source-readiness` 5/5），`tsc --noEmit` 0 错，`npm run lint` 0 错，品牌校验 2/2。
  - **L4-C 正式隔离全栈闭环（Core `9575dccd` + Desktop `67c99430`，`/tmp/edupi-l4-e2e-20261207` `0700`）**：`status: "PASSED"`，`real_user_data_touched: false`、`external_send: false`、`fact_write: false`；真实 `desktop/core-runtime-host.mjs` 子进程两次冷重启（`fencing_generation: 1 → 2`），**`15/16` 项能力转为 `active`**（含 G1 数学、**G2 非数学「语文」**、G3 管理/家长、`internal_timer`、`ambient_planning`、`owner_authorization`、`owner_conversation`、`owner_message_registration`、`owner_intent`、`attention_delivery`、`teacher_feedback`、`teacher_usage`、`web_intelligence`、`l5_workspace`、`rsi_engine`；仅 `event_intake` 保持 `activation_pending` 等待真实外部 IM 通道）；语文观察 `follow_up_27167c9a1d93640255464e9bbb543dce` 跨重启回读一致且第三方未知姓名拦截；真实 L5 SQLite 守护进程冷重启回读 `pendingApprovals: 1`（`l4c-chinese-cycle-1`，`gvrVerified: true`，仅准备官方教务通知、广告诱饵零触发）；CP-SAT 排座 `OPTIMAL`，三行总分 `[310, 310, 310]`，极差 `0`。
  - **清理与隔离确认**：`/tmp/edupi-l4-e2e-20261207` 已自动删除，临时目录 `edupi-r04-raw-evidence-s3rtc9` 已删除（释放 `120 KiB`），无 `.next` / `.next-desktop` / `src-tauri/target` / `src-tauri/resources/*` 生成残留，根分区可用 `560 GiB`；本机运行中的 `/Applications/EduPi.app`（`v0.3.133`）、真实教师数据与后台桥接均未受干扰。
- **未验证条件（明确边界）**：尚未基于 `67c99430` 打包/签名/发布新 macOS DMG（`v0.3.134`）；物理 macOS Sleep/Wake、真实 Tauri GUI 交互与 App 内自动更新未测；Windows/Linux 构建继续暂停；`E-BLIND`（双人独立盲评）与 `E-TEACHER`（7–14 天真人教师对照省时实验）仍待外部人工完成。

## 2026-12-07 macOS `v0.3.134` 正式发布与本机升级验收（取代上节待打包状态）

- **状态**：**验收通过（仅 Apple Silicon macOS 安装版 `v0.3.134`）** — 公开 Release [`v0.3.134`](https://github.com/PIGU-PPPgu/edupi-desktop/releases/tag/v0.3.134)（ID **`472167146`**，`Latest`，`published_at=2026-12-07T12:28:52Z`，`target_commitish=47c5eafdd52a27356225895e4bb88e6116af3d15`）已完成 Apple 签名公证、独立双冷启安装验收与本机 `0.3.133 → 0.3.134` 升级实测，取代上节“尚未基于 `67c99430` 打包发布 `v0.3.134`”状态；Windows/Linux 继续按用户要求暂停；外部/人工项（`E-BLIND`、`E-TEACHER`）保持**外部阻塞/待人工**。
- **包含版本与安全修复**：
  - Core [PR #499](https://github.com/PIGU-PPPgu/edupi/pull/499) → `9575dccd6a3242b453b5b335c2bf31a3560bb763`（`treeSha: ba80c98a`，L4-A/B/D 收口，`Core Quality` [`#47786427898`](https://github.com/PIGU-PPPgu/edupi/actions/runs/47786427898) `success`，Codex `👍` `7/7` resolved）。
  - Desktop [PR #566](https://github.com/PIGU-PPPgu/edupi-desktop/pull/566) → `67c99430aaa247acdbcd548e4a80f97dcac16a6b`（全学科 G2 + Core pin `9575dccd`）、[PR #567](https://github.com/PIGU-PPPgu/edupi-desktop/pull/567) → `ac73ccd4e2bc3789b9b2863740f1edfcaab19bac`、既有 M82/M83（`PR #565`），以及发版准备 [PR #568](https://github.com/PIGU-PPPgu/edupi-desktop/pull/568) → **`47c5eafdd52a27356225895e4bb88e6116af3d15`**（5 处 `0.3.133→0.3.134` 版本文件、2 处 Edge Function `eslint-disable-line @typescript-eslint/no-explicit-any`、`serde_json` `1.0.151→1.0.157` 修复 `RUSTSEC-2026-0649`/`RUSTSEC-2026-0650`；`Dependency security audit` [`#47804295082`](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/47804295082) `3/3` `success`，Codex `👍`）。
- **发布、本机升级与清理证据**：macOS Draft [`#47805572590`](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/47805572590)（一次全绿，`build` `1h22m30s`，集合指纹 `sha256:5fff217c...`）、独立双冷启 [`#47819689065`](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/47819689065)（`9/9` 回读 `true`，`3m7s`）、Publish [`#47820426878`](https://github.com/PIGU-PPPgu/edupi-desktop/actions/runs/47820426878)（`updater-feed` `6703a2f01521c6544cf29c1a13d11c0a10ef68b8`）、Minisign Ed25519 交叉验签（`keyId=f2f7ec3ecc2b3fdd`）与本机 `0.3.133 → 0.3.134` 实机验收（DMG 全字节/公证/`codesign`/`spctl` 校验；PID `58873`/`59082`/`59129`/`59137` 持续 `6m+` 零重启；`core=ready`、`projection=ready`、`coreCommit=9575dccd`、`149` 历史会话；包内 L4-A/B/D + CP-SAT 极差 `0` + SymPy `Bug #7` 全过且 `edupi_science_worker.py` `3d5b1e9a...` 与 Core `9575dccd` 逐字节一致；钉钉 `daemon_hosted` 连续 **12 次** 30 秒心跳 / `360s` 零报错；`l5_daemon_host` `/health` `200 ok`；`perception-feeder` 2× `--local-only --no-trigger-cruise` 实跑 4 源全绿 `sent=12 / deduplicated=12` 幂等；`settings.json`/`auth.json` SHA-256 不变，`models.json` 于换包前 `12:38:05Z` 刷新后保持稳定且 5 个 provider 完好；已删除 `/tmp/edupi-install-v03134` 释放 **`1.2G` / `1,249,076 KiB`**，双工作树零生成缓存，`/` 可用 **`557 GiB`**）详见 [2026-09-07-signed-updates.md](./2026-09-07-signed-updates.md) 顶部 `2026-12-07 0.3.134` 记录。
- **明确未验证项**：Windows/Linux（用户暂停）、App 内 GUI 自动更新弹窗与 `Cmd+Q` 升级路径、物理 macOS Sleep/Wake、真实钉钉消息收发、智学网实时扫码、飞书用户态 OAuth（`lark-cli auth login`）、实体 iPhone，以及 `E-BLIND` 与 `E-TEACHER` 外部人工评估。
