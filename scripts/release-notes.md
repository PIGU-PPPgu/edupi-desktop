EduPi Desktop 0.3.129，适用于 Apple Silicon Mac。

EduPi Core L5 主动就绪引擎上线（ADR-073 / ADR-074）：核心仓完成六包模块化架构升级，新增零原生依赖（`node:sqlite` + 纯 JS OOXML）Mastra L5 主动就绪引擎，支持校历与外部感知信号联合预判、周五下午测验静默抑制、自动偏好学习及结构化 Markdown + Word（`.docx`）就绪包产出，全程严格遵守 `external_send=false` 与 `fact_write=false`。

桌面端「已为你备好（L5）」闭环升级：支持随应用自动托管并热重启本地回环 L5 守护进程（按 `openai-completions` 协议安全复用教师双档模型配置并排除自定义 header/非兼容协议），内置待确认卡片、成品预览与 Word 安全打开/鉴权下载、偏好标签展示及执行 Trace 面板。

打包与安全加固：正式安装包内置单文件纯 JS `l5_daemon_host.bundle.mjs` 并在 staged 门禁阶段执行实机冒烟校验；全链路双层令牌鉴权与 4 轮独立对抗审查清零 P0/P1，npm 高危漏洞保持为 0。

固定 Core `73661d23cb569aaf60e249e4e095472ee5e0ff90`。Windows 构建及验收继续按用户要求暂停。
