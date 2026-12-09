EduPi Desktop 0.3.135，适用于 Apple Silicon Mac。

Core 一期升级（Core PR #500）：全科批改与 9 科公式/学科评估器升级（`g1_multisubject_contract.mjs`）、4 源混合检索融合与重排（`recall_facet_answer_assessor.mjs`）、L5 记忆图谱与 VoI 排序引擎升级（`anticipatory_engine.ts` / `node_sqlite_storage.ts`），以及后台 L5 Daemon 托管钉钉桥接与观测闭环。

Core 二期与桌面端托管接线（Core PR #501）：新增纯 Node 飞书 Protobuf/WebSocket 长连接通道与托管运行时（`feishu_channel.mjs`、`feishu_hosted_runtime.mjs`，零外部 SDK 依赖，包含指数退避断线重连、非阻塞 200 ACK、富文本 `post` 提取、`replyTo` 回复、按会话隔离历史与私聊授权边界）；桌面端新增 `/api/edupi/connectors/feishu/runtime` 前台托管拉起路由并对齐 `edupi-runtime-supervisor` 非失效恢复边界；新增 L5 独立跨会话决策观测表（`edupi_l5_decision_observations`）并修复负号幂次优先级（`-2^2 = -4`）。

主线功能同步：包含近期合入的移动端来源健康自愈、拍照批量摄入、班级评语打印 PDF、家长沟通提纲、班主任周报 PDF 与离线发件箱更新（M84/M85，PR #570 / #571）。

固定 Core `dc0a807e9ff29a78dc1b370babb6e3d66b9a9b22`（tree `d3fea09f`，PR #500 + #501，writer matrix 679 零新增写点，`desktop_bridge_port.mjs` 与 `runtime_schema_hash` 未变更）。Windows 与 Linux 构建继续按用户要求暂停。
