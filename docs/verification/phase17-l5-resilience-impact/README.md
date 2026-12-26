# Phase 17 验收记录：Core L5 上游熔断降级与提速 + 零 PII「本周省时与抵挡实绩」面板（Desktop `v0.3.143`）

- **同步 Core 版本**：`036082486ca14b1f59b87674cafa9e9495d8af70`（Core [PR #516](https://github.com/PIGU-PPPgu/edupi/pull/516)，tree `ed56f264fd69f627c70cc379001b5c757d353c99`）
- **组件清单哈希**：
  - `contracts/edupi-desktop-component-manifest.json`：`sha256:209a37416a084a3fd61561605d6fc331cdb299b7aa9c99c45e5c284e4c4dfe17`（文件 `sha256:0bc970a4...`）
  - `contracts/edupi-core-runtime-component-manifest.json`：`sha256:e1793b269d3a41ab80a44ceab0f45561ee018b119115aedf745193289bc7bfcb`（文件 `sha256:16bb164e...`）
  - `runtime_schema_hash`（`sha256:7160b2be...`）、`desktop_bridge_port.mjs` 与 C3 679 项写入器矩阵均未变更
- **Desktop 目标版本**：`0.3.143`（Apple Silicon macOS；Windows / Linux 构建继续暂停）
- **安全与隔离约束**：全程运行在临时隔离数据目录与独立 Next.js 生产进程（随机环回端口），零触碰真实教师档案、零外部发送（`external_send: false`）、零事实自动写入（`fact_write: false`）、零页面运行报错（`pageErrors: 0`）。

---

## 验收场景与实机运行截图（1440×900）

### 场景 1：零 PII「本周省时与抵挡实绩」面板与 L4 观察徽章联动

- **测试场景**：在隔离 `l5-engine` SQLite 注入 7 天 22 条脱敏决策观察记录（直接采纳 16 次、微调采纳 4 次、忽略 2 次，覆盖 6 个白名单事务类别），启动由真实 Core `03608248` 托管守护进程驱动的首页驾驶舱；点击顶部可交互 `L4 达标 · 抵挡 91%` 胶囊展开「近 7 天省时与抵挡实绩」抽屉。
- **验收要点**：
  - 顶部可点击观察胶囊与相邻状态标签高度/字号完全对齐；
  - 四栏核心 KPI 准确聚合：**预计累计省时 `5 小时（298 分钟）`**、**有效抵挡率 `91%`（≥ 80%）**、**误打扰率 `9%`（≤ 10%）**、**实机观察进度 `7/7 天 · 22/20 次`**；
  - 分事务省时明细仅使用白名单分类键，底部显式声明保守折算口径与「纯本地 SQLite 聚合 · 零学生隐私 · 绝不自动外发」。

![场景 1：本周省时与抵挡实绩面板（1440×900）](./01-weekly-impact-drawer-and-kpis.png)

---

### 场景 2：Core 原生多端登录失效提醒（智学网 + 钉钉并行置顶）

- **测试场景**：向托管 Core `03608248` 感知接口注入两条渠道鉴权过期事件——`desktop:zhixue-sync-alert`（含登录态失效内容确认）与 `desktop:dingtalk-auth`——执行一轮 L5 预判并刷新首页驾驶舱。
- **验收要点**：
  - 顶部「高优先紧急提醒」区域并行置顶两条 `授权过期` 提醒卡片（智学网 1 条 + 钉钉 1 条，无重复告警），并给出「立即处理」入口；
  - 备货卡片同步通过 `防串档已核验` 与 `审校通过` 门禁。

![场景 2：智学网与钉钉原生鉴权过期提醒（1440×900）](./02-multichannel-auth-expired-native.png)

---

### 场景 3：上游模型网关 HTTP 503 全断连 → 单轮熔断快速降级兜底

- **测试场景**：将隔离工作区的模型配置指向本地模拟的 HTTP 503 故障网关（`mock-strong-p17` / `mock-cheap-p17`），注入一条八年级数学期中错题讲评教务事件并触发一轮 L5 预判，检验上游全断连时的熔断收敛时间、重试上限与成品交付完整性。
- **实测结果**：
  - 整轮执行耗时 **`692ms`**（彻底消除此前 57s 挂死零产出问题），本地 503 网关仅被访问 **`2` 次**即触发单轮熔断器 `upstreamCircuitOpen`；
  - 驾驶舱顶部展示当前模型 `mock-strong-p17`，备货卡片明确提示「**上游模型通道临时不可达，已自动熔断降级至本地确定性规则备货并完成防串档核验**」；
  - 依然完整生成并校验通过 **Word + 5 页 PPT + 6 公式 Excel + 零姓名一键布置稿**，且跨周备考链自动就绪，`external_send: false`、`fact_write: false`。

![场景 3：上游 HTTP 503 熔断降级至本地 GVR 校验成品包（1440×900）](./03-outage-graceful-fallback-pack.png)

---

## 本地全量门禁摘要

| 检查项 | 结果 |
| --- | --- |
| `npm run release:manifest && npm run release:verify` | PASS（`EduPi Desktop 0.3.143`, `pi 1.0.2`, `pi-web 0.8.7`） |
| `cargo metadata --locked --manifest-path src-tauri/Cargo.toml` | PASS |
| `npm run security:audit`（`--audit-level=high`） | PASS（0 high, 0 critical；已升级 `domutils@4.1.2` / `es-toolkit@1.54.0` / `mammoth@1.13.1` / `parse5@8.1.1`） |
| `scripts/m138-voice-failover-and-asr.test.mjs` + 零 `__pycache__` 检查 | PASS（4/4，`scripts/__pycache__` 不存在） |
| `scripts/dependency-security.test.mjs` + `public-source-readiness.test.mjs` + L5 全套单测 | PASS（81/81） |
| 真实 Core `03608248` 契约套件（`edupi-bridge-contract` / `edupi-core-v2` / `edupi-teacher-template-runtime` / `contract-alignment`） | PASS（62/62，0 skip） |
| `npx tsc --noEmit` & `npm run lint` & `npm run build` | PASS（0 error） |
| 隔离 1440×900 Playwright 3 场景实机验收 | PASS（0 `pageErrors`，503 熔断耗时 `692ms`，`mock503Count=2`） |
