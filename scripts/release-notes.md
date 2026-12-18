EduPi Desktop 0.3.141，适用于 Apple Silicon Mac。

完整上线 Phase 9 全感官层（Layer 1）深度补齐与 GPT/Codex 双重严审闭环（Core PR #512 + Desktop PR #628）：
- Core 全感官融合与 7 类只读教务仓打通（`sensory_fusion.ts` / `core_snapshot_bridge.ts`）：新增中文/相对/改期截止日期抽取、法定节假日与调休补班识别、规范班级/学科匹配、不对称删名脱敏、智学网多作业纵向趋势（滑坡/连缺/突破）与跨源日程冲突检测；只读接入 `classroom_objects`、`g1_confirmed_excerpts`（`O_RDONLY|O_NOFOLLOW` 磁盘哈希校验）、`task_board_state`、`teaching_priorities`、`school.json`、`education_facts_v1`（按规范 `observation_ids` 活跃态判定）与 `safety_alert`。
- 感知队列保鲜与防头阻塞加固（`perception_feed.ts` / `edupi-l5-perception-emitter.ts`）：分源上海时区 TTL、ADR-038 仅放行 `safety_decision=allow` 教研资讯、离线 Spool 超大损坏前缀保尾与严格时序重放（部分投递遇 5xx 原子回写原队列位点、401/403 反馈保留重试）、并发在途排空协调。
- 桌面端本地文档、钉钉、智学网与全路由感知闭环（`edupi-l5-bridge.ts` / `edupi-zhixue-bridge.ts`）：DOCX/XLSX/文本有界嗅探与脱敏隔离、迟挂载目录自愈监听（含初始 `watchedCount=0` 句柄保留）、钉钉分通道配额与鉴权探针、智学网脱敏主题与登录失效上报、补齐课堂/家庭记录/教研重点/冲突/反思/教研资讯全路由发射。

固定全绿 Core `af62178199c74a55a02e4e1e8c4fadd356d81c84`（tree `0c01c9fa`，PR #512，`Core Quality` CI 全绿、Codex 零发现，`desktop_bridge_port.mjs`、双组件清单哈希、`runtime_schema_hash` 与 C3 679 项写入器矩阵均未变更）。同时包含已合入 `main` 的移动端与架构演进更新（PR #625–#636）。飞书桌面端联调按计划延后，Windows 与 Linux 构建继续按用户要求暂停。
