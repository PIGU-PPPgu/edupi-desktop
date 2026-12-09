EduPi Desktop 0.3.137，适用于 Apple Silicon Mac。

修复 L5 后台便宜模型路由误选公共 `:free` 视觉模型隐患（`lib/edupi-l5-daemon-supervisor.ts`）：`pickTwoTierModelsForProvider` 现主动屏蔽 `:free` 公共限流通道与 `-vl`/`-vision`/`-omni` 多模态视觉模型，优先匹配老师默认模型同前缀族的便宜稳定文本档（例如 `group/coding-l3 → group/coding-l1`），次选正定价（`input > 0`）低成本文本模型，彻底避免巡航被免费限流或视觉思考模型劫持。

桌面端内置零 PII 7 天 L4 自用观测进度条（`lib/edupi-l5-dogfood-summary.ts` + `EduPiL5ReadyInbox`）：只读统计 `edupi_l5_decision_observations` 近 7 天活跃决策天数、累计决策数、有效抵挡率与误打扰率 FAR，在「已为你备好（L5）」顶栏以极简徽章实时呈现（同时在模型徽章悬浮提示展示双层巡航/生成路由），不读取任何学生姓名或反馈正文；并优化「预判」按钮单行不换行布局。

固定全绿 Core `288ef9369676135c5596a503ad663611a73edb02`（tree `8a18c716`，PR #502 + #503 + #504，`Core Quality` CI 全绿，`desktop_bridge_port.mjs`、双组件清单哈希与 `runtime_schema_hash` 未变更）。同时包含已合入 `main` 的移动端 M86 重建更新（PR #577 / #578）。飞书桌面端联调按计划延后，Windows 与 Linux 构建继续按用户要求暂停。
