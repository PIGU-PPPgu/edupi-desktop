EduPi Desktop 0.3.138，适用于 Apple Silicon Mac。

完整上线 Phase 5 五层深度融合引擎（Core PR #505 + Desktop 同步）：
- 感知与数据融合（Layer 1）：L5 引擎以严格只读方式汇聚 10 类 Core 真实教学资产（含 `teacher_review_state`、`rhythm_plan`、支持中英文学科别名的 `subject_knowledge`、教学与学期笔记、家长画像、`l5-proactive-workspace-v1` 抑制与 snooze 规则等），配合优先级槽位压缩器避免海量日程/告警挤掉考试与家长私信；离线感知队列支持按 `receivedAt` 时间升序流式排空、SQLite 持久化未消费批次检查点（重启不丢不挤出）及本地馈送器安全原子尾写。
- 记忆与冷启动（Layer 2）：自动将 Core 教师偏好作为零 PII 冷启动基线，叠加 4 维衰减语义检索（新鲜度/频次/修改权重高于纯采纳），打破初始空偏好状态。
- 决策与韧性降级（Layer 3）：单轮 Token 预算收紧时自动平滑降级为便宜巡航/确定性草稿，保留已完成交付物不崩溃；全链路严格遵守活跃 snooze、抑制策略与 `sourceId` 同日事件精确绑定。
- 事实交付与隐私闸门（Layer 4）：周报、备课单、考前复习单与 PPTX 幻灯片深度嵌入真实学科易错点与教学笔记，同时前置过滤未核验分数/名次与禁用语，严守零学生姓名公开脱敏红线（`external_send=false`、`fact_write=false`）。
- 桌面可观测性与低风险晋升提示（Layer 5）：「已为你备好（L5）」收件箱直出后台持久化失败告警与一键重试入口，并基于历史 0 略过连续采纳信号给出可撤销的低风险自动建任务提示。

固定全绿 Core `1023dce1ee2b55e1c16f846e5749f37aae849f9b`（tree `b55c8656`，PR #505，`Core Quality` CI 全绿、`desktop_bridge_port.mjs`、双组件清单哈希、`runtime_schema_hash` 与 C3 679 项写入器矩阵均未变更）。同时包含已合入 `main` 的移动端 M89 主动提醒更新（PR #586，build 76）。飞书桌面端联调按计划延后，Windows 与 Linux 构建继续按用户要求暂停。
