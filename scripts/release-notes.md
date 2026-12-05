EduPi Desktop 0.3.132，适用于 Apple Silicon Mac。

钉钉与桌面端 Core / L5 稳定共存修复：将钉钉 Stream 运行时迁入 Core 守护进程（`core_runtime_daemon`）内统一托管，复用单写者 SQLite 租约（不削弱 fail-closed 单写者隔离），彻底解决此前独立钉钉桥与健康运行的桌面端 Core 在 30 秒心跳时因 `writer_admission_unavailable` 互斥退出的问题；支持隔离读取 `.env`（不污染守护进程 `process.env`、防关键路径环境变量劫持）、退出中桥接异步清理追踪与清理失败拒绝重连、关闭时即时中止在途模型请求；独立 CLI 与 `ensureDingTalkRuntime()` 保持 fail-closed。

启动诊断优化：将 `ambient_planning_store_state_invalid`（例如 `.edupi/{output,memory,locks}` 非 `0700` 权限）精确归类为 `runtime_root_invalid`，在不放宽目录权限校验的前提下提供更清晰的错误分类。

依赖与移动端安全更新：包含移动端 `cross-spawn`（`7.1.2`）、`node-forge`（`1.4.4`）、`minimatch`（`11.0.10`）安全补丁与 RLS 加固。

固定 Core `76816f787a99532cbc17bd55e9f0c5bc7a7e8f5d`（writer matrix 679 零新增写点，`runtime_schema_hash` 未变更）。Windows 构建及验收继续按用户要求暂停。
