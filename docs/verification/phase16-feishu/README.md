# EduPi Desktop Phase 16：飞书桌面端只读感知闭环接入验收记录（2026-12-21）

## 1. 隔离与安全边界声明
- **工作区隔离**：使用独立隔离 worktree（分支 `feat/phase16-feishu-readonly-perception-20261221`，基于合并后的 `edupi-desktop origin/main` `20b36e0b`），零触碰主工作区原有未提交文件。
- **数据与运行态隔离**：实机运行态验收全部使用 `os.tmpdir()` 下经 `fs.realpathSync()` 解析的临时目录（`data-root`、`state-dir`、`agent-dir`、`l5-state`、`edupi-l5-config.json`）与临时回环端口（`127.0.0.1:0`，严禁占用 `30141`），全程零触碰真实教师工作区、`/Applications/EduPi.app*` 与真实 `~/.pi/agent` 配置。
- **严格只读与零真实飞书调用**：全链路强制 `external_send: false`、`fact_write: false`；飞书采集层仅允许调用只读子命令（`auth status`、`im +chat-list`、`im +chat-messages-list`、`task +get-my-tasks`、`calendar +agenda`），零外发、零写权限、零真实飞书 API 请求；自动化测试与实机验收全程使用合成隔离 `EDUPI_LARK_BIN` 脚本并审计 100% 调用日志。
- **构建范围**：Windows 构建继续按用户要求暂停。

---

## 2. 本阶段改动摘要
1. **桥接层只读采集与隐私/鉴权加固（`lib/edupi-l5-bridge.ts`）**：
   - 新增 `EDUPI_L5_BRIDGE_CONFIG_PATH` 隔离配置路径覆盖，严格隔离 `EDUPI_LARK_BIN` 显式覆盖（缺失时直接返回 `available: false`，绝不静默回退宿主机 `lark-cli`）。
   - `FeishuAuthSnapshot` 新增 `authExpired?: boolean` 与 `runLarkJsonWithStatus()`：精确区分「未安装 CLI / 首次未登录 / 瞬时网络超时」与「确定性令牌过期（如 `99991663` / `expired: true` / `token_valid: false`）」，并剥离 Node `execFile` 原始 `Command failed: <path>`，杜绝本地路径泄露至用户界面。
   - `parseFeishuTaskPayload`、`parseFeishuCalendarPayload` 与 `parseFeishuChatMessages` 全面接入 `sanitizeFeishuPerceptionText()`，支持飞书 `post` 富文本 JSON（含 `zh_cn`/`en_us` 与顶层格式）解析、过滤已撤回消息与已取消日程、剥离 `<at>`/`@_user_N` 提及、脱敏中国大陆手机号/18位证件号/Bearer/飞书 `t-`/`u-` 令牌，并保持任务 6 / 日程 4 / 群消息 5（总上限 15）配额防饥饿。
   - 令牌过期时按周去重发射 `lark-auth-expired:YYYY-Www` 信号并映射至 `sender: "desktop:feishu-auth"`、`source: "academic_portal_notice"`，不干扰学生成绩/事务表。
2. **本地 L5 路由闭环接线（`app/api/edupi/l5-engine/route.ts`、`app/api/edupi/l5-desk/route.ts`、`lib/edupi-l5-engine-client.ts`）**：
   - `l5-engine` 的 `triggerDebouncedLocalPerceptionCatchup` 并行接通 `cfg.feishuEnabled → collectFeishuSignals(cfg.lookbackHours)`，自动随桌面唤醒回补飞书信号并沿既有离线 spool 投递。
   - `GET /api/edupi/l5-engine`（含 SSE 推流签名）附带跨路由一致的只读 `feishuPerception` 状态快照（零密钥、30s 探活缓存并实时读取配置开关）。
   - `POST /api/edupi/l5-engine` 新增受本地令牌与 JSON 守卫保护的只读操作 `set_feishu_perception`（启用/停用）与 `sync_feishu_perception`（手动只读同步，离线自动落盘 spool）。
   - `POST /api/edupi/l5-desk` 的 `ingest_clip` 支持 `sourceKind: "feishu"`（本地标为 `im_message` + `desktop:l5-desk:clip:feishu`，云端严格兼容锁定枚举映射为 `manual_clip` + `provider: "feishu"`）。
