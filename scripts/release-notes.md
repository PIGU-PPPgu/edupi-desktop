EduPi Desktop 0.3.139，适用于 Apple Silicon Mac。

完整上线 Phase 6 五层全面看齐 L4 自主标准（Core PR #509 + Desktop 同步）：
- 感知与运行动脉打通（Layer 1）：修复 `AppShell` 唤醒 `/api/edupi/l5-engine?wake=1` 403 鉴权与 L5 托管进程健康探活；补齐日程冲突感知、非删除教学材料读取、`web-intel-v1.json` 优先置顶与时间倒序、72 小时过期待确认自动归档，以及课堂/任务/学生事件与本地目录感知队列全链路发射。
- 工作记忆、隐式 Diff 学习与双向技能闭环（Layer 2）：正式盘活 `edupi_mastra_resources` 工作记忆表与情景结果表；支持教师内联改写草稿后「复制并记住改法」实时提炼风格规则；采用先脱敏后结晶技能策略（按教师白名单隔离完整 `SKILL.md` 读取），并将主对话/RSI/反馈蒸馏与已批技能双向反哺至主对话提示词。
- 工具化执行、期限 VoI 与强模型分级（Layer 3）：实现 4 协议原生 Tool-Calling 与 5 个只读 Mastra 工具（`AsyncLocalStorage` 并发周期完全隔离），消除紧凑 JSON 修复时的提示词翻倍；上线期限感知 VoI 排序、预测校准表 `edupi_l5_predictions`、双向信任自动降级、8 学生覆盖与考前复习/备课强模型路由。
- 全类别 GVR、真改稿 Critic 与零水印可视化成品（Layer 4）：修复 SymPy 根式/常数/LaTeX 路由；上线基线/本次双口径统计核验与课时预算检查、全类别 LLM GVR 修复、真改稿 Critic（改稿后强制复验 GVR/数学/整包审校并同源重建一键复制草稿）、0.35 查重阈值；DOCX/PPTX/XLSX 全 XML 部件彻底剥离工程水印，新增原生 OOXML 条形图幻灯片与 Excel `STDEV.P` Z-score / 零姓名薄弱矩阵。
- 首页 L5 主舞台与实时协作（Layer 5）：首页直出宽版「已为你备好（L5）」主舞台、顶部自治升级与待审技能横幅、3 槽满一键归档、内联草稿编辑器与「复制并记住改法」、Finder 文件定位、历史成品包抽屉、晨间台双向回流、授权 SSE 实时推送与后台低风险自动建任务。

固定全绿 Core `f1663c196a15e8db3fcc2f5f00b298da84854b8e`（tree `1bf18e1e`，PR #509，`Core Quality` CI 全绿、Codex 零发现，`desktop_bridge_port.mjs`、双组件清单哈希、`runtime_schema_hash` 与 C3 679 项写入器矩阵均未变更）。同时包含已合入 `main` 的移动端 M91–M93 更新（PR #590/#591/#592，build 80）。飞书桌面端联调按计划延后，Windows 与 Linux 构建继续按用户要求暂停。
