EduPi Desktop 0.3.143，适用于 Apple Silicon Mac。

上线 Phase 17A Core L5 上游断连熔断降级与提速内核（Core PR #516）、零 PII「本周省时与抵挡实绩」统计面板，以及 macOS 签名发版 CI 与高危依赖安全修复：
- Core L5 内核韧性与提速升级（`03608248`，tree `ed56f264`，Core PR #516）：
  - 上游模型网关断连/限流指数退避重试 + 单轮熔断器（`upstreamCircuitOpen`），主模型连续断连自动降级至备选轻量模型，双不可用时优雅退回 GVR 严格校验的本地结构化备料包，避免长时间挂死与零产出。
  - 原生多端登录失效感知路由（支持钉钉、智学网内容确认及其他授权失效信号统一转高优提醒）与低风险已清零交付物跳过冗余 LLM Critic 提速。
  - 升级 Core `axios` 至 `1.23.0`，清零高危安全告警并刷新双组件清单哈希。
- 桌面端零 PII「本周省时与抵挡实绩」面板：在本地只读 SQLite 聚合近 7 天有效抵挡率、误打扰率、按事务分类的保守预计省时分钟数与 L4 实机观察进度，顶部观察徽章与底部抽屉一键展开，严格零学生隐私、绝不自动外发。
- macOS 发版稳定性与依赖安全加固：根治 `m138-voice-failover-and-asr.test.mjs` 生成 `scripts/__pycache__` 导致发版 CI 工作区脏树失败的 P0 缺陷，并升级 `domutils@4.1.2`、`es-toolkit@1.54.0`、`mammoth@1.13.1`、`parse5@8.1.1` 清零全部高危 `npm audit` 告警。

固定全绿 Core `036082486ca14b1f59b87674cafa9e9495d8af70`（tree `ed56f264`，PR #516，`Core Quality` CI 全绿、远端 Codex 零发现，`desktop_bridge_port.mjs`、`runtime_schema_hash` 与 C3 679 项写入器矩阵均未变更，双组件清单哈希更新为 `209a3741` / `e1793b26`）。Windows 与 Linux 构建继续按用户要求暂停。
