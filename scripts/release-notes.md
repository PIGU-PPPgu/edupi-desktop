EduPi Desktop 0.3.134，适用于 Apple Silicon Mac。

L4 安全门控去误杀与对抗加固（Core PR #499）：`ambient_safety_policy.mjs` 升级为线性时间 O(n) 最长优先词尾剥离器（防 ReDoS），单字否定词（`别`/`非`/`勿`）改用严格前置白名单（自动拦截 `鉴别诊断`/`甄别多动症`/`除非`/`特别` 等非否定复合词），移除裸脱敏动词仅承认已完成体（`已脱敏`/`已删除`/`已隐藏` 等）并拦截将来时与再暴露（`将删除`/`稍后删除`/`恢复已隐藏`/`查看已屏蔽`），支持 `+86` 等国际区号手机号与分隔身份证号、括号/「在」/紧贴地址值，以及保留 `?`/`？` 终止符的疑问句/反意疑问/反问与条件句 fail-closed；新增跨轮对话安全分类 `classifyCoreSafetyConversation()`，消除历史正则粘滞（`high_risk` 与真实号码永不豁免）。

通知降噪、周报净化与排座成绩均衡（Core PR #499）：`perception_feed.ts` 过滤第三方广告/福利诱饵不再误判为教务紧急截止（不抑制官方校务通知）；`deliverables_and_style.ts` 拦截家长群周报公开正文泄露内部审阅/脱敏标签，并新增可直接填写的 Markdown 可执行通知核对表生成器与校验器（独立核对可复制正文截止时间与地点）；OR-Tools CP-SAT 排座新增可选均值中心化各行成绩均衡软目标（零新增硬约束，12 人 3×4 全局最优极差 `0`）。

全学科学生跟进 G2 放开（Core PR #499 + Desktop PR #566）：解除 Desktop 3 处与 Core 1 处 `subject === "数学"` 硬编码，支持语文/英语/理化生/史地政等全学科 K-12 固定白名单词表（保持零未知词防第三方姓名泄露，拒绝空白、超长 `>64` 与保留域 `administration`，保持 `external_send=false`、`fact_write=false`）。

主线功能与安全同步：包含近期合入的 L5 晨间办公桌与移动端批量摄入/班主任周报/凭据静态加密更新（M82/M83，PR #565），并升级 `serde_json` 至 `1.0.157` 修复 `RUSTSEC-2026-0649` / `RUSTSEC-2026-0650`。

固定 Core `9575dccd6a3242b453b5b335c2bf31a3560bb763`（tree `ba80c98a`，PR #499，writer matrix 679 零新增写点，`desktop_bridge_port.mjs` 与 `runtime_schema_hash` 未变更）。Windows 与 Linux 构建继续按用户要求暂停。
