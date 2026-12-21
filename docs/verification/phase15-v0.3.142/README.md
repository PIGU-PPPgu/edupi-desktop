# EduPi Desktop v0.3.142（macOS Apple Silicon）封版构建与隔离实机验收记录（2026-12-21）

## 1. 隔离与安全边界声明
- **工作区隔离**：使用独立隔离 worktree（分支 `feat/phase15-core-sync-v03142-20261221`，基于 `edupi-desktop origin/main` `63ee5416`），零触碰主工作区原有未提交文件。
- **数据与安装隔离**：构建产物保留在 `src-tauri/target/aarch64-apple-darwin/release/bundle/`，未覆盖 `/Applications/EduPi.app*`；运行态验收使用 `os.tmpdir()` 下临时目录（`data-root`、`state-root`、`agent-root`、`l5-state`）与临时回环端口（`127.0.0.1:0`，严禁占用 `30141`），全程零修改真实教师数据与账号配置。
- **边界守恒**：全链路严格保持 `external_send: false`、`fact_write: false`、Windows/Linux 构建继续按用户要求暂停、飞书桌面端接入归入下一阶段（Phase 16）独立交付。
- **本地签章与公证范围透明说明**：本次本地 Apple Silicon 构建采用与 `.github/workflows/preview-installers.yml` 一致的 `APPLE_SIGNING_IDENTITY="-"` 预览签章并通过 `codesign --verify --deep --strict` 校验；完整 Apple Developer ID 公证（notarize）、票据装订（staple）、Tauri Updater 签名与 `scripts/verify-macos-bundle-triad.sh` 需使用 GitHub Release CI 机密凭据（`APPLE_ID` / `APPLE_PASSWORD` / `TAURI_SIGNING_PRIVATE_KEY`），将在 PR 获批合入后按需由 `release.yml` 流水线执行。

---

## 2. Core 契约同步、构建产物与自动化门禁摘要
- **Core `main` 契约锁定**：全部 8 处 Core SHA 引用已同步锁定至合并后的 `PIGU-PPPgu/edupi` `main` `2b0c8ef1027b601591e48f8ce2057a4eeade6a54`（tree `fabc6c91`，含 PR #515；`desktop_bridge_port.mjs`、`runtime_schema_hash`、双组件清单与 C3 679 项写入器矩阵零漂移）。
- **桌面端版本升级**：`0.3.141` → `0.3.142`（同步更新 `src-tauri/pi-agent-desktop-package.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/resources/component-versions.json` 与 `scripts/release-notes.md`）。
- **静态与单元测试门禁**：
  - `npm run release:manifest && npm run release:verify`：`Verified EduPi Desktop 0.3.142, pi 1.0.2 (pinned), pi-web 0.8.7 (pinned)`。
  - `npx tsc --noEmit`：0 错误。
  - `npm run lint`（全仓库 ESLint + `check:branding`）：0 错误。
  - `node --test scripts/public-source-readiness.test.mjs`：**5/5 PASS**（同步清理历史验收文档中 1 处字面路径）。
  - 实核契约、Core v2、模板运行态与 Supabase 对齐测试（`EDUPI_CORE_ROOT` + `EDUPI_TEACHER_TEMPLATE_CORE_ROOT` 指向合并后 Core `2b0c8ef1`）：**62/62 PASS（0 skip）**。
  - 桌面端 L5 路由/组件/客户端/感知器/守护进程/桥接单测（6 个核心测试文件）：**53/53 PASS**。
  - `cargo metadata --locked --no-deps --manifest-path src-tauri/Cargo.toml`：通过。
