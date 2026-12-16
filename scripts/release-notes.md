EduPi Desktop 0.3.140，适用于 Apple Silicon Mac。

完整上线 Phase 7–8 Core L4 自主闭环加速、数理验算收口与周末静默顺延（Core PR #510 + #511 + Desktop 同步）：
- 数理与物理验算分级闭环（Layer 4）：区分真实算错（`math_mismatch` 拦截并触发修订）与 0 算错待复核草稿（`all_unverifiable` 不再误杀为 `gvr_failed`，保留人工提示），同时维持 `verifyDraftMathAndStats()` fail-closed 契约；纯 JS 侧扩展精确 BigInt 根式化简与防单位换算误判的 SI 物理量纲剥离验算。
- 本地科学算力沙箱自动透传（Desktop Supervisor）：L5 守护进程托管器正式支持透传 `EDUPI_PYTHON_BIN`，并自动探测 `~/.edupi/science-venv/bin/python3`（SymPy 沙箱），开机无需额外手工配置即可启用符号数学验算。
- 跨周事务链周末静默顺延（Layer 1 / Layer 3）：`exam_t2_followup`、`pm_t2_followup`、`risk_t3_review` 与 `wk_mon_prep` 在落点为周六/周日时自动顺延至下周一上午，同时在 `listDueChainStages` 回流与旧 SQLite 持久化行读取时自愈顺延，避免周末打扰教师。
- L4 巡航提速与 Schema 规范化（Phase 7，PR #510）：合并 Core 侧 Step 1.5 / Step 3 / Critic 并发流水线加速、常规任务确定性快路径与候选/工具输出规范化，降低端到端巡航耗时与 Token 开销。

固定全绿 Core `98b814234c73c8545088968793a1022d460e969d`（tree `13a13d32`，PR #510 + #511，`Core Quality` CI 全绿、Codex 零发现，`desktop_bridge_port.mjs`、双组件清单哈希、`runtime_schema_hash` 与 C3 679 项写入器矩阵均未变更）。同时包含已合入 `main` 的移动端 M94–M110 更新（PR #595–#611，build 81–97）。飞书桌面端联调按计划延后，Windows 与 Linux 构建继续按用户要求暂停。
