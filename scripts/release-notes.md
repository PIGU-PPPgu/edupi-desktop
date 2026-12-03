EduPi Desktop 0.3.128，适用于 Apple Silicon Mac。

EduPi Core v2 第二波能力升级：核心成品引擎补齐真实 `.xlsx`（座位表/分组表/成绩公式与公式防注入）与 16:9 `.pptx`（封面/要点/双栏/表格与讲者备注）生成，新增独立 `verify_artifact` 回读验真，形成 Word / Excel / PPT 真三件套闭环。

中小学数学与资料精度增强：SymPy 数学验算扩展支持方程组求解、不等式解集校验与分步推演逐行抓错（保留定义域与增根漏根检查），并修复 R04 中文全角冒号原文回切边界。

桌面端体验升级：「Core v2 内核与提前备好」控制面新增 6 套件（SymPy / OR-Tools / SciPy / Word / Excel / PPT）状态展示与固定白名单一键安装/补齐本地科学沙箱（支持缺失 `pip` 自愈、防并发冲突与外部 `EDUPI_PYTHON_BIN` 隔离保护），同步中文化全部新增数学验算与 Excel/PPT 生成动作标签。

依赖安全加固：npm 锁定 `ws@8.23.1` 与 `minimatch@11.0.10`，全仓高危漏洞清零。

固定 Core `2f89375c2a099f6d69c7175b62a817bf46a85f4d`（含 ADR-073 六包模块化架构与 ADR-074 Mastra L5 主动就绪引擎常驻闭环）。Windows 构建及验收继续按用户要求暂停。