- **macOS Apple Silicon（`aarch64-apple-darwin`）构建与成品验收**：
  - 使用纯静态链接 Node `v22.23.1` 执行 `npm run desktop:prepare` 与 `npx tauri build --target aarch64-apple-darwin --bundles app,dmg`。
  - 成品 `EduPi.app`（`829.09 MiB`）通过 `codesign --verify --deep --strict --verbose=2`，`Info.plist` 版本 `CFBundleShortVersionString = 0.3.142`，内置 `edupi-core-compat.json` 精准锁定 `2b0c8ef1027b601591e48f8ce2057a4eeade6a54`，内置 `l5_daemon_host.bundle.mjs`（`10,764,834 bytes`，`sha256:36c85ea4…`），内置 `Pi Agent Server.app/Contents/MacOS/node` 通过 `EDUPI_NODE_JIT_READY` 校验。
  - 成品 `EduPi_0.3.142_aarch64.dmg`（`233.71 MiB`，`SHA-256: 52add8fd8b78da017b5bd4528441d3a20b23d0115c21374711a4b1ec1982543e`）经只读挂载比对，`Info.plist`、`pi-agent-desktop` 与 `edupi-core-compat.json` 三项 SHA-256 与本地 `EduPi.app` 100% 逐字节一致。
  - 针对成品 `EduPi.app/Contents/Resources/resources` 直接执行全套 packaged runtime 校验：**`EDUPI_STAGED_RECURRING_E2=1 test:staged-desktop-runtime`（含 recurring E2）、`test:staged-ocr`、`test:staged-docx`、`test:staged-openconnector --managed`、`test:staged-schedule-conflicts-runtime`、`test:staged-schedule-occurrence-runtime`、`test:staged-uploaded-calendar-runtime`、`test:staged-feedback-runtime` 与 `runtime-model-host-files.test.mjs`（3/3）全部通过**。
  - 打包成品隔离 Playwright 实机验收（1440×900 Chromium，直接拉起成品内嵌 `Pi Agent Server.app/Contents/MacOS/node` + `desktop-server.cjs` + `l5_daemon_host.bundle.mjs`）：**`PHASE15_PACKAGED_V03142_SCREENSHOTS_PASS`**，`pageErrors = 0`，`/api/edupi/l5-engine` 响应全 `200 OK`，`core_commit = 2b0c8ef1`。

---

## 3. 打包成品实机运行截图与测试场景核验

### 场景 1：打包成品 `EduPi.app v0.3.142` 首页 L5 驾驶舱与双跨周事务链
- **测试场景**：直接启动打包成品内嵌的 `node`、`desktop-server.cjs`、`edupi-core`（`2b0c8ef1`）与 `l5_daemon_host.bundle.mjs`，在 `os.tmpdir()` 纯隔离合成九年级化学教学场景（含离子方程式月考讲评、公开发布脱敏周报、家长私信与群内纯知会噪声）中访问 `/?edupi=1&module=dashboard`。
- **核验结果**：首页「已为你备好（L5）」面板实时连接打包体守护进程，清晰呈现 `待确认 1`、2 条跨周事务链（周度家校节律链 + 九年级化学离子方程式与金属置换月考讲评跨周备考链）、`拦截 1 条噪音`、`防串档已核验`、`审校通过` 与完整操作栏（`采纳`/`修改意见`/`带入对话`/`重放`/`忽略`/`永久静默此类`）。

![场景 1：打包成品 EduPi v0.3.142 首页 L5 驾驶舱与跨周事务链](./01-packaged-v03142-home-l5-cockpit.png)

### 场景 2：展开 VoI 决策依据抽屉、Phase 14 纯知会噪音静音实证与可复制家长私信草稿
- **测试场景**：在打包成品首页点击展开「决策依据与顺延 (4)」与「复制 · 回复 林子涵家长」可编辑草稿面板。
- **核验结果**：「为什么现在推荐 (3)」列出 3 项备好交付物及紧迫/置信度；「已自动拦截噪音 (1)」实时展示 Phase 14 群内纯知会静音器拦截 `p15-msg-noise`（`群内纯知会/免回复温馨提示，静默不打扰`）；下方可复制草稿框展示温和具体的离子方程式学习建议并标注 `绝未自动外发` 及 `复制并记入偏好` 按钮。

![场景 2：打包成品 VoI 决策依据抽屉、纯知会噪音拦截与家长私信草稿](./02-packaged-v03142-drafts-and-voi.png)

### 场景 3：设置 → 自动运行 → Core 自主闭环面板实证 `2b0c8ef1` 契约同步
- **测试场景**：点击左侧「设置」进入「自动运行」，滚动至「Core 自主闭环」卡片核对打包成品加载的 Core v2 内核版本与本地精准算力沙箱标识。
- **核验结果**：卡片完整加载，标题与沙箱区明确显示 `本地精准算力沙箱（2b0c8ef1）`、Core v2 工具计数及 `仅在本地执行，不自动外发` 边界提示，与打包体 `/api/edupi/core-v2` 返回的 `2b0c8ef1027b601591e48f8ce2057a4eeade6a54` 完全一致。

![场景 3：打包成品设置页自动运行与 Core 自主闭环（2b0c8ef1）](./03-packaged-v03142-admin-core-2b0c8ef1.png)