3. **驾驶舱与晨报台只读 UI（`components/EduPiL5ReadyInbox.tsx`、`components/EduPiL5MorningDesk.tsx`、样式表）**：
   - 首页「已为你备好（L5）」新增 `飞书只读 · 已连通 / 待登录 / 授权过期 / 已停用` 状态胶囊、飞书只读状态条（明确标注 `仅只读采集，绝不自动外发`）、`立即同步飞书` 与 `停用/启用飞书感知` 控制按钮；当飞书授权过期时自动在高优紧急提醒条合成 `授权过期 · 飞书只读感知登录已失效` 并确保右侧 `立即处理` 按钮永不截断。
   - 首页「今日安排」新增 `飞书(只读)` / `飞书(授权过期)` / `飞书(已停用)` 来源胶囊，同步摘要纳入飞书条数，`+ 贴入通知` 支持选择「飞书通知 / 钉钉通知 / 学校通知」，`目录设置` 支持直接切换飞书只读感知开关。

---

## 3. 隔离 1440×900 实机运行截图与测试场景核验

实机验收使用本工作树 `npm run build` 生产构建产物 + 实核 Core `2b0c8ef1` `l5_daemon_host.bundle.mjs` + 合成隔离只读 `mock-lark-cli`（返回飞书待办、飞书日程、`post` 富文本教研群通知含脱敏测试手机号/证件号/飞书令牌，以及「早安各位老师」寒暄噪声），全程 `pageErrors = 0`、16 次 CLI 调用 100% 只读、零 PII/令牌泄漏。

### 场景 1：飞书只读连通 → 一键只读同步 → 实核 Core 自动生成跨周备考链与多格式成品
- **测试场景**：在 `1440×900` 隔离桌面端首页（`/?edupi=1&module=dashboard`）核验 `飞书只读 · 已连通` 胶囊与只读状态条，点击 `立即同步飞书` 并触发实核 L5 `预判`。
- **核验结果**：实时展示 `外部感知 3`、`飞书只读 · 已连通`、状态提示 `已只读同步飞书（任务 1 · 日程 1 · 群消息 1，绝不自动外发）`，实核 Core 基于飞书待办与日程直接生成「八年级数学期末命题与分层讲评教研会 跨周备考链」及可下载 Word / PPT（3页）/ Excel（6公式）成品卡；寒暄噪声被自动过滤，手机号/证件号/飞书令牌零泄漏。

![场景 1：飞书只读连通与实核 L5 驾驶舱联动](./01-feishu-connected-cockpit.png)

### 场景 2：首页「今日安排」飞书来源胶囊、`+ 贴入通知` 飞书来源选择与只读感知开关
- **测试场景**：滚动至「今日安排（`EduPiL5MorningDesk`）」，展开 `+ 贴入通知` 与 `目录设置` 两个抽屉。
- **核验结果**：顶部来源条清晰显示 `飞书(只读)` 胶囊；`+ 贴入通知` 默认选中 `飞书通知` 并提示「仅只读入库，绝不自动外发」；`目录设置` 展示已勾选的「启用飞书只读感知（仅读取任务 / 日程 / 群消息，绝不自动外发）」及隔离临时监控目录。

![场景 2：今日安排飞书来源胶囊与只读抽屉控件](./02-feishu-morning-desk-drawers.png)

### 场景 3：停用 → 模拟飞书令牌过期（`99991663`）→ 重新启用后的高优授权过期提醒
- **测试场景**：在界面点击 `停用飞书感知` 验证切换至 `飞书只读 · 已停用`，将合成 `mock-lark-cli` 切换为 `99991663 tenant_access_token expired`（退出码 1），点击 `启用飞书感知` 并刷新页面。
- **核验结果**：顶部切换为 `飞书只读 · 授权过期` 告警胶囊，紧急提醒条完整渲染 `授权过期 · 飞书只读感知登录已失效`、`99991663 tenant_access_token expired · 请重新登录飞书 lark-cli 后恢复任务/日程/群消息只读感知（仅只读，绝不自动外发）` 与完整不截断的 `立即处理` 按钮（零本地路径外显），状态条隐藏 `立即同步飞书` 并保留 `停用飞书感知`，下方「今日安排」同步显示 `飞书(授权过期)`。

![场景 3：飞书授权过期高优提醒与降级边界](./03-feishu-auth-expired-urgent.png)
