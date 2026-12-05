# EduPi 国内语音中继节点（阿里云 FC / 国内轻量机）

当主服务器（WorkClaw）位于新加坡等境外区域时，直连阿里云通义语音（`qwen-audio-3.0-tts-plus` / `qwen3-asr-flash`）会受跨境 RTT 影响（单次 TTS 约 8–11s）。
把本目录下 **零第三方依赖** 的 `server.py` 部署到国内节点（推荐 **阿里云函数计算 FC 3.0 广州/上海/杭州，每月含免费调用额度**，或任意 1C1G 国内轻量应用服务器），即可将国内 TTS/ASR 延迟降至 **~1–2 秒**。

## 快速部署（任选一种）

### 方式 A：阿里云函数计算 FC 3.0（推荐，按量几乎零成本）
1. 登录阿里云函数计算 FC 控制台，选择 **华东1（杭州）** 或 **华南1（广州）**，新建「Web 函数」，运行时选 **Python 3.10 / 3.12**。
2. 上传 `server.py`，启动命令填 `python3 server.py`，监听端口填 `9000`。
3. 在函数环境变量中设置一个随机鉴权密钥：
   - `CN_VOICE_PROXY_TOKEN=<随机32位密钥>`
4. 开启公网 HTTP 触发器（HTTPS），获得地址例如 `https://edupi-cn-voice-xxxx.cn-hangzhou.fcapp.run`。

### 方式 B：国内轻量服务器（systemd 常驻）
```bash
sudo cp server.py /usr/local/bin/edupi-cn-voice-relay.py
CN_VOICE_PROXY_TOKEN=<随机32位密钥> CN_RELAY_PORT=9000 python3 /usr/local/bin/edupi-cn-voice-relay.py
```
前端套一层 Caddy/Nginx HTTPS 反代即可。

## 在 WorkClaw 启用国内节点
编辑 WorkClaw 的 `/srv/edupi-supabase/supabase/.env`（并同步到 Edge Function 环境变量）：
```env
CN_VOICE_PROXY_URL=https://你的国内节点域名
CN_VOICE_PROXY_TOKEN=<与国内节点一致的密钥>
```
重启 `supabase_edge_runtime_edupi-desktop`、`edupi-doc-studio` 与 `edupi-voice-relay` 后立即生效；若国内节点临时不可达，系统会自动无感回退到直连/OpenAI 语音通道，不会中断服务。
