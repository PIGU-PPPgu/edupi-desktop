EduPi Desktop 0.3.136，适用于 Apple Silicon Mac。

L4/L5 后台稳定与思考模型容错升级（Core PR #502 + #503）：根治思考型模型（GLM / Qwen / DeepSeek / OpenRouter reasoning）因输出额度偏小导致的空回复、JSON 截断与 `AGENT_STREAM_ERROR` 巡航失败；单次输出上限放宽至 8192（仍严守周期与持久化日/月预算上限），补齐 `<think>` 剥离、尾逗号/换行修复、`step-1/3a/3b` 确定性兜底；同时解除 `core_runtime_cli_live.mjs` 对 R04 召回 15 秒硬截断（支持最高 60 秒配置）。

精准降噪与行政证明防误报（Core PR #502）：修复 `ambient_safety_policy.mjs` 对常规教务/体育缓免考医疗证明收缴通知触发 `diagnostic_language` 误升级的问题（对个人诊断与精神/发育疾病词保持 100% fail-closed）；新增确定性 `classifyMessageNoiseSilence` 静默过滤器，拦截家长纯致谢/周末问候与群内「收到/+1」接龙（含提问、截止日期或欺负/生病/隐私风险词绝不静默）。

打破巡航停摆与激活学习飞轮（Core PR #502 + Desktop 收口）：解除单条未审批 `suspended` 备好包阻断后续全新感知事件巡航的限制（上限 3 条并发待审批）；桌面端收口 `/api/edupi/l5-workspace` 与 `/api/edupi/l5-desk` 观测/反馈信号到本地 `l5-engine` 闭环，并在「已为你备好」收件箱新增 1 秒快捷反馈标签（更口语化 / 精简到 3 条 / 去掉官腔 / 此类少打扰）与历史风格命中提示。

3 类高频重活深度交付（Core PR #502）：家长会/班会 PPT 升级为 5+ 页含 45 分钟口语议程与家校协同行动清单的公开脱敏演示稿；教务跟进 Excel 升级为带自动统计已完成/未回执/完成率公式的追踪表，并配套家长群零姓名通知稿与班委截止前 2 小时催办清单；考前复习同步产出零姓名分层作业一键布置稿与讲评分钟统计表。

固定 Core `ee6921464737271854f24c1442960e15d06fc16b`（tree `be0aeb25`，PR #502 + #503，`desktop_bridge_port.mjs` 与 `runtime_schema_hash` 未变更）。Windows 与 Linux 构建继续按用户要求暂停。
