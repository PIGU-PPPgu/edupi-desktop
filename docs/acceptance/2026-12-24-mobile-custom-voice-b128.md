# M142 · EduPi 手机版 Build 128：自定义实时语音双工模型与三处显眼入口验收记录

- **日期**：2026-12-24
- **分支 / 工作区**：`codex/mobile-rebuild-20261122`（`PR #639`）
- **测试资料**：100% 隔离 Mock 配置数据（`wss://dashscope.aliyuncs.com/api-ws/v1/realtime`、`qwen-omni-turbo-realtime`、掩码密钥 `sk-b••••91f2`），未触碰任何老师真实数据。

## 1. 解决的核心痛点
1. **找不到实时语音切换入口**：新增三处显眼入口——设置页「小派助手与自动帮忙」二级首屏行、云端 AI 模型与密钥页电光紫直达卡片、实时通话页顶栏模型切换胶囊与通话内一键直达。
2. **无法自定义实时语音双工模型**：完整支持「自定义实时双工模型（`custom`）」，覆盖 **4 种双工协议**（`openai-ga`、`qwen-omni-native` 阿里云百炼原生音频直出、`openai-beta` 第三方兼容网关、`qwen-text-tts` 通义文字实时 + 热池流式 TTS）与 **4 套一键填表模板**。
3. **安全存储与连通性自检**：
   - 复用 `workspace_ai_settings.saved_profiles["__voice_realtime__"]` 实现**零数据库迁移**，自定义 API Key 全程云端 **AES-256-GCM** 加密落盘，客户端仅展示脱敏掩码；更换服务域名时强制要求重输 API Key；保存文本 AI 模型配置时不覆盖语音配置。
   - 云端 Edge 与语音中继均执行严格 **`wss://` + 公网 DNS 解析防 SSRF 校验**（含 DNS-Rebinding IP 固定直连 + TLS SNI 校验，拒绝环回/内网/CGNAT/Docker 网桥地址）。
   - 新增鉴权后 `POST /voice-realtime/test-realtime` **一键测速连通**接口（不扣配额），实测上游握手与 `session.updated` 耗时，对不支持 `tools` 的自定义模型自动兼容降级。

## 2. 实际运行真代码渲染验收截图（2× Retina）

### 场景 A · 浅色模式（电光紫 `pi_planet`）：三处入口总览 + 自定义实时双工配置抽屉
> 测试场景：隔离配置状态为 `active_provider = 'custom'`、`protocol = 'qwen-omni-native'`、`model_id = 'qwen-omni-turbo-realtime'`、`voice = 'Cherry'`、加密掩码 `sk-b••••91f2`，左侧展示设置页一级行、AI 模型页直达卡与通话顶栏模型胶囊，右侧展示完整自定义表单、一键模板、协议选择、测速成功条与吸底操作栏。

![浅色模式三处入口与自定义实时双工配置抽屉](./assets/2026-12-24-custom-voice-b128-light.png)

### 场景 B · 深色模式（深炭护眼 + 电光紫 `#8B5CF6`）：自定义实时双工配置抽屉
> 测试场景：同一隔离配置切换至深炭护眼模式，核验电光紫主色、选中态高亮边框、输入框对比度、绿色测速成功反馈条及吸底双按钮层级。

![深色模式自定义实时双工配置抽屉](./assets/2026-12-24-custom-voice-b128-dark.png)

## 3. 自动化与运行验证结果
- `scripts/m142-custom-voice-duplex.test.mjs`：通过（覆盖 17 类 SSRF 拦截矩阵、URL 拼接、4 种协议载荷、Mock 上游降级重试、Edge 契约与三处移动端入口）
- `scripts/m138-voice-failover-and-asr.test.mjs`：通过（5/5）
- `scripts/b20-realtime-ws-test.mjs`：通过（4/4，已扩展覆盖 4 档引擎含 `custom` 与自定义音色透传）
- `scripts/b21-voice-tools-and-models-test.mjs`：通过（3/3）
- `deno check security-guards.ts crypto-quota.ts` + AES-256-GCM / `authorizeAndConsumeVoiceCall` / `validateSafeExternalWssUrl` 运行时测试：通过
- `mobile`: `npx tsc --noEmit` 与 `npx eslint --max-warnings=0`：零报错零警告通过
- `python3 -m py_compile scripts/edupi-voice-relay.py`：通过

## 4. WorkClaw 生产部署与 TestFlight 发版回执
- **WorkClaw `edupi-mobile-chat`（Edge Function）**：部署 4 个文件（零基线漂移），`supabase_edge_runtime_edupi-desktop`（Deno v2.1.4）零报错重启，`GET /functions/v1/edupi-mobile-chat` 正常响应鉴权拦截（`HTTP 401`）。
- **WorkClaw `edupi-voice-relay.service`**：SHA256 `4f5340e959d81ff2...`，服务状态 `active`，`GET /voice-realtime` 返回 `custom_realtime_duplex`、`test_realtime_probe` 与 `qwen_tts_hot_slots: {"longanqian": 2}`；`POST /voice-realtime/test-realtime` 无凭证请求返回 `HTTP 401`。
- **iOS TestFlight 发版**：`./scripts/ios-testflight-upload.sh` 成功完成归档、签名校验与上传（`TESTFLIGHT_UPLOAD_SUCCEEDED=1.0.0 (128)`，耗时 6m32s）。

