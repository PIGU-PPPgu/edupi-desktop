EduPi Desktop 0.3.133，适用于 Apple Silicon Mac。

多源感知链路收口（免智学扫码）：新增飞书 `lark-cli` 轮询接入（任务 6 / 日程 4 / 群消息 5 保底配额防饥饿，`create_time` 不污染 `due_date`）、智学网本地离线缓存零姓名班级聚合接入（`due_date: null`）、老师对话 `POST`/`PATCH` 双分支非阻塞回灌 L5、桌面端启动/重连/切回前台统一唤醒 `l5-engine`、严格 loopback 校验的 L5 环境变量透传与钉钉入站保护、云端 40 条分批推送与断网降级本地双写。

L4 / L5 / RSI 算法与数学验算纠偏：修复 Multi-Role Critic 仅看计数问题（改为脱敏正文摘录）、Adaptive GVR `fast` 模式诚实返回 `verified: false`、`math_verifier` 全不可验算（`all_unverifiable`）fail-closed、BKT 时间序排序与 OLS 配对居中、Swarm RSI 诚实门控标签 / `l5_weights` 有界向下放松 / `swarm_skills` LIFO 与纯结构哈希快照回滚（允许纯 usage 指标更新并保留未改动技能指标）及撤回同意快照清理、G2 事实编译器按 `predicate` 动态推导学科与主题；并修复 SymPy 一元方程恒等式误判为无解的问题（基于未化简 AST 严格实数定义域识别 `finite`/`empty`/`identity`，保留不可约三次方程实根，任意精度符号判定避免 `float64` 下溢）。

移动端与安全同步：包含 M79 多租户隔离/Python 沙箱/BYOK 配额加固与 M80 即时摄入反射引擎等主线更新。

固定 Core `f2a5292663ddb5d6c5733175b4bb755062ecffac`（tree `8fd9f063`，合并 PR #497 与 PR #498，writer matrix 679 零新增写点，`runtime_schema_hash` 未变更）。Windows 构建及验收继续按用户要求暂停。
