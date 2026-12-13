# Phase 6：五层全面看齐 L4 自主标准验收记录（Core + Desktop v0.3.139）

- **日期**：2026-12-14
- **测试隔离声明**：全部自动化测试、真实模型巡航探针与真浏览器 UI 实机验收均在独立临时目录和纯合成班级/学生测试资料上运行，**零读写、零污染老师真实数据与本机生产配置**。
- **发布范围**：严格限定 **Apple Silicon macOS (`platform=macos`)**；Windows/Linux 构建与安装验收保持暂停；零飞书改动。

---

## 1. 自动化测试与架构门禁

### Core（`edupi`）
| 检查项 | 结果 | 关键指标 |
|---|---|---|
| `npx tsc --noEmit` | PASS | 0 错误 |
| `npm run test:l5-engine` | PASS | **50/50**（6 suites，含 `test_l5_phase6_l4_alignment.mjs`） |
| 扩展 L5 专项回归（deep deliverables / hardening） | PASS | **2/2** |
| `npm run test:core-runtime-writer-c3` | PASS | `findings: 679`（**+0 新增写入点**），`bidirectional_matrix_equality: true`，`external_send: false` |
| `npm run check:core-runtime-manifest` | PASS | `component_manifest_hash: sha256:2e7593ef8f13fc75e01b47b840a99ef07d3a69ffa6da3a8fc9cf27ca90fddaad`（未变更） |
| `npm run test:package-boundaries` | PASS | **4/4** |

### Desktop（`edupi-desktop`）
| 检查项 | 结果 | 关键指标 |
|---|---|---|
| `npx tsc --noEmit` | PASS | 0 错误 |
| `npm run lint`（ESLint + `check:branding`） | PASS | 0 警告 / 0 错误 |
| `npm run security:audit` | PASS | 0 high / 0 critical |
| `lib/edupi-l5-daemon-supervisor.test.mjs` | PASS | **6/6** |
| `npm test` 全量单测 | PASS | **5,414 PASS / 0 FAIL / 78 skipped** |

---

## 2. 隔离真实模型端到端巡航探针（合成 8 人数学班）

- **运行方式**：只读解析本机模型路由（`cheap=group/coding-l1`，`strong=group/coding-l3`，`enableLlmCritic=true`），对 8 人合成班级数据执行完整 3 阶段 L5 巡航。
- **关键实测指标**：
  - 最终状态：`status: "suspended"`（严格守住 `external_send=false`、`fact_write=false` 审批门控）。
  - Step 1 侦察（`group/coding-l1`）：**16.8s、3,123 tokens、0 次 JSON 重试**（相较 `v0.3.138` 实机 67% 重试率大幅收敛）。
  - **真实原生 Tool-Calling 触发**：`group/coding-l1` 主动调用 `l5_load_full_skill`；`group/coding-l3` 主动调用 `l5_verify_stem_and_budget`。
  - **真实强模型与 LLM Critic 生效**：`exam_prep_review` 命中 `group/coding-l3` 强模型路径；LLM Critic（`group/coding-l1`）在 17.4s 完成独立评审。
  - **零死表验证**：`edupi_mastra_resources=1`（工作记忆 216 字符）、`edupi_l5_predictions=3`、`edupi_l5_affair_chains=2`、`edupi_mastra_spans=108`。
  - **Office 成品零工程水印收口**：初轮探针检出 PPTX/XLSX `docProps` 元数据仍含 `EduPi L5` 且汇总页露出英文类别枚举，已即刻清理为中文 `DELIVERABLE_LABEL_ZH` 与 `EduPi 教学助手`，并补强全 XML 部件断言通过复验。

---

## 3. 隔离真浏览器 UI 实机验收（1440×900）

- **隔离环境**：临时合成数据根目录 + 独立本地 L5 Daemon（`127.0.0.1:31391`，确定性模式预置 3 条已采纳历史成品、1 条自治升级提示、1 条待审技能提案与 2 个待确认成品包）+ 隔离 Next.js 服务（`127.0.0.1:31390`）。
- **网络与鉴权验证**：
  - `GET /api/edupi/l5-engine` → **HTTP 200 OK**
  - `GET /api/edupi/l5-engine?stream=1`（SSE 实时推送）→ **HTTP 200 OK**
  - `POST /api/edupi/l5-engine`（隐式 Diff 学习提交）→ **HTTP 200 OK**
  - `/api/edupi/l5-engine` 全程 **0 次 403 报错**。

### 场景 1：首页 L5 主舞台、顶部自治升级与待审技能横幅
- **验收要点**：`首页` 直接呈现宽版双列 `已为你备好（L5）` 舞台（不再藏于 390px 聊天弹层）；顶部直显「可升级自动建任务 · 考前复习单已连续采纳 3 次且 0 次略过」与「已从你的修改习惯中提炼 1 条脱敏教学技能提案」横幅；下方呈现跨周事务链与 2 张待确认成品卡（覆盖 8 名学生、Word/PPT/Excel 下载入口及防串档核验标记）。

![首页 L5 主舞台与顶部横幅](./01-home-l5-dashboard-stage.png)

### 场景 2：内联草稿编辑器与改写后「复制并记住改法」交互态
- **验收要点**：点击成品卡内「复制草稿」后就地展开 `<textarea>` 草稿编辑器；教师手动精简文案并改为分条行动清单后，主按钮实时切换为「复制并记住改法」，同时提供「仅复制」与「还原原稿」兜底选项。

![内联草稿编辑器与复制并记住改法按钮](./02-inline-draft-diff-editor.png)

### 场景 3：隐式 Diff 学习落库闭环与「历史成品包 (3)」抽屉展开
- **验收要点**：点击「复制并记住改法」后，接口返回 `200 OK` 并自动提炼出风格偏好规则「表达尽量精炼直给，缩短篇幅去掉冗余铺垫」，界面顶部即时弹出「已复制并记住改法（新增 1 条风格记忆，后续自动应用）」且「偏好记忆」计数从 0 增至 `1`；点击「历史成品包 (3)」后平滑展开 3 条历史已采纳成品包记录（含「预览」「重放」入口）。

![风格记忆实时递增与历史成品包抽屉](./03-diff-learned-and-history-drawer.png)
