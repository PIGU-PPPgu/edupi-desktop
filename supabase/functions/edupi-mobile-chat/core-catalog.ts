// Auto-extracted from pinned EduPi Core v2 commit 9c67223261752abe9d041a84d5d4fbd73081f18c
// (PIGU-PPPgu/edupi main PR #513 + #514: Phase 10 Layer-2 memory/BKT/skill & Layer-3 planning/VoI/chain overhaul, and Phase 11 Layer-4 deliverables, typed GVR/chem-physics gates, strict OOXML & /inbox contract)
// Contains all 47 Core teaching skills, 5 official Core capability packages, 1 core extension (8 tools), 6 modular packages, and 5 Core engines.

export const PINNED_CORE_COMMIT = "9c67223261752abe9d041a84d5d4fbd73081f18c";
export const CORE_RUNTIME_EXTENSIONS_COUNT = 1;

export const CORE_V2_ARCHITECTURE = {
  adr: "ADR-073",
  microkernel_extension: "./extensions/edupi_kernel.ts",
  configured_extensions: 1,
  modular_packages: [
    "agent-protocol",
    "kernel",
    "l5-workspace",
    "pedagogy",
    "swarm-rsi",
    "web-intel",
  ] as const,
  microkernel_tools: [
    "edu_context_load",
    "edu_math_verify",
    "edu_class_diagnose",
    "edu_class_optimize",
    "edu_verify_and_repair",
    "edu_artifact_deliver",
    "edu_web_research",
    "edu_memory_and_rsi",
  ],
  context_hooks: 1,
  skill_protocol_mode: "full_untruncated_idf",
  canonical_trigger_tags: true,
  gvr_dual_speed: true,
  multi_subject_g2_followup: true,
  g2_subject_max_length: 64,
  g2_blocked_subjects: ["administration"] as const,
  anticipatory_lead_days_range: [1, 7] as const,
  external_send: false as const,
} as const;

export interface CoreAutonomousEngineSpec {
  id: "pedagogical_algorithms" | "gvr_anticipatory_engine" | "web_intelligence" | "l5_workspace" | "rsi_engine";
  title: string;
  tier: "Core v2" | "L4-W" | "L5" | "RSI v2.1";
  summary: string;
  rpc_operations: string[];
  default_opt_in?: boolean;
  external_send: false;
  fact_write: false;
}

export const CORE_AUTONOMOUS_ENGINES: readonly CoreAutonomousEngineSpec[] = [
  {
    id: "pedagogical_algorithms",
    title: "教学精准算力",
    tier: "Core v2",
    summary: "理科方程与试卷分值课时精确核验、班级知识薄弱点溯源、约束排座与均衡分组，容易算错的环节交给算法核准。",
    rpc_operations: ["edu_math_verify", "edu_class_diagnose", "edu_class_optimize"],
    external_send: false,
    fact_write: false,
  },
  {
    id: "gvr_anticipatory_engine",
    title: "自动核验与提前备好",
    tier: "Core v2",
    summary: "日常对话轻快秒回；遇学生评语、家校沟通和试卷任务自动核查防串档与数据误差，并按校历提前 1–7 天备好待审文档。",
    rpc_operations: ["edu_verify_and_repair", "edu_artifact_deliver"],
    external_send: false,
    fact_write: false,
  },
  {
    id: "web_intelligence",
    title: "合规公网教研情报",
    tier: "L4-W",
    summary: "遵守 HTTPS 与 robots.txt 礼貌采集课标/教研资料并解析官方附件，需教师确认后再晋升为备课参考。",
    rpc_operations: ["web_intel_read", "web_intel_collect", "web_intel_review", "web_intel_promote"],
    external_send: false,
    fact_write: false,
  },
  {
    id: "l5_workspace",
    title: "主动工作区",
    tier: "L5",
    summary: "跨领域显著性抑制与预测误差校准，支持静默时段保护与拒收自动降噪。",
    rpc_operations: ["l5_workspace_read", "l5_workspace_cycle", "l5_workspace_feedback"],
    external_send: false,
    fact_write: false,
  },
  {
    id: "rsi_engine",
    title: "自主演进与动态技能",
    tier: "RSI v2.1",
    summary: "基于实时遥测演化动态技能与参数；对话反馈蒸馏默认关闭，仅在教师显式同意后本地脱敏运行且支持一键撤回清除。",
    rpc_operations: [
      "rsi_consent_read",
      "rsi_consent_update",
      "rsi_conversation_distill",
      "rsi_status_read",
      "rsi_skills_read",
      "rsi_cycle_run",
      "rsi_candidate_promote",
      "rsi_candidate_rollback",
    ],
    default_opt_in: false,
    external_send: false,
    fact_write: false,
  },
] as const;

export interface CoreSkillSpec {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  guide: string;
  trigger_tags?: readonly string[];
  triggers?: readonly string[];
}

export interface CoreCapabilityPackageSpec {
  package_dir: string;
  capability_id: string;
  capability_version: string;
  title: string;
  domain: string;
  risk_level: string;
  review_policy: string;
  cancellation_policy: string;
  external_policy: string;
  requires_evidence: boolean;
  allowed_fact_kinds: string[];
  allowed_predicates: string[];
  allowed_material_kinds: string[];
  deliverables: Array<{ key: string; title: string; type: string }>;
  permissions: { fact_write: boolean; external_send: boolean };
}

export const CORE_CAPABILITY_PACKAGES: readonly CoreCapabilityPackageSpec[] = [
  {
    "capability_id": "calendar_administration_evidence_package",
    "capability_version": "1.0.0",
    "title": "校历行政证据包",
    "domain": "calendar_administration",
    "risk_level": "low",
    "review_policy": "teacher_required",
    "cancellation_policy": "source_or_authority_change",
    "external_policy": "draft_only",
    "requires_evidence": true,
    "allowed_fact_kinds": [
      "evidence",
      "general",
      "academic"
    ],
    "allowed_predicates": [
      "admin.deadline",
      "admin.submission",
      "admin.meeting",
      "admin.confirmation"
    ],
    "allowed_material_kinds": [
      "admin_record",
      "meeting_pack",
      "official_notice"
    ],
    "deliverables": [
      {
        "key": "evidence_package",
        "title": "行政证据包",
        "type": "markdown"
      },
      {
        "key": "gaps",
        "title": "材料缺口清单",
        "type": "markdown"
      },
      {
        "key": "internal_draft",
        "title": "内部行政草稿",
        "type": "markdown"
      }
    ],
    "permissions": {
      "fact_write": false,
      "external_send": false
    },
    "package_dir": "calendar-administration-package-v1"
  },
  {
    "capability_id": "lesson_reflection_internal_draft",
    "capability_version": "1.0.0",
    "title": "课后复盘草稿",
    "domain": "lesson_reflection",
    "risk_level": "medium",
    "review_policy": "teacher_required",
    "cancellation_policy": "source_or_authority_change",
    "external_policy": "draft_only",
    "requires_evidence": true,
    "allowed_fact_kinds": [
      "evidence",
      "general",
      "academic"
    ],
    "allowed_predicates": [
      "lesson.observation",
      "lesson.statistic",
      "lesson.feedback",
      "lesson.outcome",
      "lesson.review"
    ],
    "allowed_material_kinds": [
      "preparation_artifact",
      "lesson_note",
      "review_receipt"
    ],
    "deliverables": [
      {
        "key": "evidence_summary",
        "title": "课后证据摘要",
        "type": "markdown"
      },
      {
        "key": "reflection_draft",
        "title": "课后复盘草稿",
        "type": "markdown"
      },
      {
        "key": "next_lesson_adjustments",
        "title": "下次课调整候选",
        "type": "markdown"
      }
    ],
    "permissions": {
      "fact_write": false,
      "external_send": false
    },
    "package_dir": "lesson-reflection-v1"
  },
  {
    "capability_id": "parent_communication_internal_draft",
    "capability_version": "1.0.0",
    "title": "家长沟通草稿",
    "domain": "parent_communication",
    "risk_level": "medium",
    "review_policy": "teacher_required",
    "cancellation_policy": "source_or_authority_change",
    "external_policy": "draft_only",
    "requires_evidence": true,
    "allowed_fact_kinds": [
      "evidence",
      "general",
      "academic"
    ],
    "allowed_predicates": [
      "communication.recipient_confirmed",
      "communication.question_recipient_confirmed",
      "communication.fact",
      "communication.teacher_action",
      "communication.parent_question",
      "communication.review"
    ],
    "allowed_material_kinds": [
      "accepted_fact_summary",
      "communication_context",
      "review_receipt"
    ],
    "deliverables": [
      {
        "key": "recipient_card",
        "title": "沟通对象核对卡",
        "type": "markdown"
      },
      {
        "key": "message_draft",
        "title": "家长沟通草稿",
        "type": "markdown"
      },
      {
        "key": "send_checklist",
        "title": "发送前确认清单",
        "type": "markdown"
      }
    ],
    "permissions": {
      "fact_write": false,
      "external_send": false
    },
    "package_dir": "parent-communication-v1"
  },
  {
    "capability_id": "safety_education_term_summary",
    "capability_version": "1.0.0",
    "title": "安全教育工作总结",
    "domain": "safety_privacy",
    "risk_level": "medium",
    "review_policy": "teacher_required",
    "cancellation_policy": "source_or_authority_change",
    "external_policy": "draft_only",
    "requires_evidence": true,
    "allowed_fact_kinds": [
      "evidence",
      "general",
      "safety"
    ],
    "allowed_predicates": [
      "safety.class_meeting",
      "safety.holiday_reminder",
      "safety.parent_ack"
    ],
    "allowed_material_kinds": [
      "safety_record"
    ],
    "deliverables": [
      {
        "key": "summary",
        "title": "安全教育工作总结",
        "type": "markdown"
      },
      {
        "key": "gaps",
        "title": "材料缺口清单",
        "type": "markdown"
      }
    ],
    "permissions": {
      "fact_write": false,
      "external_send": false
    },
    "package_dir": "safety-education-summary-v1"
  },
  {
    "capability_id": "web_curriculum_intelligence_digest",
    "capability_version": "1.0.0",
    "title": "合规公网教研与资讯摘要",
    "domain": "teaching_preparation",
    "risk_level": "low",
    "review_policy": "teacher_required",
    "cancellation_policy": "source_or_authority_change",
    "external_policy": "draft_only",
    "requires_evidence": true,
    "allowed_fact_kinds": [
      "evidence",
      "general",
      "academic"
    ],
    "allowed_predicates": [
      "teaching.priority",
      "lesson.topic",
      "web.source_reference"
    ],
    "allowed_material_kinds": [
      "web_reference_card",
      "lesson_plan",
      "official_notice"
    ],
    "deliverables": [
      {
        "key": "digest",
        "title": "合规公网教研摘要",
        "type": "markdown"
      },
      {
        "key": "references",
        "title": "来源核验清单",
        "type": "markdown"
      }
    ],
    "permissions": {
      "fact_write": false,
      "external_send": false
    },
    "package_dir": "web-curriculum-intel-v1"
  }
] as const;

