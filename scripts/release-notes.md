EduPi Desktop 0.3.130，适用于 Apple Silicon Mac。

L5 主动就绪引擎全协议与交互闭环升级（Wave A）：补齐 `openai-completions`、`openai-responses`、`anthropic-messages` 与 `google-generative-ai` 四协议安全复用（含自定义 header 脱敏与 SSRF 防护），支持「修改意见」触发即刻重写并回读验真新版 `.docx`/`.md` 成品、主动就绪与任务看板联动及系统原生通知跳转，全程严格遵守 `external_send=false`、`fact_write=false` 与零 Core Main4 写盘。

真实外部感知融合与防抖巡航（Wave B）：只读接入本地智学网同步快照与记忆库（支持 14 天陈旧标记、跨满分制共同科目得分率归一与无标墓碑防复活），新增 `eventId` + payload 指纹幂等去重、1..50 批量入队、安静时段感知的 5 秒防抖事件驱动巡航、`0o600` 本地端点发现及飞书/钉钉入站消息零写盘回环转发（自动脱敏密钥），并在「已为你备好」展示克制的外部感知来源明细。

6 大高频教师交付物与离线语义风格记忆（Wave C）：在家长会包与教务帮扶表基础上新增考前薄弱点复习单、课前学情备课单、家长私信 1v1 温和回复草稿与零姓名脱敏班级周报（支持纯 JS OOXML `<w:tbl>` 表格与分节零姓名读回）；内置纯 JS + `node:sqlite` 中文字符二元组/BM25 离线语义风格记忆与按类别独立检索，支持「偏好记忆」抽屉查看/增删/遗忘与恢复屏蔽类别、一键本地复制草稿；强类型分桶确定性 GVR 严格隔离班级聚合统计、个人分数、分差方向与名次证据。

依赖安全加固：升级 `dompurify` 至 `3.5.1`（修复高危 `GHSA-hrxw-jjj6-2g2j` 与中危 `GHSA-qm7q-q8h9-jg8q`），更新已撤回的 Rust `pin-project-lite` 锁版本；npm 与 Rust 审计均清零。

固定 Core `72e0df3e365ddc8c9c7283e1a33df3caec13c0a4`。Windows 构建及验收继续按用户要求暂停。
