EduPi Desktop 0.3.127，适用于 Apple Silicon Mac。

全面升级至 EduPi Core v2（ADR-072）：桌面会话默认加载单一极简微内核 `./extensions/edupi_kernel.ts`（统一 Context Compiler + 8 个正交高杠杆教学/班务工具，聊天卡片、执行流程与后台进度全面中文化，上下文噪音下降 85%+，完整无截断加载 47+ 项教学技能协议）。

新增「Core v2 内核与提前备好」控制面：支持本地精准算力沙箱状态探测（SymPy / OR-Tools / SciPy / python-docx / openpyxl）、按校历 T-1 至 T-7 天分场景提前备稿开关与每日预算熔断、后台真实出稿与产物校验回挂至任务及校历抽屉，全程严格遵守 `external_send=false` 与 `fact_write=false`。

同步完成双栈依赖安全加固：npm 锁定 `cross-spawn@7.1.2`（修复 `GHSA-ghv9-86vm-4v8m`），Rust 升级 `cookie@0.18.3`（修复 `RUSTSEC-2026-0594`）。

固定 Core `8e7bc17011e3a6748c4075ad310ad7b71fd8cc75`。Windows 构建及验收继续按用户要求暂停。