export const CORE_TEACHING_SKILLS: readonly CoreSkillSpec[] = [
  {
    "id": "01-parent-daily-notice",
    "name": "场景 01｜家长群日常通知",
    "slug": "01-parent-daily-notice",
    "category": "家校沟通",
    "description": ">-",
    "guide": "# 场景 01｜家长群日常通知\n\n> 当明天有升旗、活动、调课、集合等需要统一通知时；当需要把老师口头信息整理成清晰文案时；当需要在正式版、简洁版之间切换时；\n\n# 场景 01｜家长群日常通知\n\n## 场景目标\n快速生成适合家长群发送的日常通知，包括着装提醒、集合时间、材料准备、作业提醒、普通班务通知。\n\n## 适用时机\n- 明天有升旗、活动、调课、集合等需要统一通知时\n- 需要把老师口头信息整理成清晰文案时\n- 需要在正式版、简洁版之间切换时\n\n不适合：\n- 涉及处分、冲突、隐私问题的个别沟通\n- 需要单独私聊某位家长的敏感情况\n\n## 输入\n### 必填\n- 事项名称\n- 时间\n- 执行动作 / 要求\n\n### 可选\n- 地点\n- 对象\n- 截止时间\n- 注意事项\n- 语气偏好（正式 / 简洁 / 温和）\n\n### 缺失时默认处理\n- 未给地点：不强行补充\n- 未给语气：默认“正式、简洁”\n- 未给对象：默认按班级家长群口径输出\n\n## 输出\n默认输出：\n- 1 条可直接复制的家长群通知\n\n可选输出：\n- 更正式版\n- 更简洁版\n- 需要回执确认版\n\n## 推荐语气\n- 正式\n- 简洁\n- 温和\n- 明确\n\n## 文件说明\n- `templates.md`：通知类标准模板\n- `examples/`：脱敏输入输出样例\n\n## 直接给 AI 的说法\n- 帮我写一个明天升旗穿校服的家长群通知\n- 帮我把这段通知改得更简洁正式\n- 帮我出一个需要家长回复“收到”的版本\n\n## 注意事项\n- 默认先生成草稿，不直接外发\n- 一条通知尽量只说一件主事\n- 涉及截止时间时，尽量前置\n- 不包含真实学生隐私与联系方式\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "02-parent-1on1-message",
    "name": "场景 02｜一对一家长沟通",
    "slug": "02-parent-1on1-message",
    "category": "家校沟通",
    "description": ">-",
    "guide": "# 场景 02｜一对一家长沟通\n\n> 当需要私聊某位家长反馈学生表现时；当需要说明近期问题并寻求家校配合时；当需要就一次事件进行温和沟通时；\n\n# 场景 02｜一对一家长沟通\n\n## 场景目标\n帮助老师起草发给单个家长的沟通信息，兼顾客观说明、合作语气与可执行建议，适用于日常反馈、问题提醒、进步反馈与后续约定。\n\n## 适用时机\n- 需要私聊某位家长反馈学生表现时\n- 需要说明近期问题并寻求家校配合时\n- 需要就一次事件进行温和沟通时\n- 需要向家长反馈学生进步时\n\n不适合：\n- 未核实事实的敏感指控\n- 涉及严重处分、校园安全事故的正式定责文本\n- 情绪化争执场景\n\n## 输入\n### 必填\n- 学生情况 / 事件概述\n- 想传达的核心信息\n- 希望家长配合的动作\n\n### 可选\n- 时间范围\n- 老师观察到的具体表现\n- 已采取措施\n- 后续建议\n- 沟通语气（温和 / 正式 / 直接）\n\n### 缺失时默认处理\n- 未给语气：默认温和、专业\n- 未给建议：至少给 1 条可执行配合建议\n- 未给背景：先按日常家校沟通生成，不擅自升级为严重问题\n\n## 输出\n默认输出：\n- 1 条可直接发送给单个家长的沟通稿\n\n可选输出：\n- 更温和版\n- 更正式版\n- 电话沟通提纲版\n\n## 推荐语气\n- 温和\n- 客观\n- 合作式\n- 明确\n\n## 文件说明\n- `templates.md`：一对一家长沟通模板\n- `examples/`：脱敏输入输出样例\n\n## 直接给 AI 的说法\n- 帮我写一条发给小明妈妈的沟通消息\n- 帮我把这段对家长的话改得更委婉一点\n- 帮我整理成电话沟通提纲\n\n## 注意事项\n- 先说观察到的事实，再说建议\n- 少用指责句，多用合作句式\n- 不夸大，不贴标签\n- 默认不包含学生隐私以外的他人信息\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "03-student-comments",
    "name": "场景 03｜学生期末评语 / 阶段评语",
    "slug": "03-student-comments",
    "category": "学情评价",
    "description": ">-",
    "guide": "# 场景 03｜学生期末评语 / 阶段评语\n\n> 当期末需要批量写学生评语时；当阶段性反馈学生表现时；当需要把零散观察整理成完整评语时；\n\n# 场景 03｜学生期末评语 / 阶段评语\n\n## 场景目标\n根据学生的优点、问题、进步点和建议，生成自然、克制、可交付的评语，适用于期末评语、阶段评语、成长寄语等场景。\n\n## 适用时机\n- 期末需要批量写学生评语时\n- 阶段性反馈学生表现时\n- 需要把零散观察整理成完整评语时\n\n不适合：\n- 使用空泛套话代替真实观察\n- 写含有羞辱、标签化、定性过重的评价\n- 在信息明显不足时强行写得很具体\n\n## 输入\n### 必填\n- 学生优点\n- 需要改进的地方\n\n### 可选\n- 进步点\n- 老师期望\n- 字数风格（简短 / 标准 / 温暖）\n- 对象（学生本人 / 家长视角）\n\n### 缺失时默认处理\n- 未给字数：默认标准长度\n- 未给对象：默认面向学生与家长都可接受的中性写法\n- 未给进步点：不虚构，只保留优点与建议\n\n## 输出\n默认输出：\n- 1 段可直接使用的评语\n\n可选输出：\n- 更温暖版\n- 更简洁版\n- 批量统一风格版\n\n## 推荐语气\n- 真诚\n- 克制\n- 正向\n- 有具体感\n\n## 文件说明\n- `templates.md`：评语模板\n- `examples/`：脱敏输入输出样例\n\n## 直接给 AI 的说法\n- 帮我给小明写一段期末评语\n- 这段评语太空了，帮我写得更自然一些\n- 帮我统一成全班同一风格\n\n## 注意事项\n- 优点和建议都要落地，不要只堆好词\n- 少用绝对化措辞\n- 不写羞辱性表达\n- 默认保持可公开交付的分寸\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "04-grade-analysis-summary",
    "name": "场景 04｜成绩分析结论输出",
    "slug": "04-grade-analysis-summary",
    "category": "学情评价",
    "description": ">-",
    "guide": "# 场景 04｜成绩分析结论输出\n\n> 当一次考试后需要快速形成班级分析；当需要找出进步最大、退步明显、重点关注学生时；当需要把数据结论转换成文字报告时；\n\n# 场景 04｜成绩分析结论输出\n\n## 场景目标\n把原始成绩、排名、进步退步情况整理成老师能快速阅读的结论稿，便于班级复盘、重点学生识别、家长会准备与后续跟进。\n\n## 适用时机\n- 一次考试后需要快速形成班级分析\n- 需要找出进步最大、退步明显、重点关注学生时\n- 需要把数据结论转换成文字报告时\n\n不适合：\n- 数据明显缺失或口径不一致但仍强行下结论\n- 用公开文本暴露学生隐私\n- 用一次成绩给学生贴长期标签\n\n## 输入\n### 必填\n- 成绩数据 / 汇总结果\n- 分析目标（班级整体 / 重点学生 / 进退步 / 学科对比）\n\n### 可选\n- 班级平均分\n- 及格率 / 优秀率\n- 上次考试对比数据\n- 重点关注名单\n- 输出风格（简版 / 标准 / 汇报版）\n\n### 缺失时默认处理\n- 没有对比数据：只做本次横向结论\n- 没有统计指标：以已有数据为准，不虚构数字\n- 没有风格要求：默认标准结论稿\n\n## 输出\n默认输出：\n- 1 份成绩分析结论稿\n\n可选输出：\n- 班级整体总结\n- 重点学生名单与建议\n- 家长会可用版本\n- 年级组汇报版\n\n## 推荐语气\n- 客观\n- 聚焦结论\n- 少空话\n- 可执行\n\n## 文件说明\n- `templates.md`：成绩分析结论模板\n- `examples/`：脱敏输入输出样例\n\n## 直接给 AI 的说法\n- 帮我把这次月考成绩整理成班级分析\n- 找出这次考试重点关注学生\n- 帮我出一个家长会能用的成绩总结\n\n## 注意事项\n- 结论与数据要一致\n- 不把偶发成绩波动直接上升为能力定性\n- 涉及个人数据时优先脱敏\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "05-parent-meeting-outline",
    "name": "场景 05｜家长会发言提纲",
    "slug": "05-parent-meeting-outline",
    "category": "家校沟通",
    "description": ">-",
    "guide": "# 场景 05｜家长会发言提纲\n\n> 当班级家长会前准备发言提纲时；当需要把零散观察整理成可讲的结构时；当需要区分简版与完整发言版时；\n\n# 场景 05｜家长会发言提纲\n\n## 场景目标\n帮助老师快速生成适合家长会使用的发言提纲，覆盖班级整体情况、学习表现、行为习惯、家校配合建议与后续重点。\n\n## 适用时机\n- 班级家长会前准备发言提纲时\n- 需要把零散观察整理成可讲的结构时\n- 需要区分简版与完整发言版时\n\n不适合：\n- 直接公开单个学生隐私情况\n- 代替正式制度性通知\n- 把尚未核实的问题公开讲述\n\n## 输入\n### 必填\n- 家长会主题\n- 本阶段班级整体情况\n\n### 可选\n- 学习情况\n- 行为习惯情况\n- 需要家长配合的重点\n- 后续工作计划\n- 发言时长（3 分钟 / 5 分钟 / 10 分钟）\n\n### 缺失时默认处理\n- 未给时长：默认 5 分钟标准提纲\n- 未给结构：默认“整体情况—问题—建议—结语”\n- 未给配合重点：至少补 2 条家校合作建议\n\n## 输出\n默认输出：\n- 1 份家长会发言提纲\n\n可选输出：\n- 可直接照读版\n- PPT 提纲版\n- 更简洁版\n\n## 推荐语气\n- 稳重\n- 有条理\n- 鼓励合作\n- 不制造焦虑\n\n## 文件说明\n- `templates.md`：家长会提纲模板\n- `examples/`：脱敏输入输出样例\n\n## 直接给 AI 的说法\n- 帮我写一份家长会发言提纲\n- 帮我压缩成 3 分钟版本\n- 帮我做成 PPT 提纲结构\n\n## 注意事项\n- 先讲整体，不点名批评\n- 问题与建议要配套\n- 家校配合建议要具体，不要只喊口号\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "06-weekly-class-plan",
    "name": "场景 06｜班级周计划 / 班务提醒",
    "slug": "06-weekly-class-plan",
    "category": "计划周报",
    "description": ">-",
    "guide": "# 场景 06｜班级周计划 / 班务提醒\n\n> 当每周前统一梳理班务工作时；当需要给自己或搭班老师整理本周重点时；当需要把班会、值日、收缴、活动等事项排进周计划时；\n\n# 场景 06｜班级周计划 / 班务提醒\n\n## 场景目标\n帮助老师把一周内的重点工作、每日安排和待办事项整理成清晰的班级周计划或班务提醒，便于执行和追踪。\n\n## 适用时机\n- 每周前统一梳理班务工作时\n- 需要给自己或搭班老师整理本周重点时\n- 需要把班会、值日、收缴、活动等事项排进周计划时\n\n不适合：\n- 需要精确到分钟级的复杂排班\n- 替代正式校务日历系统\n\n## 输入\n### 必填\n- 时间范围\n- 本周重点事项\n\n### 可选\n- 每日安排\n- 截止事项\n- 班级活动\n- 需要提醒的对象\n- 输出风格（清单式 / 日历式 / 简版）\n\n### 缺失时默认处理\n- 未给每日安排：按重点事项生成周清单\n- 未给风格：默认清单式\n- 未给对象：默认老师自用班务提醒口径\n\n## 输出\n默认输出：\n- 1 份班级周计划 / 班务提醒清单\n\n可选输出：\n- 按天拆分版\n- 家长群可发送版\n- 教师内部协作版\n\n## 推荐语气\n- 清楚\n- 执行导向\n- 简洁\n\n## 文件说明\n- `templates.md`：周计划模板\n- `examples/`：脱敏输入输出样例\n\n## 直接给 AI 的说法\n- 帮我整理下周班级周计划\n- 按周一到周五帮我拆开\n- 帮我做成可发给搭班老师的版本\n\n## 注意事项\n- 重点事项不超过 3-5 个\n- 截止时间尽量写明确\n- 可执行优先于好看\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "07-conversation-record",
    "name": "场景 07｜谈话记录",
    "slug": "07-conversation-record",
    "category": "育人跟进",
    "description": ">-",
    "guide": "# 场景 07｜谈话记录\n\n> 当刚完成一次学生谈话后；当需要记录问题处理过程时；当需要沉淀后续跟进计划时；\n\n# 场景 07｜谈话记录\n\n## 场景目标\n把老师对学生的谈话情况整理成可追踪、可回顾、可后续跟进的结构化记录，便于持续观察和期末汇总。\n\n## 适用时机\n- 刚完成一次学生谈话后\n- 需要记录问题处理过程时\n- 需要沉淀后续跟进计划时\n\n不适合：\n- 公开传播\n- 记录未经核实的主观判断\n- 作为处分决定的唯一依据\n\n## 输入\n### 必填\n- 谈话时间\n- 谈话对象\n- 谈话背景\n- 谈话内容摘要\n\n### 可选\n- 地点\n- 参与人员\n- 学生情绪状态\n- 已达成约定\n- 跟进计划\n\n### 缺失时默认处理\n- 未给地点：可留空\n- 未给情绪状态：不强行推断\n- 未给跟进计划：提示补充后续动作\n\n## 输出\n默认输出：\n- 1 条结构化谈话记录\n\n可选输出：\n- 简版谈话摘要\n- 后续跟进清单\n- 可纳入学生成长档案的记录稿\n\n## 推荐语气\n- 客观\n- 克制\n- 清晰\n- 可追踪\n\n## 文件说明\n- `templates.md`：谈话记录标准模板\n- `examples/`：脱敏输入输出样例\n\n## 直接给 AI 的说法\n- 帮我整理今天和小明的谈话记录\n- 把这段谈话内容变成结构化存档格式\n- 帮我补一个后续跟进计划\n\n## 注意事项\n- 以客观描述为主，不写情绪化定性\n- 不夸大，不脑补\n- 默认用于内部记录，不直接外发\n- 涉及敏感问题时要谨慎措辞\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "08-incident-report",
    "name": "场景 08｜突发事件上报 / 情况说明",
    "slug": "08-incident-report",
    "category": "育人跟进",
    "description": ">-",
    "guide": "# 场景 08｜突发事件上报 / 情况说明\n\n> 当班级内发生突发小事件需要留痕时；当需要向年级组 / 学校做简要情况说明时；当需要先形成处理经过底稿，再决定是否对外沟通时；\n\n# 场景 08｜突发事件上报 / 情况说明\n\n## 场景目标\n帮助老师把突发事件、学生异常情况或处理经过整理成客观、克制、可留档的情况说明，适用于内部上报、后续记录或家校沟通前的底稿准备。\n\n## 适用时机\n- 班级内发生突发小事件需要留痕时\n- 需要向年级组 / 学校做简要情况说明时\n- 需要先形成处理经过底稿，再决定是否对外沟通时\n\n不适合：\n- 代替正式调查结论\n- 未核实清楚就做责任认定\n- 对外公开包含敏感隐私的完整细节\n\n## 输入\n### 必填\n- 事件时间\n- 事件地点\n- 事件经过\n- 已采取处理措施\n\n### 可选\n- 涉及人员\n- 当前状态\n- 后续处理建议\n- 输出对象（内部记录 / 家长沟通底稿 / 学校上报）\n\n### 缺失时默认处理\n- 未给输出对象：默认内部记录口径\n- 未给当前状态：不强行推断\n- 未给后续建议：保留待跟进项\n\n## 输出\n默认输出：\n- 1 份情况说明 / 事件记录\n\n可选输出：\n- 更正式上报版\n- 家长沟通底稿版\n- 极简留痕版\n\n## 推荐语气\n- 客观\n- 审慎\n- 去情绪化\n- 留痕导向\n\n## 文件说明\n- `templates.md`：情况说明模板\n- `examples/`：脱敏输入输出样例\n\n## 直接给 AI 的说法\n- 帮我整理一份今天这件事的情况说明\n- 帮我写成给年级组看的内部上报版\n- 帮我先做一个家长沟通底稿\n\n## 注意事项\n- 只写已知事实与处理动作\n- 不提前定责\n- 不夸大冲突程度\n- 涉及未成年人时尽量最小披露\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "09-homework-missing-summary",
    "name": "场景 09｜作业未交 / 迟交汇总",
    "slug": "09-homework-missing-summary",
    "category": "学情评价",
    "description": ">-",
    "guide": "# 场景 09｜作业未交 / 迟交汇总\n\n> 当课后需要快速汇总谁未交、谁迟交；当需要给家长群发统一提醒；当需要给个别家长发定向提醒；\n\n# 场景 09｜作业未交 / 迟交汇总\n\n## 场景目标\n把未交、迟交、补交情况整理成一份清楚、克制、可继续跟进的汇总稿，供老师用于群提醒、私聊提醒或内部留痕。\n\n## 适用时机\n- 课后需要快速汇总谁未交、谁迟交\n- 需要给家长群发统一提醒\n- 需要给个别家长发定向提醒\n- 需要内部留存本次作业完成情况\n- 不适合直接用于公开点名羞辱学生\n\n## 输入\n- 必填信息：作业名称、截止时间、未交名单或人数\n- 可选信息：迟交名单、补交截止时间、提交渠道、备注说明\n- 缺失时默认：不写主观评价，只保留客观事实与下一步要求\n\n## 输出\n- 默认输出：一版班级汇总提醒\n- 可选输出：家长群提醒版、私聊提醒版、内部记录版\n- 输出对象：老师、家长、校内记录\n\n## 推荐语气\n- 简洁\n- 明确\n- 温和催办\n- 克制\n- 不指责\n\n## 文件说明\n- `templates.md`：未交、迟交、补交通知模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接入自动统计脚本\n\n## 直接给 AI 的说法\n- 请把这份作业未交名单整理成一版适合发家长群的提醒。\n- 请根据这份名单分别生成班级汇总版和一对一私聊版。\n- 请把下面的未交和迟交信息整理成内部记录，不要写情绪化评价。\n\n## 注意事项\n- 默认先出草稿，不直接发送\n- 不把学生贴标签，不写羞辱性表述\n- 涉及长期拖欠时，建议转入一对一家长沟通场景\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "10-class-meeting-outline",
    "name": "场景 10｜班会提纲",
    "slug": "10-class-meeting-outline",
    "category": "计划周报",
    "description": ">-",
    "guide": "# 场景 10｜班会提纲\n\n> 当每周常规班会准备；当围绕纪律、安全、学习习惯、心理状态做专题班会；当节假日前后的提醒班会；\n\n# 场景 10｜班会提纲\n\n## 场景目标\n把班会主题、目标、流程和话术整理成一份可直接使用的班会提纲，帮助老师快速备课与现场组织。\n\n## 适用时机\n- 每周常规班会准备\n- 围绕纪律、安全、学习习惯、心理状态做专题班会\n- 节假日前后的提醒班会\n- 需要先有结构化提纲，再决定是否扩写讲稿\n- 不适合替代涉及专业心理危机干预的正式流程\n\n## 输入\n- 必填信息：班会主题、年级/班级、时长\n- 可选信息：近期班级问题、希望强调的重点、互动环节、结尾任务\n- 缺失时默认：按“开场—主题—互动—总结”生成基础结构\n\n## 输出\n- 默认输出：一版可直接照着讲的班会提纲\n- 可选输出：精简版、详细主持版、板书要点版\n- 输出对象：班主任本人\n\n## 推荐语气\n- 清楚\n- 稳定\n- 有引导感\n- 不说教过度\n- 有鼓励性\n\n## 文件说明\n- `templates.md`：常规班会与专题班会模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接入提纲生成辅助脚本\n\n## 直接给 AI 的说法\n- 请根据下面主题，生成一个 20 分钟班会提纲。\n- 请把这个纪律教育主题整理成“开场—案例—讨论—总结”的班会结构。\n- 请给我一版适合小学高年级的安全教育班会提纲，语气不要太硬。\n\n## 注意事项\n- 默认先给提纲，不直接扩成整篇讲稿\n- 避免空泛口号，尽量贴近班级真实情境\n- 涉及敏感个案时，不在班会上公开细节\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "11-activity-runbook",
    "name": "场景 11｜活动流程单",
    "slug": "11-activity-runbook",
    "category": "计划周报",
    "description": ">-",
    "guide": "# 场景 11｜活动流程单\n\n> 当班级外出活动、校内主题活动、家长开放日等前期准备；当需要多人协作、分工明确的班级活动；当需要提前检查时间节点与物料清单；\n\n# 场景 11｜活动流程单\n\n## 场景目标\n把一次班级活动的时间线、分工、物料与提醒事项整理成一份清晰可执行的流程单，方便老师现场推进与复盘。\n\n## 适用时机\n- 班级外出活动、校内主题活动、家长开放日等前期准备\n- 需要多人协作、分工明确的班级活动\n- 需要提前检查时间节点与物料清单\n- 活动当天需要一页式执行稿\n- 不适合替代学校正式安全审批文件\n\n## 输入\n- 必填信息：活动名称、日期时间、地点、主要环节\n- 可选信息：参与人员、分工、物料、风险提醒、集合要求\n- 缺失时默认：先按“准备—进行—收尾”输出基础流程\n\n## 输出\n- 默认输出：活动执行流程单\n- 可选输出：老师内部版、对家长通知版、学生简版须知\n- 输出对象：老师、协作同事、家长或学生\n\n## 推荐语气\n- 清楚\n- 可执行\n- 条理化\n- 不空泛\n- 提前预警\n\n## 文件说明\n- `templates.md`：活动流程与分工模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接入签到/分组辅助脚本\n\n## 直接给 AI 的说法\n- 请把下面活动安排整理成老师现场可用的流程单。\n- 请根据这次春游信息生成一版“时间—事项—负责人”流程表。\n- 请把活动准备、当天流程和收尾工作拆开写清楚。\n\n## 注意事项\n- 默认先给执行稿，不默认外发\n- 涉及校外活动时，提醒补充安全要求与应急联系人\n- 不要遗漏集合时间、负责人和收尾动作\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "12-duty-roster",
    "name": "场景 12｜值日 / 轮值安排",
    "slug": "12-duty-roster",
    "category": "班务治理",
    "description": ">-",
    "guide": "# 场景 12｜值日 / 轮值安排\n\n> 当排教室值日、午餐值日、图书角管理等轮值任务；当需要按周、按日、按组排班；当需要生成可发群的安排说明；\n\n# 场景 12｜值日 / 轮值安排\n\n## 场景目标\n根据人数、岗位和周期要求，生成清楚、公平、便于执行的值日或轮值安排稿，方便老师发布与后续调整。\n\n## 适用时机\n- 排教室值日、午餐值日、图书角管理等轮值任务\n- 需要按周、按日、按组排班\n- 需要生成可发群的安排说明\n- 需要后续根据请假或调整快速重排\n- 不适合替代学校正式劳动考核制度文件\n\n## 输入\n- 必填信息：岗位名称、参与人员、轮值周期\n- 可选信息：每岗人数、特殊限制、替补规则、开始日期\n- 缺失时默认：按均匀分配、顺序轮换输出基础安排\n\n## 输出\n- 默认输出：一版值日/轮值安排表\n- 可选输出：班级公布版、内部调整版、文字说明版\n- 输出对象：老师、学生、家长（如需）\n\n## 推荐语气\n- 清楚\n- 公平\n- 直接\n- 不冗长\n- 便于执行\n\n## 文件说明\n- `templates.md`：值日表与轮值说明模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接入自动排班脚本\n\n## 直接给 AI 的说法\n- 请把下面 8 位学生排成两周值日表，每天 2 人。\n- 请根据这些岗位和人数，生成一版班级轮值安排。\n- 请把这份值日安排整理成适合发班级群的说明。\n\n## 注意事项\n- 默认先出草稿，发布前建议人工再看一次公平性\n- 对特殊学生情况不要公开写原因\n- 如涉及长期固定岗位，建议保留调换机制\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "13-daily-class-report",
    "name": "场景 13｜班级日报",
    "slug": "13-daily-class-report",
    "category": "计划周报",
    "description": ">-",
    "guide": "# 场景 13｜班级日报\n\n> 当需要记录当天班级整体运行情况；当需要向年级组、搭班老师或自己留档汇总；当需要把零散事件整理成结构化记录；\n\n# 场景 13｜班级日报\n\n## 场景目标\n把一天内的班级出勤、学习、纪律、活动和异常情况整理成一份简洁日报，方便老师留痕、汇报或交接。\n\n## 适用时机\n- 需要记录当天班级整体运行情况\n- 需要向年级组、搭班老师或自己留档汇总\n- 需要把零散事件整理成结构化记录\n- 需要形成后续跟进依据\n- 不适合替代正式事故报告或处分材料\n\n## 输入\n- 必填信息：日期、班级、当天重点情况\n- 可选信息：出勤、作业、纪律、活动、家校沟通、异常事项\n- 缺失时默认：按“基本情况—重点事件—后续跟进”输出\n\n## 输出\n- 默认输出：一版内部班级日报\n- 可选输出：精简汇报版、交接版、周报素材版\n- 输出对象：班主任、搭班老师、内部记录\n\n## 推荐语气\n- 客观\n- 简洁\n- 条理清楚\n- 不情绪化\n- 便于追踪\n\n## 文件说明\n- `templates.md`：日报结构模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接入自动汇总脚本\n\n## 直接给 AI 的说法\n- 请把今天班级情况整理成一版内部日报。\n- 请根据这些零散记录，按出勤、纪律、学习、跟进事项归类。\n- 请生成一版适合和搭班老师交接的班级日报。\n\n## 注意事项\n- 默认用于内部，不直接外发家长群\n- 记录以事实为主，不写夸张判断\n- 涉及敏感学生情况时，控制披露范围\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "14-weekly-class-report",
    "name": "场景 14｜班级周报",
    "slug": "14-weekly-class-report",
    "category": "计划周报",
    "description": ">-",
    "guide": "# 场景 14｜班级周报\n\n> 当每周结束后做班级整体复盘；当需要向自己、搭班老师或年级组汇总本周情况；当需要把日报零散信息整合成周维度结论；\n\n# 场景 14｜班级周报\n\n## 场景目标\n把一周内班级的学习、纪律、活动与家校沟通情况浓缩成一份可读、可复盘、可继续跟进的周报。\n\n## 适用时机\n- 每周结束后做班级整体复盘\n- 需要向自己、搭班老师或年级组汇总本周情况\n- 需要把日报零散信息整合成周维度结论\n- 需要沉淀下周重点工作\n- 不适合替代正式总结材料或对外宣传稿\n\n## 输入\n- 必填信息：周次、班级、本周重点情况\n- 可选信息：出勤趋势、学习表现、纪律问题、活动亮点、家校沟通、下周计划\n- 缺失时默认：按“本周概况—亮点—问题—下周跟进”输出\n\n## 输出\n- 默认输出：一版内部周报\n- 可选输出：简版汇报、家校沟通素材版、月报素材版\n- 输出对象：班主任、内部协作老师\n\n## 推荐语气\n- 客观\n- 概括清楚\n- 不堆流水账\n- 有结论感\n- 便于后续行动\n\n## 文件说明\n- `templates.md`：周报结构模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接入日报汇总脚本\n\n## 直接给 AI 的说法\n- 请把这周班级情况整理成一版内部周报。\n- 请根据这几天日报，提炼成本周亮点、问题和下周重点。\n- 请给我一版适合老师自己复盘的班级周报，不要写太空。\n\n## 注意事项\n- 周报重点是归纳，不是重复每天流水账\n- 默认用于内部，不直接公开学生个体细节\n- 涉及敏感情况时，保留必要结论即可\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "15-monthly-class-report",
    "name": "场景 15｜班级月报",
    "slug": "15-monthly-class-report",
    "category": "计划周报",
    "description": ">-",
    "guide": "# 场景 15｜班级月报\n\n> 当每月结束后做阶段性总结；当需要从周报与零散记录中提炼月度结论；当需要向内部做阶段汇总或作为家长会素材准备；\n\n# 场景 15｜班级月报\n\n## 场景目标\n把一个月内班级运行情况整理成一份结构化月报，帮助老师回看整体趋势、沉淀重点问题，并为下月工作安排提供依据。\n\n## 适用时机\n- 每月结束后做阶段性总结\n- 需要从周报与零散记录中提炼月度结论\n- 需要向内部做阶段汇总或作为家长会素材准备\n- 需要沉淀持续问题与进步趋势\n- 不适合直接替代正式考核材料或对外宣传稿\n\n## 输入\n- 必填信息：月份、班级、本月总体情况\n- 可选信息：学习趋势、出勤情况、纪律表现、活动亮点、家校沟通、需持续关注事项、下月重点\n- 缺失时默认：按“总体—亮点—问题—下月计划”输出\n\n## 输出\n- 默认输出：一版内部班级月报\n- 可选输出：精简汇报版、家长会素材版、阶段复盘版\n- 输出对象：班主任、内部协作老师\n\n## 推荐语气\n- 客观\n- 稳定\n- 有趋势判断\n- 不夸张\n- 便于规划下月行动\n\n## 文件说明\n- `templates.md`：月报结构模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接入周报汇总脚本\n\n## 直接给 AI 的说法\n- 请把本月班级情况整理成一版内部月报。\n- 请根据这几周的记录，提炼本月进步点、持续问题和下月重点。\n- 请生成一版适合家长会前自己参考的班级月度总结。\n\n## 注意事项\n- 月报重点是趋势与判断，不是周报简单拼接\n- 不默认公开学生个体细节\n- 涉及敏感事件时，以概括性表述为主\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "16-leave-record",
    "name": "场景 16｜请假登记 / 请假说明",
    "slug": "16-leave-record",
    "category": "育人跟进",
    "description": ">-",
    "guide": "# 场景 16｜请假登记 / 请假说明\n\n> 当家长请假后需要快速登记；当需要向科任老师或年级组同步请假情况；当需要生成一版规范的请假说明；\n\n# 场景 16｜请假登记 / 请假说明\n\n## 场景目标\n把学生请假信息整理成清楚、可留痕、便于后续跟进的登记稿或说明稿，方便老师统一记录与沟通。\n\n## 适用时机\n- 家长请假后需要快速登记\n- 需要向科任老师或年级组同步请假情况\n- 需要生成一版规范的请假说明\n- 需要后续追踪返校、补课或作业安排\n- 不适合替代学校正式请假审批系统\n\n## 输入\n- 必填信息：学生身份、请假日期、请假原因、请假时长\n- 可选信息：是否已请家长说明、返校时间、补作业安排、健康状况备注\n- 缺失时默认：只保留已确认事实，不补写未核实原因\n\n## 输出\n- 默认输出：一版内部登记 / 说明稿\n- 可选输出：家长确认回执版、科任同步版、班主任留档版\n- 输出对象：老师内部使用为主，必要时用于对家长确认\n\n## 推荐语气\n- 客观\n- 简洁\n- 规范\n- 不夸张\n\n## 文件说明\n- `templates.md`：请假登记、同步说明模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要批量登记脚本，可放这里\n\n## 直接给 AI 的说法\n- 帮我把这条请假信息整理成班主任留档版。\n- 根据这位学生的请假情况，写一版给科任老师同步的简短说明。\n- 把下面信息整理成规范请假登记稿，不要补未确认内容。\n\n## 注意事项\n- 默认先生成草稿，不直接外发\n- 不写未核实病情细节\n- 涉及连续病假、伤情或敏感情况时，保留人工确认环节\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "17-home-visit-record",
    "name": "场景 17｜家访记录",
    "slug": "17-home-visit-record",
    "category": "家校沟通",
    "description": ">-",
    "guide": "# 场景 17｜家访记录\n\n> 当家访结束后需要快速整理记录；当需要为后续回访、年级沟通或内部留档留存依据；当需要把零散沟通内容转成结构化记录；\n\n# 场景 17｜家访记录\n\n## 场景目标\n把家访背景、沟通内容、共识和后续跟进整理成一份清楚、克制、可持续追踪的记录稿。\n\n## 适用时机\n- 家访结束后需要快速整理记录\n- 需要为后续回访、年级沟通或内部留档留存依据\n- 需要把零散沟通内容转成结构化记录\n- 需要明确家校双方共识与下一步动作\n- 不适合写入未经核实的家庭隐私判断\n\n## 输入\n- 必填信息：家访时间、对象、家访目的、主要沟通内容\n- 可选信息：学生在校表现、家长反馈、达成共识、后续跟进安排\n- 缺失时默认：只记录已出现的事实和明确表述，不补推断\n\n## 输出\n- 默认输出：一版内部家访记录\n- 可选输出：简要汇报版、后续跟进提要版\n- 输出对象：老师内部留档为主\n\n## 推荐语气\n- 客观\n- 平实\n- 克制\n- 具体\n\n## 文件说明\n- `templates.md`：家访记录模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续有批量整理脚本，可放这里\n\n## 直接给 AI 的说法\n- 帮我把这次家访整理成规范记录。\n- 根据下面的家访笔记，生成一版内部留档稿。\n- 把家访内容整理成“背景—沟通—共识—跟进”的结构。\n\n## 注意事项\n- 默认先生成草稿，不直接外发\n- 不放未经证实的家庭标签化判断\n- 涉及敏感家庭情况时，严格控制描述边界\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "18-discipline-record",
    "name": "场景 18｜违纪情况记录",
    "slug": "18-discipline-record",
    "category": "育人跟进",
    "description": ">-",
    "guide": "# 场景 18｜违纪情况记录\n\n> 当课间冲突、课堂违纪、屡次提醒无效后需要记录；当需要向年级组或家长做事实说明前，先整理内部稿；当需要形成后续谈话、教育或回访依据；\n\n# 场景 18｜违纪情况记录\n\n## 场景目标\n把学生违纪或常规问题整理成一份客观、可留痕、便于后续跟进的记录稿，帮助老师减少情绪化表述。\n\n## 适用时机\n- 课间冲突、课堂违纪、屡次提醒无效后需要记录\n- 需要向年级组或家长做事实说明前，先整理内部稿\n- 需要形成后续谈话、教育或回访依据\n- 需要区分事实经过、已采取措施和后续安排\n- 不适合写成定性过度、带指控色彩的处分材料\n\n## 输入\n- 必填信息：时间、地点、涉及对象、具体行为、现场处理\n- 可选信息：相关教师反馈、学生说明、后续约定、家校沟通安排\n- 缺失时默认：只写已确认事实，不补写动机推断\n\n## 输出\n- 默认输出：内部记录版\n- 可选输出：家长沟通前说明底稿、年级组同步版\n- 输出对象：老师内部使用为主\n\n## 推荐语气\n- 客观\n- 克制\n- 明确\n- 去情绪化\n\n## 文件说明\n- `templates.md`：违纪记录与后续跟进模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续有批量记录脚本，可放这里\n\n## 直接给 AI 的说法\n- 帮我把这次课堂违纪整理成客观记录，不要写成指责口吻。\n- 根据下面信息，生成一版内部留档用的违纪情况记录。\n- 把这件事分成“事实经过—现场处理—后续安排”来写。\n\n## 注意事项\n- 默认先生成草稿，不直接外发\n- 不进行人格化评价，不贴标签\n- 涉及冲突、伤害、严重安全问题时，保留人工复核\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "19-praise-and-encouragement",
    "name": "场景 19｜表扬通报 / 班级激励",
    "slug": "19-praise-and-encouragement",
    "category": "计划周报",
    "description": ">-",
    "guide": "# 场景 19｜表扬通报 / 班级激励\n\n> 当表扬学生进步、责任感、合作表现；当班级阶段性表现较好，需要做一版鼓励性通报；当家校沟通中想强化正向反馈；\n\n# 场景 19｜表扬通报 / 班级激励\n\n## 场景目标\n把学生或班级的积极表现整理成一份自然、真诚、不过度夸张的表扬或激励稿，用于班级发布、家校反馈或内部鼓励。\n\n## 适用时机\n- 表扬学生进步、责任感、合作表现\n- 班级阶段性表现较好，需要做一版鼓励性通报\n- 家校沟通中想强化正向反馈\n- 活动后需要总结亮点并鼓励继续保持\n- 不适合夸大事实或制造公开比较压力\n\n## 输入\n- 必填信息：表扬对象、具体表现、发生场景\n- 可选信息：进步变化、老师观察、希望继续保持的方向、发布对象\n- 缺失时默认：只写明确行为与真实亮点，不空泛拔高\n\n## 输出\n- 默认输出：一版表扬 / 激励稿\n- 可选输出：班级群版、私聊家长版、班内简短表扬版\n- 输出对象：学生、家长或班级群\n\n## 推荐语气\n- 真诚\n- 自然\n- 鼓励\n- 克制\n\n## 文件说明\n- `templates.md`：表扬与激励模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续有批量生成脚本，可放这里\n\n## 直接给 AI 的说法\n- 帮我写一版不浮夸的表扬通报。\n- 根据下面表现，生成一段适合发家长群的鼓励文案。\n- 把这名学生的进步写成自然一点的正向反馈。\n\n## 注意事项\n- 默认先生成草稿，不直接外发\n- 不用贬低别人来突出表扬对象\n- 不夸大、不神化、不制造过度排名比较\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "20-exam-reminder-summary",
    "name": "场景 20｜考前提醒 / 考后总结",
    "slug": "20-exam-reminder-summary",
    "category": "学情评价",
    "description": ">-",
    "guide": "# 场景 20｜考前提醒 / 考后总结\n\n> 当单元测试、期中、期末前的准备提醒；当考后需要对班级整体状态做简要总结；当需要给家长或学生同步考试相关安排；\n\n# 场景 20｜考前提醒 / 考后总结\n\n## 场景目标\n围绕考试前准备和考试后复盘，快速生成一版清楚、可执行、不过度施压的提醒稿或总结稿。\n\n## 适用时机\n- 单元测试、期中、期末前的准备提醒\n- 考后需要对班级整体状态做简要总结\n- 需要给家长或学生同步考试相关安排\n- 需要把“提醒”与“总结”分开结构化输出\n- 不适合替代正式成绩分析报告\n\n## 输入\n- 必填信息：考试类型、时间或阶段、提醒重点 / 总结重点\n- 可选信息：班级近期状态、考试要求、常见问题、后续改进方向、发布对象\n- 缺失时默认：优先输出通用且明确的提醒，不夸大结果\n\n## 输出\n- 默认输出：一版考前提醒或考后总结\n- 可选输出：家长群版、学生班内版、老师内部复盘版\n- 输出对象：学生、家长、老师内部\n\n## 推荐语气\n- 清楚\n- 稳定\n- 鼓励\n- 不制造焦虑\n\n## 文件说明\n- `templates.md`：考前提醒与考后总结模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续有成绩联动脚本，可放这里\n\n## 直接给 AI 的说法\n- 帮我写一版考前提醒，语气稳一点，不要制造紧张感。\n- 根据这次考试情况，生成一版班级层面的简短考后总结。\n- 把下面信息分别整理成“考前提醒版”和“考后复盘版”。\n\n## 注意事项\n- 默认先生成草稿，不直接外发\n- 不渲染焦虑，不用排名羞辱学生\n- 涉及成绩数据时，只写已确认结论，避免误报\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "21-key-student-tracking",
    "name": "场景 21｜重点学生跟踪清单",
    "slug": "21-key-student-tracking",
    "category": "学情评价",
    "description": ">-",
    "guide": "# 场景 21｜重点学生跟踪清单\n\n> 当需要维护一批重点关注学生的持续跟进记录；当需要汇总学习、纪律、情绪、家校沟通等多维观察；当需要为后续谈话、家长沟通或阶段复盘做准备；\n\n# 场景 21｜重点学生跟踪清单\n\n## 场景目标\n把需要持续关注的学生情况整理成一份清楚、可更新、便于跟进执行的跟踪清单，帮助老师稳定推进重点对象管理。\n\n## 适用时机\n- 需要维护一批重点关注学生的持续跟进记录\n- 需要汇总学习、纪律、情绪、家校沟通等多维观察\n- 需要为后续谈话、家长沟通或阶段复盘做准备\n- 需要明确每名学生的当前状态与下一步动作\n- 不适合替代正式心理评估、处分决定或学籍系统记录\n\n## 输入\n- 必填信息：学生姓名或编号、关注原因、当前表现、下一步跟进动作\n- 可选信息：观察时间、已做措施、家校沟通情况、科任反馈、跟进频率、风险等级\n- 缺失时默认：按“关注原因—当前情况—已做事项—下一步”输出\n\n## 输出\n- 默认输出：一版内部重点学生跟踪清单\n- 可选输出：单个学生跟进摘要、阶段复盘版、内部交接版\n- 输出对象：班主任、年级协作老师、内部留档\n\n## 推荐语气\n- 客观\n- 持续跟进导向\n- 简洁\n- 可执行\n- 不贴标签\n\n## 文件说明\n- `templates.md`：跟踪清单与单人摘要模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：可对接 `../../scripts/student_tracker.py` 做结构化维护\n\n## 直接给 AI 的说法\n- 请把这几名重点学生整理成跟踪清单，突出下一步动作。\n- 根据下面记录，给我一版班主任内部使用的重点学生跟进表。\n- 帮我把这些零散观察整理成“当前状态 + 后续动作”的清单。\n\n## 注意事项\n- 默认先生成草稿，不直接外发\n- 只写已观察到的情况，不做过度推断\n- 涉及心理、家庭、冲突等敏感内容时，严格控制描述范围\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "22-daily-class-report",
    "name": "场景 22｜班级日报",
    "slug": "22-daily-class-report",
    "category": "计划周报",
    "description": ">-",
    "guide": "# 场景 22｜班级日报\n\n> 当需要记录当天班级整体运行情况；当需要向搭班老师、年级组或自己留档汇总；当需要把零散事件整理成结构化日报；\n\n# 场景 22｜班级日报\n\n## 场景目标\n把一天内班级出勤、学习、纪律、活动与异常情况整理成一份简洁、可留痕、便于交接的日报。\n\n## 适用时机\n- 需要记录当天班级整体运行情况\n- 需要向搭班老师、年级组或自己留档汇总\n- 需要把零散事件整理成结构化日报\n- 需要为后续跟进保留依据\n- 不适合替代正式事故报告或处分材料\n\n## 输入\n- 必填信息：日期、班级、当天重点情况\n- 可选信息：出勤、学习、作业、纪律、活动、家校沟通、异常事项\n- 缺失时默认：按“基本情况—重点事件—后续跟进”输出\n\n## 输出\n- 默认输出：一版内部班级日报\n- 可选输出：精简交接版、简要汇报版、周报素材版\n- 输出对象：班主任、搭班老师、内部记录\n\n## 推荐语气\n- 客观\n- 简洁\n- 条理清楚\n- 不情绪化\n- 便于追踪\n\n## 文件说明\n- `templates.md`：日报结构模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接入自动汇总脚本\n\n## 直接给 AI 的说法\n- 请把今天班级情况整理成一版内部日报。\n- 请根据这些零散记录，按出勤、纪律、学习、跟进事项归类。\n- 请生成一版适合和搭班老师交接的班级日报。\n\n## 注意事项\n- 默认用于内部，不直接外发家长群\n- 记录以事实为主，不写夸张判断\n- 涉及敏感学生情况时，控制披露范围\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "23-weekly-class-report",
    "name": "场景 23｜班级周报",
    "slug": "23-weekly-class-report",
    "category": "计划周报",
    "description": ">-",
    "guide": "# 场景 23｜班级周报\n\n> 当每周结束后做班级整体复盘；当需要向自己、搭班老师或年级组汇总本周情况；当需要把日报零散信息整合成周维度结论；\n\n# 场景 23｜班级周报\n\n## 场景目标\n把一周内班级的学习、纪律、活动与家校沟通情况浓缩成一份可读、可复盘、可继续跟进的周报。\n\n## 适用时机\n- 每周结束后做班级整体复盘\n- 需要向自己、搭班老师或年级组汇总本周情况\n- 需要把日报零散信息整合成周维度结论\n- 需要沉淀下周重点工作\n- 不适合替代正式总结材料或对外宣传稿\n\n## 输入\n- 必填信息：周次、班级、本周重点情况\n- 可选信息：出勤趋势、学习表现、纪律问题、活动亮点、家校沟通、下周计划\n- 缺失时默认：按“本周概况—亮点—问题—下周跟进”输出\n\n## 输出\n- 默认输出：一版内部周报\n- 可选输出：简版汇报、家校沟通素材版、月报素材版\n- 输出对象：班主任、内部协作老师\n\n## 推荐语气\n- 客观\n- 概括清楚\n- 不堆流水账\n- 有结论感\n- 便于后续行动\n\n## 文件说明\n- `templates.md`：周报结构模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接入日报汇总脚本\n\n## 直接给 AI 的说法\n- 请把这周班级情况整理成一版内部周报。\n- 请根据这几天日报，提炼成本周亮点、问题和下周重点。\n- 请给我一版适合老师自己复盘的班级周报，不要写太空。\n\n## 注意事项\n- 周报重点是归纳，不是重复每天流水账\n- 默认用于内部，不直接公开学生个体细节\n- 涉及敏感情况时，保留必要结论即可\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "24-monthly-class-report",
    "name": "场景 24｜班级月报",
    "slug": "24-monthly-class-report",
    "category": "计划周报",
    "description": ">-",
    "guide": "# 场景 24｜班级月报\n\n> 当月末需要做班级整体阶段复盘；当需要向自己、搭班老师或年级组汇总本月情况；当需要把周报信息进一步压缩为月度结论；\n\n# 场景 24｜班级月报\n\n## 场景目标\n把一个月内班级的学习、纪律、活动和家校沟通情况整理成一份有趋势感、可复盘、便于下月继续推进的月报。\n\n## 适用时机\n- 月末需要做班级整体阶段复盘\n- 需要向自己、搭班老师或年级组汇总本月情况\n- 需要把周报信息进一步压缩为月度结论\n- 需要为下月计划、家长会或阶段汇报准备素材\n- 不适合替代正式考核总结或宣传稿\n\n## 输入\n- 必填信息：月份、班级、本月总体情况\n- 可选信息：学习趋势、纪律与常规、活动亮点、家校沟通、持续关注事项、下月重点\n- 缺失时默认：按“总体情况—趋势—关注事项—下月重点”输出\n\n## 输出\n- 默认输出：一版内部班级月报\n- 可选输出：阶段复盘简版、家长会素材版、管理汇报版\n- 输出对象：班主任、内部协作老师\n\n## 推荐语气\n- 客观\n- 概括清楚\n- 趋势导向\n- 不堆砌流水账\n- 便于后续规划\n\n## 文件说明\n- `templates.md`：月报结构模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接入周报汇总脚本\n\n## 直接给 AI 的说法\n- 请把这个月班级情况整理成一版内部月报。\n- 请根据几份周报，提炼成月度亮点、问题和下月重点。\n- 请帮我生成一版适合老师阶段复盘的班级月报。\n\n## 注意事项\n- 月报重点在趋势与结论，不是简单拼接周报\n- 默认用于内部，不公开学生敏感细节\n- 涉及持续异常或敏感对象时，保留必要概括即可\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "25-parent-meeting-summary-followup",
    "name": "场景 25｜家长会总结与后续跟进",
    "slug": "25-parent-meeting-summary-followup",
    "category": "家校沟通",
    "description": ">-",
    "guide": "# 场景 25｜家长会总结与后续跟进\n\n> 当家长会结束后需要整理纪要与后续任务；当需要把现场口头内容转成书面留档；当需要明确家校双方后续配合事项；\n\n# 场景 25｜家长会总结与后续跟进\n\n## 场景目标\n把一次家长会的核心内容、家长反馈与后续行动整理成一份清楚、可执行、便于持续落实的会后总结。\n\n## 适用时机\n- 家长会结束后需要整理纪要与后续任务\n- 需要把现场口头内容转成书面留档\n- 需要明确家校双方后续配合事项\n- 需要为下一次家校沟通或学生跟进做准备\n- 不适合替代正式会议通知或对外宣传稿\n\n## 输入\n- 必填信息：时间、班级、会议主题、主要内容\n- 可选信息：家长关注点、共性问题、老师提醒、后续安排、需单独跟进对象\n- 缺失时默认：按“会议概况—核心内容—家长反馈—后续安排”输出\n\n## 输出\n- 默认输出：一版内部家长会总结\n- 可选输出：老师自留版、家校跟进版、简版提醒清单\n- 输出对象：班主任、内部协作老师\n\n## 推荐语气\n- 清楚\n- 客观\n- 可执行\n- 不空泛\n- 便于后续跟进\n\n## 文件说明\n- `templates.md`：会后总结模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接入会议记录整理脚本\n\n## 直接给 AI 的说法\n- 请把这次家长会整理成一版会后总结，附后续跟进事项。\n- 请根据我的会议记录，提炼家长关注重点和后续安排。\n- 请给我一版适合班主任自留的家长会总结，不要太空。\n\n## 注意事项\n- 区分“已传达内容”和“后续待落实事项”\n- 涉及具体家庭或敏感反馈时，控制细节披露范围\n- 若用于转发家长，应另做外发版，不直接使用内部稿\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "26-parent-communication-ledger",
    "name": "场景 26｜家校沟通台账",
    "slug": "26-parent-communication-ledger",
    "category": "家校沟通",
    "description": ">-",
    "guide": "# 场景 26｜家校沟通台账\n\n> 当需要持续记录和家长的沟通情况；当需要区分已沟通事项、待跟进事项和结果反馈；当需要为月度复盘、敏感事项留痕或内部交接做准备；\n\n# 场景 26｜家校沟通台账\n\n## 场景目标\n把与家长的沟通记录整理成可持续维护、可回溯、便于后续跟进的结构化台账。\n\n## 适用时机\n- 需要持续记录和家长的沟通情况\n- 需要区分已沟通事项、待跟进事项和结果反馈\n- 需要为月度复盘、敏感事项留痕或内部交接做准备\n- 需要避免“沟通过但找不到记录”\n- 不适合替代学校正式系统中的法定留档\n\n## 输入\n- 必填信息：日期、学生姓名或编号、沟通对象、沟通事由、沟通结果\n- 可选信息：沟通方式、家长反馈、老师判断、后续动作、下次跟进时间\n- 缺失时默认：按“时间—对象—事由—结果—后续动作”输出\n\n## 输出\n- 默认输出：一版家校沟通台账\n- 可选输出：单个学生沟通汇总、待跟进清单、月度沟通复盘版\n- 输出对象：班主任、内部协作老师、个人留档\n\n## 推荐语气\n- 客观\n- 简洁\n- 留痕导向\n- 可执行\n- 不情绪化\n\n## 文件说明\n- `templates.md`：台账模板与单次记录模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接 CSV/JSON 维护脚本\n\n## 直接给 AI 的说法\n- 请把下面几次家校沟通整理成一份台账。\n- 请根据这些零散记录，生成一版待跟进的家校沟通表。\n- 请把这名学生最近三次和家长的沟通整理成汇总。\n\n## 注意事项\n- 默认用于内部，不直接转发给家长\n- 只记录已发生事实，不补写主观推断\n- 涉及敏感家庭情况时，控制细节披露范围\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "27-homework-followup-ledger",
    "name": "场景 27｜作业催交跟进表",
    "slug": "27-homework-followup-ledger",
    "category": "学情评价",
    "description": ">-",
    "guide": "# 场景 27｜作业催交跟进表\n\n> 当需要汇总一批学生的作业异常情况；当需要跟踪催交是否已完成、是否已联系家长；当需要识别重复未交或长期拖延对象；\n\n# 场景 27｜作业催交跟进表\n\n## 场景目标\n把作业未交、迟交、补交和催交情况整理成一份可追踪、可复盘、可继续执行的跟进表。\n\n## 适用时机\n- 需要汇总一批学生的作业异常情况\n- 需要跟踪催交是否已完成、是否已联系家长\n- 需要识别重复未交或长期拖延对象\n- 需要为家校沟通或周度复盘做准备\n- 不适合替代正式成绩系统记录\n\n## 输入\n- 必填信息：日期、作业名称、学生姓名或编号、当前状态\n- 可选信息：学科、催交次数、是否联系家长、补交截止时间、备注\n- 缺失时默认：按“学生—作业—状态—后续动作”输出\n\n## 输出\n- 默认输出：一版作业催交跟进表\n- 可选输出：待催交名单、重复未交名单、家校沟通版摘要\n- 输出对象：班主任、科任老师、内部记录\n\n## 推荐语气\n- 客观\n- 执行导向\n- 简洁\n- 便于追踪\n- 不责备\n\n## 文件说明\n- `templates.md`：催交表与提醒记录模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接 CSV 汇总脚本\n\n## 直接给 AI 的说法\n- 请把下面的作业未交情况整理成跟进表。\n- 请按学生、状态、后续动作给我一版作业催交清单。\n- 请识别哪些学生是重复未交，需要重点跟进。\n\n## 注意事项\n- 默认先做内部跟进表，不直接外发\n- 尽量区分“未交”“迟交”“已补交待确认”等状态\n- 涉及外发提醒时，建议另生成家长版或学生版文案\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "28-leave-return-followup",
    "name": "场景 28｜请假返校补课跟进表",
    "slug": "28-leave-return-followup",
    "category": "育人跟进",
    "description": ">-",
    "guide": "# 场景 28｜请假返校补课跟进表\n\n> 当学生请假后需要持续跟进返校与补课；当需要统一记录补作业、补测、课堂补充安排；当需要和科任老师或家长同步返校后的执行情况；\n\n# 场景 28｜请假返校补课跟进表\n\n## 场景目标\n把学生请假、返校、补作业、补课和确认状态整理成一份清楚、可执行的跟进表，减少返校后信息断层。\n\n## 适用时机\n- 学生请假后需要持续跟进返校与补课\n- 需要统一记录补作业、补测、课堂补充安排\n- 需要和科任老师或家长同步返校后的执行情况\n- 需要避免返校后遗漏关键任务\n- 不适合替代学校正式请假审批记录\n\n## 输入\n- 必填信息：学生姓名或编号、请假时间、返校时间、请假原因、待补事项\n- 可选信息：科任要求、家长沟通情况、完成状态、确认人、备注\n- 缺失时默认：按“请假—返校—待补任务—完成状态”输出\n\n## 输出\n- 默认输出：一版请假返校补课跟进表\n- 可选输出：单个学生返校跟进卡、待完成清单、家校确认版\n- 输出对象：班主任、科任老师、内部记录\n\n## 推荐语气\n- 客观\n- 执行导向\n- 清楚\n- 便于协作\n- 不情绪化\n\n## 文件说明\n- `templates.md`：跟进表与返校确认模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接请假台账脚本\n\n## 直接给 AI 的说法\n- 请把这几名学生的请假返校情况整理成跟进表。\n- 请按待补作业、补课、确认状态给我一版返校清单。\n- 请帮我整理哪些学生返校后还有事项没完成。\n\n## 注意事项\n- 区分“已返校”和“待返校”状态\n- 区分“已补完”和“待确认”状态\n- 如需外发给家长，建议另生成家长确认版文案\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "29-key-student-observation-card",
    "name": "场景 29｜重点学生阶段观察卡",
    "slug": "29-key-student-observation-card",
    "category": "学情评价",
    "description": ">-",
    "guide": "# 场景 29｜重点学生阶段观察卡\n\n> 当需要对重点学生做阶段性观察记录；当需要把零散事实整理成统一字段；当需要支撑谈话、家校沟通、阶段复盘或交接；\n\n# 场景 29｜重点学生阶段观察卡\n\n## 场景目标\n把重点学生在学习、纪律、情绪、同伴互动和家校反馈等方面的阶段表现整理成固定字段观察卡，方便连续追踪。\n\n## 适用时机\n- 需要对重点学生做阶段性观察记录\n- 需要把零散事实整理成统一字段\n- 需要支撑谈话、家校沟通、阶段复盘或交接\n- 需要避免长期跟进只靠印象\n- 不适合替代专业心理评估或正式处分材料\n\n## 输入\n- 必填信息：学生姓名或编号、观察周期、当前关注点、阶段表现\n- 可选信息：学习状态、纪律表现、情绪状态、同伴互动、家长反馈、下一步动作、风险等级\n- 缺失时默认：按“观察周期—表现—风险—行动”输出\n\n## 输出\n- 默认输出：一版重点学生阶段观察卡\n- 可选输出：单人连续观察摘要、阶段复盘版、内部交接版\n- 输出对象：班主任、内部协作老师、个人留档\n\n## 推荐语气\n- 客观\n- 不贴标签\n- 阶段跟进导向\n- 简洁\n- 可执行\n\n## 文件说明\n- `templates.md`：观察卡模板与阶段摘要模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接 student_tracker.py 或结构化导出脚本\n\n## 直接给 AI 的说法\n- 请把这名重点学生最近两周情况整理成观察卡。\n- 请把这些零散记录按学习、纪律、情绪和后续动作归类。\n- 请生成一版适合班主任内部使用的阶段观察摘要。\n\n## 注意事项\n- 只写观察到的事实与已发生情况\n- 避免使用定性过重或不可验证的标签\n- 涉及心理、家庭等敏感内容时控制细节范围\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "30-class-task-checklist",
    "name": "场景 30｜班级事务待办清单",
    "slug": "30-class-task-checklist",
    "category": "计划周报",
    "description": ">-",
    "guide": "# 场景 30｜班级事务待办清单\n\n> 当需要汇总一周或某阶段班级杂项事务；当需要把零散任务统一成执行清单；当需要区分已完成、待完成、待确认事项；\n\n# 场景 30｜班级事务待办清单\n\n## 场景目标\n把缴费、回执、活动准备、提醒、材料收集和值日安排等班级事务整理成一份清楚、可勾选、可追踪的待办清单。\n\n## 适用时机\n- 需要汇总一周或某阶段班级杂项事务\n- 需要把零散任务统一成执行清单\n- 需要区分已完成、待完成、待确认事项\n- 需要减少遗漏和重复提醒\n- 不适合替代正式行政系统任务单\n\n## 输入\n- 必填信息：任务名称、截止时间、当前状态\n- 可选信息：责任对象、提醒方式、优先级、备注\n- 缺失时默认：按“任务—状态—截止时间—后续动作”输出\n\n## 输出\n- 默认输出：一版班级事务待办清单\n- 可选输出：日清单、周清单、待确认事项版\n- 输出对象：班主任、内部协作老师、个人执行\n\n## 推荐语气\n- 简洁\n- 执行导向\n- 条理清楚\n- 可勾选\n- 便于提醒\n\n## 文件说明\n- `templates.md`：待办清单模板与优先级模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接提醒脚本或导出脚本\n\n## 直接给 AI 的说法\n- 请把这些班务杂项整理成一份待办清单。\n- 请按截止时间和优先级给我排一版班级事务列表。\n- 请找出哪些事项今天必须处理，哪些可以放到本周内。\n\n## 注意事项\n- 尽量拆成可执行的小任务，不要写成空泛大项\n- 区分“已完成”“待完成”“待确认”状态\n- 如需外发提醒，建议从清单再生成对应提醒文案\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "31-weekly-class-metrics",
    "name": "场景 31｜班级数据周统计",
    "slug": "31-weekly-class-metrics",
    "category": "学情评价",
    "description": ">-",
    "guide": "# 场景 31｜班级数据周统计\n\n> 当需要用数据视角复盘一周班级运行情况；当需要为周报、年级汇报、家长会素材做准备；当需要从零散记录中提炼关键指标；\n\n# 场景 31｜班级数据周统计\n\n## 场景目标\n把一周内出勤、作业、纪律、表扬、请假等班级关键数据汇总成一份简洁、可比较、便于判断趋势的周统计。\n\n## 适用时机\n- 需要用数据视角复盘一周班级运行情况\n- 需要为周报、年级汇报、家长会素材做准备\n- 需要从零散记录中提炼关键指标\n- 需要识别本周异常点和持续问题\n- 不适合替代正式统计系统报表\n\n## 输入\n- 必填信息：周次、班级、关键指标数据\n- 可选信息：与上周对比、异常说明、亮点说明、下周重点\n- 缺失时默认：按“指标—结果—异常—下周关注”输出\n\n## 输出\n- 默认输出：一版班级数据周统计\n- 可选输出：简报版、周报素材版、趋势对比版\n- 输出对象：班主任、内部协作老师、年级组\n\n## 推荐语气\n- 客观\n- 概括清楚\n- 趋势导向\n- 简洁\n- 便于复盘\n\n## 文件说明\n- `templates.md`：周统计模板与对比模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接 CSV 汇总脚本\n\n## 直接给 AI 的说法\n- 请把这一周的出勤、作业和纪律数据整理成周统计。\n- 请帮我提炼本周最值得关注的异常指标。\n- 请给我一版带上周对比的班级数据周报。\n\n## 注意事项\n- 优先突出趋势和异常，不要只堆数字\n- 数据不完整时要标注口径或缺失项\n- 如需对外展示，应再做脱敏和表达收口\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "32-monthly-class-metrics",
    "name": "场景 32｜班级数据月统计",
    "slug": "32-monthly-class-metrics",
    "category": "学情评价",
    "description": ">-",
    "guide": "# 场景 32｜班级数据月统计\n\n> 当需要月度维度看班级整体运行趋势；当需要为月报、家长会、阶段总结准备数据材料；当需要从周统计和日常记录中提炼月度结论；\n\n# 场景 32｜班级数据月统计\n\n## 场景目标\n把一个月内班级的出勤、作业、纪律、表扬、请假和重点事项沉淀成一份有趋势感、可复盘、可支持管理判断的月统计。\n\n## 适用时机\n- 需要月度维度看班级整体运行趋势\n- 需要为月报、家长会、阶段总结准备数据材料\n- 需要从周统计和日常记录中提炼月度结论\n- 需要识别长期异常和持续改善点\n- 不适合替代正式校务统计报表\n\n## 输入\n- 必填信息：月份、班级、关键指标数据\n- 可选信息：周度趋势、重点异常、亮点、改进建议、下月重点\n- 缺失时默认：按“指标—趋势—关注点—下月动作”输出\n\n## 输出\n- 默认输出：一版班级数据月统计\n- 可选输出：阶段汇报版、家长会素材版、管理复盘版\n- 输出对象：班主任、内部协作老师、年级组\n\n## 推荐语气\n- 客观\n- 趋势导向\n- 有结论感\n- 简洁\n- 便于规划\n\n## 文件说明\n- `templates.md`：月统计模板与趋势摘要模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接周统计汇总脚本\n\n## 直接给 AI 的说法\n- 请把这个月的班级数据整理成月统计。\n- 请提炼本月最明显的趋势和需要持续跟进的问题。\n- 请给我一版适合做月报素材的班级数据总结。\n\n## 注意事项\n- 月统计重点在趋势和结论，不是简单罗列周数据\n- 数据口径不一致时要标注\n- 如用于公开展示，应再次脱敏和收口表达\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "33-seat-arrangement",
    "name": "场景 33｜座位编排 / 调座方案",
    "slug": "33-seat-arrangement",
    "category": "班务治理",
    "description": ">-",
    "guide": "# 场景 33｜座位编排 / 调座方案\n\n> 当新学期第一次排座；当阶段性调座；当需要兼顾视力、身高、纪律、男女搭配等要求；\n\n# 场景 33｜座位编排 / 调座方案\n\n## 场景目标\n根据学生名单、教室座位结构和班级管理要求，生成清楚、可执行、便于调整的座位编排方案，帮助班主任快速完成排座与调座。\n\n## 适用时机\n- 新学期第一次排座\n- 阶段性调座\n- 需要兼顾视力、身高、纪律、男女搭配等要求\n- 需要把重点学生分散、同桌回避或前后排控制纳入规则\n- 需要按小组合作逻辑排座，例如按学业层次给学生编号后，使用 1-4、2-3 这类搭配形成组内互补\n- 需要综合考虑学生性格、品行、上课态度、学习态度等非成绩因素\n- 需要生成可公布版和内部备注版\n- 不适合替代学校正式健康评估或处分决定\n\n## 输入\n- 必填信息：学生名单、座位结构（几行几列）、排座目标\n- 可选信息：身高、视力、男女、纪律情况、重点关注对象、同桌回避名单、前排优先名单、空座位信息\n- 可补充规则：学业层次分组编号（如 1 号 / 2 号 / 3 号 / 4 号）、同桌配对规则（如 1-4、2-3）、小组合作目标、性格与品行约束、上课态度与学习态度标签\n- 可先补一份量化表：给每位学生记录考试成绩 / 排名、性格标签、纪律风险、专注度、合作度、表达度、责任心、视力与身高等字段，再把这些字段转成排座约束\n- 缺失时默认：按名单顺序、尽量均衡、先前后后左右分布输出基础座位表\n\n## 输出\n- 默认输出：一版座位表（按行列）\n- 可选输出：调座说明版、学生公布版、内部备注版、调座理由摘要\n- 输出对象：班主任、学生、家长（如需）\n\n## 推荐语气\n- 清楚\n- 公平\n- 不冗长\n- 执行导向\n- 便于后续调整\n\n## 文件说明\n- `templates.md`：座位表与调座说明模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接自动排座脚本\n\n## 直接给 AI 的说法\n- 请按 6 行 8 列给这份名单排一版座位表。\n- 请把前排优先、同桌回避和重点学生分散都考虑进去。\n- 请给我一版内部用调座说明，再给一版可直接公布给学生的版本。\n\n## 注意事项\n- 默认先出"
  },
  {
    "id": "34-group-assignment",
    "name": "场景 34｜分组编排 / 学习小组分配",
    "slug": "34-group-assignment",
    "category": "班务治理",
    "description": ">-",
    "guide": "# 场景 34｜分组编排 / 学习小组分配\n\n> 当新学期建立学习小组；当调整课堂合作小组；当按项目、活动或值周需求重新编组；\n\n# 场景 34｜分组编排 / 学习小组分配\n\n## 场景目标\n根据学生名单、分组人数和班级管理要求，生成清楚、均衡、便于执行的小组分配方案，帮助班主任快速完成学习小组、活动小组或值周小组编排。\n\n## 适用时机\n- 新学期建立学习小组\n- 调整课堂合作小组\n- 按项目、活动或值周需求重新编组\n- 需要兼顾成绩层次、性格搭配、纪律平衡、男女比例等因素\n- 需要输出可公布版和内部备注版\n- 不适合替代学校正式分层教学或行政分班决定\n\n## 输入\n- 必填信息：学生名单、分组数量或每组人数、分组目标\n- 可选信息：成绩层次、性格特征、男女、纪律情况、重点关注对象、回避同组名单、组长候选人、任务类型\n- 缺失时默认：按人数均衡、整体混合、避免明显失衡输出基础分组表\n\n## 输出\n- 默认输出：一版分组表\n- 可选输出：组长建议版、任务分工版、学生公布版、内部备注版、分组理由摘要\n- 输出对象：班主任、学生、家长（如需）\n\n## 推荐语气\n- 清楚\n- 均衡\n- 不冗长\n- 执行导向\n- 方便后续微调\n\n## 文件说明\n- `templates.md`：分组表、分工建议与说明模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接自动分组脚本\n\n## 直接给 AI 的说法\n- 请按 6 组、每组 6 人给这份名单分一版学习小组。\n- 请把成绩层次、纪律平衡和男女搭配一起考虑进去。\n- 请给我一版内部用分组说明，再给一版可直接公布给学生的版本。\n\n## 注意事项\n- 默认先出草稿，发布前建议老师再看一遍特殊关系与实际班情\n- 不要在公布版中公开写学生敏感标签\n- 若规则冲突，优先显式标注无法同时满足的条件\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "35-class-cadre-assignment",
    "name": "场景 35｜班干部岗位分配",
    "slug": "35-class-cadre-assignment",
    "category": "班务治理",
    "description": ">-",
    "guide": "# 场景 35｜班干部岗位分配\n\n> 当新学期首次确定班干部；当阶段性调整班委分工；当需要设置主岗、副岗、轮岗或见习岗位；\n\n# 场景 35｜班干部岗位分配\n\n## 场景目标\n根据学生名单、岗位设置和班级管理要求，生成清楚、均衡、便于执行的班干部岗位分配方案，帮助班主任快速完成班委搭建、职责分工与后续培养安排。\n\n## 适用时机\n- 新学期首次确定班干部\n- 阶段性调整班委分工\n- 需要设置主岗、副岗、轮岗或见习岗位\n- 需要兼顾责任心、组织能力、表达能力、纪律示范、学习状态等因素\n- 需要输出班内公布版和老师内部培养版\n- 不适合替代学校正式评优评先或处分决定\n\n## 输入\n- 必填信息：学生名单、岗位清单、分配目标\n- 可选信息：责任心、表达能力、组织能力、纪律表现、学习态度、上课态度、培养潜力、回避组合、已有任职经历\n- 缺失时默认：优先均衡分配核心岗位，给出一版主岗建议表\n\n## 输出\n- 默认输出：一版班干部岗位分配表\n- 可选输出：主岗 / 副岗建议版、轮岗安排版、培养梯队版、学生公布版、内部备注版\n- 输出对象：班主任、学生、家长（如需）\n\n## 推荐语气\n- 清楚\n- 公平\n- 不冗长\n- 执行导向\n- 便于后续观察调整\n\n## 文件说明\n- `templates.md`：岗位分配表与说明模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接自动分配脚本\n\n## 直接给 AI 的说法\n- 请按这份名单给我分一版班干部岗位安排。\n- 请把责任心、表达能力、纪律示范和培养潜力一起考虑进去。\n- 请给我一版老师内部用安排说明，再给一版可直接对学生公布的版本。\n\n## 注意事项\n- 默认先出草稿，发布前建议老师再核对学生实际状态\n- 不要在公布版中公开写学生敏感标签或负面评价\n- 若岗位数量与学生能力结构不匹配，优先标注需后续培养或轮岗\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "36-classroom-task-assignment",
    "name": "场景 36｜小组任务分工 / 课堂分工安排",
    "slug": "36-classroom-task-assignment",
    "category": "班务治理",
    "description": ">-",
    "guide": "# 场景 36｜小组任务分工 / 课堂分工安排\n\n> 当课堂合作学习任务分工；当项目式学习、小组展示、主题活动分工；当需要明确组长、记录员、发言人、材料员、纪律提醒员等角色；\n\n# 场景 36｜小组任务分工 / 课堂分工安排\n\n## 场景目标\n根据小组名单、课堂任务和班级管理要求，生成清楚、均衡、便于执行的小组任务分工方案，帮助班主任或任课老师快速明确组内角色与责任。\n\n## 适用时机\n- 课堂合作学习任务分工\n- 项目式学习、小组展示、主题活动分工\n- 需要明确组长、记录员、发言人、材料员、纪律提醒员等角色\n- 需要兼顾学生表达力、执行力、合作度、学习态度和上课态度\n- 需要输出学生执行版和老师内部观察版\n- 不适合替代正式学业评价结论\n\n## 输入\n- 必填信息：小组名单、任务内容、分工目标\n- 可选信息：表达能力、组织能力、执行力、合作态度、学习态度、上课态度、回避搭配、轮岗要求\n- 缺失时默认：按组内角色均衡分配，给出一版基础分工表\n\n## 输出\n- 默认输出：一版小组任务分工表\n- 可选输出：角色安排建议版、轮岗版、学生执行版、老师内部备注版、观察重点摘要\n- 输出对象：班主任、任课老师、学生、家长（如需）\n\n## 推荐语气\n- 清楚\n- 公平\n- 不冗长\n- 执行导向\n- 方便课堂直接使用\n\n## 文件说明\n- `templates.md`：分工表与说明模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接自动分工脚本\n\n## 直接给 AI 的说法\n- 请按这份小组名单给我出一版课堂任务分工。\n- 请把表达力、执行力、合作度和学习态度一起考虑进去。\n- 请给我一版老师内部用说明，再给一版可直接发给学生执行的版本。\n\n## 注意事项\n- 默认先出草稿，发布前建议老师再核对课堂目标与学生实际状态\n- 不要在公布版中公开写学生敏感标签或负面评价\n- 若组内人数与角色数量不匹配，优先标注兼岗或轮岗安排\n\n## 风格要求\n输出风格严格遵循 `skills/_shared/VOICE_ANCHOR.md`。禁止使用套话式鼓励、万能结尾、空泛形容词。"
  },
  {
    "id": "37-peer-support-pairing",
    "name": "场景 37｜学生互助结对 / 帮扶对象分配",
    "slug": "37-peer-support-pairing",
    "category": "计划周报",
    "description": ">-",
    "guide": "# 场景 37｜学生互助结对 / 帮扶对象分配\n\n> 当新学期建立学习互助对子；当需要安排一帮一帮扶或同伴支持；当需要兼顾学习层次、责任心、沟通能力、性格稳定性和执行情况；\n\n# 场景 37｜学生互助结对 / 帮扶对象分配\n\n## 场景目标\n根据学生名单、学习层次和班级管理要求，生成清楚、均衡、便于执行的互助结对或帮扶对象分配方案，帮助班主任快速建立学生之间的支持关系与跟进机制。\n\n## 适用时机\n- 新学期建立学习互助对子\n- 需要安排一帮一帮扶或同伴支持\n- 需要兼顾学习层次、责任心、沟通能力、性格稳定性和执行情况\n- 需要避开不适合同组或同伴的学生组合\n- 需要输出学生执行版和老师内部观察版\n- 不适合替代正式心理评估或处分决定\n\n## 输入\n- 必填信息：学生名单、结对目标、分配规则\n- 可选信息：学业层次、性格特点、责任心、品行、上课态度、学习态度、沟通能力、回避组合、重点关注对象\n- 缺失时默认：优先按互补原则输出一版基础结对表\n\n## 输出\n- 默认输出：一版互助结对表\n- 可选输出：帮扶目标版、阶段跟进版、学生执行版、内部备注版、观察重点摘要\n- 输出对象：班主任、学生、家长（如需）\n\n## 推荐语气\n- 清楚\n- 公平\n- 不冗长\n- 执行导向\n- 便于后续跟进\n\n## 文件说明\n- `templates.md`：结对表与说明模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接自动配对脚本\n\n## 直接给 AI 的说法\n- 请按这份名单给我出一版学生互助结对安排。\n- 请把学习层次、责任心、沟通能力和学习态度一起考虑进去。\n- 请给我一版老师内部说明，再给一版可直接对学生公布的版本。\n\n## 注意事项\n- 默认先出草稿，发布前建议老师再核对实际关系和班情\n- 不要在公布版中公开写学生敏感标签或负面评价\n- 若规则冲突，优先标注无法同时满足的条件"
  },
  {
    "id": "38-rotation-duty-schedule",
    "name": "场景 38｜小组轮岗 / 值周岗位轮换",
    "slug": "38-rotation-duty-schedule",
    "category": "班务治理",
    "description": ">-",
    "guide": "# 场景 38｜小组轮岗 / 值周岗位轮换\n\n> 当小组内角色轮岗安排；当值周岗位按周轮换；当需要兼顾公平性、连续性、稳定性和培养机会；\n\n# 场景 38｜小组轮岗 / 值周岗位轮换\n\n## 场景目标\n根据小组名单、岗位设置和轮换周期，生成清楚、均衡、便于执行的小组轮岗或值周岗位轮换方案，帮助班主任减少重复排表工作并保持岗位分配公平。\n\n## 适用时机\n- 小组内角色轮岗安排\n- 值周岗位按周轮换\n- 需要兼顾公平性、连续性、稳定性和培养机会\n- 需要避免重点岗位长期集中在少数学生身上\n- 需要输出学生执行版和老师内部跟进版\n- 不适合替代学校正式评优评先或纪律处分决定\n\n## 输入\n- 必填信息：小组名单或学生名单、岗位清单、轮换周期\n- 可选信息：岗位难度、学生稳定性、责任心、学习态度、上课态度、回避规则、优先培养对象\n- 缺失时默认：按顺序均衡轮换，输出一版基础轮岗表\n\n## 输出\n- 默认输出：一版轮岗安排表\n- 可选输出：值周轮换表、岗位说明版、学生执行版、内部备注版、阶段调整建议\n- 输出对象：班主任、学生、家长（如需）\n\n## 推荐语气\n- 清楚\n- 公平\n- 不冗长\n- 执行导向\n- 便于长期使用\n\n## 文件说明\n- `templates.md`：轮岗表与说明模板\n- `examples/`：脱敏输入输出样例\n- `scripts/`：如后续需要可接自动轮岗脚本\n\n## 直接给 AI 的说法\n- 请按这份名单和岗位清单给我排一版四周轮岗表。\n- 请把责任心、稳定性和培养机会一起考虑进去。\n- 请给我一版老师内部说明，再给一版可直接发给学生执行的版本。\n\n## 注意事项\n- 默认先出草稿，发布前建议老师再核对特殊情况\n- 不要在公布版中公开写学生敏感标签或负面评价\n- 若岗位数量与人数不匹配，优先标注兼岗或空岗处理方式"
  },
  {
    "id": "39-points-reward-system",
    "name": "场景 39｜积分量化管理系统",
    "slug": "39-points-reward-system",
    "category": "班务治理",
    "description": ">-",
    "guide": "# 场景 39｜积分量化管理系统\n\n> 当新学期建立班级管理制度；当已有基础规则但需要系统化、量化；当希望引入游戏化机制提升学生参与积极性；\n\n# 场景 39｜积分量化管理系统\n\n## 场景目标\n帮助班主任建立一套可执行、可量化、有激励效果的班级积分管理制度，覆盖加减分规则、游戏化兑换机制、积分收集流程和公示方案，让班级日常行为管理从\"凭印象\"转为\"有数据\"。\n\n## 适用时机\n- 新学期建立班级管理制度\n- 已有基础规则但需要系统化、量化\n- 希望引入游戏化机制提升学生参与积极性\n- 需要让课代表、值日班长参与日常打分\n- 期中或期末需要根据积分做激励、评优或座位调整参考\n- 不适合替代学校正式纪律处分或德育评分系统\n\n## 输入\n- 必填信息：班级学生名单、希望覆盖的行为维度（如考勤、纪律、学习、卫生等）\n- 可选信息：学校已有常规检查项目、班级特色活动、奖惩偏好、是否引入游戏化机制\n- 缺失时默认：输出一套包含6大维度的标准积分规则 + 基础收集流程\n\n## 输出\n- 默认输出：积分规则表 + 收集流程说明 + 公示模板\n- 可选输出：游戏化\"班级大富翁\"规则、课代表打分授权说明、积分兑换奖励清单、学期积分继承方案\n- 输出对象：班主任（内部管理）、学生（规则公布）、家长（可选同步）\n\n## 推荐语气\n- 清晰\n- 公平\n- 正向激励为主\n- 规则明确、无歧义\n- 便于学生理解和执行\n\n## 文件说明\n- `templates.md`：积分规则模板、收集流程模板、游戏化规则模板、公示模板\n- `examples/`：脱敏输入输出样例\n\n## 直接给 AI 的说法\n- 请帮我设计一套班级积分量化管理方案，覆盖考勤、纪律、学习、卫生、体育、常规六个维度。\n- 我有一套加减分规则草稿，请帮我整理成可发布的学生版。\n- 请帮我设计一个游戏化的积分兑换系统，类似大富翁的玩法，学生可以用积分参与。\n- 请帮我整理课代表和值日班长的积分收集流程，要简单易操作。\n\n## 注意事项\n- 默认先出草稿，发布前建议老师根据班级实际情况调整分值和规则\n- 所有示例均使用占位符，不出现真实姓名、学校名或班级号\n- 游戏化机制建议先小范围试运行再全班推广\n- 积分规则公布后需保持稳定性，频"
  },
  {
    "id": "40-class-arrangement",
    "name": "场景 40｜班级编排方案（分组 / 座位 / 值日 / 班委一体化）",
    "slug": "40-class-arrangement",
    "category": "班务治理",
    "description": ">-",
    "guide": "# 场景 40｜班级编排方案（分组 / 座位 / 值日 / 班委一体化）\n\n> 当新学期第一次全面编排（分组、座位、值日、班委一步到位）；当阶段性大调整（需要同时重排分组和座位）；当班级引入积分 / 货币 / 游戏化管理模式时；\n\n# 场景 40｜班级编排方案（分组 / 座位 / 值日 / 班委一体化）\n\n## 场景目标\n根据学生名单和班级管理理念，一次性生成分组、座位、值日、班委岗位四位一体的班级编排方案，帮助班主任在新学期或新阶段快速搭建完整的班级运行结构。\n\n## 适用时机\n- 新学期第一次全面编排（分组、座位、值日、班委一步到位）\n- 阶段性大调整（需要同时重排分组和座位）\n- 班级引入积分 / 货币 / 游戏化管理模式时\n- 已有分组或班委框架，需要补充缺失环节\n- 不适合替代学校正式分班或行政决定\n\n## 输入\n- 必填信息：学生名单（含性别）、班级总人数、编排目标\n- 可选信息：\n  - 分组相关：每组人数、男女搭配要求、成绩层次、回避同组名单\n  - 座位相关：教室行列结构、座位主题风格（如大富翁地图式）、与积分联动规则\n  - 值日相关：值日周期、值日岗位清单、轮值规则\n  - 班委相关：岗位设置、人数配置、职责范围、薪资 / 积分标准\n  - 管理体系：积分规则、货币体系、奖惩标准\n- 缺失时默认：按人数均衡、男女搭配、4人一组输出基础编排方案\n\n## 输出\n- 默认输出：一版完整的班级编排方案（含分组表、座位图、值日表、班委岗位表）\n- 可选输出：\n  - 分组 + 组内编号版\n  - 座位地图标注版（含区域说明）\n  - 值日轮换表（按天 / 按周）\n  - 班委职责与薪资 / 积分标准版\n  - 积分与座位联动规则说明版\n  - 学生公布版 vs 内部备注版\n- 输出对象：班主任内部使用、班内公布、家长同步（如需）\n\n## 推荐语气\n- 清楚\n- 结构化\n- 执行导向\n- 不冗长\n- 便于后续微调\n\n## 文件说明\n- `templates.md`：分组表、座位图、值日表、班委岗位表、积分规则模板\n- `examples/`：脱敏输入输出样例\n\n## 直接给 AI 的说法\n- 请根据这份 48 人的名单，帮我一次性排好分组（12 组，每组 4"
  },
  {
    "id": "41-research-proposal",
    "name": "场景 41｜课题申报 / 教育科研项目申报",
    "slug": "41-research-proposal",
    "category": "学科教研",
    "description": ">-",
    "guide": "# 场景 41｜课题申报 / 教育科研项目申报\n\n> 当省/市/区级教育科学规划课题申报；当教师数字素养、教育评价改革等专项课题申报；当课题开题报告撰写；\n\n# 场景 41｜课题申报 / 教育科研项目申报\n\n## 场景目标\n帮助教师完成教育科研课题的选题论证、申报书撰写、开题报告和结题报告等全流程文档，提升课题申报质量和效率。\n\n## 适用时机\n- 省/市/区级教育科学规划课题申报\n- 教师数字素养、教育评价改革等专项课题申报\n- 课题开题报告撰写\n- 课题结题报告与成果总结\n- 教育评价改革典型案例撰写\n- 不适合替代学校行政层面的课题管理工作\n\n## 输入\n- 必填信息：课题方向/主题、申报级别（省/市/区）、申报人基本信息\n- 可选信息：已有文献、前期成果、学校条件、团队情况、经费预算要求、研究周期\n- 缺失时默认：按省级教育科学规划课题标准结构输出框架\n\n## 输出\n- 默认输出：课题申报书完整框架（含研究背景、文献综述、研究目标、研究方法、预期成果、经费预算）\n- 可选输出：开题报告模板、结题报告模板、典型案例体例、选题方向建议清单\n- 输出对象：教师本人、课题组、教科研管理部门\n\n## 推荐语气\n- 学术严谨\n- 逻辑清晰\n- 实事求是\n- 简洁有力\n\n## 文件说明\n- `templates.md`：申报书各部分模板、开题报告模板、结题报告模板、案例体例\n- `examples/`：脱敏输入输出样例\n\n## 直接给 AI 的说法\n- 我想申报一个关于AI赋能学科核心素养评价的省级课题，帮我生成申报书框架。\n- 请根据这个方向帮我写一份开题报告。\n- 帮我优化这份课题申报书的研究目标和预期成果部分。\n- 请列出当前教育科研的热点选题方向，帮我参考。\n\n## 注意事项\n- 课题内容需实事求是，不夸大研究基础和预期成果\n- 文献综述应客观反映研究现状，不遗漏重要文献\n- 研究方法需与研究目标匹配\n- 经费预算需符合申报单位管理规定\n- 所有示例均为脱敏处理，不包含真实学校、教师信息"
  },
  {
    "id": "42-gamified-class-management",
    "name": "场景 42｜游戏化班级管理 / 大富翁式班级管理系统",
    "slug": "42-gamified-class-management",
    "category": "班务治理",
    "description": ">-",
    "guide": "# 场景 42｜游戏化班级管理 / 大富翁式班级管理系统\n\n> 当新学期建立班级管理制度；当常规纪律/学习/卫生激励效果不足，需要引入趣味机制；当希望培养学生的经济意识、责任意识和规则意识；\n\n# 场景 42｜游戏化班级管理 / 大富翁式班级管理系统\n\n## 场景目标\n提供一套完整的游戏化班级管理方案，将大富翁机制融入日常班级管理，覆盖货币系统、职位系统、地产系统、卡片系统和排行榜，帮助班主任用游戏化思维激发学生内驱力。\n\n## 适用时机\n- 新学期建立班级管理制度\n- 常规纪律/学习/卫生激励效果不足，需要引入趣味机制\n- 希望培养学生的经济意识、责任意识和规则意识\n- 已有基础班规，需要增加激励层\n- 不适合替代学校正式的纪律处分制度\n- 不适合缺乏执行力的班级（需先建立基本秩序）\n\n## 输入\n- 必填信息：班级人数、年级、已有班规（如有）\n- 可选信息：希望重点管理的维度（考勤/纪律/卫生/学习/作业）、是否分组、班级现有积分制度\n- 缺失时默认：按标准50人班级输出完整游戏化管理方案\n\n## 输出\n- 默认输出：完整的游戏化班级管理规则手册（含货币、职位、地产、卡片、排行榜全系统）\n- 可选输出：单项子系统说明、学生版规则手册、家长说明信、积分记录表\n- 输出对象：班主任（内部管理版）、学生（执行版）、家长（知情版）\n\n## 推荐语气\n- 趣味生动\n- 规则清晰\n- 公平公正\n- 正向激励为主\n\n## 文件说明\n- `templates.md`：各子系统模板与规则模板\n- `examples/`：脱敏输入输出样例\n\n## 直接给 AI 的说法\n- 我想在班级里引入大富翁游戏化管理，帮我设计一整套规则。\n- 我班40人，想重点管纪律和作业，请帮我定制一套简化版游戏化管理方案。\n- 帮我写一份给家长的说明信，解释班级大富翁制度。\n- 我想调整卡片系统的概率，帮我重新设计牌面效果。\n\n## 注意事项\n- 游戏化管理是辅助手段，不能替代正常的师生关系和情感教育\n- 负面积分（惩罚）设置应克制，避免过度惩罚导致学生抵触\n- 定期根据班级实际情况调整规则，保持游戏新鲜感\n- 所有示例均为脱敏处理，不包含真实学生信息"
  },
  {
    "id": "43-smart-seat-grouping",
    "name": "场景 43｜智能座位编排系统",
    "slug": "43-smart-seat-grouping",
    "category": "班务治理",
    "description": ">-",
    "guide": "# 场景 43｜智能座位编排系统\n\n> 当新学期排座；当期中调座；当分组调整或重新编组；\n\n# 场景 43｜智能座位编排系统\n\n## 场景目标\n基于学生多维评分（学业排名、偏科程度、外向话多程度、自控力、领导力、情绪稳定性），通过算法实现组内优势互补、组间实力均衡的座位编排方案。固定 1+4 配对、2+3 配对，确保每组内学业层次搭配合理、性格特征对冲互补。\n\n## 适用时机\n- 新学期排座\n- 期中调座\n- 分组调整或重新编组\n- 需要兼顾学业互助与性格互补时\n- 不适合班级人数过少（低于 20 人）或过多（超过 60 人）的情况\n- 不适合需要特殊照顾的医学/视力/身高硬约束场景（需人工干预）\n\n## 输入\n- 必填：学生名单 + 多维评分表（CSV 或 Excel 导出的 CSV 格式）\n  - 字段：姓名、性别、学业排名段(1/2/3/4)、偏科程度(0-1)、外向话多(0-1)、自控力(0-1)、领导力(0-1)、情绪稳定性(0-1)、备注\n- 可选：特殊约束（如视力、身高、不可同组名单）\n- 缺失时默认：使用脚本自动按学业排名段分层，其余维度默认 0.5\n\n## 输出\n- 默认输出：分组方案表 + 编排理由 + 座位图（Markdown 格式）\n- 可选输出：调座说明、家长说明信、分组结果公示版\n- 输出对象：班主任（内部方案）、学生（分组公示）、家长（说明信）\n\n## 推荐语气\n- 客观\n- 公平\n- 专业\n- 正向引导\n- 避免标签化描述\n\n## 文件说明\n- `templates.md`：评分表结构模板、分组公示模板、调座说明模板、家长说明信模板\n- `examples/`：脱敏输入输出样例\n- `scripts/smart_seat_arrangement.py`：自动编排脚本（Python 标准库，无需额外依赖）\n\n## 直接给 AI 的说法\n- 请帮我根据这份评分表编排座位，48 人分 12 组，1 号和 4 号配对，2 号和 3 号配对，性格要互补。\n- 我有一份学生多维评分 CSV，请帮我生成智能座位分组方案，要求话多的配安静的，领导力强的配被动的。\n- 请帮我用智能编排脚本生成座位方案，同时输出编排理由和座位图。\n- 请根据以下评分数据帮"
  },
  {
    "id": "auto-exam-anxiety-response",
    "name": "auto-exam-anxiety-response",
    "slug": "auto-exam-anxiety-response",
    "category": "学情评价",
    "description": ">-",
    "guide": "**SKILL.md**  \n\n**问题场景**：学生考前出现情绪低落、失眠、逃避复习、频繁抱怨“考不好”等焦虑表现，影响备考状态。  \n\n**触发条件**：检测到学生提及“害怕考试”“肯定考砸”等负面词汇；观察到上课走神、作业拖延等行为；或家长反馈学生异常紧张。  \n\n**工作流程**：  \n1. **识别**：通过日常沟通、作业观察、心理量表初筛焦虑信号；  \n2. **沟通**：一对一倾听，共情表达“紧张很正常”，避免说教；  \n3. **引导**：协助拆解复习目标，教授深呼吸、正念等放松技巧；  \n4. **联动**：必要时联合心理老师、家长制定个性化支持计划。  \n\n**输出格式**：简明记录焦虑表现、干预措施及学生反馈，标注需持续关注的学生。  \n\n**注意事项**：尊重隐私，不贴标签；关注焦虑引发的躯体症状（如头痛、胃痛）；避免过度强调考试结果，聚焦过程支持。"
  },
  {
    "id": "edu-analytic-geometry",
    "name": "解析几何解题 → 交互网页",
    "slug": "edu-analytic-geometry",
    "category": "学科教研",
    "description": ">-",
    "guide": "# 解析几何解题 → 交互网页\n\n## 这个技能产出什么\n一个可直接用浏览器打开的单页 HTML（三栏）：\n- **左栏**：题面 + 动态控制台 —— 一个可变参数滑块（如直线倾斜角 θ / 动点参数 t）驱动实时\n  重算的几何量（交点坐标、斜率、数量积、弦长、面积…），以及\"理论范围条\"或\"定值指示\"。\n- **中栏**：分步解析（公式用 **KaTeX**），可一键收起把空间让给画板。\n- **右栏**：2D Canvas 动态几何画板（圆锥曲线 + 动直线/动点 + 向量 + 点标注 + 网格坐标轴），\n  叠加画笔涂鸦工具栏。\n\n形态与目标模板 `./template/board.html` 一致。\n\n## 依赖（重要）\n计算核心 `./lib/analytic_kernel.py` 依赖 **sympy**。运行脚本前先确认有能 import sympy 的\n解释器：`python3 -c \"import sympy\"`（本机用 `/opt/homebrew/bin/python3.11`，sympy 1.14）。\n\n**缺库时**：若 import 报错（sympy 或后续任何库），**先询问用户是否安装**，同意后再装\n（`python3 -m pip install <库名>`）或换一个已装该库的解释器；**不要未经询问直接装**。\n下文 `python3` 均指这个能跑通依赖的解释器。\n\n## 工作流程\n\n### 第 1 步：得到 problem spec（三入口归一）\n把题目整理成结构化 spec（曲线类型与参数、已知点/条件、所求类型与对象、语言）。\n- **文字题**：直接抽取。\n- **图片**：视觉读图抽取，并**把识别到的题目回显给用户确认**（题面/曲线/参数/所求/语言）再继续。\n- **随机出题**：选曲线 + 题型，随机参数 → kernel 求解，用 `analytic_kernel.is_clean(...)` 判答案\n  是否规整，不规整就重抽。\n\n> **输出语言跟随提示词语言**：英文提示 → 英文网页，中文 → 中文。spec 记下 `language`。\n\n### 第 2 步：用 kernel 精确计算（不要心算"
  },
  {
    "id": "edu-chem-reaction",
    "name": "化学反应微观演示 → 交互网页",
    "slug": "edu-chem-reaction",
    "category": "学科教研",
    "description": ">-",
    "guide": "# 化学反应微观演示 → 交互网页\n\n## 这个技能产出什么\n一个可直接用浏览器打开的单页 HTML：一侧是反应对应的 **3D 分子动画**（Three.js，可旋转缩放，\n拖动“反应进度”滑块逐帧看 **化学键断裂/生成、原子重新组合**，分步高亮 + 浮动分子标签），\n另一侧是 **KaTeX 反应方程 + 分步讲解 + 原子守恒计数器**，并可选 **能量-反应进程曲线**、\n火焰、催化剂质子、电子转移等叠加层。形态与 `template/reaction.html` 一致。\n\n## 依赖（重要）\n计算核心 `lib/reaction_kernel.py` 依赖 **sympy**（用于配平）。运行脚本前先确认有一个能 import\nsympy 的 `python3`：跑 `python3 -c \"import sympy\"`（本机：`/opt/homebrew/bin/python3.11`）。\n\n**缺库时的处理（重要）**：若 import 报错（sympy 或后续用到的任何库都同理），**先询问用户是否安装**，\n同意后再装（`python3 -m pip install <库名>`）或换解释器；**不要未经询问直接装**。\n**RDKit 是可选项**：装了则混合几何会用它由 SMILES 生成真实构象，没装就用自建 VSEPR 库——\n两种都能跑，**本技能任何时候都不会自动安装 RDKit**。\n\n## 工作流程\n\n### 第 1 步：得到 reaction spec（三入口归一）\n把反应整理成结构化 spec（格式见 `references/problem-schema.md`）：反应物/产物、原子映射或显式原子、\n条件（点燃/通电/催化/可逆）、所属类别、分步讲解、**语言**。\n- **文字反应/方程**：直接抽取反应物与产物，调 kernel 自动配平。\n- **图片**：用视觉读图抽取方程，并**把识别到的反应回显给用户确认**（方程/条件/类别/语言）后再继续。\n- **随机出题**：从注册表挑一个反应，或在库内物种间组合并用 `balanced_coefficients` 配平、答案规整再用。\n\n> **输出语言跟随提示词语言**："
  },
  {
    "id": "edu-solid-geometry",
    "name": "立体几何解题 → 交互网页",
    "slug": "edu-solid-geometry",
    "category": "学科教研",
    "description": ">-",
    "guide": "# 立体几何解题 → 交互网页\n\n## 这个技能产出什么\n一个可直接用浏览器打开的单页 HTML：左侧题面/答案/分步解析（公式用 MathJax），\n右侧是题目对应的 3D 模型（Three.js，可旋转缩放，分步高亮关键元素并切换镜头）。\n形态与 `template/lesson.html` 一致。\n\n## 依赖（重要）\n计算核心 `lib/geometry_kernel.py` 依赖 **sympy**。运行脚本前先确认有一个能 import sympy 的\n`python3`：跑 `python3 -c \"import sympy\"`。\n\n**缺库时的处理（重要）**：若 import 报错（sympy 或后续用到的任何库都同理），**先询问用户是否安装**，\n得到同意后再帮忙安装（`python3 -m pip install <库名>`），或换一个已装该库的解释器；**不要未经询问直接装**。\n下文命令里的 `python3` 均指这个能跑通依赖的解释器。\n\n## 工作流程\n\n### 第 1 步：得到 problem spec（三入口归一）\n把题目整理成结构化 spec（格式见 `references/problem-schema.md`）：几何体类型与尺寸、\n已知构造点/条件、所求类型与对象、**语言**。\n- **文字题目**：直接抽取。\n- **图片**：用视觉读图抽取，并**把识别到的题目回显给用户确认**（题面/几何体/尺寸/所求/语言）后再继续。\n- **随机出题**：选定几何体与题型，用 kernel 随机参数求解，答案不规整就重抽。\n\n> **输出语言跟随提示词语言**：英文提示 → 英文网页，中文 → 中文。spec 里记下 `language`。\n\n### 第 2 步：用 kernel 精确计算（不要心算）\n按 `references/conventions.md` 的建系约定与解法配方，调用 `lib/geometry_kernel.py`：\n得到精确坐标、关键向量、法向量、最终答案，以及各步骤要展示的中间量（均为 LaTeX 字符串）。\n顶点的 three.js 坐标用 `kernel.to_three(points, scale)"
  }
] as const;

export function findMatchingCoreSkills(query: string, limit = 5): CoreSkillSpec[] {
  const q = (query || "").trim().toLowerCase();
  if (!q) return CORE_TEACHING_SKILLS.slice(0, limit);
  const tokens = q.split(/[\s,，。！？、/]+/).filter((t) => t.length >= 2);
  const scored = CORE_TEACHING_SKILLS.map((sk) => {
    const hay = `${sk.id} ${sk.name} ${sk.category} ${sk.description}`.toLowerCase();
    let score = 0;
    if (hay.includes(q)) score += 10;
    for (const tok of tokens) {
      if (hay.includes(tok)) score += 3;
    }
    return { sk, score };
  }).filter((item) => item.score > 0);
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((item) => item.sk);
}
