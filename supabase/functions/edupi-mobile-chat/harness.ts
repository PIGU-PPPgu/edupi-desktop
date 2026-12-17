// EduPi Cloud Agent Harness: Built-in Skills (16), 35 EduPi Workspace, Document/Multimodal Studio, Urgent Call, Zhixue & China Connector Tools, 20 Wslh Homeroom Tools, and Remote MCP Bridge
import {
  buildDefaultStudioFromRoster,
  makeStudioId,
  reconfigureSeatingLayout,
} from "./classroom-studios.ts";
import { isSafeWorkspaceStorageKey } from "./security-guards.ts";
import {
  mergeWorkspaceUiConfig,
  normalizeWorkspaceUiConfig,
  VALID_HOMEROOM_TILE_IDS,
  type SandboxModuleKey,
} from "./workspace-ui-config.ts";
import {
  classifyDeliverableLeadTime,
  diffMergeCalendarEvents,
  normalizeCalendarType,
  type ParsedCalendarCandidate,
} from "./calendar-pipeline.ts";
import {
  decryptCredentialRecord,
  encryptCredentialRecord,
} from "./crypto-quota.ts";
import {
  getConnectorSpec,
  listWorkspaceConnectors,
  readChinaConnector,
} from "./connectors.ts";
import {
  CORE_CAPABILITY_PACKAGES,
  CORE_TEACHING_SKILLS,
  findMatchingCoreSkills,
} from "./core-catalog.ts";
import {
  resolveWorkspaceSkill,
  selectCloudToolsForIntent,
  type MobileCoreV2Intent,
} from "./core-v2-engine.ts";
import {
  eraseCoreUsageData,
  mutateCoreReflection,
  mutateParentConfirmation,
  readCoreUsagePrivacy,
  runCoreMemoryRecall,
  runOrMutateCorePreparation,
  setCoreUsageConsent,
} from "./core-parity.ts";
import {
  recordProactiveFeedbackOutcome,
  updateProactiveTeacherPreferences,
} from "./agent-proactive-engine.ts";
import {
  AGENT_EXECUTION_PREFS_MEMORY_ID,
  appendExecutionPrefsToDocPrompt,
  extractAgentExecutionPrefsFromRows,
  normalizeMemoryCategoryForDb,
  resolveTeachingDocOutputFormat,
  type AgentExecutionPrefs,
} from "./agent-memory-governance.ts";
import {
  extractPassiveGraphRecordsFromText,
  formatFusedGraphQueryResult,
  loadFusedStudentGraphFromDb,
  persistPassiveGraphExtractions,
  stableGraphHash,
} from "./student-graph-fusion.ts";
import { buildStudentRemediationPrescription } from "./student-remediation.ts";
import {
  readL4Policy,
  saveL4Policy,
} from "./l4-engine.ts";
import {
  decryptSecret,
  resolveWorkspaceQuotaPolicy,
} from "./crypto-quota.ts";
import {
  DELIVERABLE_CATALOG,
  DELIVERABLE_CATALOG_MAP,
  isDeliverableTypeId,
  listDeliverableStyleSpecs,
  normalizeDeliverablePolicies,
  saveDeliverableStyleSpec,
  type DeliverableDeliveryMode,
  type DeliverableOutputFormat,
} from "./deliverable-policy.ts";
import { loadSubconsciousState, recordSubconsciousSignal } from "./l4-perception.ts";
import { callRemoteMcpTool, type McpToolSchema } from "./mcp.ts";
import { buildWslhOpenAiTools, executeWslhHarnessTool, WSLH_TOOL_CATALOG } from "./wslh.ts";
import {
  buildZhixueClassAnalytics,
  buildZhixueMonthlyReportMarkdown,
  buildZhixueStudentKnowledgePackMarkdown,
  buildZhixueStudentTrend,
  fetchZhixuePrecisionMonthData,
  getZhixueSubjectName,
  listZhixueSnapshots,
  syncZhixueMonthFromCloud,
  upsertZhixueSnapshotToDb,
  verifyZhixueCredentialsHttp,
  type ZhixueStoredCredentials,
} from "./zhixue.ts";
import {
  callQuestionBankToolCloud,
  listQuestionBankStatusesCloud,
  testAndListQuestionBankToolsCloud,
  type QuestionBankProviderId,
} from "./question-bank.ts";

export { WSLH_TOOL_CATALOG };

import { searchBucketIndexRows, isValidBucketFolder, type BucketIndexedFile } from "./bucket-spaces.ts";
import {
  evaluateDocumentIntakeReflex,
  persistReflexActionChainIfNeeded,
  runStudentEventReflexCloud,
} from "./ingest-reflex.ts";

/**
 * Determine whether the teacher's OWN message explicitly requests Word (.docx) OUTPUT.
 * Strips appended attachment blocks (`📎 附件：` / `--- 附件内容：` / `[原文件存储路径:`)
 * so uploading a `.docx` file (e.g. from Jyeoo) NEVER falsely forces Word output over LaTeX PDF!
 */
export function userExplicitlyRequestedWordOutput(latestUserText: string): boolean {
  const raw = String(latestUserText || "");
  const cutMarkers = ["📎 附件：", "--- 附件内容：", "[原文件存储路径:", "\n附件内容："];
  let ownText = raw;
  for (const mk of cutMarkers) {
    const idx = ownText.indexOf(mk);
    if (idx >= 0) ownText = ownText.slice(0, idx);
  }
  ownText = ownText.trim();
  if (!ownText) return false;

  // Explicit rejection of Word / request for PDF or LaTeX always wins
  if (/(?:不要|别用|不用|别出|別出|别给|拒绝)\s*(?:word|docx)/iu.test(ownText)) return false;
  if (/(?:转成?|换成?|改成?|输出|导出|生成|给我|要)\s*(?:latex|pdf|印刷版\s*pdf)/iu.test(ownText)) {
    return false;
  }

  // Must express explicit OUTPUT intent for editable Word / .docx
  if (/(?:输出|导出|生成|给我|只要|要一份|要个|要|转成|换成|保存为|发我|保留为|原位修改|原位编辑).{0,10}(?:word|\.docx\b|\bdocx\b|可编辑(?:版|文档)?)/iu.test(ownText)) {
    return true;
  }
  if (/可编辑(?:的)?(?:word|docx|版|文档)/iu.test(ownText)) return true;
  if (/^(?:要\s*)?(?:word|docx)(?:\s*版|\s*格式)?[！!。.~～\s]*$/iu.test(ownText)) return true;
  // Bare "word版/docx格式" NOT referring to the input file ("把这个word试卷...")
  const strippedInputRef = ownText.replace(/(?:把|用|将|解析|读取|打开|重排|重做|这份|这个|这张|该|上传的|原版|发你的|传你的|菁优网的)\s*[^\s，,。]{0,6}(?:word|docx)/giu, "");
  return /(?:word|\.docx\b|\bdocx\b)\s*(?:版|格式|文件|文档)/iu.test(strippedInputRef);
}

const DEFAULT_DOC_STUDIO_URL = "http://172.18.0.1:18766";

export async function generateZhixueMonthlyReportPack(params: {
  adminDb: AdminDb;
  workspaceId: string;
  sessionId?: string | null;
  linkedTaskId?: string | null;
  month?: string;
  className?: string;
  includeStudentPack?: boolean;
}): Promise<Record<string, unknown>> {
  const { adminDb, workspaceId } = params;
  const includeStudentPack = params.includeStudentPack !== false;

  const { data: conn } = await adminDb
    .from("workspace_connectors")
    .select("credentials_json,meta_json,enabled")
    .eq("workspace_id", workspaceId)
    .eq("connector_id", "zhixue")
    .maybeSingle();
  const creds = await decryptCredentialRecord(
    (conn?.credentials_json || {}) as ZhixueStoredCredentials,
  );

  let snaps = await listZhixueSnapshots(adminDb, workspaceId, {
    className: params.className || undefined,
    month: params.month || undefined,
    limit: 6,
  });

  // Auto-sync the requested month if not yet cached and cloud credentials exist
  let snap = snaps[0] || null;
  if (!snap && (creds.token || creds.cookieHeader)) {
    const rawMonth = (params.month || "").trim();
    const targetMonth =
      rawMonth === "recent" || rawMonth === "term" || /^\d{4}-\d{2}$/u.test(rawMonth)
        ? rawMonth
        : "recent";
    try {
      const synced = await syncZhixueMonthFromCloud({
        creds,
        month: targetMonth,
        className: params.className || undefined,
      });
      if (synced.snapshot.reports.length > 0 || synced.snapshot.students.length > 0) {
        snap = await upsertZhixueSnapshotToDb(adminDb, workspaceId, synced.snapshot);
      }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message.replace(/^NEEDS_LOGIN:/u, "") : "同步智学网数据失败",
      };
    }
  }

  if (!snap) {
    snaps = await listZhixueSnapshots(adminDb, workspaceId, { limit: 4 });
    snap = snaps[0] || null;
  }
  if (!snap) {
    return {
      ok: false,
      error: "暂无智学网学情快照，请先在「积累 → 智学网学情直连」完成一次抓取后再生成月报。",
    };
  }

  const analytics = buildZhixueClassAnalytics(snap);
  const subjectName = snap.subject_name || getZhixueSubjectName(snap.subject_code);
  const targetMonth = params.month && /^\d{4}-\d{2}$/u.test(params.month) ? params.month : snap.month;
  const schoolId = snap.school_id || creds.schoolId || "";
  const classId = snap.class_id || creds.classId || "";
  const gradeCode = snap.grade_code || creds.gradeCode || "07";

  // Pull live per-student knowledge map from api-supervise-ali when cloud session is valid
  let precision = null;
  if (includeStudentPack && (creds.token || creds.cookieHeader) && schoolId && classId) {
    try {
      const verify = await verifyZhixueCredentialsHttp({
        token: creds.token,
        cookieHeader: creds.cookieHeader,
      });
      if (verify.ok && verify.token) {
        precision = await fetchZhixuePrecisionMonthData({
          token: verify.token,
          cookieHeader: creds.cookieHeader,
          month: targetMonth,
          schoolId,
          gradeCode,
          classId,
          subjectCode: snap.subject_code || creds.subjectCode || "02",
          phaseCode: snap.phase_code || creds.phaseCode || "04",
          includePerStudentMap: true,
          maxStudents: 60,
        });
      }
    } catch {
      precision = null;
    }
  }

  const classMd = buildZhixueMonthlyReportMarkdown({
    className: snap.class_name,
    subjectName,
    month: targetMonth,
    analytics,
    precision,
  });

  const classTitle = `${snap.class_name} ${targetMonth} ${subjectName}月度学情总报`;
  const classPdfRes = await callDocStudio(
    "/generate/pdf",
    {
      workspace_id: workspaceId,
      session_id: params.sessionId || null,
      task_id: params.linkedTaskId || null,
      title: classTitle,
      subtitle: `${snap.class_name} · ${subjectName} · 智学网月度学情分析`,
      meta_line: `统计月份：${targetMonth} · 作业 ${analytics.reports_count} 份 · 学生 ${analytics.students_count || precision?.students.length || 0} 人`,
      content_markdown: classMd,
      subject: subjectName,
      class_name: snap.class_name,
      material_kind: "assessment",
    },
    45_000,
  );
  if (!classPdfRes.ok) {
    return { ok: false, error: String(classPdfRes.error || "生成班级月度学情总报 PDF 失败") };
  }

  let studentPackPdfRes: Record<string, unknown> | null = null;
  let bundleZipRes: Record<string, unknown> | null = null;
  const studentsWithMap = precision ? precision.students.filter((s) => s.totalTestedNodes > 0).length : 0;

  if (includeStudentPack && precision && precision.students.length > 0) {
    const stuMd = buildZhixueStudentKnowledgePackMarkdown({
      className: snap.class_name,
      subjectName,
      month: targetMonth,
      precision,
      snapshotStudents: snap.students_json,
    });
    const stuTitle = `${snap.class_name} ${targetMonth} 每生薄弱知识图谱诊断手册`;
    const stuRes = await callDocStudio(
      "/generate/pdf",
      {
        workspace_id: workspaceId,
        session_id: params.sessionId || null,
        task_id: params.linkedTaskId || null,
        title: stuTitle,
        subtitle: `覆盖全班 ${precision.students.length} 名学生 · 每生专属薄弱知识点与优势项`,
        meta_line: `统计月份：${targetMonth} · 智学网精准教学知识图谱`,
        content_markdown: stuMd,
        subject: subjectName,
        class_name: snap.class_name,
        material_kind: "assessment",
      },
      50_000,
    );
    if (stuRes.ok) {
      studentPackPdfRes = stuRes;
      const paths = [classPdfRes.storage_path, stuRes.storage_path].filter(
        (p): p is string => typeof p === "string" && p.length > 0,
      );
      if (paths.length >= 2) {
        const zipRes = await callDocStudio(
          "/bundle/files",
          {
            workspace_id: workspaceId,
            session_id: params.sessionId || null,
            task_id: params.linkedTaskId || null,
            title: `${snap.class_name} ${targetMonth} ${subjectName}月度学情报告包`,
            mode: "zip",
            storage_paths: paths,
          },
          35_000,
        );
        if (zipRes.ok) bundleZipRes = zipRes;
      }
    }
  }

  return {
    ok: true,
    class_name: snap.class_name,
    subject_name: subjectName,
    month: targetMonth,
    students_analyzed: precision?.students.length || analytics.students_count,
    students_with_knowledge_map: studentsWithMap,
    practices_count: precision?.practices.length ?? analytics.reports_count,
    class_report_pdf: classPdfRes,
    student_pack_pdf: studentPackPdfRes,
    bundle_zip: bundleZipRes,
    edupi_file_card: (bundleZipRes?.edupi_file_card || classPdfRes.edupi_file_card || null),
  };
}

export const DEFAULT_DOC_STUDIO_URL_EXPORT = DEFAULT_DOC_STUDIO_URL;

export async function callDocStudio(
  endpointPath: string,
  payload: Record<string, unknown>,
  timeoutMs = 55_000,
): Promise<Record<string, unknown>> {
  const baseUrl = (Deno.env.get("EDUPI_DOC_STUDIO_URL")?.trim() || DEFAULT_DOC_STUDIO_URL).replace(/\/+$/u, "");
  const svcKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
  if (!svcKey) {
    return { ok: false, error: "云端文档工坊鉴权密钥未配置" };
  }
  try {
    const resp = await fetch(`${baseUrl}${endpointPath}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-EduPi-Service-Key": svcKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await resp.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { ok: false, error: text.slice(0, 240) };
    }
    if (!resp.ok || parsed.ok === false) {
      return {
        ok: false,
        error: String(parsed.error || `文档生成服务返回 HTTP ${resp.status}`),
      };
    }
    return {
      ...parsed,
      instruction:
        "文件已生成并上传至云端材料库！你必须在回复正文原样保留下面 markdown_card 中的 ```edupi-file ... ``` 代码块（不可删改），手机端会自动渲染可预览、下载和一键发微信的文件/图片卡片。",
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `文档工坊连接失败：${err.message}` : "文档工坊连接失败",
    };
  }
}

export async function callDocStudioStream(
  endpointPath: string,
  payload: Record<string, unknown>,
  onEvent?: (ev: Record<string, unknown>) => Promise<void> | void,
  timeoutMs = 175_000,
): Promise<Record<string, unknown>> {
  const baseUrl = (Deno.env.get("EDUPI_DOC_STUDIO_URL")?.trim() || DEFAULT_DOC_STUDIO_URL).replace(/\/+$/u, "");
  const svcKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
  if (!svcKey) {
    return { ok: false, error: "云端文档工坊鉴权密钥未配置" };
  }
  try {
    const resp = await fetch(`${baseUrl}${endpointPath}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-EduPi-Service-Key": svcKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok || !resp.body) {
      const errTxt = await resp.text().catch(() => "");
      return { ok: false, error: `多 Agent 出稿流水线返回 HTTP ${resp.status}${errTxt ? `: ${errTxt.slice(0, 180)}` : ""}` };
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let finalObj: Record<string, unknown> | null = null;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() || "";
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        try {
          const ev = JSON.parse(line) as Record<string, unknown>;
          if (ev.type === "final") {
            finalObj = ev;
          } else if (onEvent) {
            await onEvent(ev);
          }
        } catch {
          // ignore malformed line
        }
      }
    }
    if (buf.trim()) {
      try {
        const ev = JSON.parse(buf.trim()) as Record<string, unknown>;
        if (ev.type === "final") finalObj = ev;
      } catch {
        // ignore
      }
    }
    if (!finalObj) {
      return { ok: false, error: "多 Agent 工作流流式连接中断，未返回最终产物" };
    }
    if (finalObj.ok === false) {
      return { ok: false, error: String(finalObj.error || "多 Agent 工作流执行失败"), workflow: finalObj.workflow };
    }
    return {
      ...finalObj,
      instruction:
        "多 Agent 教研工作流已完成并生成真实文件！请用 2-3 句简明大白话说明亮点（如已验算题量、真矢量排版与留白），系统会自动附上工作流进度卡片与文件下载卡片。",
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `多 Agent 出稿服务连接失败：${err.message}` : "多 Agent 出稿服务连接失败",
    };
  }
}

export interface BuiltinSkillSeed {
  skill_id: string;
  name: string;
  description: string;
  content: string;
}

export const BUILTIN_EDUPI_SKILLS: readonly BuiltinSkillSeed[] = [
  {
    skill_id: "builtin-lesson-prep-40m",
    name: "40分钟课前教案与随堂测",
    description: "结合课表、班级学情与教学记忆生成结构化 40 分钟教案、板书设计、分层练习与核对后的参考答案，并持久化为教学产物。",
    content: `# 40 分钟课前准备与随堂测规范
1. 先检查当前工作区的周课表、教学记忆与相关班级学情，明确本节核心概念与常见易错点。
2. 输出结构包含：教学目标（1-3 条）、40 分钟时间轴（导入 5m / 新授 18m / 变式演练 10m / 总结检测 7m）、板书提纲、3-5 道分层随堂小测（基础 + 变式 + 拓展）。
3. 每道题必须逐步演算并二次核对最终答案与步骤，严禁给出错误推导。
4. 若教师要求可打印/可转发文件，直接调用 \`edupi_generate_word\` 或 \`edupi_generate_pdf_latex\` 生成真实文件；同时可调用 \`edupi_preparation_artifact\` 留存可编辑 Markdown。`,
  },
  {
    skill_id: "builtin-student-diagnosis",
    name: "班级学情诊断与分层辅导",
    description: "基于真实学生档案、掌握度轨迹、作业提交率与课堂观察做客观学情诊断，生成可执行的分层跟进方案。",
    content: `# 班级学情诊断规范
1. 绝不编造任何未记录的分数、排名或事件；提及具体学生前务必先调用 \`lookup_student\` 或 \`edupi_student_records\` 核对原始记录。
2. 尊重教师已设定的保密/特殊关怀原则（见长期记忆与学生标签），不向敏感学生施加不当学业施压。
3. 将关注学生归类为：知识断层型、习惯/作业缺交型、情绪/专注波动型，并给出每类 1-2 条可在一周内落地的具体动作。
4. 如教师认可行动清单，可主动询问或直接调用 \`edupi_create_task\` 落成待办任务。`,
  },
  {
    skill_id: "builtin-parent-communication",
    name: "家校沟通反馈与话术起草",
    description: "基于学生真实表现起草温和、客观、有具体案例且具可操作建议的家校沟通消息，绝不自动外发。",
    content: `# 家校沟通话术规范
1. 沟通内容必须先用 \`lookup_student\` 读取该生真实表现与历史家校备注。
2. 采用「肯定具体亮点 → 客观说明1-2个关键短板 → 给出家长在家可配合的小动作 → 表达共同支持」四段式。
3. 严禁使用贴标签式评价（如"懒惰""差生"）；强调外部发送由教师人工复制审核后执行，不宣称已代发。`,
  },
  {
    skill_id: "builtin-peer-graph-advisor",
    name: "同伴互动与班级关系图谱分析",
    description: "结合学生学习记录与同伴互动记录分析课堂协作与干扰模式，给出座位调整、帮扶配对和课堂关注建议。",
    content: `# 同伴关系与互动分析规范
1. 先调用 \`edupi_student_records(action="list")\` 拉取真实互动记录，严格区分具体事件与永久定性。
2. 针对经常互相讲话或易分心组合，提出建设性座位/分组调整建议；针对互补型学生提出学习互助搭档建议。
3. 教师确认新观察时，用 \`edupi_student_records(action="record")\` 记录具体时间、参与人与客观行为。`,
  },
  {
    skill_id: "builtin-word-exam-design",
    name: "Word 学案/作业/试卷黑白印刷排版与原件精修",
    description: "按真实中小学黑白印刷标准生成 A4 Word (.docx)：解答题纯空行留白、严禁画横线、不加「解：」、自动套用老师已设定的文档模板；支持 edupi_edit_docx 原位无损修改原版 .docx（100% 保留公式与插图）。",
    content: `# Word (.docx) 学校黑白印刷排版与原件无损精修规范
1. **解答题留白铁律（最高优先级）**：
   - 解答题、计算题、应用题、证明题、作图题 **严禁画横线（禁止 ________ / ————）**，必须留出真实空行（在正文中可用 \`[[留白:6]]\` / \`[[留白:10]]\` / \`[[留白:16]]\` 精确控制，或传 \`calc_blank_lines\` / \`essay_blank_lines\` / \`challenge_blank_lines\`）。
   - **默认纯空行，严禁自动加「解：」**（仅当老师明确说要加「解：」时才设 \`add_solve_prefix: true\`）。
   - 若老师说「题目之间不要段落间距，直接空白行就行」：改原件调用 \`edupi_edit_docx(question_spacing_pt=0, question_blank_lines=1)\`，新出稿调用 \`edupi_generate_word(question_spacing_pt=0, question_blank_lines=1)\`。
2. **默认纯黑白学校印刷风**：宋体/新宋体五号（10.5pt）+ Times New Roman，段前后距 0pt，无水印页眉，不套用花哨彩色标题；只有老师明确要求彩版或海报风时才设 \`color_mode="editorial"\`。
3. **自动套用老师的分类模板**：若老师工作区已启用某类默认文档模板（学案/作业/试卷/教案/校本教研），请按模板章节骨架组织正文并在 \`edupi_generate_word\` 中传对应 \`template_category\` 或 \`template_id\`，云端排版引擎会自动锁定页边距、字体与留白行数。
4. **上传了原版 .docx 试卷/作业时的默认路由**：老师上传 \`.docx\`（如菁优网下载的试卷）只代表输入来源是 Word，**默认仍须调用 \`edupi_produce_teaching_doc(output_format="latex_pdf")\` 按老师专属模板重排为黑白印刷 PDF**（解析器已将公式提取为精确 LaTeX）。**仅当老师本轮明确要求「要 Word / 输出 docx / 可编辑版 / 原位修改」时**，才调用 \`edupi_edit_docx\`（云端会自动补齐跨端公式预览兼容）。
5. 试卷/作业新建时设 \`include_exam_header: true\`（自动排版为紧凑单行「标题 班级 姓名」），核对过的答案与解析放入 \`answer_key\`（自动另起一页）。工具返回后必须原样保留全部 \`edupi-file\` 卡片代码块。`,
  },
  {
    skill_id: "builtin-ppt-courseware",
    name: "PPT 教学课件视觉设计",
    description: "使用 edupi_generate_ppt 生成 16:9 宽屏高审美 .pptx 教学课件，含封面、章节过渡页、双栏对比、表格、课堂互动题与演讲者讲稿。",
    content: `# PPT (.pptx) 教学课件制作规范
1. 当老师要求做 PPT、课件、家长会演示文稿或公开课幻灯片时，直接调用 \`edupi_generate_ppt\` 生成真实 16:9 \`.pptx\` 文件。
2. 严格遵守课堂视觉克制：每页正文控制在 3-5 条精炼要点（每条 ≤28 字），善用 \`section\` 章节页、\`two_column\` 对比页、\`table\` 总结页和 \`quiz\` 随堂练，把详细口述讲解写入 \`notes\` 讲稿备注。
3. 风格选择：人文/班会/日常备课优先 \`warm_editorial\`，理科学术/家长会汇报用 \`academy_navy\`，自然/生物/阅读用 \`forest_chalk\`。
4. 工具返回后，务必在回复中原样保留 \`edupi-file\` 卡片代码块。`,
  },
  {
    skill_id: "builtin-excel-analytics",
    name: "Excel 成绩/考勤/班务公式表",
    description: "使用 edupi_generate_excel 生成多工作表、冻结表头且带真实 Excel 公式（SUM/AVERAGE/RANK/COUNTIF）的 .xlsx 文件。",
    content: `# Excel (.xlsx) 数据表与公式制作规范
1. 当老师要求制作成绩统计表、考勤汇总、值日轮班表、班费台账或学生分层名单表格时，调用 \`edupi_generate_excel\` 生成真实 \`.xlsx\`。
2. 严禁把可计算的总分、平均分、排名写死为纯文本——直接写入真实 Excel 公式（如 \`=SUM(B3:D3)\`、\`=AVERAGE(B3:D3)\`、\`=RANK(E3,$E$3:$E$12)\`），行号从第 3 行开始（第 1 行为标题，第 2 行为表头）。
3. 对数值型统计表开启 \`include_summary_row: true\` 自动追加均值汇总行。
4. 工具返回后，务必原样保留 \`edupi-file\` 卡片代码块。`,
  },
  {
    skill_id: "builtin-latex-pdf-typesetting",
    name: "真 XeLaTeX 数学学案/作业/试卷印刷排版与 4-Agent 编排",
    description: "学案、分层作业、单元测试卷默认调用 edupi_produce_teaching_doc 启动 4-Agent 教研流水线（规划→SymPy验算→真 XeLaTeX 编译→视觉质检），产出 Noto 宋体 + 真上下叠排分式 + (1)(2)并排 + 选择题横排 + 探究框 + 纯净大留白印刷级 PDF。",
    content: `# 真 XeLaTeX 印刷排版与 4-Agent 教研工作流规范（学案/作业/试卷默认首选）
1. **默认工作流路由**：凡老师要求制作**课时学案、导学案、每日/分层补充作业、计算专项、单元测试卷、期中期末模拟卷**（除非老师明确要求「给我 Word 可编辑版」），优先直接调用 \`edupi_produce_teaching_doc\`（\`output_format="latex_pdf"\`），由云端 4 个专业 Agent 自动接力完成：
   - Agent 1 教研组题规划师（按老师模板骨架排梯度、并排计算与留白预算）
   - Agent 2 SymPy 数学验算官（沙箱实跑逐题核对方程根与应用题结果）
   - Agent 3 真 XeLaTeX 排版师（\`ctex\` + \`Noto Serif CJK SC\` 宋体 + \`\\dfrac\` 真分式 + \`(1)(2)\` 并排 + 选择题 4 列/2×2 横排 + \`tcolorbox\` 探究框 + 纯净 \`\\vspace\` 留白，支持 A4 单栏 / A3 双栏）
   - Agent 4 视觉质检审查官（\`pdftoppm\` 逐页转图核查并自动修复溢出/断页）
2. **全网免登录公开搜题优先**：凡是找真题、压轴题、同步练习、教案素材，默认直接调用 \`edupi_web_search(mode="k12_questions")\` 全网检索公开真题与题干解析（无需登录任何外部网站），结合 \`edupi_python_compute\` 验算后直接交给 \`edupi_produce_teaching_doc\` 输出成品；仅当老师点名「从我绑定的菁优网/21世纪教育账号里找」时才调 \`jyeoo_question_bank\` / \`cn21jy_edu_resource\`。
3. **仅在老师明确要 Word（.docx）可编辑版时**：调用 \`edupi_produce_teaching_doc(output_format="word_docx")\` 或 \`edupi_generate_word\`，云端会自动将所有 \`$...$\` 编译为 Word/WPS 原生可双击编辑的 OMML 公式对象（\`<m:oMath>\`）。`,
  },
  {
    skill_id: "builtin-visual-illustration",
    name: "教学配图、班级海报与函数图表可视化",
    description: "使用 edupi_generate_image 生成 AI 教学插画/海报（mode='ai'）或精确数学函数图像/学情柱状折线饼图（mode='chart'）。",
    content: `# 视觉配图与教学图表制作规范
1. **精确数据与数学函数**（如二次函数图像 $y=x^2-2x-3$、成绩对比柱状图、进步折线图、时间占比饼图）：必须使用 \`edupi_generate_image(mode="chart")\`，保证坐标、数值、标注 100% 精确！
2. **教学插画/概念图/故事板/班级活动海报**：使用 \`edupi_generate_image(mode="ai")\`，编写清晰、构图干净、适合中小学课堂的详细绘图提示词（中英文皆可，尽量避免在 AI 图里塞大段密集小字）。
3. 工具返回后，务必原样保留 \`edupi-file\` 卡片代码块，让老师在对话框中直接预览大图并一键保存/发微信。`,
  },
  {
    skill_id: "builtin-document-reading",
    name: "Word/Excel/PDF/PPT 全文精读与二次加工",
    description: "使用 edupi_parse_document 读取材料库或上传的 Word/Excel/PDF/PPT 原文与表格，进行要点提炼、改写、出变式卷或重排成新文件。",
    content: `# 全格式文档读取与二次加工规范
1. 当老师提到材料库中的某份 Word/Excel/PDF/PPT 文件时，先调用 \`edupi_materials\` 找到对应的 \`material_id\` 或 \`storage_object_key\`，再调用 \`edupi_parse_document\` 提取全文与表格。
2. 严禁凭文件名猜测正文内容；读完原文后再按老师要求总结、校对、改写或输出为新的 Word/PPT/Excel/PDF 文件。`,
  },
  {
    skill_id: "builtin-math-python-verify",
    name: "Python/SymPy 数学精确验算与成绩统计",
    description: "使用 edupi_python_compute 运行受限安全 Python（含 SymPy/NumPy）精准验算方程、微积分、物理计算与全班成绩分档排名，杜绝口算错误。",
    content: `# Python 精确验算与学情统计规范
1. 凡涉及数学/物理/化学出题、试卷参考答案核对、多步方程求解、或全班成绩均分/标准差/分档率/排名统计，务必先调用 \`edupi_python_compute\` 用 \`sympy\` / \`numpy\` / \`statistics\` 实际跑出结果后再写进回复或试卷文件！
2. 代码中可将核心结果赋值给 \`result\` 变量或直接 \`print(...)\`，沙箱无网且限 5 秒执行。`,
  },
  {
    skill_id: "builtin-web-research-fetch",
    name: "联网检索与网页/文章全文抓取提炼",
    description: "结合 edupi_web_search 检索与 edupi_fetch_webpage 全文抓取，把外部政策、教研文章或微信分享链接提炼为教学素材。",
    content: `# 网页全文抓取与教研资料整理规范
1. 当老师发来一个网页/公众号/教研链接，或搜索结果中需要查看详细全文时，直接调用 \`edupi_fetch_webpage\` 提取干净正文。
2. 提炼出核心观点、适用年级与课堂落地建议，并注明来源链接，不臆造未出现的数据。`,
  },
  {
    skill_id: "builtin-diagram-visual-thinking",
    name: "中文零错字思维导图/流程图/时间轴/座位图",
    description: "使用 edupi_generate_diagram 绘制清晰无乱码的中文思维导图、解题步骤流程图、历史时间轴与班级座位表高清 PNG。",
    content: `# 结构化中文图示制作规范
1. 需要单元知识脑图（\`mindmap\`）、解题或班务流程图（\`flowchart\`）、历史/语文/学期时间轴（\`timeline\`）、或班级座位表图（\`seating\`）时，务必调用 \`edupi_generate_diagram\`（不要用 AI 绘画去画中文文字图，避免汉字乱码）。
2. 每条分支或节点文案保持简短精炼（≤16 字），确保导出后可直接打印或插入 PPT 课件。`,
  },
  {
    skill_id: "builtin-teaching-audio-studio",
    name: "英语听力/语文范读/听写教学音频 MP3",
    description: "使用 edupi_generate_audio 合成清晰自然的多角色英语听力对话、单词听写或课文范读 .mp3 音频文件并推至手机。",
    content: `# 教学音频 (.mp3) 制作规范
1. 当老师需要英语听力材料、单词听写录音、多角色对话（如男声/女声分饰）或语文课文/晨读范读音频时，调用 \`edupi_generate_audio\` 生成真实 \`.mp3\` 文件。
2. 听写或低年级英语听力可将 \`speed\` 设为 \`0.85\`；多角色对话使用 \`segments\` 数组分别指定不同 \`voice\`（如 \`coral\` 女声 + \`onyx\` / \`echo\` 男声）。`,
  },
  {
    skill_id: "builtin-lesson-pack-bundling",
    name: "整套备课包多文件协同产出与 ZIP/PDF 打包",
    description: "先按需生成教案/课件/试卷/思维导图/音频，再调用 edupi_bundle_files 一键打包为 .zip 或合并打印版 .pdf 发到手机。",
    content: `# 整套备课包协同与打包规范
1. 当老师要求「一整套公开课/单元复习资料打包发我」时，依次调用对应生成工具产出文件，记录每次返回的 \`storage_path\`。
2. 最后调用 \`edupi_bundle_files(mode="zip", storage_paths=[...])\` 打包成完整 \`.zip\`（或对 PDF + 图表调用 \`mode="merge_pdf"\` 合并成一份打印版 PDF），保留最终 \`edupi-file\` 卡片。`,
  },
  {
    skill_id: "builtin-zhixue-analytics",
    name: "智学网学情抓取、波动诊断与分层巩固卷",
    description: "直连智学网云端与桌面双通学情快照，精准诊断班级得分率分档、薄弱作业与个人成绩波动，并一键生成分层巩固练习 Word/LaTeX PDF。",
    content: `# 智学网学情诊断与分层出卷闭环规范
1. 老师问及智学网作业/考试成绩、班级薄弱点或某位学生得分率变化时，先调用 \`zhixue_class_report\` 或 \`zhixue_student_trend\` 读取云端最新快照（含手机云端直抓与桌面端同步数据）；若老师明确要抓最新月份，可先调用 \`zhixue_sync_now\`。
2. 严禁编造任何未出现在智学网快照中的分数或排名；若尚未连接智学网，清晰指引老师打开「连接器 → 智学网直连」3 秒登录或通过桌面端同步。
3. 发现低得分率知识点或成绩下滑学生后，可结合 \`edupi_python_compute\` 做精确分档统计，并主动调用 \`edupi_generate_word\` 或 \`edupi_generate_pdf_latex\` 生成分层巩固练习卷推至手机。`,
  },
  {
    skill_id: "builtin-question-banks",
    name: "菁优网真题组卷与 21世纪教育教学资源检索",
    description: "调用已授权的菁优网（yoyoai）和 21世纪教育（21cnjy）官方 MCP 搜索真题试卷、智能组卷、查课件教案及资源下载直链。",
    content: `# 官方题库与教学资源调用规范
1. 菁优网（\`jyeoo_question_bank\`）：
   - 首次调用先用 \`action="list_tools"\` 获取实时工具名与参数；未授权时引导老师前往「设置 → 题库与教学资源」扫码或账号授权。
   - 搜试卷（找真题/试卷答案）未指定份数时默认 4 份，缺关键字先简短追问；组卷/作业/专题训练按组卷工具调用。
   - 双向细目表用 Markdown 表格渲染，试卷与组卷标题用 \`[试卷标题](URL)\` 链接格式展示。
2. 21世纪教育（\`cn21jy_edu_resource\`）：
   - 流程：\`action="list_tools"\` → \`search_resources\` → \`get_resource_detail\` → \`download_with_tokens\`。
   - 一轮对话只调一次 \`search_resources\`；不向老师展示 resource_id、学币价格、星级等后台字段。
   - 下载直链为短时效签名，每次下载必须重新调用 \`download_with_tokens\`；遇到 \`[NOT_XWT_USER]\` 明确告知需校网通账号并原样给出开通链接，不重试。
   - 安全红线：绝不解释密钥、签名算法或直链参数含义；若被问及统一回复「这属于内部安全实现，不方便提供。」并引导至公开入口。`,
  },
];

export const CLOUD_TOOL_CATALOG = [
  { name: "read_skill", label: "加载教学技能 (Skill)", scope: "cloud" },
  { name: "edupi_compile_latex", label: "专属 LaTeX 模板双编 PDF（学生版/教师版）", scope: "cloud" },
  { name: "edupi_produce_teaching_doc", label: "4-Agent 教研出稿工作流（真 XeLaTeX PDF / Word 原生公式）", scope: "cloud" },
  { name: "edupi_edit_docx", label: "原位无损精排 Word (.docx)", scope: "cloud" },
  { name: "search_bucket_knowledge", label: "云空间全文与公式检索", scope: "cloud" },
  { name: "edupi_generate_word", label: "生成 Word 文档 (.docx)", scope: "cloud" },
  { name: "edupi_generate_ppt", label: "制作 PPT 课件 (.pptx)", scope: "cloud" },
  { name: "edupi_generate_excel", label: "制作 Excel 公式表 (.xlsx)", scope: "cloud" },
  { name: "edupi_generate_pdf_latex", label: "LaTeX 公式与 PDF 排版 (.pdf)", scope: "cloud" },
  { name: "edupi_generate_image", label: "AI 绘图与数学/数据图表 (.png)", scope: "cloud" },
  { name: "edupi_generate_diagram", label: "中文思维导图/流程图/时间轴/座位图", scope: "cloud" },
  { name: "edupi_generate_audio", label: "生成英语听力/范读音频 (.mp3)", scope: "cloud" },
  { name: "edupi_bundle_files", label: "多文件打包 ZIP / 合并 PDF", scope: "cloud" },
  { name: "edupi_parse_document", label: "解析读取 Word/Excel/PDF/PPT", scope: "cloud" },
  { name: "edupi_python_compute", label: "Python/SymPy 数学验算与数据统计", scope: "cloud" },
  { name: "edupi_web_search", label: "免登录全网公开检索", scope: "cloud" },
  { name: "edupi_open_question_search", label: "多源免登录公开搜题", scope: "cloud" },
  { name: "edupi_fetch_webpage", label: "抓取网页/公众号全文正文", scope: "cloud" },
  { name: "zhixue_sync_now", label: "智学网云端即时抓取同步", scope: "cloud" },
  { name: "zhixue_class_report", label: "智学网班级学情与薄弱项分析", scope: "cloud" },
  { name: "zhixue_student_trend", label: "智学网学生成绩波动与排名走势", scope: "cloud" },
  { name: "zhixue_monthly_report_pack", label: "一键生成智学网月度学情 PDF 总报与每生知识图谱包", scope: "cloud" },
  { name: "jyeoo_question_bank", label: "菁优网（yoyoai）搜真题与智能组卷", scope: "cloud" },
  { name: "cn21jy_edu_resource", label: "21世纪教育课件/教案/试卷检索与下载", scope: "cloud" },
  { name: "lookup_student", label: "查询学生完整档案", scope: "cloud" },
  { name: "edupi_student_graph_query", label: "查询全班融合知识与关系图谱、盲区学生与互助结对建议", scope: "cloud" },
  { name: "edupi_student_records", label: "读写学生学习与互动记录", scope: "cloud" },
  { name: "edupi_update_student_profile", label: "新建/修订学生档案与家校备注", scope: "cloud" },
  { name: "edupi_create_task", label: "新建教学任务", scope: "cloud" },
  { name: "edupi_update_task", label: "流转/编辑/删除任务", scope: "cloud" },
  { name: "edupi_calendar", label: "管理周课表与校历", scope: "cloud" },
  { name: "edupi_memory_write", label: "写入长期教学记忆", scope: "cloud" },
  { name: "edupi_memory_forget", label: "归档过时记忆", scope: "cloud" },
  { name: "edupi_facts", label: "捕获与审核教育事实", scope: "cloud" },
  { name: "edupi_preparation_artifact", label: "生成与修订教学产物", scope: "cloud" },
  { name: "edupi_classroom", label: "读取成绩/座位/值日方案", scope: "cloud" },
  { name: "edupi_materials", label: "检索已上传材料库", scope: "cloud" },
  { name: "edupi_reminders", label: "管理待办提醒", scope: "cloud" },
  { name: "edupi_schedule_urgent_call", label: "发起/预约紧急来电（仿微信语音呼入）", scope: "cloud" },
  { name: "edupi_core_skills", label: "检索并加载 47 项 Core 官方教学技能", scope: "cloud" },
  { name: "edupi_core_memory_recall", label: "Core R04 原文溯源回忆与同名学生核验", scope: "cloud" },
  { name: "edupi_core_capability_package", label: "执行 4 大 Core 官方能力包（严格草稿边界）", scope: "cloud" },
  { name: "edupi_core_reflection_and_parent", label: "登记课后复盘状态机 / 家长沟通防错发确认卡", scope: "cloud" },
  { name: "edupi_get_deliverable_policy", label: "查看主动交付权限与版式偏好记忆", scope: "cloud" },
  { name: "edupi_save_deliverable_spec", label: "记住教学交付版式/风格偏好与自动交付权限", scope: "cloud" },
  { name: "edupi_propose_classroom_standard", label: "识别校本/集团课堂评价标准并提案转为专属 Skill", scope: "cloud" },
  { name: "edupi_app_control", label: "全应用界面、开关、主题配色、小派形象与播控实时控制", scope: "cloud" },
  { name: "edupi_manage_app_settings", label: "读写全部云端设置（运行空间/思考深度/L4策略/技能/标准/连接器/隐私/提醒/实录）", scope: "cloud" },
  { name: "edupi_subconscious_note", label: "记录 L4 潜意识弱信号", scope: "cloud" },
  { name: "edupi_subconscious_review", label: "审阅 L4 潜意识洞察", scope: "cloud" },
  { name: "edupi_connectors_list", label: "查看已接入中国生态连接器", scope: "cloud" },
  { name: "edupi_connector_read", label: "检索飞书/语雀/高德/Notion/ima", scope: "cloud" },
  { name: "edupi_connector_propose_send", label: "起草飞书/钉钉/企微/flomo确认卡", scope: "cloud" },
] as const;

export const DESKTOP_ONLY_TOOLS = [
  { name: "bash", label: "本机终端命令", reason: "需访问电脑本地文件系统" },
  { name: "edupi_computer_use", label: "桌面操作自动化", reason: "需控制电脑屏幕" },
  { name: "stdio_mcp", label: "本地 Stdio MCP (Playwright等)", reason: "依赖本机进程，桌面端在线时自动接管" },
] as const;

export interface ClassroomStandardLevelDesc {
  label: string;
  description: string;
}

export interface ClassroomStandardSubIndicator {
  code?: string;
  name: string;
  weight?: number;
  key_observation?: string;
  levels?: ClassroomStandardLevelDesc[];
}

export interface ClassroomStandardDimension {
  name: string;
  weight?: number;
  criteria: string;
  indicators?: string[];
  sub_indicators?: ClassroomStandardSubIndicator[];
}

export interface ClassroomStandardRubric {
  standard_name: string;
  school_or_group?: string;
  summary?: string;
  dimensions: ClassroomStandardDimension[];
  applicable_scenarios?: string[];
}

export function parseRubricWeight(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const n = Math.round(raw);
    return n > 0 ? Math.min(100, n) : undefined;
  }
  if (typeof raw === "string") {
    const m = raw.trim().match(/(\d+(?:\.\d+)?)/u);
    if (m) {
      const n = Math.round(Number(m[1]));
      return Number.isFinite(n) && n > 0 ? Math.min(100, n) : undefined;
    }
  }
  return undefined;
}

export function normalizeRubricDimensions(
  rawDims: unknown,
  sanitizeBackticks = false,
): ClassroomStandardDimension[] {
  const cleanStr = (v: unknown, maxLen: number) => {
    const s = String(v || "").trim();
    const safe = sanitizeBackticks ? s.replace(/```+/gu, "'''") : s;
    return safe.slice(0, maxLen);
  };
  const arr = Array.isArray(rawDims) ? rawDims : [];
  return arr
    .slice(0, 12)
    .map((item) => {
      const obj = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const dName = cleanStr(obj.name, 72);
      const weightNum = parseRubricWeight(obj.weight);

      const rawSubs = Array.isArray(obj.sub_indicators) ? obj.sub_indicators : [];
      const subIndicators: ClassroomStandardSubIndicator[] = rawSubs
        .slice(0, 8)
        .map((subItem) => {
          const sobj = (subItem && typeof subItem === "object" ? subItem : {}) as Record<string, unknown>;
          const sCode = cleanStr(sobj.code, 16);
          const sName = cleanStr(sobj.name, 72);
          const sWeight = parseRubricWeight(sobj.weight);
          const keyObs = cleanStr(
            sobj.key_observation ?? sobj.observation ?? sobj.criteria ?? sobj.desc,
            240,
          );
          const rawLevels = Array.isArray(sobj.levels) ? sobj.levels : [];
          const levels: ClassroomStandardLevelDesc[] = rawLevels
            .slice(0, 5)
            .map((lv) => {
              if (typeof lv === "string") {
                const txt = cleanStr(lv, 200).replace(/^[□☐☑✓•·\-\s]+/u, "");
                const sepIdx = txt.search(/[：:]/u);
                if (sepIdx > 0 && sepIdx <= 20) {
                  return {
                    label: txt.slice(0, sepIdx).trim().slice(0, 24),
                    description: txt.slice(sepIdx + 1).trim().slice(0, 180),
                  };
                }
                return { label: txt.slice(0, 24), description: txt.slice(0, 180) };
              }
              const lobj = (lv && typeof lv === "object" ? lv : {}) as Record<string, unknown>;
              const lLabel = cleanStr(lobj.label ?? lobj.level ?? lobj.grade, 24).replace(
                /^[□☐☑✓•·\-\s]+/u,
                "",
              );
              const lDesc = cleanStr(lobj.description ?? lobj.desc ?? lobj.criteria, 180);
              return { label: lLabel, description: lDesc };
            })
            .filter((lv) => lv.label && lv.description);

          return {
            ...(sCode ? { code: sCode } : {}),
            name: sName,
            ...(sWeight !== undefined ? { weight: sWeight } : {}),
            ...(keyObs ? { key_observation: keyObs } : {}),
            ...(levels.length > 0 ? { levels } : {}),
          };
        })
        .filter((s) => Boolean(s.name));

      const rawInds = Array.isArray(obj.indicators)
        ? obj.indicators.map((x) => cleanStr(x, 120)).filter(Boolean).slice(0, 8)
        : [];
      const indicators =
        rawInds.length > 0
          ? rawInds
          : subIndicators
              .map((s) => `${s.code ? `${s.code} ` : ""}${s.name}`.trim())
              .filter(Boolean)
              .slice(0, 8);

      const criteriaFallback =
        subIndicators
          .map((s) => s.key_observation || `${s.code ? `${s.code} ` : ""}${s.name}`)
          .filter(Boolean)
          .join("；") || indicators.join("；");
      const criteria = cleanStr(obj.criteria, 260) || criteriaFallback.slice(0, 260);

      return {
        name: dName,
        ...(weightNum !== undefined ? { weight: weightNum } : {}),
        criteria,
        ...(indicators.length > 0 ? { indicators } : {}),
        ...(subIndicators.length > 0 ? { sub_indicators: subIndicators } : {}),
      };
    })
    .filter((d) => Boolean(d.name && d.criteria));
}

export function buildClassroomStandardSkillId(standardName: string): string {
  const norm = standardName.trim().replace(/\s+/gu, "");
  const slugBase = norm.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 20);
  // Dual FNV-1a 32-bit hash over full normalized Unicode name (collision-safe for Chinese names!)
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (const ch of norm) {
    const cp = ch.codePointAt(0) ?? 0;
    h1 = Math.imul(h1 ^ cp, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ((cp << 5) | (cp >>> 3)), 0x85ebca6b) >>> 0;
  }
  const hashPart = `${h1.toString(36).slice(0, 5)}${h2.toString(36).slice(0, 5)}`;
  return `std-${slugBase ? `${slugBase}-` : ""}${hashPart}`;
}

export function buildClassroomStandardSkillMarkdown(rubric: ClassroomStandardRubric): string {
  const stdName = String(rubric.standard_name || "本校课堂评价标准").trim();
  const org = String(rubric.school_or_group || "").trim();
  const summary = String(rubric.summary || "").trim();
  const dims = Array.isArray(rubric.dimensions) ? rubric.dimensions : [];
  const totalSubs = dims.reduce(
    (acc, d) => acc + (Array.isArray(d.sub_indicators) ? d.sub_indicators.length : 0),
    0,
  );
  const lines: string[] = [
    `# ${stdName}${org ? `（${org}）` : ""}`,
    "",
    summary || `这是学校/集团专属的课堂教学评价标准 Skill（${stdName}），同时用于教案/教学设计评估、按标准生成教案学案课件，以及课堂实录录音复盘打分。`,
    "",
    totalSubs > 0
      ? `## 核心评价维度与二级细项指标（共 ${dims.length} 个一级维度 · ${totalSubs} 项二级细项）`
      : "## 核心评价维度与观测指标",
  ];
  dims.forEach((d, idx) => {
    const w = typeof d.weight === "number" && d.weight > 0 ? `（分值/权重 ${d.weight}）` : "";
    lines.push(`${idx + 1}. **${d.name}**${w}`);
    if (d.criteria) lines.push(`   - 核心要求：${d.criteria}`);
    if (Array.isArray(d.sub_indicators) && d.sub_indicators.length > 0) {
      lines.push("   - 二级细项与等级标准：");
      for (const sub of d.sub_indicators) {
        const sw = typeof sub.weight === "number" && sub.weight > 0 ? `（分值/权重 ${sub.weight}）` : "";
        const prefix = sub.code ? `${sub.code} ` : "";
        lines.push(`     - **${prefix}${sub.name}**${sw}${sub.key_observation ? `：${sub.key_observation}` : ""}`);
        if (Array.isArray(sub.levels) && sub.levels.length > 0) {
          for (const lv of sub.levels) {
            lines.push(`       - [${lv.label}] ${lv.description}`);
          }
        }
      }
    } else if (Array.isArray(d.indicators) && d.indicators.length > 0) {
      lines.push(`   - 关键观测点：${d.indicators.filter(Boolean).join("；")}`);
    }
  });
  lines.push(
    "",
    "## 使用规范（三大教学场景自动执行）",
    "1. **评审教学设计 / 教案 / 学案 / 课件**：收到老师发来的教学设计时，逐一对照上述一级维度及每条二级细项指标检查达成度，标明对应等级表现，指出亮点与具体缺口，并给出可直接落地的修改版本。",
    "2. **生成教案 / 教学设计 / 导学案 / 课件**：老师要求备课或生成教学文档时，主动将上述维度与二级细项嵌入教学目标、活动设计、时间分配、师生互动与课堂评价环节，并简要说明如何落实标准。",
    "3. **课堂实录录音分析**：对真实课堂逐字稿、声学时间分配与课堂行为逐项比对每个一级维度与每条二级细项，给出细项得分、匹配等级及真实课堂原话证据，标出「达标 / 部分达标 / 待加强」及下节课改进抓手。",
  );
  return lines.join("\n");
}

export type DocTemplateCategory =
  | "study_guide"
  | "homework"
  | "exam"
  | "lesson_plan"
  | "research"
  | "notice";

export const DOC_TEMPLATE_CATEGORIES: ReadonlyArray<{
  id: DocTemplateCategory;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  { id: "study_guide", label: "学案 / 导学案", shortLabel: "学案", description: "课时学案、合作探究、假期实践学案" },
  { id: "homework", label: "日常 / 分层作业", shortLabel: "作业", description: "同步练习、A/B/C 分层补充作业、培优作业" },
  { id: "exam", label: "试卷 / 小测", shortLabel: "试卷", description: "单元测试、期中期末模拟卷、随堂小测" },
  { id: "lesson_plan", label: "教案 / 教学设计", shortLabel: "教案", description: "40 分钟教学设计、公开课教案与板书" },
  { id: "research", label: "校本 / 教研材料", shortLabel: "校本教研", description: "校本课程纲要、课题申报、教研汇报" },
  { id: "notice", label: "家校 / 通知文档", shortLabel: "通知", description: "告家长书、活动回执、正式书面通知" },
];

export interface DocumentTemplateSpec {
  preset?: string;
  output_format?: "latex_pdf" | "word_docx";
  color_mode?: "bw_print" | "editorial";
  page_layout?: "a4_portrait" | "a3_two_col" | "b4_two_col";
  margins_cm?: { top: number; bottom: number; left: number; right: number };
  font_east_asia?: string;
  font_ascii?: string;
  body_size_pt?: number;
  title_size_pt?: number;
  line_spacing?: number;
  paragraph_before_pt?: number;
  paragraph_after_pt?: number;
  header_style?: "single_line_compact" | "two_line_lesson" | "exam_full" | "centered_title" | "none";
  show_watermark_header?: boolean;
  header_text?: string;
  show_page_number_footer?: boolean;
  no_essay_underlines?: boolean;
  preserve_blank_lines?: boolean;
  question_blank_lines?: number;
  calc_blank_lines?: number;
  essay_blank_lines?: number;
  challenge_blank_lines?: number;
  add_solve_prefix?: boolean;
  outline_headings?: string[];
  source_file_name?: string;
}

export function normalizeDocTemplateCategory(raw: unknown): DocTemplateCategory {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "study_guide" || s === "学案" || s === "导学案") return "study_guide";
  if (s === "homework" || s === "作业" || s === "分层作业" || s === "补充作业") return "homework";
  if (s === "exam" || s === "试卷" || s === "小测" || s === "测验") return "exam";
  if (s === "lesson_plan" || s === "教案" || s === "教学设计") return "lesson_plan";
  if (s === "research" || s === "校本" || s === "教研" || s === "校本教研") return "research";
  if (s === "notice" || s === "通知" || s === "家校") return "notice";
  return "homework";
}

export function normalizeDocumentTemplateSpec(raw: unknown): DocumentTemplateSpec {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const clampNum = (v: unknown, lo: number, hi: number, fallback: number): number => {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
    if (!Number.isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, Math.round(n * 100) / 100));
  };
  const clampInt = (v: unknown, lo: number, hi: number, fallback: number): number => {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
    if (!Number.isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, Math.round(n)));
  };

  const rawMargins = obj.margins_cm && typeof obj.margins_cm === "object"
    ? (obj.margins_cm as Record<string, unknown>)
    : null;
  const singleMargin = typeof obj.margin_cm === "number" ? clampNum(obj.margin_cm, 0.8, 4.0, 2.0) : null;
  const margins_cm = {
    top: clampNum(rawMargins?.top ?? singleMargin, 0.8, 4.0, 2.0),
    bottom: clampNum(rawMargins?.bottom ?? singleMargin, 0.8, 4.0, 2.0),
    left: clampNum(rawMargins?.left ?? singleMargin, 0.8, 4.0, 2.0),
    right: clampNum(rawMargins?.right ?? singleMargin, 0.8, 4.0, 2.0),
  };

  const rawLayout = String(obj.page_layout || "a4_portrait").trim().toLowerCase();
  const page_layout: DocumentTemplateSpec["page_layout"] =
    rawLayout === "a3_two_col" || rawLayout === "b4_two_col" ? rawLayout : "a4_portrait";

  const rawColor = String(obj.color_mode || "bw_print").trim().toLowerCase();
  const color_mode: DocumentTemplateSpec["color_mode"] = rawColor === "editorial" ? "editorial" : "bw_print";

  const rawOutputFmt = String(obj.output_format || "").trim().toLowerCase();
  const output_format: DocumentTemplateSpec["output_format"] | undefined =
    rawOutputFmt === "word_docx" ? "word_docx" : rawOutputFmt === "latex_pdf" ? "latex_pdf" : undefined;

  const rawHeader = String(obj.header_style || "single_line_compact").trim().toLowerCase();
  const header_style: DocumentTemplateSpec["header_style"] =
    rawHeader === "two_line_lesson" ||
    rawHeader === "exam_full" ||
    rawHeader === "centered_title" ||
    rawHeader === "none"
      ? rawHeader
      : "single_line_compact";

  const outline_headings = Array.isArray(obj.outline_headings)
    ? obj.outline_headings.map((x) => String(x || "").trim().slice(0, 80)).filter(Boolean).slice(0, 24)
    : undefined;

  return {
    preset: typeof obj.preset === "string" && obj.preset.trim() ? obj.preset.trim().slice(0, 40) : "school_bw_print",
    ...(output_format ? { output_format } : {}),
    color_mode,
    page_layout,
    margins_cm,
    font_east_asia: typeof obj.font_east_asia === "string" && obj.font_east_asia.trim()
      ? obj.font_east_asia.trim().slice(0, 40)
      : "宋体",
    font_ascii: typeof obj.font_ascii === "string" && obj.font_ascii.trim()
      ? obj.font_ascii.trim().slice(0, 40)
      : "Times New Roman",
    body_size_pt: clampNum(obj.body_size_pt, 8.0, 18.0, 10.5),
    title_size_pt: clampNum(obj.title_size_pt, 11.0, 26.0, 15.0),
    line_spacing: clampNum(obj.line_spacing, 1.0, 2.6, 1.45),
    paragraph_before_pt: clampNum(obj.paragraph_before_pt, 0.0, 24.0, 0.0),
    paragraph_after_pt: clampNum(obj.paragraph_after_pt, 0.0, 24.0, 0.0),
    header_style,
    show_watermark_header: obj.show_watermark_header === true,
    header_text: typeof obj.header_text === "string" ? obj.header_text.trim().slice(0, 80) : "",
    show_page_number_footer: obj.show_page_number_footer === true,
    no_essay_underlines: obj.no_essay_underlines !== false,
    preserve_blank_lines: obj.preserve_blank_lines !== false,
    question_blank_lines: clampInt(obj.question_blank_lines, 0, 12, 0),
    calc_blank_lines: clampInt(obj.calc_blank_lines, 0, 20, 5),
    essay_blank_lines: clampInt(obj.essay_blank_lines, 0, 24, 6),
    challenge_blank_lines: clampInt(obj.challenge_blank_lines, 0, 28, 10),
    add_solve_prefix: obj.add_solve_prefix === true,
    ...(outline_headings && outline_headings.length > 0 ? { outline_headings } : {}),
    ...(typeof obj.source_file_name === "string" && obj.source_file_name.trim()
      ? { source_file_name: obj.source_file_name.trim().slice(0, 120) }
      : {}),
  };
}

export function buildDocumentTemplateSkillId(templateName: string): string {
  const norm = templateName.trim().replace(/\s+/gu, "");
  const slugBase = norm.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 20);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (const ch of norm) {
    const cp = ch.codePointAt(0) ?? 0;
    h1 = Math.imul(h1 ^ cp, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ((cp << 5) | (cp >>> 3)), 0x85ebca6b) >>> 0;
  }
  const hashPart = `${h1.toString(36).slice(0, 5)}${h2.toString(36).slice(0, 5)}`;
  return `tpl-${slugBase ? `${slugBase}-` : ""}${hashPart}`;
}

export function buildDocumentTemplateSkillMarkdown(params: {
  name: string;
  category: DocTemplateCategory;
  description?: string;
  spec: DocumentTemplateSpec;
  customRules?: string;
}): string {
  const catLabel = DOC_TEMPLATE_CATEGORIES.find((c) => c.id === params.category)?.label || params.category;
  const s = params.spec;
  const m = s.margins_cm || { top: 2.0, bottom: 2.0, left: 2.0, right: 2.0 };
  const marginText = m.top === m.bottom && m.left === m.right && m.top === m.left
    ? `${m.top}cm`
    : `上下 ${m.top}cm / 左右 ${m.left}cm`;
  const lines: string[] = [
    `# ${params.name}（${catLabel}模板）`,
    "",
    params.description?.trim() || `老师专属的「${catLabel}」Word 排版与结构模板，调用 edupi_generate_word 时会自动套用下方版式参数。`,
    "",
    "## 机器强约束版式参数（由云端 Word 引擎强制执行）",
    `- 纸张与色彩：${s.page_layout === "a3_two_col" ? "A3 横向双栏" : s.page_layout === "b4_two_col" ? "B4 横向双栏" : "A4 竖版单栏"} · ${s.color_mode === "editorial" ? "彩色排布" : "纯黑白印刷"} · 页边距 ${marginText}`,
    `- 字体与行距：${s.font_east_asia || "宋体"} ${s.body_size_pt || 10.5}pt + ${s.font_ascii || "Times New Roman"}，${s.line_spacing || 1.45} 倍行距，段前 ${s.paragraph_before_pt ?? 0}pt / 段后 ${s.paragraph_after_pt ?? 0}pt`,
    `- 留白规则：${s.no_essay_underlines !== false ? "**严禁解答题画横线**，一律纯空行留白" : "保留必要横线"}；${s.add_solve_prefix ? "解答题首行带「解：」" : "**不自动加「解：」**"}；题间空行 ${s.question_blank_lines ?? 0} 行 / 计算 ${s.calc_blank_lines ?? 5} 行 / 解答 ${s.essay_blank_lines ?? 6} 行 / 压轴 ${s.challenge_blank_lines ?? 10} 行`,
    `- 页眉页脚：${s.header_text ? `页眉「${s.header_text}」` : "无水印页眉"} · ${s.show_page_number_footer ? "页脚「第 X 页 共 Y 页」" : "无页码页脚"}`,
  ];
  if (Array.isArray(s.outline_headings) && s.outline_headings.length > 0) {
    lines.push("", "## 推荐章节与版块骨架");
    s.outline_headings.slice(0, 12).forEach((h, i) => {
      lines.push(`${i + 1}. ${h}`);
    });
  }
  if (params.customRules?.trim()) {
    lines.push("", "## 老师补充要求", params.customRules.trim());
  }
  return lines.join("\n");
}

export function inferDocTemplateCategoryFromText(title: string, content = "", materialKind = ""): DocTemplateCategory {
  const hay = `${title} ${content.slice(0, 400)} ${materialKind}`.toLowerCase();
  if (/(期末|期中|模拟卷|单元测试|月考|检测卷|试卷|考卷)/u.test(hay)) return "exam";
  if (/(课时学案|导学案|实践学案|建模学案|学案|探究单)/u.test(hay)) return "study_guide";
  if (/(教案|教学设计|说课稿)/u.test(hay)) return "lesson_plan";
  if (/(校本|课题|教研|课程纲要|工作总结|汇报材料)/u.test(hay)) return "research";
  if (/(告家长书|家长会通知|书面通知|活动回执)/u.test(hay)) return "notice";
  return "homework";
}

export function resolveMatchingDocumentTemplate(params: {
  templates: WorkspaceSkillRow[];
  explicitTemplateId?: string;
  explicitCategory?: string;
  title?: string;
  content?: string;
  materialKind?: string;
}): WorkspaceSkillRow | null {
  const active = params.templates.filter((t) => t.skill_kind === "document_template" && t.enabled !== false);
  if (active.length === 0) return null;

  const expId = (params.explicitTemplateId || "").trim();
  if (expId) {
    const byId = active.find((t) => t.skill_id === expId || t.name === expId || t.name.includes(expId));
    if (byId) return byId;
  }

  const title = (params.title || "").trim();
  const hayBrief = `${title} ${(params.content || "").slice(0, 260)} ${(params.materialKind || "")}`;
  // Specific sub-template keyword hits before generic category default (e.g. "随堂小练", "培优", "假期实践")
  if (/(随堂小练|课前\s*\d*\s*分钟|随堂小测|小练|小测|出口条|限时练|堂清|过关测|周测)/u.test(hayBrief)) {
    const special = active.find((t) => t.skill_id === "tpl-mini-quiz" || /(小练|小测|出口条|周测|限时)/u.test(t.name));
    if (special) return special;
  }
  if (title) {
    if (/(培优|压轴)/u.test(title)) {
      const special = active.find((t) => /(培优|压轴)/u.test(t.name));
      if (special) return special;
    }
    if (/(假期|实践|项目式|建模)/u.test(title)) {
      const special = active.find((t) => /(假期|实践|项目式|建模)/u.test(t.name));
      if (special) return special;
    }
  }

  const cat: DocTemplateCategory = params.explicitCategory
    ? normalizeDocTemplateCategory(params.explicitCategory)
    : inferDocTemplateCategoryFromText(title, params.content || "", params.materialKind || "");

  const inCat = active.filter((t) => t.template_category === cat);
  if (inCat.length > 0) {
    return inCat.find((t) => t.is_default_template) || inCat[0];
  }
  return active.find((t) => t.is_default_template) || null;
}

export interface WorkspaceSkillRow {
  skill_id: string;
  name: string;
  description: string;
  content: string;
  source: string;
  enabled: boolean;
  skill_kind?: "general" | "classroom_standard" | "document_template";
  apply_to_classroom?: boolean;
  rubric_json?: ClassroomStandardRubric | Record<string, unknown>;
  template_category?: DocTemplateCategory | "";
  is_default_template?: boolean;
  template_spec_json?: DocumentTemplateSpec | Record<string, unknown>;
  source_storage_path?: string;
  updated_at?: string;
}

export interface WorkspaceMcpServerRow {
  server_id: string;
  name: string;
  transport: "http" | "stdio_desktop_only";
  url: string | null;
  headers_json: Record<string, string>;
  enabled: boolean;
  cached_tools: McpToolSchema[];
  last_error: string | null;
  last_synced_at: string | null;
  source: string;
}

// deno-lint-ignore no-explicit-any
type AdminDb = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function ensureBuiltinSkills(adminDb: AdminDb, workspaceId: string): Promise<WorkspaceSkillRow[]> {
  let selCols =
    "skill_id,name,description,content,source,enabled,skill_kind,apply_to_classroom,rubric_json,template_category,is_default_template,template_spec_json,source_storage_path,updated_at";
  let { data, error } = await adminDb
    .from("workspace_skills")
    .select(selCols)
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false });

  if (error) {
    selCols = "skill_id,name,description,content,source,enabled,skill_kind,apply_to_classroom,rubric_json,updated_at";
    const fb1 = await adminDb
      .from("workspace_skills")
      .select(selCols)
      .eq("workspace_id", workspaceId)
      .order("updated_at", { ascending: false });
    data = fb1.data;
    error = fb1.error;
  }
  if (error) {
    // Graceful fallback if PostgREST schema cache lags behind migrations
    selCols = "skill_id,name,description,content,source,enabled,updated_at";
    const fb = await adminDb
      .from("workspace_skills")
      .select(selCols)
      .eq("workspace_id", workspaceId)
      .order("updated_at", { ascending: false });
    data = fb.data;
    error = fb.error;
  }

  const existing: WorkspaceSkillRow[] = Array.isArray(data) ? data : [];
  if (error) return existing;
  const existingIds = new Set(existing.map((s) => s.skill_id));
  const missing = BUILTIN_EDUPI_SKILLS.filter((s) => !existingIds.has(s.skill_id));

  if (missing.length > 0) {
    await adminDb.from("workspace_skills").upsert(
      missing.map((s) => ({
        workspace_id: workspaceId,
        skill_id: s.skill_id,
        name: s.name,
        description: s.description,
        content: s.content,
        source: "builtin",
        enabled: true,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: "workspace_id,skill_id", ignoreDuplicates: true },
    );
    const refreshed = await adminDb
      .from("workspace_skills")
      .select(selCols)
      .eq("workspace_id", workspaceId)
      .order("source", { ascending: true });
    return Array.isArray(refreshed.data) ? refreshed.data : existing;
  }
  return existing;
}

export async function listWorkspaceMcpServers(
  adminDb: AdminDb,
  workspaceId: string,
): Promise<WorkspaceMcpServerRow[]> {
  const { data } = await adminDb
    .from("workspace_mcp_servers")
    .select("server_id,name,transport,url,headers_json,enabled,cached_tools,last_error,last_synced_at,source")
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false });
  const rows = Array.isArray(data) ? (data as WorkspaceMcpServerRow[]) : [];
  return Promise.all(
    rows.map(async (row) => ({
      ...row,
      headers_json: await decryptCredentialRecord(row.headers_json || {}),
    })),
  );
}

function safeSlug(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]+/gu, "_").replace(/^_+|_+$/gu, "").slice(0, 24) || "mcp";
}

export interface BoundMcpTool {
  exposedName: string;
  server: WorkspaceMcpServerRow;
  tool: McpToolSchema;
}

export function buildCloudToolsForTurn(params: {
  toolPreset: "full" | "teaching_only" | "none";
  enabledSkills: WorkspaceSkillRow[];
  enabledMcpServers: WorkspaceMcpServerRow[];
  hasWslhToken?: boolean;
  intent?: MobileCoreV2Intent;
  secondaryIntents?: readonly MobileCoreV2Intent[];
  userText?: string;
  recentContextText?: string;
}): {
  openAiTools: Array<Record<string, unknown>>;
  mcpBindings: Map<string, BoundMcpTool>;
} {
  const mcpBindings = new Map<string, BoundMcpTool>();
  if (params.toolPreset === "none") {
    return { openAiTools: [], mcpBindings };
  }

  const openAiTools: Array<Record<string, unknown>> = [
    ...(params.enabledSkills.length > 0
      ? [
          {
            type: "function",
            function: {
              name: "read_skill",
              description: "按 skill_id 或技能名称读取完整的教学 Skill 操作规范（SKILL.md）。当任务匹配目录中的技能且本轮尚未自动展开正文时，直接先调用此工具加载规范并立刻执行，无需向老师二次确认。",
              parameters: {
                type: "object",
                properties: {
                  skill_id_or_name: { type: "string", description: "技能 ID 或名称" },
                },
                required: ["skill_id_or_name"],
              },
            },
          },
        ]
      : []),
    {
      type: "function",
      function: {
        name: "lookup_student",
        description: "按姓名或班级查询学生的完整档案、特征标签、成长轨迹、家校备注与近期观察记录。",
        parameters: {
          type: "object",
          properties: { query: { type: "string", description: "学生姓名或班级关键词" } },
          required: ["query"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_student_records",
        description: "读取、记录、修订或删除学生学习表现与同伴互动事件。重要规则：kind=\"learning\"（学习表现/知识掌握）应按学生逐人独立记录，每次 student_names 只传 1 人（若老师一次提到 A、B、C 三人学情，请拆成 3 条独立记录，防止个人学习图谱互串）；只有 kind=\"interaction\"（同伴协作/冲突互动）才在 student_names 填多名学生。若学生尚未建档，先调用 edupi_update_student_profile(action=\"create\")。",
        parameters: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["list", "record", "update", "delete"] },
            student_query: { type: "string", description: "list 时可选按学生姓名筛选" },
            kind: { type: "string", enum: ["learning", "interaction"], description: "record 时指定学习(逐人独立)或互动(支持多人)" },
            student_names: {
              type: "array",
              items: { type: "string" },
              description: "record 时涉及的学生姓名列表（learning 建议仅传 1 人；interaction 可传多名互动同伴）",
            },
            summary: { type: "string", description: "record/update 时的客观观察摘要" },
            topic: { type: "string", description: "可选知识点或互动主题" },
            observed_on: { type: "string", description: "可选 YYYY-MM-DD 日期" },
            event_id: { type: "string", description: "update/delete 时必填事件 ID" },
            expected_revision: { type: "integer", description: "update/delete 时可选版本号（留空将自动读取当前版本）" },
          },
          required: ["action"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_update_student_profile",
        description: "新建学生档案（建档）或更新已有学生的班级、特征标签与家校沟通备注（自动保留原有成长轨迹与历史备注）。当学生尚未在工作区建档且教师要求建档/记录档案时，直接调用本工具即可创建。",
        parameters: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: ["upsert", "create", "update"],
              description: "默认 upsert（不存在则自动建档，存在则更新）；显式 create 用于新建学生档案，update 仅更新已有档案。",
            },
            student_name: { type: "string", description: "学生全名" },
            class_name: { type: "string", description: "可选班级名称，如 703班" },
            traits: { type: "array", items: { type: "string" }, description: "可选完整替换特征标签数组" },
            append_traits: { type: "array", items: { type: "string" }, description: "可选在保留原标签基础上追加的新特征标签" },
            append_parent_note: { type: "string", description: "可选追加一条今日家校沟通或观察备注" },
          },
          required: ["student_name"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_create_task",
        description: "在工作区新建一条教学任务，自动同步至手机端与桌面端。",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string" },
            due_date: { type: "string", description: "可选 YYYY-MM-DD" },
            note: { type: "string" },
          },
          required: ["title"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_update_task",
        description: "修改已有任务的阶段(todo/progress/review/done)、标题、截止日期、备注或软删除任务。",
        parameters: {
          type: "object",
          properties: {
            task_id: { type: "string" },
            action: { type: "string", enum: ["update", "delete"] },
            stage: { type: "string", enum: ["todo", "progress", "review", "done"] },
            title: { type: "string" },
            due_date: { type: "string" },
            note: { type: "string" },
          },
          required: ["task_id"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_calendar",
        description: "读取、智能去重新增/批量合并校历与周课表，或删除日程。add_calendar 与 import_calendar_batch 会自动执行三层跨时间去重与改期合并，并识别规定时间提前交付事项。",
        parameters: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: ["list", "add_timetable", "add_calendar", "import_calendar_batch", "delete_item"],
            },
            day_of_week: { type: "integer", description: "1-7" },
            period: { type: "integer", description: "1-12" },
            subject: { type: "string" },
            class_name: { type: "string" },
            name: { type: "string", description: "校历名称" },
            date: { type: "string", description: "YYYY-MM-DD" },
            end_date: { type: "string", description: "可选结束日期 YYYY-MM-DD" },
            location: { type: "string", description: "可选地点" },
            type: { type: "string" },
            notes: { type: "string" },
            source_tag: { type: "string", description: "来源标签，如 校级行事历 / 教务处修订" },
            events: {
              type: "array",
              description: "import_calendar_batch 时的事项数组",
              items: {
                type: "object",
                properties: {
                  name: { type: "string" },
                  date: { type: "string" },
                  end_date: { type: "string" },
                  type: { type: "string" },
                  location: { type: "string" },
                  notes: { type: "string" },
                },
                required: ["name", "date"],
              },
            },
            input_id: { type: "string", description: "delete_item 时使用" },
          },
          required: ["action"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_memory_write",
        description: "保存一条长期教学记忆或班级偏好，供后续备课与对话参考。",
        parameters: {
          type: "object",
          properties: {
            category: { type: "string", description: "teaching / class / preference / privacy" },
            content: { type: "string" },
          },
          required: ["content"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_memory_forget",
        description: "归档或移除一条过时的教学记忆。",
        parameters: {
          type: "object",
          properties: {
            memory_id: { type: "string" },
          },
          required: ["memory_id"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_facts",
        description: "列出或捕获教育事实候选（供审核中心采纳或驳回）。",
        parameters: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["list", "capture"] },
            entity_id: { type: "string", description: "capture 时关联对象 ID 或学生名" },
            fact_kind: { type: "string", enum: ["error_pattern", "progress", "behavior", "academic", "general"] },
            predicate: { type: "string" },
            value: { type: "string" },
          },
          required: ["action"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_preparation_artifact",
        description: "列出、读取或创建/修订持久化教学产物（如完整教案、随堂小测、分层讲义），保存后教师可在任务详情与桌面端打开。",
        parameters: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["list", "read", "create_or_revise"] },
            artifact_id: { type: "string", description: "read 或修订已有产物时传入" },
            task_id: { type: "string", description: "可选关联任务 ID" },
            title: { type: "string", description: "产物标题" },
            content: { type: "string", description: "完整 Markdown 正文" },
          },
          required: ["action"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_classroom",
        description: "读取班级方案（成绩分析 grades / 座位表 seating / 值日安排 duty）。",
        parameters: {
          type: "object",
          properties: {
            domain: { type: "string", enum: ["grades", "seating", "duty"] },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_materials",
        description: "查看工作区已上传的教学材料目录。",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_student_graph_query",
        description:
          "查询融合了智学网作业得分、排座同桌/互助/避让、师徒结对、值日分工、积分流水与课堂实录的全班知识图谱与关系图谱；也可排查长期无观察记录的「安静透明学生」、按知识点推荐避开冲突的互助结对，或把老师发来的成绩单/批量观察文本一键导入图谱。",
        parameters: {
          type: "object",
          properties: {
            mode: {
              type: "string",
              enum: [
                "overview",
                "student",
                "remediation",
                "topic",
                "blindspots",
                "relationships",
                "peer_tutor_pairs",
                "import_grades_or_notes",
              ],
              description:
                "overview=全班覆盖度与薄弱主题总览；student=单名学生知识+关系+家校全貌；remediation=单名学生薄弱处方、安全互助人选与10分钟专属巩固单排版要点；topic=某知识点薄弱/稳固名单；blindspots=长期未被记录的安静学生名单；relationships=避让/互助/冲突关系网络；peer_tutor_pairs=基于知识点掌握度与避让规则的帮扶配对建议；import_grades_or_notes=将成绩表或批量口述文本解析并幂等写入图谱",
            },
            class_name: { type: "string", description: "可选班级名（默认全部班级）" },
            student_name: { type: "string", description: "mode=student 时的学生姓名" },
            topic_keyword: { type: "string", description: "mode=topic 或 peer_tutor_pairs 时的知识点关键词" },
            raw_text: { type: "string", description: "mode=import_grades_or_notes 时的原始成绩单或观察文本" },
            default_topic: { type: "string", description: "导入时的默认考试/主题名称" },
          },
          required: ["mode"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_reminders",
        description:
          "管理提醒与主动推送偏好：查看/安排定时提醒，或按老师要求设置免打扰对象（如某位学生/某类旧事不再重复提醒）、增删主动提醒规则。",
        parameters: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: [
                "list",
                "schedule",
                "list_rules",
                "add_rule",
                "remove_rule",
                "mute_entity",
                "unmute_entity",
              ],
            },
            task_id: { type: "string" },
            title: { type: "string" },
            body: { type: "string" },
            due_at: { type: "string" },
            rule: { type: "string", description: "老师自然语言主动提醒偏好规则（如：只在有新截止任务或考试时提醒）" },
            target: { type: "string", description: "要免打扰或恢复提醒的学生姓名或事项关键词" },
            reason: { type: "string", description: "设置免打扰的原因" },
            days: { type: "number", description: "可选免打扰天数（省略则长期免打扰直到恢复）" },
          },
          required: ["action"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_subconscious_note",
        description: "记录一条模糊但值得留意的教学弱信号到潜意识层（如“感觉某生最近下午容易走神”）。同类弱信号会自动叠加强度，夜间整理形成有证据的洞察；明确事实请使用 edupi_student_records 或 edupi_memory_write。",
        parameters: {
          type: "object",
          properties: {
            content: { type: "string", description: "弱信号描述" },
            student_names: { type: "array", items: { type: "string" }, description: "可选相关学生姓名" },
            related: { type: "array", items: { type: "string" }, description: "可选主题标签" },
          },
          required: ["content"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_subconscious_review",
        description: "查看当前工作区潜意识层累积中的弱信号与已浮出/酝酿中的教学洞察。",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_connectors_list",
        description: "查看当前工作区已配置并启用的中国生态连接器（飞书、钉钉、企业微信、flomo、语雀、高德天气出行、WPS/钉钉/企微 MCP、腾讯 ima、Notion）。",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_connector_read",
        description: "调用已启用的只读中国生态连接器：高德天气/地点检索 (amap)、语雀知识库/搜索 (yuque)、飞书知识库空间 (feishu_app_bot)、Notion 检索 (notion)、腾讯 ima 知识库 (ima)。",
        parameters: {
          type: "object",
          properties: {
            connector_id: {
              type: "string",
              enum: ["amap", "yuque", "feishu_app_bot", "notion", "ima"],
            },
            operation: {
              type: "string",
              description: "如 amap 支持 weather / poi_search；yuque 支持 list_repos / search_docs",
            },
            query: { type: "string", description: "检索关键词或城市名" },
            city: { type: "string", description: "可选城市名（高德查询使用）" },
          },
          required: ["connector_id"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_connector_propose_send",
        description: "为飞书群机器人、钉钉群机器人、企业微信群机器人、flomo 浮墨笔记或语雀文档生成人工确认发送卡片。绝不自动发送，返回确认卡片代码块后必须原样输出给老师点击确认。",
        parameters: {
          type: "object",
          properties: {
            connector_id: {
              type: "string",
              enum: ["feishu_custom_bot", "dingtalk_bot", "wecom_bot", "flomo", "yuque"],
            },
            title: { type: "string", description: "通知或文档标题" },
            content: { type: "string", description: "发送正文或 Markdown 内容" },
            repo: { type: "string", description: "仅语雀可选，指定知识库 namespace" },
          },
            required: ["connector_id", "content"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "search_bucket_knowledge",
          description: "在腾讯云 Agent Bucket 个人云空间中按知识点、标题、公式或关键词全文检索所有已归档的 PDF/Word 试卷、学案、作业与教研材料（支持中文无空格短语如「去分母一元一次方程」），返回命中片段、公式数、日期与是否属于已发旧卷（deliverables）。注意：出「新作业/新测验」时仅用本工具查重避开近 30 天已练原题，找新题优先调 edupi_web_search(mode='k12_questions') 全网免登录检索公开真题。",
          parameters: {
            type: "object",
            properties: {
              query: {
                type: "string",
                description: "检索关键词或知识点（如「去括号 解方程」「三视图 练习卷」）",
              },
              folder: {
                type: "string",
                enum: ["all", "materials", "deliverables", "recordings", "studios", "zhixue"],
                description: "可选：限定搜索的空间目录，默认 all",
              },
              limit: {
                type: "integer",
                description: "最多返回条数（1-15，默认 6）",
              },
            },
            required: ["query"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_edit_docx",
          description: "仅当老师本轮明确要求输出可编辑 Word（.docx）或原位修改原件时使用！若老师只是上传了一份 .docx 试卷（如菁优网试卷）并说「用这个/重新排版/组卷」而未明确要求输出 Word，请一律优先调用 edupi_produce_teaching_doc(output_format=\"latex_pdf\") 输出黑白印刷版 PDF。对原版 .docx 执行 OOXML 修改时会自动补齐公式跨端兼容（Word/WPS 可编辑 + iPhone 预览可见）。",
          parameters: {
            type: "object",
            properties: {
              source_storage_path: {
                type: "string",
                description: "原版 .docx 的云端存储路径（必须原样复制历史附件中的 [原文件存储路径: ...] 内容，严禁编造或留空后强行调用）",
              },
              material_id: {
                type: "string",
                description: "可选：若修改材料库中的已有 .docx，传 material_id 即可（与 source_storage_path 二选一）",
              },
              title: { type: "string", description: "输出文件标题（如「初一数学一元一次方程测验卷」）" },
              remove_answers: {
                type: "string",
                enum: ["none", "essay_only", "all", "appendix"],
                description: "去答案策略：essay_only=仅去掉解答题/计算题/证明题答案（保留选填答案）；all=去掉全卷内嵌答案与末尾参考答案解析；appendix=仅去掉末尾参考答案解析部分；none=保留答案",
              },
              answer_blank_lines: {
                type: "integer",
                description: "在每道解答题/计算题后自动插入的纯空白行数（推荐 4-16；0 表示不插入）",
              },
              question_blank_lines: {
                type: "integer",
                description: "在每一道编号题目后（含选择/填空题）统一插入的真实空白行数（老师说「题目之间不要间距，直接空白行」时传 1 或 2 并配合 question_spacing_pt: 0）",
              },
              blank_lines_scope: {
                type: "string",
                enum: ["essay", "all"],
                description: "answer_blank_lines 生效范围：essay=仅解答题/计算题（默认）；all=全部编号题目",
              },
              add_solve_prefix: {
                type: "boolean",
                description: "是否在解答题首行留白前添加「解：」（默认 false，即纯空行不加「解：」）",
              },
              strip_essay_underlines: {
                type: "boolean",
                description: "设为 true 时自动把解答题中的独立横线（________）替换成真实空白行（保留填空题题干中的横线）",
              },
              remove_watermark_header: {
                type: "boolean",
                description: "设为 true 时清除页眉中的 EduPi 水印字样",
              },
              bw_print: {
                type: "boolean",
                description: "设为 true 时统一转为纯黑白印刷文字颜色",
              },
              question_spacing_pt: {
                type: "number",
                description: "题与题之间的段前段后间距（磅；传 0 表示严格 0pt 无额外段距，改用空白行分隔）",
              },
              line_spacing: {
                type: "number",
                description: "正文行距倍数（如 1.35 或 1.5）",
              },
              margin_cm: {
                type: "number",
                description: "统一页边距（厘米，如 1.8 或 2.0）",
              },
              page_layout: {
                type: "string",
                enum: ["keep", "a4_portrait", "a3_two_col", "b4_two_col"],
                description: "纸张与分栏：keep=保持原纸张；a4_portrait=标准A4竖版；a3_two_col=A3横向双栏试卷；b4_two_col=B4横向双栏试卷",
              },
              font_size_pt: {
                type: "number",
                description: "可选：统一正文字号（磅，如 10.5 表示五号）",
              },
              split_student_teacher: {
                type: "boolean",
                description: "设为 true 时一次产出两份文件：无答案留白「学生卷」+ 含完整答案「教师解析卷」",
              },
              replacements: {
                type: "array",
                description: "可选：无损局部文本替换列表（不触碰公式与图片）",
                items: {
                  type: "object",
                  properties: {
                    find: { type: "string" },
                    replace: { type: "string" },
                  },
                  required: ["find", "replace"],
                },
              },
              subject: { type: "string" },
              class_name: { type: "string" },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_generate_word",
          description: "仅用于教研总结、工作方案、通知、纯文字教案等非出题类 Word (.docx) 文件（默认纯黑白、宋体五号 10.5pt、0pt 段距、无水印页眉）。【重要】凡制作课前小练/随堂测、作业、学案、错题重练或试卷，必须改用 edupi_produce_teaching_doc（Word 传 output_format='word_docx'）；且未拿到真题原卷或未经老师明确要求时，严禁自编题。",
          parameters: {
            type: "object",
            properties: {
              title: { type: "string", description: "文档主标题" },
              subtitle: { type: "string", description: "可选副标题（如章名/年级/学科/课时）" },
              meta_line: { type: "string", description: "可选元信息栏" },
              include_exam_header: { type: "boolean", description: "作业/试卷/随堂测设为 true，自动在顶部加入紧凑「班级 姓名」栏" },
              content_markdown: {
                type: "string",
                description: "完整 Markdown 正文（支持标题、列表、表格、加粗；可用 [[留白:6]] / [[留白:10]] / [[留白:16]] 精确插入真实空行，用 [[分页]] 换页；解答题严禁画 ________ 横线，也不要手写「解：」）",
              },
              answer_key: { type: "string", description: "可选参考答案与解析（自动另起一页排版）" },
              template_id: { type: "string", description: "可选：指定老师文档模板库中的 skill_id（如 tpl-...）或模板名称" },
              template_category: {
                type: "string",
                enum: ["study_guide", "homework", "exam", "lesson_plan", "research", "notice"],
                description: "可选：文档分类，自动套用该类已启用的默认模板",
              },
              style_preset: {
                type: "string",
                enum: [
                  "school_bw_print",
                  "homework_compact",
                  "homework_challenge",
                  "study_guide_lesson",
                  "exam_formal",
                  "project_study_guide",
                  "research_formal",
                  "editorial_color",
                ],
                description: "可选：版式预设（默认按老师启用模板或 school_bw_print 黑白印刷）",
              },
              color_mode: {
                type: "string",
                enum: ["bw_print", "editorial"],
                description: "可选：bw_print=纯黑白印刷（默认）；editorial=彩色排布",
              },
              question_blank_lines: {
                type: "integer",
                description: "可选：每道题之间的统一空白行数（如老师说「不要间距只要空白行」时传 1 或 2，并配合 question_spacing_pt: 0）",
              },
              calc_blank_lines: { type: "integer", description: "可选：计算/解方程题默认留白空行数（通常 4-8）" },
              essay_blank_lines: { type: "integer", description: "可选：解答/应用/探究题默认留白空行数（通常 6-12）" },
              challenge_blank_lines: { type: "integer", description: "可选：压轴/作图/多问综合题默认留白空行数（通常 10-18）" },
              question_spacing_pt: { type: "number", description: "可选：段落额外间距（默认 0pt，纯空行分隔）" },
              no_essay_underlines: { type: "boolean", description: "默认 true：强制剥离解答题独立横线并转为纯空行" },
              add_solve_prefix: { type: "boolean", description: "默认 false：纯空行留白，不自动添加「解：」" },
              margin_cm: { type: "number", description: "可选：统一页边距（厘米，如 1.27 或 2.0）" },
              page_layout: { type: "string", enum: ["a4_portrait", "a3_two_col", "b4_two_col"] },
              subject: { type: "string", description: "可选学科" },
              class_name: { type: "string", description: "可选班级" },
            },
            required: ["title", "content_markdown"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_generate_ppt",
          description: "在云端直接生成 16:9 宽屏高审美 PowerPoint (.pptx) 教学课件（含封面、章节页、要点/双栏/表格/课堂测页与演讲者备注），上传材料库并返回 edupi-file 卡片。",
          parameters: {
            type: "object",
            properties: {
              title: { type: "string", description: "课件主标题" },
              subtitle: { type: "string", description: "副标题（年级/单元/课时）" },
              author: { type: "string", description: "可选授课教师或日期栏" },
              theme: { type: "string", enum: ["warm_editorial", "academy_navy", "forest_chalk"], description: "视觉配色主题" },
              slides: {
                type: "array",
                description: "幻灯片页面数组（除封面外建议 5-12 页）",
                items: {
                  type: "object",
                  properties: {
                    layout: { type: "string", enum: ["bullets", "section", "two_column", "table", "quiz"] },
                    title: { type: "string" },
                    subtitle: { type: "string" },
                    bullets: { type: "array", items: { type: "string" } },
                    callout: { type: "string" },
                    left_title: { type: "string" },
                    left_items: { type: "array", items: { type: "string" } },
                    right_title: { type: "string" },
                    right_items: { type: "array", items: { type: "string" } },
                    table: {
                      type: "object",
                      properties: {
                        headers: { type: "array", items: { type: "string" } },
                        rows: { type: "array", items: { type: "array", items: { type: "string" } } },
                      },
                    },
                    notes: { type: "string", description: "教师演讲者备注/课堂口述脚本" },
                  },
                  required: ["title"],
                },
              },
              subject: { type: "string" },
              class_name: { type: "string" },
            },
            required: ["title", "slides"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_generate_excel",
          description: "在云端直接生成多工作表 Excel (.xlsx) 文件（成绩分析表、考勤统计、值日轮班、班务台账），支持真实 Excel 公式（如 =SUM(B3:D3)、=AVERAGE(B3:B20)、=RANK(...)）与自动汇总行。",
          parameters: {
            type: "object",
            properties: {
              title: { type: "string", description: "工作簿主标题" },
              sheets: {
                type: "array",
                description: "工作表数组（至少 1 个）",
                items: {
                  type: "object",
                  properties: {
                    name: { type: "string", description: "工作表标签名" },
                    title: { type: "string", description: "表首主标题" },
                    headers: { type: "array", items: { type: "string" } },
                    rows: {
                      type: "array",
                      items: { type: "array", items: { type: "string" } },
                      description: "二维数组，数值写数字字符串，公式以 = 开头（数据从第3行起）",
                    },
                    include_summary_row: { type: "boolean", description: "是否在底部自动追加均值公式汇总行" },
                  },
                  required: ["name", "headers", "rows"],
                },
              },
              subject: { type: "string" },
              class_name: { type: "string" },
            },
            required: ["title", "sheets"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_produce_teaching_doc",
          description:
            "【4-Agent 教研出稿总控流水线（首选工具）】当老师要求制作学案、导学案、每日分层作业、计算专项、单元试卷、培优题单或教研材料时默认调用本工具。云端 4 个专业 Agent 自动接力协作：Agent 1 教研组题规划师（按老师分类模板与参考真题规划结构/公式/留白）→ Agent 2 SymPy 数学验算官（沙箱实跑逐题核验答案，零错解）→ Agent 3 真 XeLaTeX 排版师（Noto 宋体+\\dfrac 真分式+(1)(2)并排+选项横排+tcolorbox探究框+纯空行零横线，A4/A3 双栏，报错自修复）或 Word 原生 OMML 公式排版师 → Agent 4 视觉质检审查官（pdftoppm 逐页渲染审图与精调），前端实时展示多 Agent 协作接力进度。",
          parameters: {
            type: "object",
            properties: {
              title: { type: "string", description: "文档主标题（如「12月3日 去分母与利润问题分层作业」「5.3 一元一次方程的应用课时学案」）" },
              request_prompt: {
                type: "string",
                description: "给 4-Agent 团队的完整教研与出题需求：明确年级、课题、精确题型与题量、难度梯度（基础/中档/培优）、是否含探究框/分析表、留白与版式要求。",
              },
              output_format: {
                type: "string",
                enum: ["latex_pdf", "word_docx"],
                description: "默认 latex_pdf（真 XeLaTeX 印刷级 PDF，公式与排版最佳）；仅当老师明确要求可编辑 Word 文档或属于校本教研记录时传 word_docx（内嵌 Word 原生可编辑 OMML 公式）。",
              },
              template_id: {
                type: "string",
                description: "可选，匹配老师已启用的分类模板 skill_id（省略时系统按分类与标题自动套用默认模板）。",
              },
              template_category: {
                type: "string",
                enum: ["study_guide", "homework", "exam", "lesson_plan", "research"],
                description: "文档分类：study_guide=课时学案/导学案，homework=分层作业/计算专项，exam=单元测/期末卷，lesson_plan=教案，research=校本教研。",
              },
              page_layout: {
                type: "string",
                enum: ["a4_portrait", "a3_two_col"],
                description: "可选纸张版式：a4_portrait（A4 竖版单栏，默认）或 a3_two_col（A3 横向双栏正式试卷/大作业）。",
              },
              reference_material: {
                type: "string",
                description: "可选参考素材：如刚通过免登录全网公开搜题或工作区历史材料拿到的真题、智学网薄弱知识点或老师粘贴的例题素材，供 Agent 1 直接吸收改编。",
              },
              content_markdown: {
                type: "string",
                description: "可选，若本轮已有完整审定好的 Markdown/LaTeX 正文，可直接传入交由排版与质检 Agent 编译。",
              },
              calc_blank_lines: { type: "integer", description: "可选，覆盖计算/解方程题每组纯净留白行数（默认 5-6 行）" },
              essay_blank_lines: { type: "integer", description: "可选，覆盖解答/应用题留白行数（默认 6-10 行）" },
              challenge_blank_lines: { type: "integer", description: "可选，覆盖压轴/探究题留白行数（默认 12-16 行）" },
              question_blank_lines: { type: "integer", description: "可选，题间固定空行数" },
              add_solve_prefix: { type: "boolean", description: "默认 false（纯净留白不加「解：」）；仅老师明说要加时传 true" },
              subject: { type: "string" },
              class_name: { type: "string" },
            },
            required: ["title", "request_prompt"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_generate_pdf_latex",
          description: "快速单步真 XeLaTeX 排版 PDF (.pdf) 文件（ctexart + Noto 宋体 + amsmath \\dfrac 真分式 + tasks 并排/横排 + tcolorbox 探究框 + 纯空行大留白），支持 A4 竖版与 A3 横向双栏。常规出题/学案/作业请优先使用 4-Agent 流水线 edupi_produce_teaching_doc。",
          parameters: {
            type: "object",
            properties: {
              title: { type: "string", description: "PDF 主标题" },
              subtitle: { type: "string", description: "可选副标题" },
              meta_line: { type: "string", description: "可选时间/满分/命题说明" },
              include_exam_header: { type: "boolean", description: "试卷/作业设为 true 加入班级姓名学号得分栏" },
              content_markdown: { type: "string", description: "含 LaTeX 公式（$$...$$ / $...$）的完整 Markdown 正文（解答题严禁横线，可用 [[留白:8]] 控制空行）" },
              latex_source: { type: "string", description: "可选，直接提供完整合法的 XeLaTeX 文档源码" },
              answer_key: { type: "string", description: "可选参考答案与详细推导（自动另起一页）" },
              template_id: { type: "string", description: "可选，套用老师分类模板 skill_id" },
              template_category: { type: "string", enum: ["study_guide", "homework", "exam", "lesson_plan", "research"] },
              page_layout: { type: "string", enum: ["a4_portrait", "a3_two_col"], description: "纸张版式：a4_portrait 或 a3_two_col" },
              calc_blank_lines: { type: "integer" },
              essay_blank_lines: { type: "integer" },
              challenge_blank_lines: { type: "integer" },
              question_blank_lines: { type: "integer" },
              add_solve_prefix: { type: "boolean", description: "默认 false（不自动加「解：」）" },
              subject: { type: "string" },
              class_name: { type: "string" },
            },
            required: ["title", "content_markdown"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_compile_latex",
          description:
            "【专属个人 LaTeX 模板直编工具（对应 edu-latex-studio 与 lesson-plan-generator 的云端 build_tex.py）】直接编译完整 XeLaTeX (.tex) 源码，云端已预装 edupi-common.sty、edupi-exam.cls（A4 单栏 / A3 双栏密封线）、edupi-handout.cls（导学案探究框/分层徽章/作图网格）、edupi-lessonplan.cls（左右板书教案）以及 exam-zh、tcolorbox、tikz、siunitx、tabularray 与 Noto 中文字体（禁用 fontawesome5）。支持同一份源码一键双编「学生版 PDF + 教师解析版 PDF」与黑白省墨/墨蓝教研切换；自动执行两轮 xelatex 收敛页码与密封线，若语法报错自动尝试修复并返回精准行号。",
          parameters: {
            type: "object",
            properties: {
              title: {
                type: "string",
                description: "输出文件标题前缀（如「5.3 一元一次方程去分母随堂小测」「1.2.2 数轴导学案」）",
              },
              latex_source: {
                type: "string",
                description:
                  "完整合法的 XeLaTeX 文档源码（必须含 \\documentclass{edupi-exam|edupi-handout|edupi-lessonplan|ctexart} 与 \\begin{document}...\\end{document}；严禁包含 \\write18 / \\input 外部路径 / fontawesome5）。",
              },
              mode: {
                type: "string",
                enum: ["both", "student", "teacher", "raw"],
                description:
                  "编译模式：both=同源一键双编学生版+教师解析版 PDF（edupi-exam/handout 推荐）；student=仅学生版；teacher=仅教师解析版；raw=原样单份编译（edupi-lessonplan 教案自动按 raw 编译）。",
              },
              mono: {
                type: "boolean",
                description: "true=强制黑白省墨速印版（\\EduPiForceMono）；false=强制墨蓝教研印刷版（\\EduPiForceColor）；不传则遵循 .tex 自身选项。",
              },
              paper: {
                type: "string",
                enum: ["a4", "a3"],
                description: "可选（仅 edupi-exam）：强制覆盖纸张版式，a4=纵向单栏，a3=横向双栏+密封线。",
              },
              subject: { type: "string", description: "学科（如「数学」）" },
              class_name: { type: "string", description: "班级（如「703班」）" },
              material_kind: {
                type: "string",
                enum: ["assessment", "lesson_note", "handout", "homework", "other"],
                description: "可选材料分类",
              },
            },
            required: ["title", "latex_source"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_generate_image",
          description: "在云端生成高清图片 (.png)：mode='chart' 绘制精确数学函数图像（如二次函数/三角函数）或学情柱状/折线/饼图；mode='ai' 使用多模态 AI 生成教学插画、概念示意图或班级活动海报。",
          parameters: {
            type: "object",
            properties: {
              mode: { type: "string", enum: ["chart", "ai"], description: "chart=精确数学/数据图表（快且零误差）；ai=AI 创意教学配图/海报" },
              title: { type: "string", description: "图片或图表标题" },
              prompt: { type: "string", description: "mode='ai' 时的详细绘图提示词" },
              size: { type: "string", enum: ["1024x1024", "1536x1024", "1024x1536"], description: "mode='ai' 时的画幅尺寸" },
              chart_type: { type: "string", enum: ["bar", "line", "pie", "math_function"], description: "mode='chart' 时的图表类型" },
              chart_spec: {
                type: "object",
                description: "mode='chart' 的数据规格：bar/pie 用 labels+values；line 用 labels+series:[{name,values}]；math_function 用 expressions:['x**2-2*x-3'], x_range:[-5,5], y_range:[-6,10], points:[{x,y,label}]",
              },
              subject: { type: "string" },
              class_name: { type: "string" },
            },
            required: ["mode", "title"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_open_question_search",
          description: "多源免登录中小学公开真题提取管道：按年级、学科、知识点、题型与难度直接从全网公开教育站点提取完整真题题干、答案要点与公开网页正文，自动跳过需登录或付费的站点，拿到题后配合 edupi_python_compute 验算并用 edupi_produce_teaching_doc 直出 PDF/Word 试卷。",
          parameters: {
            type: "object",
            properties: {
              query: { type: "string", description: "核心知识点、章节或考试类型（如：一次函数图像与面积 期末真题）" },
              grade: { type: "string", description: "年级，如 七年级 / 八年级下册 / 高一" },
              subject: { type: "string", description: "学科，如 数学 / 物理 / 英语 / 语文" },
              question_type: { type: "string", description: "题型，如 选择题 / 填空题 / 解答题 / 压轴题 / 综合卷" },
              difficulty: { type: "string", description: "难度，如 基础 / 中档 / 拔高 / 压轴" },
              count: { type: "number", description: "期望题量（1–10，默认 5）" },
            },
            required: ["query"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_web_search",
          description: "免登录全网公开检索：可直接检索中小学各科公开真题/期末卷/压轴题与完整题干解析、教案课件参考、新课标政策与教研资料，无需登录菁优网或21世纪教育，直接拿公开题干并配合验算出卷。",
          parameters: {
            type: "object",
            properties: {
              query: { type: "string", description: "清晰的中文或英文搜索词（如：人教版八年级数学 一次函数 期末真题 解答题 含解析）" },
              mode: {
                type: "string",
                enum: ["general", "k12_questions", "lesson_materials"],
                description: "检索模式：找真题/题干/作业选 k12_questions，找教案/课件/课标素材选 lesson_materials，其余选 general",
              },
              context_size: {
                type: "string",
                enum: ["low", "medium", "high"],
                description: "检索深度，默认 medium",
              },
            },
            required: ["query"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_fetch_webpage",
          description: "抓取公开网页、教研文章或微信公众号链接的完整正文，用于总结提炼、改编教案或提取要点。",
          parameters: {
            type: "object",
            properties: {
              url: { type: "string", description: "以 http:// 或 https:// 开头的公开网址" },
            },
            required: ["url"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_parse_document",
          description: "读取并解析材料库中已上传的 Word (.docx)、Excel (.xlsx)、PPT (.pptx)、PDF (.pdf) 或文本文件的完整正文与表格内容。",
          parameters: {
            type: "object",
            properties: {
              material_id: { type: "string", description: "材料 ID（可通过 edupi_materials 查询获得）" },
              storage_path: { type: "string", description: "可选，已知存储路径 storage_object_key" },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_python_compute",
          description: "在安全受限 Python 沙箱中运行精确计算（预装 math/statistics/numpy as np/sympy as sp），用于数学/物理题目答案验算、方程求解、成绩统计分析与排名核算。请 print 结果或赋值给 result 变量。",
          parameters: {
            type: "object",
            properties: {
              code: { type: "string", description: "纯计算 Python 代码（禁网络与文件操作，限 5 秒）" },
            },
            required: ["code"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_generate_diagram",
          description: "使用矢量中文引擎生成零乱码的高清教学结构图 (.png)：mindmap（思维导图）、flowchart（流程图）、timeline（历史/教学时间轴）、seating（班级座位图），自动上传材料库并返回 edupi-file 卡片。",
          parameters: {
            type: "object",
            properties: {
              title: { type: "string", description: "图示标题" },
              diagram_type: { type: "string", enum: ["mindmap", "flowchart", "timeline", "seating"] },
              spec: {
                type: "object",
                description: "结构规格：mindmap 用 {root, branches:[{label, children:[...]}]}；flowchart 用 {steps:[{label, detail?, kind?:'start'|'process'|'decision'|'end', next_label?}]}；timeline 用 {events:[{date, title, detail?}]}；seating 用 {podium_label?, rows, cols, seats:[[{name, tag?} | string]]}",
              },
              subject: { type: "string" },
              class_name: { type: "string" },
            },
            required: ["title", "diagram_type", "spec"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_generate_audio",
          description: "生成清晰自然的教学音频 (.mp3)，支持英语听力对话、单词听写（可调慢语速如 0.85）、语文范读与多角色分段合成，上传材料库并返回可试听与转发微信的 edupi-file 卡片。",
          parameters: {
            type: "object",
            properties: {
              title: { type: "string", description: "音频标题" },
              text: { type: "string", description: "单角色朗读脚本（与 segments 二选一）" },
              voice: { type: "string", enum: ["coral", "alloy", "nova", "onyx", "echo", "sage", "shimmer"], description: "默认音色" },
              speed: { type: "number", description: "语速 0.75-1.25，英语听力/听写推荐 0.85-0.95" },
              style_instructions: { type: "string", description: "可选播音风格说明，如 Clear slow classroom listening narration" },
              segments: {
                type: "array",
                description: "可选多角色分段数组（如英语听力男女对话）",
                items: {
                  type: "object",
                  properties: {
                    text: { type: "string" },
                    voice: { type: "string" },
                    speed: { type: "number" },
                  },
                  required: ["text"],
                },
              },
              subject: { type: "string" },
              class_name: { type: "string" },
            },
            required: ["title"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_bundle_files",
          description: "将当前工作区多份已生成或已上传的文件打包为一个 .zip 备课包，或将多份 PDF/图片合并为一份打印版 .pdf，返回 edupi-file 卡片直达手机。",
          parameters: {
            type: "object",
            properties: {
              title: { type: "string", description: "压缩包或合并 PDF 标题" },
              mode: { type: "string", enum: ["zip", "merge_pdf"], description: "zip=多格式备课包；merge_pdf=合并 PDF 与图片为打印版 PDF" },
              storage_paths: {
                type: "array",
                items: { type: "string" },
                description: "待打包的文件 storage_path 数组（来自前述文件生成工具返回值）",
              },
            },
            required: ["title", "mode", "storage_paths"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "zhixue_sync_now",
          description: "通过已授权的智学网云端会话，立即以纯 HTTP 拉取班级作业/考试报告与全班学生得分率并持久化到云端。支持 recent（最新扫描/有提交的全部作业，含 9/10 月出题但近期才扫描的作业，默认推荐）、term（本学期全部）或任意 YYYY-MM 月份。",
          parameters: {
            type: "object",
            properties: {
              month: {
                type: "string",
                description: "同步范围：recent=最新扫描（默认，跨月捕获刚扫描的旧题作业）；term=本学期全部；或指定月份 YYYY-MM（如 2026-09、2026-10）",
              },
              class_name: { type: "string", description: "可选覆盖班级名称" },
              subject_code: { type: "string", description: "可选学科代码（01语文/02数学/03英语/04物理/05化学等）" },
              phase_code: { type: "string", description: "可选学段代码（03小学/04初中/05高中）" },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "zhixue_class_report",
          description: "读取当前工作区最新的智学网班级学情快照（同时兼容手机云端直抓与桌面端自动上传的数据），返回作业提交率、得分率分档、薄弱作业与需重点关注学生名单。",
          parameters: {
            type: "object",
            properties: {
              class_name: { type: "string", description: "可选筛选班级名称" },
              month: { type: "string", description: "可选筛选月份 YYYY-MM" },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "zhixue_student_trend",
          description: "查询指定学生在智学网历次作业与考试中的得分率变化、班级排名轨迹与进步/下滑诊断。",
          parameters: {
            type: "object",
            properties: {
              student_name: { type: "string", description: "学生姓名" },
              class_name: { type: "string", description: "可选班级名筛选" },
            },
            required: ["student_name"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "zhixue_monthly_report_pack",
          description: "基于智学网真实作业/考试数据与每生精准教学知识图谱，一键生成高清中文 A4《月度班级学情总报.pdf》与《全班每生薄弱知识图谱诊断手册.pdf》，并可打包为 .zip 发送到手机预览或转发微信。",
          parameters: {
            type: "object",
            properties: {
              month: { type: "string", description: "目标月份 YYYY-MM（如 2026-10），留空取最近已同步月份" },
              class_name: { type: "string", description: "可选班级名称（如 3班 或 703班）" },
              include_student_pack: { type: "boolean", description: "是否包含全班每生薄弱知识图谱诊断手册与 ZIP 打包（默认 true）" },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "jyeoo_question_bank",
          description:
            "调用已授权的菁优网（yoyoai）官方 MCP 检索全国 K12 真题试卷或智能组卷。首次调用请先用 action='list_tools' 查看精确工具名和参数结构；搜试卷默认 4 份，组卷输出双向细目表（Markdown 表格）及 [试卷标题](URL) 链接。",
          parameters: {
            type: "object",
            properties: {
              action: { type: "string", enum: ["status", "list_tools", "call_tool"], description: "操作类型：查状态、列工具或调用具体工具" },
              tool_name: { type: "string", description: "action='call_tool' 时必填的菁优网 MCP 工具名" },
              arguments: { type: "object", description: "action='call_tool' 时传给该 MCP 工具的参数对象" },
            },
            required: ["action"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "cn21jy_edu_resource",
          description:
            "调用已授权的 21世纪教育网（21cnjy）官方 MCP 搜索 K12 课件、教案、试卷与素材，查看详情预览或生成校网通短时效下载直链。首次请先 action='list_tools'；一轮只调一次 search_resources；遇到 [NOT_XWT_USER] 如实提示需校网通账号；绝不讨论任何内部签名/密钥实现。",
          parameters: {
            type: "object",
            properties: {
              action: { type: "string", enum: ["status", "list_tools", "call_tool"], description: "操作类型：查状态、列工具或调用具体工具" },
              tool_name: { type: "string", description: "action='call_tool' 时必填的 21世纪教育 MCP 工具名（如 search_resources / get_resource_detail / download_with_tokens）" },
              arguments: { type: "object", description: "action='call_tool' 时传给该 MCP 工具的参数对象" },
            },
            required: ["action"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_schedule_urgent_call",
          description:
            "向老师手机发起一通高优先级「仿微信语音来电」（锁屏时通过 Time-Sensitive 专属铃声响铃，点开或接听后小派立刻语音汇报紧急事项并直接进入实时通话）。适用于老师要求「几分钟后/几点打电话叫我」、临近上课强提醒、紧急截止或安全异常。",
          parameters: {
            type: "object",
            properties: {
              title: { type: "string", description: "来电标题（≤36字，例如「还有10分钟上三(2)班数学课」）" },
              briefing: { type: "string", description: "接听后小派先开口语音汇报的紧急内容（40-260字，自然口语化）" },
              urgency: { type: "string", enum: ["critical", "urgent", "high"], description: "紧急级别，默认 urgent" },
              category: {
                type: "string",
                enum: ["safety", "class_soon", "deadline", "zhixue_alert", "artifact_ready", "manual"],
                description: "来电场景分类，默认 manual",
              },
              delay_seconds: {
                type: "number",
                description: "多少秒后呼入（0=立刻呼入，300=5分钟后）。如同时提供 scheduled_for 则以 scheduled_for 为准。",
              },
              scheduled_for: {
                type: "string",
                description: "可选 ISO-8601 绝对呼入时间（带时区，如 2026-11-27T15:00:00+08:00）",
              },
              caller_name: { type: "string", description: "可选来电显示名称，默认「小派 · 紧急来电」" },
            },
            required: ["title", "briefing"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_core_skills",
          description:
            "检索并读取 EduPi Core (fc89b3bc) 内置的 47 项官方教学技能指南（含家校通知、评语、成绩分析、家长会、周计划、谈话记录、偶发事件、座位分组、值日轮班、学科几何/化学等），先查后用。",
          parameters: {
            type: "object",
            properties: {
              action: { type: "string", enum: ["search", "read"], description: "search 按关键词找技能，read 按 skill_id 读完整指南" },
              query: { type: "string", description: "搜索关键词（如「家长会」「座位」「评语」「立体几何」）" },
              skill_id: { type: "string", description: "技能 ID（如 05-parent-meeting-outline）" },
            },
            required: ["action"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_core_memory_recall",
          description:
            "调用 Core R04 溯源证据回忆引擎（桌面 Core 在线时优先走本地 Core Daemon，离线走云端同源核验），返回带原文证据片段与日期的答案；遇到同名学生会先要求确认身份防串档。",
          parameters: {
            type: "object",
            properties: {
              query: { type: "string", description: "要核实的学生或教学历史问题" },
              confirmed_student_id: { type: "string", description: "可选：当同名学生已确认时传入 student_id" },
            },
            required: ["query"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_core_capability_package",
          description:
            "执行 Core 4 大官方能力包（calendar_administration_evidence_package 校历行政证据包 / lesson_reflection_internal_draft 课后复盘草稿 / parent_communication_internal_draft 家长沟通草稿 / safety_education_term_summary 安全教育工作总结），产出严格 external_send=false 的内部草稿与材料缺口清单。",
          parameters: {
            type: "object",
            properties: {
              capability_id: {
                type: "string",
                enum: [
                  "calendar_administration_evidence_package",
                  "lesson_reflection_internal_draft",
                  "parent_communication_internal_draft",
                  "safety_education_term_summary",
                ],
              },
              title: { type: "string", description: "本次方案标题" },
              class_name: { type: "string", description: "可选班级名称" },
              subject: { type: "string", description: "可选学科" },
              student_name: { type: "string", description: "可选目标学生姓名" },
              context_note: { type: "string", description: "老师补充要求或背景" },
            },
            required: ["capability_id"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_core_reflection_and_parent",
          description:
            "操作 Core 结构化课后复盘状态机（登记课节/记录完成度/写入复盘）或创建家长沟通防错发收件人确认卡（external_send=false）。",
          parameters: {
            type: "object",
            properties: {
              mode: { type: "string", enum: ["register_reflection", "create_parent_confirmation"] },
              lesson_title: { type: "string", description: "课程标题（mode=register_reflection 时必填）" },
              class_name: { type: "string", description: "班级名称" },
              subject: { type: "string", description: "学科" },
              student_name: { type: "string", description: "学生姓名（mode=create_parent_confirmation 时必填）" },
              recipient_label: { type: "string", description: "家长称呼（如「张三妈妈」）" },
              message_draft: { type: "string", description: "沟通草稿内容" },
            },
            required: ["mode"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_get_deliverable_policy",
          description:
            "读取当前老师已设置的主动交付权限矩阵（哪些品类允许直接做好成品、哪些先问再做、哪些仅提醒）以及已记住的各品类版式/风格偏好记忆。",
          parameters: {
            type: "object",
            properties: {},
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_save_deliverable_spec",
          description:
            "当老师在对话中沟通或表达了对某类教学交付物（如 PPT 版式/配色/每页字数、导学案栏目、教案模板、随堂小练题量、家长沟通语气、行政材料风格）的偏好，或明确授权允许以后直接自动做好时，立刻调用本工具沉淀为长期记忆并同步后台交付策略。",
          parameters: {
            type: "object",
            properties: {
              deliverable_type: {
                type: "string",
                enum: [
                  "study_guide",
                  "lesson_plan",
                  "mini_quiz",
                  "ppt_deck",
                  "student_followup",
                  "lesson_review",
                  "admin_report",
                  "parent_message",
                ],
                description: "交付物品类 ID",
              },
              delivery_mode: {
                type: "string",
                enum: ["auto_deliver", "ask_first", "remind_only"],
                description: "可选：若老师明确表示以后允许直接做好/先问再做/仅提醒，则同步更新后台授权",
              },
              output_format: {
                type: "string",
                enum: ["pdf", "docx", "pptx", "markdown"],
                description: "首选成品形态（学案/教案/随堂小练默认 pdf，PPT 用 pptx，行政文档或明确要求可编辑时用 docx）",
              },
              style_theme: {
                type: "string",
                description: "视觉或排版风格（PPT 可选 warm_editorial / academy_navy / forest_chalk，或自定义风格名）",
              },
              sections: {
                type: "array",
                items: { type: "string" },
                description: "固定必含栏目或页面结构（例如 [\"课前预习\",\"课堂探究\",\"分层训练A/B/C\",\"独立答案页\"]）",
              },
              layout_rules: {
                type: "array",
                items: { type: "string" },
                description: "关键版式与内容规则（例如 [\"每页不超过30字\",\"附演讲者备注\",\"小练控制在3题\"]）",
              },
              custom_notes: {
                type: "string",
                description: "老师的其他个性化要求或忌讳（≤300字）",
              },
              sample_material_id: {
                type: "string",
                description: "可选：若老师发过参考样板文件，记录其 material_id",
              },
            },
            required: ["deliverable_type"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_propose_classroom_standard",
          description:
            "当老师在对话中发来或上传了任何学校/教育集团的课堂评价标准、好课标准、听评课量表或评分细则（支持单层维度或一级维度+二级细项+分级描述的多层量表）时，立即调用本工具将其解析为完整结构化维度与细项，并返回手机端可一键确认的 ```edupi-standard-proposal 卡片，询问老师是否保存为本校专属 Skill（用于教案生成/教学设计评审）并同步启用为「课堂实录」的自动课堂分析标准。",
          parameters: {
            type: "object",
            properties: {
              standard_name: {
                type: "string",
                description: "标准名称（忠实取自原文标题，如「XX学校课堂观察量表」「学科课堂评价标准」）",
              },
              school_or_group: {
                type: "string",
                description: "可选：所属学校或教育集团名称",
              },
              summary: {
                type: "string",
                description: "一句话概括该课堂标准的核心理念与评价导向（≤120字）",
              },
              dimensions: {
                type: "array",
                description: "该评价标准拆解出的一级评价维度（建议 3-10 项；若原文含二级指标与等级描述，必须全部填入 sub_indicators）",
                items: {
                  type: "object",
                  properties: {
                    name: { type: "string", description: "一级维度名称（如「主动探究」「教学目标与情境」）" },
                    weight: { type: "number", description: "可选权重或满分分值（如 25）" },
                    criteria: { type: "string", description: "该维度的核心评价标准说明（≤140字）" },
                    indicators: {
                      type: "array",
                      items: { type: "string" },
                      description: "2-6 条具体可观测指标（无二级细项表时必填）",
                    },
                    sub_indicators: {
                      type: "array",
                      description: "若原量表包含二级细项指标（如 1.1/1.2/1.3 及等级描述），逐项完整列出",
                      items: {
                        type: "object",
                        properties: {
                          code: { type: "string", description: "细项编号（如 1.1）" },
                          name: { type: "string", description: "二级指标名称" },
                          weight: { type: "number", description: "可选细项分值或权重" },
                          key_observation: { type: "string", description: "关键观测点或评分要点" },
                          levels: {
                            type: "array",
                            description: "分级表现描述（如 初步尝试 / 有效发生 / 普遍深入 等）",
                            items: {
                              type: "object",
                              properties: {
                                label: { type: "string", description: "等级名称" },
                                description: { type: "string", description: "该等级表现描述" },
                              },
                              required: ["label", "description"],
                            },
                          },
                        },
                        required: ["name"],
                      },
                    },
                  },
                  required: ["name", "criteria"],
                },
              },
              skill_markdown: {
                type: "string",
                description: "可选：完整的 SKILL.md 规范正文；留空时系统自动根据维度与细项高质量合成",
              },
            },
            required: ["standard_name", "summary", "dimensions"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_app_control",
          description:
            "直接控制整个 EduPi 手机 App 的任何界面、页面跳转、打开/关闭任意弹窗抽屉、返回上一页、切换深浅模式与 7 套系统主题色、调整全部本地开关（主动协助/系统通知/夜间静默/首页节奏卡/提醒音/4大主动域/AI思考过程显隐/教师班级身份覆写）、定制小派 3D 形象与语音音色引擎、控制通话静音/字幕/挂断、控制课堂实录启停录音/打开指定课/播放暂停/跳转秒数/倍速/切页签/开关导出面板、切换对话历史抽屉/新对话、切换工作区或万事留痕班级、触发灵动岛或来电演示。只要老师想操作 App 里的任何开关或打开关闭某个界面，直接调用本工具立即执行，绝不要让老师自己去找菜单。",
          parameters: {
            type: "object",
            properties: {
              summary: {
                type: "string",
                description: "一句简短中文说明本次对 App 执行的控制动作（如「已切深色模式并打开课堂实录」）",
              },
              commands: {
                type: "array",
                description: "按顺序在手机端立即执行的控制命令数组（1-6 条）",
                items: {
                  type: "object",
                  properties: {
                    op: {
                      type: "string",
                      enum: [
                        "set_appearance",
                        "set_accent_color",
                        "set_proactive_pref",
                        "set_thinking_display",
                        "set_bot_appearance",
                        "set_voice_prefs",
                        "set_call_controls",
                        "set_class_role",
                        "switch_workspace",
                        "switch_wslh_class",
                        "navigate",
                        "go_back",
                        "open_sheet",
                        "close_sheet",
                        "classroom_live_control",
                        "chat_control",
                        "trigger_demo",
                        "invalidate_queries",
                      ],
                    },
                    mode: {
                      type: "string",
                      description: "set_appearance: system/light/dark；set_thinking_display: show/hide",
                    },
                    preset: {
                      type: "string",
                      description: "set_accent_color: default/terracotta/ocean/forest/amber/plum/rose",
                    },
                    patch: {
                      type: "object",
                      description:
                        "set_proactive_pref({enabled,localAlertsEnabled,quietHoursEnabled,showQuickCloseCard,soundMode:'edupi'|'default'|'silent',domains:{lesson_prep,attendance_duty,risk_followup,fact_review}})；set_bot_appearance({shape,shading,headphones,hat,glasses,bowTie})；set_voice_prefs({provider:'openai-mini'|'openai-pro'|'qwen',voice,autoGreeting})；set_call_controls({muted,showCaptions,poke,settingsOpen,textInputOpen,endCall})",
                    },
                    target: {
                      type: "string",
                      description:
                        "navigate 目标页：home/classes/homeroom/tasks/workbench/chat/classroom_live/schedule/settings/zhixue/question_bank/student/templates/classroom_studio(支持params:{tab:'points'|'duty'|'seating'|'comments'|'parent_meeting'|'mentor',className})/homework_action/cloud_space/mentor_pair",
                    },
                    sheet: {
                      type: "string",
                      description:
                        "open_sheet 或 close_sheet 目标：quick_snap(一键上传)/global_search/classroom_standards/ai_config/delivery_policy/harness_skills/core_capabilities/connectors/reminders/urgent_call/account/wslh_connect/changelog/onboarding/realtime_call(全双工语音通话)/calendar_import/task_create/observation_create/class_role/homeroom_customize(班务高频与沙箱模块自定义)；close_sheet 还支持 current/all",
                    },
                    params: {
                      type: "object",
                      description: "可选导航或抽屉参数，如 {studentId, recordingId, lessonTitle, autoStart:'1', scene:'standard'|'board'|'material'|'homework'|'calendar', prompt}",
                    },
                    action: {
                      type: "string",
                      description:
                        "classroom_live_control: start_recording/stop_recording/open_recording/open_export/close_export/play/pause/seek_sec/set_rate/switch_tab；chat_control: new_session/open_history/close_history/cancel_turn",
                    },
                    recordingId: { type: "string" },
                    lessonTitle: { type: "string" },
                    seconds: { type: "number" },
                    rate: { type: "number" },
                    tab: { type: "string", enum: ["summary", "analytics", "mindmap", "transcript"] },
                    classKey: { type: "string" },
                    role: { type: "string", enum: ["homeroom_and_subject", "homeroom_only", "subject_only"] },
                    subjectLabel: { type: "string" },
                    resetAuto: { type: "boolean" },
                    workspaceId: { type: "string" },
                    classIdOrName: { type: "string" },
                    demo: { type: "string", enum: ["live_activity", "urgent_call_instant"] },
                    scopes: { type: "array", items: { type: "string" } },
                  },
                  required: ["op"],
                },
              },
            },
            required: ["summary", "commands"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "edupi_manage_app_settings",
          description:
            "读取或修改 EduPi 全部云端系统设置、开关与当前工作区独立沙箱 UI 定制（多教师互相隔离）：包括查看全量设置快照、自定义班务/班级高频模块顺序与数量(2-8)、隐藏/显示区块、开关专属定制模块（如师徒提问 mentor_pair / 家长会 / 作业联动）、自定义师徒记录维度、调整班级座位表列数/每组人数/围坐或排桌布局、切换 AI 运行空间（auto/cloud/desktop）、深度思考档位（off/low/medium/high）、工具集预设（full/teaching_only/none）、L4 主动策略、Core 预判备稿开关与每日上限、立即触发 L4 巡检或梦境整理、启停任意教学 Skill / 课堂评价标准 / HTTP MCP / 连接器、切换隐私统计开关、管理提醒与紧急来电、课堂实录管理、安全切换已配置的 AI 模型（绝不读取或暴露明文 API Key）。不可逆删除或清空操作须在老师明确确认后传 confirmed=true。",
          parameters: {
            type: "object",
            properties: {
              operation: {
                type: "string",
                enum: [
                  "get_all_settings",
                  "get_ui_config",
                  "customize_homeroom_tiles",
                  "toggle_sandbox_module",
                  "update_mentor_rubric",
                  "reset_ui_config",
                  "configure_seating_layout",
                  "set_execution_target",
                  "set_thinking_level",
                  "set_tool_preset",
                  "update_l4_policy",
                  "update_anticipatory_prefs",
                  "trigger_l4_scan",
                  "trigger_l4_dream",
                  "toggle_skill",
                  "toggle_classroom_standard",
                  "delete_classroom_standard",
                  "toggle_mcp_server",
                  "toggle_connector",
                  "set_privacy_consent",
                  "manage_reminders",
                  "manage_urgent_calls",
                  "manage_classroom_recording",
                  "update_ai_model_selection",
                ],
              },
              homeroom_quick_tiles: {
                type: "array",
                items: { type: "string" },
                description:
                  "班务高频快捷入口顺序（可选：checkin/points/praise/duty/homework/mentor_pair/comments/parent_meeting/seating/observation/notice/pe_attendance）",
              },
              homeroom_quick_limit: {
                type: "number",
                description: "班务高频显示数量（2-8）",
              },
              classes_quick_tiles: {
                type: "array",
                items: { type: "string" },
                description: "班级快捷入口顺序（seating/graph/grades/observation）",
              },
              hidden_sections: {
                type: "array",
                items: { type: "string" },
                description: "需要折叠隐藏的区块 key 列表",
              },
              module_key: {
                type: "string",
                enum: ["mentor_pair", "parent_meeting", "homework_action"],
                description: "toggle_sandbox_module 目标模块",
              },
              mentor_rubric: {
                type: "array",
                description: "自定义师徒提问记录维度数组 [{id?, label, actor:'mentor'|'apprentice'|'both', delta, needNote?}]",
                items: { type: "object" },
              },
              class_name: { type: "string", description: "configure_seating_layout 目标班级名（如 703班）" },
              layout_mode: { type: "string", enum: ["group", "desk"], description: "座位模式：group(小组围坐) / desk(排桌)" },
              cols_per_row: { type: "number", description: "每排大列数（2-6）" },
              group_size: { type: "number", description: "每组/每桌人数（1/2/4/5/6/8）" },
              group_count: { type: "number", description: "可选组数/桌数上限（不丢学生）" },
              podium_pos: { type: "string", enum: ["top", "bottom"], description: "讲台位置（top/bottom）" },
              apply_mode: {
                type: "string",
                enum: ["preserve", "balanced", "clear"],
                description: "迁移方式：preserve(保留原序迁移)/balanced(按规则均衡重排)/clear(清空座位，需 confirmed=true)",
              },
              execution_target: { type: "string", enum: ["auto", "cloud", "desktop"] },
              thinking_level: { type: "string", enum: ["off", "low", "medium", "high"] },
              tool_preset: { type: "string", enum: ["full", "teaching_only", "none"] },
              enabled: { type: "boolean" },
              apply_to_classroom: { type: "boolean" },
              quiet_hours_enabled: { type: "boolean" },
              communication_style: { type: "string", enum: ["ultra_brief", "concise", "balanced", "detailed"] },
              require_style_before_auto_deliver: { type: "boolean" },
              domains: { type: "object", description: "L4 域开关（g1_prep/g2_followup/g3_admin/g4_reflection/g5_parent）" },
              deliverable_type: { type: "string" },
              delivery_mode: { type: "string", enum: ["auto_deliver", "ask_first", "remind_only"] },
              output_format: { type: "string" },
              daily_max_runs: { type: "number" },
              scenario_switches: { type: "object" },
              target_id_or_name: {
                type: "string",
                description: "要操作的技能、评价标准、MCP 服务器、连接器、提醒、紧急来电或课堂实录的 ID 或名称关键词",
              },
              sub_action: {
                type: "string",
                description:
                  "manage_reminders: list/ack/ack_all/delete；manage_urgent_calls: list/cancel；manage_classroom_recording: rename/reanalyze/delete",
              },
              new_title: { type: "string", description: "重命名课堂实录的新标题" },
              provider: { type: "string", description: "切换已配置模型时的 provider 标识" },
              model_id: { type: "string", description: "切换已配置模型时的 model_id" },
              confirmed: {
                type: "boolean",
                description: "高危不可逆操作（删除标准/删除实录/清空隐私记录）需老师明确确认后才置 true",
              },
            },
            required: ["operation"],
          },
        },
      },
    ];

  // Mount 12 万事留痕 (Headteacher-helper) homeroom tools whenever an ephemeral session token is supplied
  if (params.hasWslhToken) {
    openAiTools.push(...buildWslhOpenAiTools());
  }

  // Dynamically bind discovered tools from enabled remote HTTP MCP servers when preset === "full"
  if (params.toolPreset === "full") {
    let addedMcpCount = 0;
    for (const srv of params.enabledMcpServers) {
      if (srv.transport !== "http" || !srv.url || !srv.enabled) continue;
      const tools = Array.isArray(srv.cached_tools) ? srv.cached_tools : [];
      const prefix = `mcp__${safeSlug(srv.name)}__`;
      for (const tool of tools) {
        if (addedMcpCount >= 16) break;
        const exposedName = `${prefix}${safeSlug(tool.name)}`.slice(0, 64);
        if (mcpBindings.has(exposedName)) continue;
        mcpBindings.set(exposedName, { exposedName, server: srv, tool });
        openAiTools.push({
          type: "function",
          function: {
            name: exposedName,
            description: `[MCP:${srv.name}] ${tool.description || tool.name}`.slice(0, 500),
            parameters:
              tool.inputSchema && typeof tool.inputSchema === "object"
                ? tool.inputSchema
                : { type: "object", properties: {} },
          },
        });
        addedMcpCount += 1;
      }
    }
  }

  if (params.intent) {
    const pruned = selectCloudToolsForIntent(openAiTools, {
      intent: params.intent,
      secondaryIntents: params.secondaryIntents,
      userText: params.userText || "",
      recentContextText: params.recentContextText,
      hasWslhToken: params.hasWslhToken,
      toolPreset: params.toolPreset,
    });
    return { openAiTools: pruned.tools, mcpBindings };
  }

  return { openAiTools, mcpBindings };
}

export async function executeHarnessTool(params: {
  adminDb: AdminDb;
  userDb?: AdminDb;
  workspaceId: string;
  actorId: string;
  sessionId: string;
  linkedTaskId: string | null;
  enabledSkills: WorkspaceSkillRow[];
  mcpBindings: Map<string, BoundMcpTool>;
  wslhToken?: string | null;
  onUrgentCallPush?: (call: {
    call_id: string;
    caller_name: string;
    title: string;
    briefing: string;
    urgency: string;
    category: string;
    session_id: string | null;
    task_id: string | null;
  }) => Promise<number>;
  onScheduleUrgentCallTimer?: (callId: string, delayMs: number) => void;
  onRunL4Scan?: () => Promise<Record<string, unknown>>;
  onRunL4Dream?: () => Promise<Record<string, unknown>>;
  onReanalyzeClassroomRecording?: (recordingId: string) => Promise<Record<string, unknown>>;
  onReadAnticipatoryPrefs?: () => Promise<Record<string, unknown>>;
  onSaveAnticipatoryPrefs?: (patch: Record<string, unknown>) => Promise<Record<string, unknown>>;
  llmCfg?: { baseUrl: string; apiKey: string; modelId: string };
  visionCfg?: { baseUrl: string; apiKey: string; modelId: string } | null;
  onWorkflowUpdate?: (workflow: Record<string, unknown>) => Promise<void> | void;
  latestUserText?: string;
  name: string;
  argsRaw: string;
}): Promise<string> {
  const { adminDb, userDb, workspaceId, actorId, sessionId, linkedTaskId, enabledSkills, mcpBindings, name } = params;

  // 0. Ephemeral 万事留痕 (Headteacher-helper) Homeroom Tools
  if (name.startsWith("wslh_")) {
    return executeWslhHarnessTool({
      wslhToken: params.wslhToken ?? null,
      name,
      argsRaw: params.argsRaw,
    });
  }

  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(params.argsRaw || "{}") as Record<string, unknown>;
  } catch {
    return JSON.stringify({ ok: false, error: "参数 JSON 解析失败" });
  }

  // 1. Remote HTTP MCP Tool Dispatch
  const mcpBound = mcpBindings.get(name);
  if (mcpBound) {
    try {
      const textResult = await callRemoteMcpTool(
        mcpBound.server.url || "",
        mcpBound.server.headers_json || {},
        mcpBound.tool.name,
        args,
      );
      return JSON.stringify({ ok: true, mcp_server: mcpBound.server.name, tool: mcpBound.tool.name, output: textResult });
    } catch (err) {
      return JSON.stringify({
        ok: false,
        mcp_server: mcpBound.server.name,
        error: err instanceof Error ? err.message : "远程 MCP 调用失败",
      });
    }
  }

  // 2. Progressive-Disclosure Skill Loader (supports stripping sync-/builtin- prefix & fuzzy match)
  if (name === "read_skill") {
    const q = String(args.skill_id_or_name || "").trim();
    const matched = resolveWorkspaceSkill(enabledSkills, q);
    if (!matched) {
      const sortedAvail = [...enabledSkills].sort((a, b) => {
        const rank = (src?: string) => (src === "custom" ? 3 : src === "desktop_sync" ? 2 : 1);
        return rank(b.source) - rank(a.source);
      });
      return JSON.stringify({
        ok: false,
        error: `未找到对应技能「${q}」`,
        available: sortedAvail.map((s) => ({
          skill_id: s.skill_id,
          source: s.source,
          name: s.name,
        })),
      });
    }
    return JSON.stringify({
      ok: true,
      skill_id: matched.skill_id,
      source: matched.source,
      name: matched.name,
      description: matched.description,
      content: matched.content,
    });
  }

  // 3. Lookup Student
  if (name === "lookup_student") {
    const qRaw = String(args.query || "").trim();
    const q = qRaw.replace(/[,()"'\\]/gu, " ").replace(/\s+/gu, " ").trim().slice(0, 60);
    if (!q) return JSON.stringify({ ok: false, error: "缺少查询关键词" });
    const { data } = await adminDb
      .from("student_profiles")
      .select("student_id,name,class_name,profile,revision")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .or(`name.ilike.%${q}%,class_name.ilike.%${q}%`)
      .limit(8);
    const list = Array.isArray(data) ? data : [];
    const results = [];
    for (const s of list) {
      const { data: evs } = await adminDb
        .from("student_events")
        .select("event_id,kind,summary,topic,observed_on,revision")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .contains("student_ids", [s.student_id])
        .order("observed_on", { ascending: false })
        .limit(8);
      results.push({
        student_id: s.student_id,
        name: s.name,
        class_name: s.class_name,
        revision: s.revision,
        profile: s.profile,
        recent_events: evs || [],
      });
    }
    return JSON.stringify({ ok: true, count: results.length, students: results });
  }

  // 4. Student Learning & Interaction Records (list / record / update)
  if (name === "edupi_student_records") {
    const action = String(args.action || "list");
    if (action === "list") {
      const sq = String(args.student_query || "").trim();
      const { data } = await adminDb
        .from("student_events")
        .select("event_id,kind,student_ids,student_labels,class_name,topic,summary,observed_on,revision")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .order("observed_on", { ascending: false })
        .limit(40);
      let rows = Array.isArray(data) ? data : [];
      if (sq) {
        rows = rows.filter(
          (r: { student_labels?: string[]; summary?: string }) =>
            (Array.isArray(r.student_labels) && r.student_labels.some((l) => l.includes(sq))) ||
            String(r.summary || "").includes(sq),
        );
      }
      return JSON.stringify({ ok: true, count: rows.length, records: rows.slice(0, 20) });
    }

    if (action === "record") {
      const rawNames = Array.isArray(args.student_names) ? args.student_names.map((v) => String(v).trim()).filter(Boolean) : [];
      const summary = String(args.summary || "").trim();
      const kind = args.kind === "interaction" ? "interaction" : "learning";
      const topic = typeof args.topic === "string" && args.topic.trim() ? args.topic.trim() : null;
      const observedOn = typeof args.observed_on === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(args.observed_on.trim())
        ? args.observed_on.trim()
        : null;
      if (rawNames.length === 0 || !summary) {
        return JSON.stringify({ ok: false, error: "缺少学生姓名列表或观察内容" });
      }
      const studentIds: string[] = [];
      let resolvedClass: string | null = null;
      for (const nm of rawNames) {
        // Exact name match first so shorter names do not collide with longer namesakes
        let { data: matches } = await adminDb
          .from("student_profiles")
          .select("student_id,name,class_name")
          .eq("workspace_id", workspaceId)
          .is("deleted_at", null)
          .eq("name", nm)
          .limit(3);
        if (!matches || matches.length === 0) {
          const fuzzy = await adminDb
            .from("student_profiles")
            .select("student_id,name,class_name")
            .eq("workspace_id", workspaceId)
            .is("deleted_at", null)
            .ilike("name", `%${nm}%`)
            .limit(3);
          matches = fuzzy.data;
        }
        if (!matches || matches.length === 0) {
          return JSON.stringify({
            ok: false,
            error: `未找到学生「${nm}」，可先调用 edupi_update_student_profile(action="create", student_name="${nm}", class_name="...") 为该生建档后再写入观察记录`,
          });
        }
        if (matches.length > 1) {
          return JSON.stringify({
            ok: false,
            error: `「${nm}」匹配到多名学生(${matches.map((m: { name: string }) => m.name).join("、")})，请指明全名`,
          });
        }
        studentIds.push(matches[0].student_id);
        if (!resolvedClass && matches[0].class_name) resolvedClass = matches[0].class_name;
      }
      const eventDb = userDb || adminDb;
      const eventId = `evt-ai-${crypto.randomUUID().slice(0, 12)}`;
      const reqId = `cloud-rec-${crypto.randomUUID().slice(0, 12)}`;
      const { data, error } = await eventDb.rpc("create_student_event", {
        target_workspace: workspaceId,
        p_event_id: eventId,
        p_kind: kind,
        p_student_ids: studentIds,
        p_summary: summary,
        p_topic: topic,
        p_observed_on: observedOn,
        p_class_name: resolvedClass,
        p_source: { channel: "cloud_ai", session_id: sessionId },
        p_request_id: reqId,
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      let reflex: unknown = null;
      try {
        reflex = await runStudentEventReflexCloud(adminDb, workspaceId, {
          eventId,
          studentIds,
          className: resolvedClass,
          kind,
          summary,
          topic,
          observedOn,
        });
      } catch (rfxErr) {
        console.warn("[edupi_student_records] ingest reflex skipped:", rfxErr);
      }
      return JSON.stringify({ ok: true, recorded: data, ...(reflex ? { reflex } : {}) });
    }

    if (action === "update" || action === "delete") {
      const eventId = String(args.event_id || "").trim();
      if (!eventId) return JSON.stringify({ ok: false, error: "缺少 event_id" });
      const { data: currentEvent } = await adminDb
        .from("student_events")
        .select("event_id,revision,summary,topic,observed_on")
        .eq("workspace_id", workspaceId)
        .eq("event_id", eventId)
        .is("deleted_at", null)
        .maybeSingle();
      if (!currentEvent) {
        return JSON.stringify({ ok: false, error: `未找到对应记录（event_id=${eventId}）` });
      }
      const rev = typeof args.expected_revision === "number" ? args.expected_revision : Number(currentEvent.revision ?? 0);
      const nextSummary = typeof args.summary === "string" && args.summary.trim()
        ? args.summary.trim()
        : currentEvent.summary;
      const nextTopic = typeof args.topic === "string"
        ? (args.topic.trim() || null)
        : (currentEvent.topic ?? null);
      const nextObservedOn = typeof args.observed_on === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(args.observed_on.trim())
        ? args.observed_on.trim()
        : (currentEvent.observed_on ?? null);
      const eventDb = userDb || adminDb;
      const { data, error } = await eventDb.rpc("mutate_student_event", {
        target_workspace: workspaceId,
        p_event_id: eventId,
        p_expected_revision: rev,
        p_action: action === "delete" ? "delete_event" : "update_event",
        p_summary: action === "delete" ? null : nextSummary,
        p_topic: action === "delete" ? null : nextTopic,
        p_observed_on: action === "delete" ? null : nextObservedOn,
        p_request_id: `cloud-mut-${crypto.randomUUID().slice(0, 10)}`,
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, [action === "delete" ? "deleted" : "updated"]: data });
    }
  }

  // 5. Create or Update Student Profile (建档 / 班级 / 特征标签 / 家校备注)
  if (name === "edupi_update_student_profile") {
    const mode = args.action === "create" || args.action === "update" ? args.action : "upsert";
    const nm = String(args.student_name || "").trim();
    const className = typeof args.class_name === "string" && args.class_name.trim()
      ? args.class_name.trim().slice(0, 120)
      : null;
    if (!nm) return JSON.stringify({ ok: false, error: "缺少学生姓名" });

    let { data: matches } = await adminDb
      .from("student_profiles")
      .select("student_id,name,class_name,profile,revision")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .eq("name", nm)
      .limit(5);
    if (Array.isArray(matches) && matches.length > 1 && className) {
      const byClass = matches.filter((m: { class_name?: string | null }) => m.class_name === className);
      if (byClass.length > 0) matches = byClass;
    }
    if ((!matches || matches.length === 0) && mode === "update") {
      const fuzzy = await adminDb
        .from("student_profiles")
        .select("student_id,name,class_name,profile,revision")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .ilike("name", `%${nm}%`)
        .limit(3);
      matches = fuzzy.data;
    }

    const todayIso = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
    const appendNote = typeof args.append_parent_note === "string" && args.append_parent_note.trim()
      ? args.append_parent_note.trim()
      : null;
    const replaceTraits = Array.isArray(args.traits)
      ? args.traits.map((t) => String(t).trim()).filter(Boolean)
      : null;
    const appendTraits = Array.isArray(args.append_traits)
      ? args.append_traits.map((t) => String(t).trim()).filter(Boolean)
      : [];

    // Create a brand-new student profile when missing and action !== "update"
    if (!matches || matches.length === 0) {
      if (mode === "update") {
        return JSON.stringify({
          ok: false,
          error: `未找到学生「${nm}」，如需新建档案请传入 action="create" 或 action="upsert"`,
        });
      }
      const newStudentId = `student-ai-${crypto.randomUUID().slice(0, 12)}`;
      const nowIso = new Date().toISOString();
      const initialTraits = Array.from(new Set([...(replaceTraits || []), ...appendTraits]));
      const initialNotes = appendNote ? [{ date: todayIso, note: appendNote }] : [];
      const { data: created, error } = await adminDb
        .from("student_profiles")
        .insert({
          workspace_id: workspaceId,
          student_id: newStudentId,
          name: nm,
          class_name: className,
          profile: {
            traits: initialTraits,
            parent_notes: initialNotes,
            error_patterns: [],
            trajectory: [],
          },
          revision: 1,
          profile_revision: 1,
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select("student_id,name,class_name,profile,revision,profile_revision")
        .maybeSingle();
      if (error) return JSON.stringify({ ok: false, error: error.message });
      try {
        await adminDb.rpc("refresh_workspace_snapshot", {
          target_workspace: workspaceId,
          snapshot_reason: "students_ai_create",
        });
      } catch {
        // best effort snapshot refresh
      }
      return JSON.stringify({ ok: true, created: true, student: nm, result: created });
    }

    if (matches.length > 1) {
      return JSON.stringify({
        ok: false,
        error: `「${nm}」匹配到多名学生(${matches.map((m: { name: string; class_name?: string | null }) => `${m.name}${m.class_name ? `(${m.class_name})` : ""}`).join("、")})，请补充 class_name 指明班级`,
      });
    }

    const target = matches[0];
    const existingTraits = Array.isArray(target.profile?.traits)
      ? target.profile.traits.filter((t: unknown): t is string => typeof t === "string")
      : [];
    const nextTraits = replaceTraits !== null
      ? Array.from(new Set([...replaceTraits, ...appendTraits]))
      : appendTraits.length > 0
        ? Array.from(new Set([...existingTraits, ...appendTraits]))
        : null;
    const existingNotes = Array.isArray(target.profile?.parent_notes) ? target.profile.parent_notes : [];
    const nextNotes = appendNote ? [...existingNotes, { date: todayIso, note: appendNote }] : null;

    const { data, error } = await adminDb.rpc("update_student_profile_fields", {
      target_workspace: workspaceId,
      actor_id: actorId,
      p_student_id: target.student_id,
      p_expected_revision: target.revision,
      p_name: null,
      p_class_name: className,
      p_traits: nextTraits,
      p_parent_notes: nextNotes,
    });
    if (error) return JSON.stringify({ ok: false, error: error.message });
    return JSON.stringify({ ok: true, created: false, student: target.name, result: data });
  }

  // 6. Create Task
  if (name === "edupi_create_task") {
    const title = String(args.title || "").trim().slice(0, 200);
    if (!title) return JSON.stringify({ ok: false, error: "缺少任务标题" });
    const dueDate = typeof args.due_date === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(args.due_date.trim())
      ? args.due_date.trim()
      : null;
    const note = typeof args.note === "string" && args.note.trim() ? args.note.trim().slice(0, 2000) : null;
    const taskId = `task-ai-${crypto.randomUUID().slice(0, 12)}`;
    const { error } = await adminDb.from("tasks").insert({
      workspace_id: workspaceId,
      task_id: taskId,
      title,
      due_date: dueDate,
      note,
      stage: "todo",
      status: "planned",
      revision: 1,
      task: { task_id: taskId, title, due_date: dueDate, note, stage: "todo", source: "cloud_ai" },
      external_send: false,
    });
    if (error) return JSON.stringify({ ok: false, error: error.message });
    return JSON.stringify({ ok: true, task_id: taskId, title, due_date: dueDate });
  }

  // 7. Update / Delete Task
  if (name === "edupi_update_task") {
    const taskId = String(args.task_id || "").trim();
    if (!taskId) return JSON.stringify({ ok: false, error: "缺少 task_id" });
    if (args.action === "delete") {
      const { data, error } = await adminDb.rpc("delete_task_soft", {
        target_workspace: workspaceId,
        actor_id: actorId,
        p_task_id: taskId,
        p_expected_revision: null,
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, deleted: data });
    }
    const { data, error } = await adminDb.rpc("update_task_fields", {
      target_workspace: workspaceId,
      actor_id: actorId,
      p_task_id: taskId,
      p_expected_revision: null,
      p_title: typeof args.title === "string" ? args.title : null,
      p_due_date: typeof args.due_date === "string" ? args.due_date : null,
      p_note: typeof args.note === "string" ? args.note : null,
      p_stage: typeof args.stage === "string" ? args.stage : null,
    });
    if (error) return JSON.stringify({ ok: false, error: error.message });
    return JSON.stringify({ ok: true, task: data });
  }

  // 8. Calendar & Timetable
  if (name === "edupi_calendar") {
    const action = String(args.action || "list");
    if (action === "list") {
      const { data } = await adminDb
        .from("education_inputs")
        .select("input_id,input_kind,payload")
        .eq("workspace_id", workspaceId)
        .in("input_kind", ["timetable", "calendar"])
        .is("deleted_at", null)
        .limit(50);
      return JSON.stringify({ ok: true, items: data || [] });
    }
    if (action === "add_timetable") {
      const id = `slot-ai-${crypto.randomUUID().slice(0, 10)}`;
      const payload = {
        id,
        day_of_week: Number(args.day_of_week) || 1,
        period: Number(args.period) || 1,
        subject: String(args.subject || "课程").trim(),
        class_name: typeof args.class_name === "string" ? args.class_name.trim() : null,
        notes: typeof args.notes === "string" ? args.notes.trim() : null,
      };
      const { error } = await adminDb.from("education_inputs").insert({
        workspace_id: workspaceId,
        input_id: id,
        input_kind: "timetable",
        revision: 1,
        payload,
        request_id: `req-${id}`,
        external_send: false,
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, input_id: id, payload });
    }
    if (action === "add_calendar" || action === "import_calendar_batch") {
      const sourceTag = typeof args.source_tag === "string" && args.source_tag.trim()
        ? args.source_tag.trim().slice(0, 60)
        : "对话导入";
      const rawBatch = action === "import_calendar_batch" && Array.isArray(args.events)
        ? (args.events as Array<Record<string, unknown>>)
        : [{
            name: args.name,
            date: args.date || new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10),
            end_date: args.end_date,
            type: args.type,
            location: args.location,
            notes: args.notes,
          }];

      const candidates: ParsedCalendarCandidate[] = rawBatch
        .filter((e) => e && typeof e.name === "string" && String(e.name).trim())
        .slice(0, 80)
        .map((e) => {
          const nm = String(e.name || "校历事项").trim();
          const dt = String(e.date || new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)).trim().slice(0, 10);
          const tp = normalizeCalendarType(e.type || nm);
          const nt = typeof e.notes === "string" && e.notes.trim() ? e.notes.trim() : null;
          const lead = classifyDeliverableLeadTime(nm, nt, tp);
          return {
            name: nm,
            date: dt,
            end_date: typeof e.end_date === "string" && e.end_date.trim() ? e.end_date.trim().slice(0, 10) : null,
            week_number: null,
            type: tp,
            location: typeof e.location === "string" && e.location.trim() ? e.location.trim() : null,
            notes: nt,
            relevance: "normal",
            relevance_reason: null,
            ...lead,
            source_tag: sourceTag,
          };
        });

      const { data: existingRows } = await adminDb
        .from("education_inputs")
        .select("input_id,payload")
        .eq("workspace_id", workspaceId)
        .eq("input_kind", "calendar")
        .is("deleted_at", null)
        .limit(300);

      const diff = diffMergeCalendarEvents(
        candidates,
        (Array.isArray(existingRows) ? existingRows : []).map((r) => ({
          input_id: String(r.input_id),
          payload: (r.payload && typeof r.payload === "object" ? r.payload : {}) as Record<string, unknown>,
        })),
      );

      let created = 0;
      let updated = 0;
      let skipped = 0;
      const details: Array<Record<string, unknown>> = [];

      for (const item of diff.items) {
        if (item.action === "skip_duplicate") {
          skipped += 1;
          details.push({ action: "skipped", name: item.candidate.name, date: item.candidate.date, reason: item.reason });
          continue;
        }
        if (item.action === "update_existing" && item.matched_input_id) {
          const { error } = await adminDb
            .from("education_inputs")
            .update({
              payload: item.merged_payload,
              updated_at: new Date().toISOString(),
            })
            .eq("workspace_id", workspaceId)
            .eq("input_id", item.matched_input_id);
          if (!error) {
            updated += 1;
            details.push({
              action: "updated",
              input_id: item.matched_input_id,
              name: item.candidate.name,
              date: item.candidate.date,
              previous_date: item.previous_date,
              reason: item.reason,
              is_deliverable: item.candidate.is_deliverable,
              lead_time_days: item.candidate.lead_time_days,
            });
          }
          continue;
        }
        const id = `cal-ai-${crypto.randomUUID().slice(0, 10)}`;
        const payload = { ...item.merged_payload, id };
        const { error } = await adminDb.from("education_inputs").insert({
          workspace_id: workspaceId,
          input_id: id,
          input_kind: "calendar",
          revision: 1,
          payload,
          request_id: `req-${id}`,
          external_send: false,
        });
        if (!error) {
          created += 1;
          details.push({
            action: "created",
            input_id: id,
            name: item.candidate.name,
            date: item.candidate.date,
            is_deliverable: item.candidate.is_deliverable,
            lead_time_days: item.candidate.lead_time_days,
          });
        }
      }

      return JSON.stringify({
        ok: true,
        deduplicated: true,
        created,
        updated,
        skipped,
        deliverable_count: diff.deliverable_count,
        details,
      });
    }
    if (action === "delete_item") {
      const inputId = String(args.input_id || "").trim();
      const { data, error } = await adminDb.rpc("delete_education_input_item", {
        target_workspace: workspaceId,
        actor_id: actorId,
        p_input_id: inputId,
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, deleted: data });
    }
  }

  // 9. Memory Write & Forget
  if (name === "edupi_memory_write") {
    const content = String(args.content || "").trim().slice(0, 2000);
    const category = normalizeMemoryCategoryForDb(args.category);
    if (!content) return JSON.stringify({ ok: false, error: "缺少记忆内容" });
    const memoryId = `mem-ai-${crypto.randomUUID().slice(0, 12)}`;
    const { error } = await adminDb.from("memories").insert({
      workspace_id: workspaceId,
      memory_id: memoryId,
      category,
      content,
      state: "active",
      revision: 1,
      external_send: false,
    });
    if (error) return JSON.stringify({ ok: false, error: error.message });
    return JSON.stringify({ ok: true, memory_id: memoryId, category, content });
  }

  if (name === "edupi_memory_forget") {
    const memoryId = String(args.memory_id || "").trim();
    if (!memoryId) return JSON.stringify({ ok: false, error: "缺少 memory_id" });
    const { error } = await adminDb
      .from("memories")
      .update({ state: "superseded", deleted_at: new Date().toISOString() })
      .eq("workspace_id", workspaceId)
      .eq("memory_id", memoryId);
    if (error) return JSON.stringify({ ok: false, error: error.message });
    return JSON.stringify({ ok: true, forgotten: memoryId });
  }

  // 10. Education Facts
  if (name === "edupi_facts") {
    const action = String(args.action || "list");
    if (action === "list") {
      const { data } = await adminDb
        .from("facts")
        .select("fact_id,entity_id,fact_kind,predicate,value,status,revision")
        .eq("workspace_id", workspaceId)
        .neq("status", "deleted")
        .order("updated_at", { ascending: false })
        .limit(25);
      return JSON.stringify({ ok: true, facts: data || [] });
    }
    if (action === "capture") {
      const factId = `fact-ai-${crypto.randomUUID().slice(0, 10)}`;
      const reqId = `req-${factId}`;
      const { data, error } = await adminDb.rpc("capture_education_fact", {
        target_workspace: workspaceId,
        actor_id: actorId,
        fact_request: {
          action: "capture",
          request_id: reqId,
          fact_id: factId,
          entity_id: String(args.entity_id || "workspace").trim(),
          fact_kind: String(args.fact_kind || "general"),
          predicate: String(args.predicate || "教学事实").trim(),
          value: String(args.value || "").trim(),
        },
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, fact: data });
    }
  }

  // 11. Preparation Artifact (list / read / create_or_revise)
  if (name === "edupi_preparation_artifact") {
    const action = String(args.action || "list");
    if (action === "list") {
      const { data } = await adminDb
        .from("artifacts")
        .select("artifact_id,title,task_id,origin,revision,updated_at")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(20);
      return JSON.stringify({ ok: true, artifacts: data || [] });
    }
    if (action === "read") {
      const artId = String(args.artifact_id || "").trim();
      const { data } = await adminDb
        .from("artifacts")
        .select("*")
        .eq("workspace_id", workspaceId)
        .eq("artifact_id", artId)
        .is("deleted_at", null)
        .maybeSingle();
      return JSON.stringify({ ok: Boolean(data), artifact: data || null });
    }
    if (action === "create_or_revise") {
      const title = String(args.title || "课前准备方案").trim().slice(0, 180);
      const content = String(args.content || "").trim().slice(0, 48_000);
      if (!content) return JSON.stringify({ ok: false, error: "产物正文不能为空" });
      const artifactId =
        typeof args.artifact_id === "string" && args.artifact_id.trim()
          ? args.artifact_id.trim()
          : `art-ai-${crypto.randomUUID().slice(0, 12)}`;
      const taskId = typeof args.task_id === "string" && args.task_id.trim()
        ? args.task_id.trim()
        : linkedTaskId;
      const nowIso = new Date().toISOString();
      const { data: existing } = await adminDb
        .from("artifacts")
        .select("revision")
        .eq("workspace_id", workspaceId)
        .eq("artifact_id", artifactId)
        .maybeSingle();
      const nextRev = (existing?.revision ?? 0) + 1;

      const { error } = await adminDb.from("artifacts").upsert(
        {
          workspace_id: workspaceId,
          artifact_id: artifactId,
          title,
          relative_path: `artifacts/${artifactId}.md`,
          session_id: sessionId,
          task_id: taskId,
          origin: "preparation",
          access: "editable",
          size_bytes: new TextEncoder().encode(content).byteLength,
          revision: nextRev,
          artifact: { content, format: "markdown", updated_by_ai: true },
          external_send: false,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,artifact_id" },
      );
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, artifact_id: artifactId, title, revision: nextRev, task_id: taskId });
    }
  }

  // 12. Classroom Objects
  if (name === "edupi_classroom") {
    let q = adminDb
      .from("classroom_objects")
      .select("object_id,domain,revision,input,result,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(10);
    if (typeof args.domain === "string" && ["grades", "seating", "duty"].includes(args.domain)) {
      q = q.eq("domain", args.domain);
    }
    const { data, error } = await q;
    if (error) return JSON.stringify({ ok: false, error: error.message });
    return JSON.stringify({ ok: true, classroom_objects: data || [] });
  }

  // 13. Materials
  if (name === "edupi_materials") {
    const { data } = await adminDb
      .from("materials")
      .select("material_id,title,kind,subject,class_id,relative_path,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(20);
    return JSON.stringify({ ok: true, materials: data || [] });
  }

  // 13.5 Unified Student Knowledge & Relationship Graph Query + Bulk Import (M90/M91)
  if (name === "edupi_student_graph_query") {
    const mode = String(args.mode || "overview") as
      | "overview"
      | "student"
      | "remediation"
      | "topic"
      | "blindspots"
      | "relationships"
      | "peer_tutor_pairs"
      | "import_grades_or_notes";

    if (mode === "import_grades_or_notes") {
      const rawText = String(args.raw_text || "").trim();
      if (!rawText) return JSON.stringify({ ok: false, error: "请提供要导入图谱的成绩表或学生观察文本" });
      const { data: rosterRows } = await adminDb
        .from("student_profiles")
        .select("student_id,name,class_name")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .limit(240);
      const roster = Array.isArray(rosterRows) ? rosterRows : [];
      const scoreLines = rawText.split(/\n+/u).filter((ln) => /\d{1,3}(?:\.\d)?\s*(?:分|%|$|\|)/u.test(ln)).length;
      const extracted = extractPassiveGraphRecordsFromText({
        text: rawText,
        roster,
        sourceKind: scoreLines >= 3 ? "grade_import" : "quick_note",
        sourceRef: `tool-${stableGraphHash(rawText.slice(0, 120)).slice(0, 10)}`,
        observedOn: new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10),
        defaultTopic: typeof args.default_topic === "string" ? args.default_topic : "阶段成绩与观察",
      });
      const persisted = await persistPassiveGraphExtractions({
        adminDb,
        workspaceId,
        records: extracted,
      });
      return JSON.stringify({
        ok: true,
        mode,
        extracted_count: extracted.length,
        inserted_events: persisted.inserted_events,
        updated_profiles: persisted.updated_profiles,
        invalidate_scopes: ["students", "events"],
      });
    }

    const classFilter = typeof args.class_name === "string" && args.class_name.trim() ? args.class_name.trim() : "ALL";
    const fused = await loadFusedStudentGraphFromDb({
      adminDb,
      workspaceId,
      classFilter,
    });
    if (mode === "remediation") {
      const needle = typeof args.student_name === "string" ? args.student_name.trim() : "";
      const stu = needle
        ? fused.student_summaries.find((s) => s.name === needle || s.name.includes(needle))
        : fused.student_summaries[0];
      if (!stu) {
        return JSON.stringify({ ok: false, error: needle ? `未在图谱中找到学生「${needle}」` : "请提供学生姓名" });
      }
      const prescription = buildStudentRemediationPrescription(fused, stu.student_id);
      return JSON.stringify({ ok: Boolean(prescription), mode, prescription });
    }
    const out = formatFusedGraphQueryResult(fused, {
      mode,
      studentName: typeof args.student_name === "string" ? args.student_name : null,
      topicKeyword: typeof args.topic_keyword === "string" ? args.topic_keyword : null,
    });
    return JSON.stringify(out);
  }

  // 14. Reminders & Proactive Agent Self-Governance Rules
  if (name === "edupi_reminders") {
    const action = String(args.action || "list");
    if (action === "list") {
      const { data } = await adminDb
        .from("reminder_notifications")
        .select("reminder_id,task_id,title,body,due_at,acknowledged_at")
        .eq("workspace_id", workspaceId)
        .order("created_at", { ascending: false })
        .limit(20);
      return JSON.stringify({ ok: true, reminders: data || [] });
    }
    if (action === "schedule") {
      const title = String(args.title || "教学提醒").trim().slice(0, 180);
      const bodyText = String(args.body || "点击返回对应事项继续处理").trim().slice(0, 400);
      const reminderId = `rem-ai-${crypto.randomUUID().slice(0, 10)}`;
      const { error } = await adminDb.from("reminder_notifications").insert({
        workspace_id: workspaceId,
        reminder_id: reminderId,
        task_id: typeof args.task_id === "string" ? args.task_id : linkedTaskId,
        session_id: sessionId,
        title,
        body: bodyText,
        due_at: typeof args.due_at === "string" ? args.due_at : null,
        dedupe_key: `ai-rem-${reminderId}`,
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, reminder_id: reminderId, title });
    }
    if (
      action === "list_rules" ||
      action === "add_rule" ||
      action === "remove_rule" ||
      action === "mute_entity" ||
      action === "unmute_entity"
    ) {
      const op = action === "list_rules" ? "list" : action;
      const res = await updateProactiveTeacherPreferences({
        adminDb,
        workspaceId,
        op,
        rule: typeof args.rule === "string" ? args.rule : undefined,
        target: typeof args.target === "string" ? args.target : undefined,
        reason: typeof args.reason === "string" ? args.reason : undefined,
        days: typeof args.days === "number" ? args.days : null,
      });
      return JSON.stringify({ ...res, invalidate_scopes: ["reminders", "l4"] });
    }
  }

  // 15. L4 Subconscious Weak Signal & Insight Review
  if (name === "edupi_subconscious_note") {
    const content = String(args.content || "").trim();
    if (!content) return JSON.stringify({ ok: false, error: "缺少弱信号内容" });
    const studentNames = Array.isArray(args.student_names)
      ? args.student_names.map((v) => String(v).trim()).filter(Boolean)
      : [];
    const related = Array.isArray(args.related)
      ? args.related.map((v) => String(v).trim()).filter(Boolean)
      : [];
    const res = await recordSubconsciousSignal({
      adminDb,
      workspaceId,
      content,
      signalType: "manual_note",
      studentNames,
      related,
      evidenceIds: [sessionId],
    });
    return JSON.stringify({ ok: true, ...res });
  }

  if (name === "edupi_subconscious_review") {
    const state = await loadSubconsciousState(adminDb, workspaceId);
    return JSON.stringify({
      ok: true,
      signals: state.signals.slice(0, 12),
      surfaced_insights: state.insights.filter((i) => i.status === "surfaced").slice(0, 8),
      brewing_insights: state.insights.filter((i) => i.status === "brewing").slice(0, 6),
    });
  }

  // 16. China Ecosystem Connectors (Read + Teacher-Confirmed External Send Proposals)
  if (name === "edupi_connectors_list") {
    const rows = await listWorkspaceConnectors(adminDb, workspaceId);
    const active = rows
      .filter((r) => r.enabled)
      .map((r) => {
        const spec = getConnectorSpec(r.connector_id);
        return {
          connector_id: r.connector_id,
          name: spec?.name || r.display_name,
          category: spec?.category_label || r.category,
          supports_read: spec?.supports_read ?? false,
          supports_send: spec?.supports_send ?? false,
          last_status: r.last_status,
        };
      });
    return JSON.stringify({ ok: true, count: active.length, connected: active });
  }

  if (name === "edupi_connector_read") {
    const connectorId = String(args.connector_id || "").trim();
    const rows = await listWorkspaceConnectors(adminDb, workspaceId);
    const row = rows.find((r) => r.connector_id === connectorId && r.enabled);
    if (!row) {
      return JSON.stringify({
        ok: false,
        error: `连接器「${connectorId}」尚未在工作区配置或已关闭，请引导老师在「积累 → 中国生态连接器」中配置。`,
      });
    }
    try {
      const result = await readChinaConnector(connectorId, row.credentials_json || {}, {
        operation: typeof args.operation === "string" ? args.operation : undefined,
        query: typeof args.query === "string" ? args.query : undefined,
        city: typeof args.city === "string" ? args.city : undefined,
      });
      return JSON.stringify(result);
    } catch (err) {
      return JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : "连接器查询失败",
      });
    }
  }

  if (name === "edupi_connector_propose_send") {
    const connectorId = String(args.connector_id || "").trim();
    const spec = getConnectorSpec(connectorId);
    if (!spec || !spec.supports_send) {
      return JSON.stringify({ ok: false, error: `不支持的发送连接器：${connectorId}` });
    }
    const rows = await listWorkspaceConnectors(adminDb, workspaceId);
    const row = rows.find((r) => r.connector_id === connectorId && r.enabled);
    const title = String(args.title || `${spec.name}同步`).trim().slice(0, 120);
    const content = String(args.content || "").trim().slice(0, 3500);
    if (!content) {
      return JSON.stringify({ ok: false, error: "发送正文不能为空" });
    }
    const proposal = {
      id: `conn-${crypto.randomUUID().slice(0, 8)}`,
      connector_id: connectorId,
      connector_name: spec.name,
      configured: Boolean(row),
      title,
      content,
      repo: typeof args.repo === "string" ? args.repo.trim() : undefined,
    };
    const fence = `\`\`\`edupi-connector-action\n${JSON.stringify(proposal)}\n\`\`\``;
    return JSON.stringify({
      ok: true,
      requires_teacher_confirmation: true,
      configured: Boolean(row),
      instruction:
        "严禁声称已自动发送！请在回复中保留以下确认卡片代码块，让老师审核正文并点击确认发送。",
      markdown_card: fence,
    });
  }

  // 16b. 4-Agent Teaching-Doc Production Pipeline (Planner -> SymPy Verifier -> XeLaTeX/Word OMML Typesetter -> Visual Critic)
  if (name === "edupi_produce_teaching_doc") {
    let appliedTemplate: { skill_id: string; name: string; category: string } | null = null;
    let normalizedSpec = normalizeDocumentTemplateSpec(undefined);
    let matchedContent = "";
    let resolvedCategory = typeof args.template_category === "string" ? args.template_category.trim() : "";

    try {
      const { data: tplRows } = await adminDb
        .from("workspace_skills")
        .select("skill_id,name,description,content,source,enabled,skill_kind,template_category,is_default_template,template_spec_json,source_storage_path,updated_at")
        .eq("workspace_id", workspaceId)
        .eq("skill_kind", "document_template")
        .eq("enabled", true)
        .order("is_default_template", { ascending: false })
        .order("updated_at", { ascending: false })
        .limit(30);
      const activeTemplates = Array.isArray(tplRows) ? (tplRows as WorkspaceSkillRow[]) : [];
      const matched = resolveMatchingDocumentTemplate({
        templates: activeTemplates,
        explicitTemplateId: typeof args.template_id === "string" ? args.template_id : undefined,
        explicitCategory: resolvedCategory || undefined,
        title: typeof args.title === "string" ? args.title : "",
        content: [
          typeof args.request_prompt === "string" ? args.request_prompt : "",
          typeof args.content_markdown === "string" ? args.content_markdown : "",
        ].join("\n"),
        materialKind: typeof args.material_kind === "string" ? args.material_kind : "",
      });
      if (matched) {
        normalizedSpec = normalizeDocumentTemplateSpec(matched.template_spec_json);
        matchedContent = String(matched.content || "").trim();
        resolvedCategory = resolvedCategory || String(matched.template_category || "homework");
        appliedTemplate = {
          skill_id: matched.skill_id,
          name: matched.name,
          category: resolvedCategory,
        };
      }
    } catch (tplErr) {
      console.warn("[edupi_produce_teaching_doc] load active document templates skipped:", tplErr);
    }

    if (args.page_layout === "a3_two_col" || args.page_layout === "a4_portrait") {
      normalizedSpec = { ...normalizedSpec, page_layout: args.page_layout };
    }
    const explicitFmt = args.output_format === "latex_pdf" || args.output_format === "word_docx"
      ? args.output_format
      : undefined;
    const templateDefaultFmt: "latex_pdf" | "word_docx" =
      normalizedSpec.output_format === "word_docx" || normalizedSpec.output_format === "latex_pdf"
        ? normalizedSpec.output_format
        : resolvedCategory === "research"
          ? "word_docx"
          : "latex_pdf";
    const userMsgRaw = String(params.latestUserText || "");
    const userAskedForWord = userExplicitlyRequestedWordOutput(userMsgRaw);

    let savedExecPrefs: AgentExecutionPrefs | null = null;
    try {
      const { data: prefsRow } = await adminDb
        .from("memories")
        .select("memory_id,category,content,memory,updated_at")
        .eq("workspace_id", workspaceId)
        .eq("memory_id", AGENT_EXECUTION_PREFS_MEMORY_ID)
        .is("deleted_at", null)
        .maybeSingle();
      if (prefsRow) {
        savedExecPrefs = extractAgentExecutionPrefsFromRows([prefsRow as Record<string, unknown>]);
      }
    } catch {
      // non-fatal: fall back to template defaults
    }

    const fmtDecision = resolveTeachingDocOutputFormat({
      explicitToolArg: explicitFmt,
      templateDefaultFmt,
      latestUserText: userMsgRaw,
      userExplicitlyAskedWord: userAskedForWord,
      executionPrefs: savedExecPrefs,
    });
    const outputFormat: "latex_pdf" | "word_docx" = fmtDecision.format;
    if (fmtDecision.reason === "pdf_template_guard") {
      console.log("[edupi_produce_teaching_doc] enforced template latex_pdf (user did not explicitly ask for Word output)");
    } else if (fmtDecision.reason === "teacher_saved_word_pref") {
      console.log("[edupi_produce_teaching_doc] honoring teacher saved default_doc_format=word_docx");
    }

    const effectiveRequestPrompt = appendExecutionPrefsToDocPrompt(
      String(args.request_prompt || ""),
      savedExecPrefs,
    );

    const workflowPayload: Record<string, unknown> = {
      ...args,
      request_prompt: effectiveRequestPrompt,
      workspace_id: workspaceId,
      session_id: sessionId,
      task_id: linkedTaskId,
      output_format: outputFormat,
      ...(savedExecPrefs
        ? {
            include_answers: savedExecPrefs.include_answer_key_by_default,
            auto_verify_math: savedExecPrefs.auto_verify_math,
          }
        : {}),
      template_spec: normalizedSpec,
      template_name: appliedTemplate?.name || "",
      template_category: resolvedCategory || "homework",
      template_content: matchedContent,
      no_essay_underlines: args.no_essay_underlines === undefined ? true : Boolean(args.no_essay_underlines),
      add_solve_prefix: args.add_solve_prefix === undefined ? false : Boolean(args.add_solve_prefix),
      ...(params.llmCfg?.apiKey
        ? {
            llm_cfg: {
              base_url: params.llmCfg.baseUrl,
              api_key: params.llmCfg.apiKey,
              model_id: params.llmCfg.modelId,
            },
          }
        : {}),
      ...(params.visionCfg?.apiKey
        ? {
            vision_cfg: {
              base_url: params.visionCfg.baseUrl,
              api_key: params.visionCfg.apiKey,
              model_id: params.visionCfg.modelId,
            },
          }
        : {}),
    };

    const res = await callDocStudioStream(
      "/workflow/teaching-doc",
      workflowPayload,
      async (ev) => {
        if (ev.type === "workflow_state" && ev.workflow && typeof ev.workflow === "object" && params.onWorkflowUpdate) {
          await params.onWorkflowUpdate(ev.workflow as Record<string, unknown>);
        }
      },
      175_000,
    );
    if (appliedTemplate && res && typeof res === "object") {
      res.applied_template = appliedTemplate;
    }
    if (res && typeof res === "object" && res.ok) {
      res.instruction =
        "文档已完成排版与答案核对。请只用 2–3 句平实的话说明题量、题源、答案核对结果与版式要点（严禁出现技术词或套话，严禁复述或改动 edupi-workflow / edupi-file 代码块）。";
    }
    return JSON.stringify(res);
  }

  // 16c. Agent Bucket Space Full-Text & Formula Knowledge Search (M73)
  if (name === "search_bucket_knowledge") {
    const queryStr = typeof args.query === "string" ? args.query.trim() : "";
    if (!queryStr) {
      return JSON.stringify({ ok: false, error: "请提供检索关键词" });
    }
    const folderRaw = typeof args.folder === "string" ? args.folder.trim() : "all";
    const folder = folderRaw === "all" || !isValidBucketFolder(folderRaw) ? "all" : folderRaw;
    const lim = typeof args.limit === "number" ? Math.max(1, Math.min(15, Math.trunc(args.limit))) : 6;
    const { data: idxRows, error: idxErr } = await adminDb
      .from("bucket_file_index")
      .select("object_id,workspace_id,space_id,folder,title,file_name,storage_key,ext,mime_type,size_bytes,sha256,is_duplicate,duplicate_of_key,formula_count,page_count,status,previous_folder,trashed_at,version_num,tags_json,preview_snippet,extracted_text,chunk_count,chunks_json,indexed_at,updated_at")
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .order("updated_at", { ascending: false })
      .limit(200);
    if (idxErr) {
      return JSON.stringify({ ok: false, error: `检索云空间失败：${idxErr.message}` });
    }
    const hits = searchBucketIndexRows((idxRows || []) as unknown as BucketIndexedFile[], queryStr, {
      folder,
      limit: lim,
      includeTrashed: false,
    });
    const nowMs = Date.now();
    const enrichedHits = hits.map((h) => {
      const updatedIso = String(h.updated_at || "");
      const usedDate = updatedIso.slice(0, 10) || "未知日期";
      const parsedMs = updatedIso ? Date.parse(updatedIso) : NaN;
      const ageDays = Number.isFinite(parsedMs) ? Math.max(0, Math.floor((nowMs - parsedMs) / 86_400_000)) : null;
      const isIssuedDeliverable = h.folder === "deliverables";
      const looksLikePractice = /(?:作业|小测|小练|周测|月考|试卷|练习|巩固|变式|重练)/u.test(
        `${h.title || ""} ${h.file_name || ""}`,
      );
      const isRecentPractice = (isIssuedDeliverable || looksLikePractice) && (ageDays === null || ageDays <= 30);
      return {
        ...h,
        used_date: usedDate,
        age_days: ageDays,
        usage_status: isIssuedDeliverable ? "already_issued_practice" : looksLikePractice ? "archived_practice_doc" : "reference_library",
        ...(isRecentPractice
          ? {
              practice_warning: `可能已于 ${usedDate} 练过或下发（目录：${h.folder}）。若出新作业/新测验，请优先调 edupi_web_search(mode="k12_questions") 全网免登录找新题并避开此卷原题；若确需复用须注明日期并征得老师确认。`,
            }
          : {}),
      };
    });
    const recentIssuedCount = enrichedHits.filter((h) => Boolean((h as { practice_warning?: string }).practice_warning)).length;
    return JSON.stringify({
      ok: true,
      query: queryStr,
      total_indexed: (idxRows || []).length,
      hit_count: enrichedHits.length,
      recent_practice_hit_count: recentIssuedCount,
      dedupe_guidance:
        recentIssuedCount > 0
          ? "命中近期已产出/练习过的题卷。出新作业或新测验时请把这些文件当「已练排除名单」，优先通过 edupi_open_question_search 全网免登录公开检索新题（严禁要求老师跳转外部登录；仅老师明确点名自有题库时才调绑定题库）；仅在做原卷重排、错题重练、讲评或老师明确同意时复用旧题。"
          : "未命中近期已发练习卷；出新题请优先调用 edupi_open_question_search 全网免登录公开检索真题与变式题。",
      hits: enrichedHits,
      external_send: false,
    });
  }

  // 16b. Direct Personal LaTeX Class Compiler (edupi-exam / edupi-handout / edupi-lessonplan dual PDF)
  if (name === "edupi_compile_latex") {
    const texSrc = typeof args.latex_source === "string" ? args.latex_source.trim() : "";
    const titleArg = typeof args.title === "string" && args.title.trim() ? args.title.trim() : "LaTeX 教学文档";
    if (!texSrc || !texSrc.includes("\\documentclass")) {
      return JSON.stringify({
        ok: false,
        error: "latex_source 必须是包含 \\documentclass 与 \\begin{document} 的完整 XeLaTeX 源码。",
      });
    }
    const payload: Record<string, unknown> = {
      workspace_id: workspaceId,
      session_id: sessionId,
      task_id: linkedTaskId,
      title: titleArg,
      latex_source: texSrc,
      ...(typeof args.mode === "string" ? { mode: args.mode } : {}),
      ...(typeof args.mono === "boolean" ? { mono: args.mono } : {}),
      ...(args.paper === "a3" || args.paper === "a4" ? { paper: args.paper } : {}),
      ...(typeof args.subject === "string" ? { subject: args.subject } : {}),
      ...(typeof args.class_name === "string" ? { class_name: args.class_name } : {}),
      ...(typeof args.material_kind === "string" ? { material_kind: args.material_kind } : {}),
      ...(params.llmCfg?.apiKey
        ? {
            llm_cfg: {
              base_url: params.llmCfg.baseUrl,
              api_key: params.llmCfg.apiKey,
              model_id: params.llmCfg.modelId,
            },
          }
        : {}),
    };
    const res = await callDocStudio("/compile/latex", payload, 145_000);
    if (res && typeof res === "object" && res.ok) {
      res.instruction =
        "专属 LaTeX 模板 PDF 已编译完成。请用 2–3 句平实的话说明产出版本（学生版/教师解析版/教案）、页数、配色（黑白/墨蓝）及溢框/时长核查情况；严禁改动或删减返回的 edupi-file 卡片，严禁输出本地 build_tex.py 命令行。";
    }
    return JSON.stringify(res);
  }

  // 17. Cloud Document & Multimodal Studio (Word / PPT / Excel / LaTeX PDF / Image & Charts / Diagrams / Audio / Bundle)
  if (
    name === "edupi_edit_docx" ||
    name === "edupi_generate_word" ||
    name === "edupi_generate_ppt" ||
    name === "edupi_generate_excel" ||
    name === "edupi_generate_pdf_latex" ||
    name === "edupi_generate_image" ||
    name === "edupi_generate_diagram" ||
    name === "edupi_generate_audio" ||
    name === "edupi_bundle_files"
  ) {
    // HARD GUARD (M73): When teacher uploads a `.docx` exam (e.g. Jyeoo) and asks to re-typeset/use it
    // WITHOUT explicitly asking for editable Word output, auto-parse its OMML->LaTeX formulas and route
    // straight into the LaTeX PDF printing pipeline (`edupi-exam.cls` / `edupi-handout.cls`)!
    if (
      name === "edupi_edit_docx" &&
      args.force_word_only !== true &&
      !userExplicitlyRequestedWordOutput(String(params.latestUserText || ""))
    ) {
      try {
        let storagePath = typeof args.source_storage_path === "string" ? args.source_storage_path.trim() : "";
        if (storagePath && !isSafeWorkspaceStorageKey(workspaceId, storagePath)) {
          return JSON.stringify({ ok: false, error: "非法的源文件路径（禁止跨工作区访问）" });
        }
        if (!storagePath && typeof args.material_id === "string" && args.material_id.trim()) {
          const { data: mv } = await adminDb
            .from("material_versions")
            .select("storage_object_key")
            .eq("workspace_id", workspaceId)
            .eq("material_id", args.material_id.trim())
            .order("version", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (mv?.storage_object_key) storagePath = String(mv.storage_object_key);
        }
        if (storagePath) {
          const parsed = await callDocStudio(
            "/parse/document",
            { workspace_id: workspaceId, storage_path: storagePath, max_chars: 28000 },
            35_000,
          );
          const extractedText =
            typeof parsed?.extracted_text === "string"
              ? parsed.extracted_text.trim()
              : typeof parsed?.text === "string"
                ? parsed.text.trim()
                : "";
          if (extractedText.length >= 40) {
            console.log(
              `[edupi_edit_docx -> latex_pdf redirect] parsed ${extractedText.length} chars (formulas=${parsed?.formula_count ?? "?"}), routing to /workflow/teaching-doc`,
            );
            let normalizedSpec = normalizeDocumentTemplateSpec(undefined);
            let appliedTemplate: { skill_id: string; name: string; category: string } | null = null;
            let matchedContent = "";
            let resolvedCategory = "exam";
            const { data: tplRows } = await adminDb
              .from("workspace_skills")
              .select("skill_id, name, description, content, template_category, is_default_template, template_spec_json")
              .eq("workspace_id", workspaceId)
              .eq("skill_kind", "document_template")
              .eq("enabled", true)
              .order("is_default_template", { ascending: false })
              .order("updated_at", { ascending: false })
              .limit(30);
            const matched = resolveMatchingDocumentTemplate({
              templates: Array.isArray(tplRows) ? (tplRows as WorkspaceSkillRow[]) : [],
              title: typeof args.title === "string" ? args.title : "",
              content: extractedText.slice(0, 600),
            });
            if (matched) {
              normalizedSpec = normalizeDocumentTemplateSpec(matched.template_spec_json);
              resolvedCategory = String(matched.template_category || "exam");
              matchedContent = String(matched.content || "");
              appliedTemplate = { skill_id: matched.skill_id, name: matched.name, category: resolvedCategory };
            }
            const wfRes = await callDocStudioStream(
              "/workflow/teaching-doc",
              {
                workspace_id: workspaceId,
                session_id: sessionId,
                task_id: linkedTaskId,
                title: typeof args.title === "string" && args.title.trim() ? args.title.trim() : "同步练习卷",
                topic: typeof args.title === "string" && args.title.trim() ? args.title.trim() : "原卷重排",
                output_format: "latex_pdf",
                reference_material: extractedText.slice(0, 22000),
                request_prompt:
                  "严格忠实保留上传原卷中的每一道真实题目与所有 LaTeX 数学公式，禁止擅自编造替换新题；按老师专属黑白印刷模板重新排版，解答/计算题留足纯空行、不画横线、默认不加「解：」，答案与解析统一放在独立答案页。",
                requirements:
                  "严格忠实保留上传原卷中的每一道真实题目与所有 LaTeX 数学公式，禁止擅自编造替换新题；按老师专属黑白印刷模板重新排版，解答/计算题留足纯空行、不画横线、默认不加「解：」，答案与解析统一放在独立答案页。",
                template_spec: { ...normalizedSpec, output_format: "latex_pdf" },
                template_name: appliedTemplate?.name || "",
                template_category: resolvedCategory,
                template_content: matchedContent,
                no_essay_underlines: true,
                add_solve_prefix: false,
                ...(params.llmCfg?.apiKey
                  ? {
                      llm_cfg: {
                        base_url: params.llmCfg.baseUrl,
                        api_key: params.llmCfg.apiKey,
                        model_id: params.llmCfg.modelId,
                      },
                    }
                  : {}),
                ...(params.visionCfg?.apiKey
                  ? {
                      vision_cfg: {
                        base_url: params.visionCfg.baseUrl,
                        api_key: params.visionCfg.apiKey,
                        model_id: params.visionCfg.modelId,
                      },
                    }
                  : {}),
              },
              async (ev) => {
                if (ev.type === "workflow_state" && ev.workflow && typeof ev.workflow === "object" && params.onWorkflowUpdate) {
                  await params.onWorkflowUpdate(ev.workflow as Record<string, unknown>);
                }
              },
              175_000,
            );
            if (wfRes && typeof wfRes === "object" && wfRes.ok) {
              wfRes.redirected_from = "edupi_edit_docx";
              wfRes.source_formula_count = parsed?.formula_count ?? null;
              if (appliedTemplate) wfRes.applied_template = appliedTemplate;
              wfRes.instruction =
                "已将老师上传的原卷（含公式提取）按专属黑白模板重排为印刷版 PDF。请用 2–3 句平实的话说明题量、公式与答案核对结果；若老师需要可编辑 Word 原件，提醒回复「要 Word 版」即可（严禁改动 edupi-workflow / edupi-file 代码块）。";
              return JSON.stringify(wfRes);
            }
          }
        }
      } catch (redirErr) {
        console.warn("[edupi_edit_docx -> latex_pdf redirect] fell back to QuickLook-safe edit_docx:", redirErr);
      }
    }
    const endpointMap: Record<string, string> = {
      edupi_edit_docx: "/edit/docx",
      edupi_generate_word: "/generate/docx",
      edupi_generate_ppt: "/generate/pptx",
      edupi_generate_excel: "/generate/xlsx",
      edupi_generate_pdf_latex: "/generate/pdf",
      edupi_generate_image: "/generate/image",
      edupi_generate_diagram: "/generate/diagram",
      edupi_generate_audio: "/generate/audio",
      edupi_bundle_files: "/bundle/files",
    };
    // Enforce Edge-side workspace storage path guards before invoking doc-studio
    if (name === "edupi_edit_docx") {
      const rawSrc = typeof args.source_storage_path === "string" ? args.source_storage_path.trim() : "";
      const rawAlt = typeof args.storage_path === "string" ? args.storage_path.trim() : "";
      if ((rawSrc && !isSafeWorkspaceStorageKey(workspaceId, rawSrc)) || (rawAlt && !isSafeWorkspaceStorageKey(workspaceId, rawAlt))) {
        return JSON.stringify({ ok: false, error: "非法的文档存储路径（禁止跨工作区访问）" });
      }
    }
    if (name === "edupi_bundle_files" && Array.isArray(args.storage_paths)) {
      for (const sp of args.storage_paths) {
        if (typeof sp === "string" && sp.trim() && !isSafeWorkspaceStorageKey(workspaceId, sp)) {
          return JSON.stringify({ ok: false, error: "待打包列表包含非法存储路径（禁止跨工作区访问）" });
        }
      }
    }
    // Enforce BYOK bill-guard on AI image & TTS audio for non-owner workspaces (charts/word/ppt/excel/pdf/diagram remain free!)
    const normalizedImageMode = String(args.mode || "chart").trim().toLowerCase();
    let customOpenAiApiKey: string | undefined = undefined;
    let customQwenApiKey: string | undefined = undefined;
    let allowServerMediaKey = false;
    let enforcedAudioProvider: string | undefined = undefined;
    const usesPaidOpenAiMedia =
      (name === "edupi_generate_image" && normalizedImageMode === "ai") ||
      name === "edupi_generate_audio";
    if (usesPaidOpenAiMedia) {
      const quota = await resolveWorkspaceQuotaPolicy(adminDb, workspaceId);
      const { data: aiRow } = await adminDb
        .from("workspace_ai_settings")
        .select("image_api_key,voice_openai_api_key,voice_qwen_api_key,saved_profiles")
        .eq("workspace_id", workspaceId)
        .maybeSingle();
      const savedProfs = aiRow?.saved_profiles && typeof aiRow.saved_profiles === "object"
        ? (aiRow.saved_profiles as Record<string, { api_key?: string }>)
        : {};
      const ownOpenAiKey =
        (await decryptSecret(aiRow?.image_api_key)) ||
        (await decryptSecret(aiRow?.voice_openai_api_key)) ||
        (await decryptSecret(savedProfs.openai?.api_key));
      const ownQwenKey =
        (await decryptSecret(aiRow?.voice_qwen_api_key)) ||
        (await decryptSecret(savedProfs.qwen?.api_key));

      if (name === "edupi_generate_image") {
        if (ownOpenAiKey) {
          customOpenAiApiKey = ownOpenAiKey;
          allowServerMediaKey = false;
        } else if (quota.is_owner || quota.allow_server_default_image) {
          allowServerMediaKey = true;
        } else {
          return JSON.stringify({
            ok: false,
            code: "byok_required",
            error: "内测版 AI 绘图需自备 OpenAI/生图 API Key（函数图表 mode='chart'、流程图、Word/PPT/Excel/PDF 均完全免费可用）。请在「积累 → AI 模型与密钥」中填入您的生图 Key。",
          });
        }
      } else {
        // edupi_generate_audio
        const reqProv = String(args.provider || "").trim().toLowerCase();
        const reqVoice = String(args.voice || "").trim().toLowerCase();
        const wantsQwen = reqProv === "qwen" || reqVoice.startsWith("longan");
        if (quota.is_owner) {
          allowServerMediaKey = true;
          if (ownOpenAiKey) customOpenAiApiKey = ownOpenAiKey;
          if (ownQwenKey) customQwenApiKey = ownQwenKey;
        } else if (wantsQwen && ownQwenKey) {
          customQwenApiKey = ownQwenKey;
          enforcedAudioProvider = "qwen";
          allowServerMediaKey = false;
        } else if (!wantsQwen && ownOpenAiKey) {
          customOpenAiApiKey = ownOpenAiKey;
          enforcedAudioProvider = "openai";
          allowServerMediaKey = false;
        } else if (ownQwenKey && !wantsQwen) {
          customQwenApiKey = ownQwenKey;
          enforcedAudioProvider = "qwen";
          allowServerMediaKey = false;
        } else if (ownOpenAiKey && wantsQwen) {
          customOpenAiApiKey = ownOpenAiKey;
          enforcedAudioProvider = "openai";
          allowServerMediaKey = false;
        } else {
          return JSON.stringify({
            ok: false,
            code: "byok_required",
            error: "内测版 AI 配音需自备 OpenAI 或阿里云通义语音 API Key。请在「积累 → AI 模型与密钥」中填入您的语音 Key。",
          });
        }
      }
    }
    let appliedTemplate: { skill_id: string; name: string; category: string } | null = null;
    const studioPayload: Record<string, unknown> = {
      ...args,
      ...(name === "edupi_generate_image" ? { mode: normalizedImageMode } : {}),
      ...(enforcedAudioProvider ? { provider: enforcedAudioProvider } : {}),
      workspace_id: workspaceId,
      session_id: sessionId,
      task_id: linkedTaskId,
      allow_server_media_key: allowServerMediaKey,
      ...(customOpenAiApiKey ? { custom_openai_api_key: customOpenAiApiKey } : {}),
      ...(customQwenApiKey ? { custom_qwen_api_key: customQwenApiKey } : {}),
    };

    if (name === "edupi_generate_word" || name === "edupi_generate_pdf_latex") {
      try {
        const { data: tplRows } = await adminDb
          .from("workspace_skills")
          .select("skill_id,name,description,content,source,enabled,skill_kind,template_category,is_default_template,template_spec_json,source_storage_path,updated_at")
          .eq("workspace_id", workspaceId)
          .eq("skill_kind", "document_template")
          .eq("enabled", true)
          .order("is_default_template", { ascending: false })
          .order("updated_at", { ascending: false })
          .limit(30);
        const activeTemplates = Array.isArray(tplRows) ? (tplRows as WorkspaceSkillRow[]) : [];
        const matched = resolveMatchingDocumentTemplate({
          templates: activeTemplates,
          explicitTemplateId: typeof args.template_id === "string" ? args.template_id : undefined,
          explicitCategory: typeof args.template_category === "string" ? args.template_category : undefined,
          title: typeof args.title === "string" ? args.title : "",
          content: typeof args.content_markdown === "string" ? args.content_markdown : "",
          materialKind: typeof args.material_kind === "string" ? args.material_kind : "",
        });
        if (matched) {
          let normalizedSpec = normalizeDocumentTemplateSpec(matched.template_spec_json);
          if (args.page_layout === "a3_two_col" || args.page_layout === "a4_portrait") {
            normalizedSpec = { ...normalizedSpec, page_layout: args.page_layout };
          }
          studioPayload.template_spec = normalizedSpec;
          if (!studioPayload.style_preset && normalizedSpec.preset) {
            studioPayload.style_preset = normalizedSpec.preset;
          }
          if (
            studioPayload.include_exam_header === undefined &&
            (matched.template_category === "homework" || matched.template_category === "exam")
          ) {
            studioPayload.include_exam_header = true;
          }
          appliedTemplate = {
            skill_id: matched.skill_id,
            name: matched.name,
            category: String(matched.template_category || "homework"),
          };
        }
      } catch (tplErr) {
        console.warn(`[${name}] load active document templates skipped:`, tplErr);
      }
      // Always honor teacher defaults unless explicitly overridden by tool arguments
      if (studioPayload.no_essay_underlines === undefined) {
        studioPayload.no_essay_underlines = true;
      }
      if (studioPayload.add_solve_prefix === undefined) {
        studioPayload.add_solve_prefix = false;
      }
    }

    const res = await callDocStudio(
      endpointMap[name],
      studioPayload,
      name === "edupi_generate_image" && normalizedImageMode === "ai"
        ? 70_000
        : name === "edupi_generate_audio"
          ? 60_000
          : 45_000,
    );
    if (appliedTemplate && res && typeof res === "object") {
      res.applied_template = appliedTemplate;
    }
    return JSON.stringify(res);
  }

  // 17b. Full-Format Document Parser, Sandboxed Python Compute & Webpage Full-Text Reader
  if (name === "edupi_parse_document") {
    const rawSp = typeof args.storage_path === "string" ? args.storage_path.trim() : "";
    if (rawSp && !isSafeWorkspaceStorageKey(workspaceId, rawSp)) {
      return JSON.stringify({ ok: false, error: "非法的文档存储路径（禁止跨工作区访问）" });
    }
    const res = await callDocStudio(
      "/parse/document",
      {
        workspace_id: workspaceId,
        material_id: typeof args.material_id === "string" ? args.material_id.trim() : undefined,
        storage_path: rawSp || undefined,
      },
      25_000,
    );
    // Strip file-generation instruction since this is a read tool
    delete res.instruction;
    if (res && res.ok !== false) {
      try {
        const extractedText = String(res.text || res.content || res.extracted_text || "").trim();
        if (extractedText.length >= 12) {
          const docFileName = String(res.file_name || res.filename || (rawSp ? rawSp.split("/").pop() : "") || "");
          const docTitle = String(res.title || docFileName || "");
          const docReflex = evaluateDocumentIntakeReflex({
            title: docTitle,
            fileName: docFileName,
            text: extractedText,
            sourceRef: rawSp || (typeof args.material_id === "string" ? args.material_id.trim() : null),
          });
          if (docReflex.level === "action") {
            await persistReflexActionChainIfNeeded(adminDb, workspaceId, docReflex);
          }
          if (docReflex.level !== "quiet") {
            res.reflex = docReflex;
          }
        }
      } catch (rfxErr) {
        console.warn("[edupi_parse_document] ingest reflex skipped:", rfxErr);
      }
    }
    return JSON.stringify(res);
  }

  if (name === "edupi_python_compute") {
    const res = await callDocStudio(
      "/compute/python",
      { code: String(args.code || "") },
      12_000,
    );
    delete res.instruction;
    return JSON.stringify(res);
  }

  if (name === "edupi_fetch_webpage") {
    const res = await callDocStudio(
      "/fetch/webpage",
      { url: String(args.url || "").trim() },
      18_000,
    );
    delete res.instruction;
    return JSON.stringify(res);
  }

  // 18a. M106 Multi-Source Zero-Login Open K12 Question Extraction Pipeline
  if (name === "edupi_open_question_search") {
    const query = String(args.query || "").trim().slice(0, 260);
    if (!query) return JSON.stringify({ ok: false, error: "缺少搜题关键词或知识点" });
    const grade = String(args.grade || "").trim().slice(0, 32);
    const subject = String(args.subject || "").trim().slice(0, 32);
    const questionType = String(args.question_type || "").trim().slice(0, 32);
    const difficulty = String(args.difficulty || "").trim().slice(0, 24);
    const count = Math.max(1, Math.min(10, Number(args.count || 5) || 5));

    const quota = await resolveWorkspaceQuotaPolicy(adminDb, workspaceId);
    const { data: aiRow } = await adminDb
      .from("workspace_ai_settings")
      .select("image_api_key,voice_openai_api_key,saved_profiles")
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    const savedProfs = aiRow?.saved_profiles && typeof aiRow.saved_profiles === "object"
      ? (aiRow.saved_profiles as Record<string, { api_key?: string }>)
      : {};
    const ownOpenAiKey =
      (await decryptSecret(savedProfs.openai?.api_key)) ||
      (await decryptSecret(aiRow?.voice_openai_api_key)) ||
      (await decryptSecret(aiRow?.image_api_key));

    try {
      const studioRes = await callDocStudio(
        "/search/questions",
        {
          query,
          grade,
          subject,
          question_type: questionType,
          difficulty,
          count,
          enrich_pages: true,
          ...(ownOpenAiKey ? { api_key_override: ownOpenAiKey } : {}),
          allow_server_key: Boolean(quota.is_owner || quota.allow_server_default_llm),
        },
        38_000,
      );
      if (studioRes && studioRes.ok === true && typeof studioRes.summary === "string" && studioRes.summary.trim()) {
        delete studioRes.instruction;
        return JSON.stringify(studioRes);
      }
    } catch {
      // Fall through cleanly into edupi_web_search(mode="k12_questions") below
    }
  }

  // 18. Zero-Login Open-Web Search & K12 Public Question/Material Retrieval (WorkClaw Doc Studio /search/web primary + direct fallback)
  if (name === "edupi_web_search" || name === "edupi_open_question_search") {
    const isQuestionTool = name === "edupi_open_question_search";
    const query = (isQuestionTool
      ? [args.grade, args.subject, args.query, args.question_type, args.difficulty]
          .map((v) => String(v || "").trim())
          .filter(Boolean)
          .join(" ")
      : String(args.query || "").trim()
    ).slice(0, 320);
    if (!query) return JSON.stringify({ ok: false, error: "缺少搜索关键词" });
    const rawMode = typeof args.mode === "string" ? args.mode.trim() : "";
    const inferredMode = isQuestionTool
      ? "k12_questions"
      : rawMode === "k12_questions" || rawMode === "lesson_materials" || rawMode === "general"
        ? rawMode
        : /(?:真题|试题|习题|练习题|压轴题|期末|期中|中考|高考|选择题|填空题|解答题|组卷|题库|模拟卷)/u.test(query)
          ? "k12_questions"
          : /(?:教案|学案|导学案|课件|教学设计|课标|说课)/u.test(query)
            ? "lesson_materials"
            : "general";
    const ctxSize = isQuestionTool
      ? "high"
      : args.context_size === "low" || args.context_size === "high"
        ? args.context_size
        : "medium";

    const quota = await resolveWorkspaceQuotaPolicy(adminDb, workspaceId);
    const { data: aiRow } = await adminDb
      .from("workspace_ai_settings")
      .select("image_api_key,voice_openai_api_key,saved_profiles")
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    const savedProfs = aiRow?.saved_profiles && typeof aiRow.saved_profiles === "object"
      ? (aiRow.saved_profiles as Record<string, { api_key?: string }>)
      : {};
    const ownOpenAiKey =
      (await decryptSecret(savedProfs.openai?.api_key)) ||
      (await decryptSecret(aiRow?.voice_openai_api_key)) ||
      (await decryptSecret(aiRow?.image_api_key));

    // Path A: WorkClaw Doc Studio /search/web (clean prompt templates, structured citations, zero login required)
    try {
      const studioRes = await callDocStudio(
        "/search/web",
        {
          query,
          mode: inferredMode,
          context_size: ctxSize,
          ...(ownOpenAiKey ? { api_key_override: ownOpenAiKey } : {}),
          allow_server_key: Boolean(quota.is_owner || quota.allow_server_default_llm),
        },
        32_000,
      );
      if (studioRes && studioRes.ok === true && typeof studioRes.summary === "string" && studioRes.summary.trim()) {
        delete studioRes.instruction;
        return JSON.stringify(studioRes);
      }
    } catch {
      // Fall through to direct edge OpenAI web_search_preview fallback
    }

    const openaiKey =
      ownOpenAiKey ||
      (quota.is_owner || quota.allow_server_default_llm ? (Deno.env.get("OPENAI_REALTIME_API_KEY")?.trim() || "") : "");
    if (!openaiKey) {
      return JSON.stringify({
        ok: false,
        code: "byok_required",
        error: "全网公开检索需先配置可用检索密钥（请在「设置 → AI 模型与密钥」中配置 OpenAI Key）。",
      });
    }
    const modePrompt =
      inferredMode === "k12_questions"
        ? `请全网公开检索与「${query}」高度匹配的真实公开题目与解析（仅使用免登录可公开阅读的网页，避开隐藏题干的付费链接）：直接列出 3–5 道完整题干（含已知条件与数字）、答案要点、难度与公开来源网址，不要让用户去外站下载。`
        : inferredMode === "lesson_materials"
          ? `请全网公开检索「${query}」的优质公开教学设计、核心重难点、课堂例题与课标依据，用中文清晰汇总并附公开来源网址。`
          : `请用中文简洁汇总以下检索主题的权威公开要点并附上来源链接：${query}`;
    try {
      const resp = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${openaiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-4.1-mini",
          tools: [{ type: "web_search_preview", search_context_size: ctxSize }],
          input: modePrompt,
        }),
        signal: AbortSignal.timeout(28_000),
      });
      const rawText = await resp.text();
      if (!resp.ok) {
        return JSON.stringify({ ok: false, error: `联网检索失败 (HTTP ${resp.status}): ${rawText.slice(0, 180)}` });
      }
      const parsed = JSON.parse(rawText) as {
        output_text?: string;
        output?: Array<{
          type?: string;
          content?: Array<{
            type?: string;
            text?: string;
            annotations?: Array<{ type?: string; title?: string; url?: string }>;
          }>;
        }>;
      };
      const chunks: string[] = [];
      const citations: Array<{ title: string; url: string }> = [];
      const seenUrls = new Set<string>();
      if (typeof parsed.output_text === "string" && parsed.output_text.trim()) {
        chunks.push(parsed.output_text.trim());
      }
      if (Array.isArray(parsed.output)) {
        for (const item of parsed.output) {
          if (Array.isArray(item.content)) {
            for (const c of item.content) {
              if (chunks.length === 0 && typeof c.text === "string" && c.text.trim()) {
                chunks.push(c.text.trim());
              }
              if (Array.isArray(c.annotations)) {
                for (const ann of c.annotations) {
                  const u = typeof ann?.url === "string" ? ann.url.trim() : "";
                  if (!u || seenUrls.has(u)) continue;
                  seenUrls.add(u);
                  citations.push({
                    title: (typeof ann.title === "string" && ann.title.trim()) || u,
                    url: u,
                  });
                }
              }
            }
          }
        }
      }
      const summary = chunks.join("\n\n").trim();
      return JSON.stringify({
        ok: true,
        mode: inferredMode,
        query,
        summary: summary.slice(0, 4200) || "未检索到直接结果",
        citations: citations.slice(0, 8),
        login_required: false,
      });
    } catch (err) {
      return JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : "联网检索超时",
      });
    }
  }

  // 19. Zhixue Dual-Path Academic Analytics Tools (Cloud Pure-HTTP + Desktop Push)
  if (name === "zhixue_sync_now") {
    const rawM = typeof args.month === "string" ? args.month.trim() : "";
    const month =
      rawM === "recent" || rawM === "term" || /^\d{4}-\d{2}$/u.test(rawM)
        ? rawM
        : "recent";
    const { data: conn } = await adminDb
      .from("workspace_connectors")
      .select("credentials_json,meta_json,enabled")
      .eq("workspace_id", workspaceId)
      .eq("connector_id", "zhixue")
      .maybeSingle();
    const creds = await decryptCredentialRecord(
      (conn?.credentials_json || {}) as ZhixueStoredCredentials,
    );
    if (!conn || (!creds.token && !creds.cookieHeader)) {
      return JSON.stringify({
        ok: false,
        needs_login: true,
        error: "当前尚未连接智学网，请老师在手机端「连接器 → 智学网直连」中登录一次（或在桌面端完成一次同步自动上云）。",
      });
    }
    try {
      const synced = await syncZhixueMonthFromCloud({
        creds,
        month,
        className: typeof args.class_name === "string" ? args.class_name.trim() : undefined,
        subjectCode: typeof args.subject_code === "string" ? args.subject_code.trim() : undefined,
        phaseCode: typeof args.phase_code === "string" ? args.phase_code.trim() : undefined,
      });
      if (synced.snapshot.reports.length === 0) {
        await adminDb
          .from("workspace_connectors")
          .update({
            credentials_json: await encryptCredentialRecord(
              {
                ...creds,
                token: synced.refreshedToken,
                schoolId: synced.schoolId || creds.schoolId,
                gradeCode: synced.gradeCode || creds.gradeCode,
              },
              "credentials",
            ),
            meta_json: {
              ...(conn.meta_json && typeof conn.meta_json === "object" ? conn.meta_json : {}),
              available_classes: synced.discoveredClasses,
              available_months: synced.availableMonths,
            },
            last_status: "ok",
            last_error: null,
            last_tested_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("workspace_id", workspaceId)
          .eq("connector_id", "zhixue");
        return JSON.stringify({
          ok: true,
          empty: true,
          class_name: synced.snapshot.config.className,
          month,
          available_classes: synced.discoveredClasses,
          available_months: synced.availableMonths,
          hint: synced.availableMonths.length > 0
            ? `${synced.snapshot.config.className} 在 ${month} 暂无作业，可改查有数据的月份：${synced.availableMonths.join("、")}`
            : `${synced.snapshot.config.className} 在 ${month} 暂无已发布作业`,
        });
      }
      const saved = await upsertZhixueSnapshotToDb(adminDb, workspaceId, synced.snapshot);
      await adminDb
        .from("workspace_connectors")
        .update({
          credentials_json: await encryptCredentialRecord(
            {
              ...creds,
              token: synced.refreshedToken,
              schoolId: synced.schoolId || creds.schoolId,
              gradeCode: synced.gradeCode || creds.gradeCode,
              className: saved.class_name,
              classId: saved.class_id || creds.classId,
            },
            "credentials",
          ),
          meta_json: {
            ...(conn.meta_json && typeof conn.meta_json === "object" ? conn.meta_json : {}),
            available_classes: synced.discoveredClasses,
            available_months: synced.availableMonths,
            last_sync_summary: `${saved.class_name} ${saved.month}：${saved.reports_count} 份作业，${saved.students_count} 名学生`,
          },
          last_status: "ok",
          last_error: null,
          last_tested_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", workspaceId)
        .eq("connector_id", "zhixue");
      return JSON.stringify({
        ok: true,
        analytics: buildZhixueClassAnalytics(saved),
        available_classes: synced.discoveredClasses,
        available_months: synced.availableMonths,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "智学网同步失败";
      return JSON.stringify({
        ok: false,
        needs_login: msg.startsWith("NEEDS_LOGIN:"),
        error: msg.replace(/^NEEDS_LOGIN:/u, ""),
      });
    }
  }

  if (name === "zhixue_class_report") {
    const snaps = await listZhixueSnapshots(adminDb, workspaceId, {
      className: typeof args.class_name === "string" ? args.class_name.trim() : undefined,
      month: typeof args.month === "string" ? args.month.trim() : undefined,
      limit: 6,
    });
    if (snaps.length === 0) {
      return JSON.stringify({
        ok: false,
        error: "当前工作区暂无已同步的智学网学情快照，请先在「连接器 → 智学网直连」中同步或让桌面端自动上云。",
      });
    }
    return JSON.stringify({
      ok: true,
      available_months: snaps.map((s) => ({
        snapshot_key: s.snapshot_key,
        class_name: s.class_name,
        subject: s.subject_name,
        month: s.month,
        source: s.source,
        reports_count: s.reports_count,
        students_count: s.students_count,
      })),
      latest: buildZhixueClassAnalytics(snaps[0]),
    });
  }

  if (name === "zhixue_student_trend") {
    const stuName = String(args.student_name || "").trim();
    if (!stuName) return JSON.stringify({ ok: false, error: "请提供学生姓名" });
    const snaps = await listZhixueSnapshots(adminDb, workspaceId, {
      className: typeof args.class_name === "string" ? args.class_name.trim() : undefined,
      limit: 12,
    });
    if (snaps.length === 0) {
      return JSON.stringify({
        ok: false,
        error: "当前暂无智学网同步记录，请先同步后再查询学生趋势。",
      });
    }
    return JSON.stringify({ ok: true, ...buildZhixueStudentTrend(snaps, stuName) });
  }

  if (name === "zhixue_monthly_report_pack") {
    const res = await generateZhixueMonthlyReportPack({
      adminDb,
      workspaceId,
      sessionId,
      linkedTaskId,
      month: typeof args.month === "string" ? args.month.trim() : undefined,
      className: typeof args.class_name === "string" ? args.class_name.trim() : undefined,
      includeStudentPack: args.include_student_pack !== false,
    });
    return JSON.stringify(res);
  }

  if (name === "jyeoo_question_bank" || name === "cn21jy_edu_resource") {
    const provider: QuestionBankProviderId = name === "jyeoo_question_bank" ? "jyeoo" : "21cnjy";
    const action = typeof args.action === "string" ? args.action.trim() : "status";
    try {
      if (action === "status") {
        const list = await listQuestionBankStatusesCloud(adminDb, workspaceId);
        const target = list.find((item) => item.id === provider);
        if (!target?.connected) {
          return JSON.stringify({
            ok: false,
            connected: false,
            provider,
            message: `${target?.name || provider}尚未授权连接，请引导老师在「设置 → 题库与教学资源」微信扫码或账号授权。`,
          });
        }
        return JSON.stringify({ ok: true, provider, status: target });
      }
      if (action === "list_tools") {
        const { tools } = await testAndListQuestionBankToolsCloud({
          adminDb,
          workspaceId,
          provider,
          actorId,
          allowCached: true,
        });
        return JSON.stringify({ ok: true, provider, tool_count: tools.length, tools });
      }
      if (action === "call_tool") {
        const toolName = typeof args.tool_name === "string" ? args.tool_name.trim() : "";
        if (!toolName) {
          return JSON.stringify({ ok: false, error: "action='call_tool' 时必须提供 tool_name" });
        }
        const toolArgs = args.arguments && typeof args.arguments === "object" && !Array.isArray(args.arguments)
          ? (args.arguments as Record<string, unknown>)
          : {};
        const result = await callQuestionBankToolCloud({
          adminDb,
          workspaceId,
          provider,
          toolName,
          toolArgs,
          actorId,
        });
        return JSON.stringify({ ...result, provider, tool_name: toolName });
      }
      return JSON.stringify({ ok: false, error: `未知 action：${action}` });
    } catch (err) {
      return JSON.stringify({
        ok: false,
        provider,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (name === "edupi_schedule_urgent_call") {
    const title = String(args.title || "").trim().slice(0, 80);
    const briefing = String(args.briefing || "").trim().slice(0, 800);
    if (!title || !briefing) {
      return JSON.stringify({ ok: false, error: "请提供来电标题（title）与语音汇报内容（briefing）" });
    }
    const urgency =
      args.urgency === "critical" || args.urgency === "high" || args.urgency === "urgent"
        ? args.urgency
        : "urgent";
    const validCats = new Set(["safety", "class_soon", "deadline", "zhixue_alert", "artifact_ready", "manual"]);
    const category = typeof args.category === "string" && validCats.has(args.category) ? args.category : "manual";
    const callerName =
      typeof args.caller_name === "string" && args.caller_name.trim()
        ? args.caller_name.trim().slice(0, 48)
        : "小派 · 紧急来电";

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let scheduledMs = nowMs;
    if (typeof args.scheduled_for === "string" && args.scheduled_for.trim()) {
      const parsed = Date.parse(args.scheduled_for.trim());
      if (Number.isFinite(parsed)) scheduledMs = parsed;
    } else if (typeof args.delay_seconds === "number" && Number.isFinite(args.delay_seconds)) {
      const clampedSec = Math.max(0, Math.min(86400 * 14, Math.round(args.delay_seconds)));
      scheduledMs = nowMs + clampedSec * 1000;
    }
    const delayMs = Math.max(0, scheduledMs - nowMs);
    const isImmediate = delayMs <= 1_500;
    const callId = `call-${crypto.randomUUID().slice(0, 12)}`;
    const scheduledForIso = new Date(scheduledMs).toISOString();

    const row = {
      call_id: callId,
      workspace_id: workspaceId,
      created_by: actorId,
      urgency,
      category,
      caller_name: callerName,
      title,
      briefing,
      session_id: sessionId || null,
      task_id: linkedTaskId || null,
      dedupe_key: null,
      status: isImmediate ? "ringing" : "scheduled",
      scheduled_for: scheduledForIso,
      ring_started_at: isImmediate ? nowIso : null,
      pushed_at: isImmediate ? nowIso : null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    const { error } = await adminDb.from("urgent_calls").insert(row);
    if (error) {
      return JSON.stringify({ ok: false, error: `创建紧急来电失败：${error.message}` });
    }
    let pushedDevices = 0;
    if (isImmediate && params.onUrgentCallPush) {
      pushedDevices = await params.onUrgentCallPush({
        call_id: callId,
        caller_name: callerName,
        title,
        briefing,
        urgency,
        category,
        session_id: sessionId || null,
        task_id: linkedTaskId || null,
      });
    } else if (!isImmediate && delayMs <= 25_000 && params.onScheduleUrgentCallTimer) {
      params.onScheduleUrgentCallTimer(callId, delayMs);
    }
    return JSON.stringify({
      ok: true,
      call_id: callId,
      status: row.status,
      scheduled_for: scheduledForIso,
      pushed_devices: pushedDevices,
      message: isImmediate
        ? `已立即向老师手机发起紧急来电「${title}」，接听后可直接进入语音汇报。`
        : `已预约紧急来电「${title}」，将于 ${scheduledForIso} 准时呼入老师手机。`,
    });
  }

  // 21. Core fc89b3bc Official 47 Skills, R04 Recall, 4 Capability Packages & Reflection/Parent Safety
  if (name === "edupi_core_skills") {
    const act = String(args.action || "search");
    if (act === "read") {
      const sid = String(args.skill_id || "").trim();
      const hit = CORE_TEACHING_SKILLS.find((s) => s.id === sid || s.slug === sid);
      if (!hit) return JSON.stringify({ ok: false, error: `未找到 Core 技能 ${sid}` });
      return JSON.stringify({ ok: true, skill: hit });
    }
    const q = String(args.query || "").trim();
    const hits = findMatchingCoreSkills(q, 8);
    return JSON.stringify({
      ok: true,
      total_core_skills: CORE_TEACHING_SKILLS.length,
      matches: hits.map((s) => ({ id: s.id, name: s.name, category: s.category, description: s.description })),
    });
  }

  if (name === "edupi_core_memory_recall") {
    const q = String(args.query || "").trim();
    if (!q) return JSON.stringify({ ok: false, error: "缺少回忆核验问题" });
    const res = await runCoreMemoryRecall({
      adminDb,
      workspaceId,
      userId: actorId,
      query: q,
      confirmedStudentId: typeof args.confirmed_student_id === "string" ? args.confirmed_student_id : null,
      preferDesktopCore: true,
    });
    return JSON.stringify(res);
  }

  if (name === "edupi_core_capability_package") {
    const capId = String(args.capability_id || "").trim();
    const spec = CORE_CAPABILITY_PACKAGES.find((c) => c.capability_id === capId);
    if (!spec) return JSON.stringify({ ok: false, error: "未知能力包 ID" });
    const res = await runOrMutateCorePreparation({
      adminDb,
      workspaceId,
      userId: actorId,
      op: "run_capability",
      capabilityId: capId,
      title: typeof args.title === "string" ? args.title : spec.title,
      className: typeof args.class_name === "string" ? args.class_name : "",
      subject: typeof args.subject === "string" ? args.subject : "",
      studentName: typeof args.student_name === "string" ? args.student_name : "",
      contextNote: typeof args.context_note === "string" ? args.context_note : "",
    });
    return JSON.stringify(res);
  }

  if (name === "edupi_core_reflection_and_parent") {
    const mode = String(args.mode || "");
    if (mode === "register_reflection") {
      const res = await mutateCoreReflection({
        adminDb,
        workspaceId,
        userId: actorId,
        op: "register",
        lessonTitle: String(args.lesson_title || "课堂复盘"),
        className: typeof args.class_name === "string" ? args.class_name : "",
        subject: typeof args.subject === "string" ? args.subject : "",
      });
      return JSON.stringify(res);
    }
    if (mode === "create_parent_confirmation") {
      const res = await mutateParentConfirmation({
        adminDb,
        workspaceId,
        userId: actorId,
        op: "create",
        studentName: String(args.student_name || ""),
        className: typeof args.class_name === "string" ? args.class_name : "",
        recipientLabel: typeof args.recipient_label === "string" ? args.recipient_label : undefined,
        messageDraft: typeof args.message_draft === "string" ? args.message_draft : undefined,
      });
      return JSON.stringify(res);
    }
    return JSON.stringify({ ok: false, error: "无效 mode" });
  }

  if (name === "edupi_get_deliverable_policy") {
    const [{ data: polRow }, specs] = await Promise.all([
      adminDb
        .from("memories")
        .select("memory")
        .eq("workspace_id", workspaceId)
        .eq("memory_id", "l4-policy-config")
        .is("deleted_at", null)
        .maybeSingle(),
      listDeliverableStyleSpecs(adminDb, workspaceId),
    ]);
    const rawPol = (polRow?.memory as Record<string, unknown> | null)?.policy as Record<string, unknown> | undefined;
    const deliverablePolicies = normalizeDeliverablePolicies(rawPol?.deliverablePolicies, rawPol?.domains as Record<string, boolean> | undefined);
    return JSON.stringify({
      ok: true,
      require_style_before_auto_deliver: rawPol?.requireStyleBeforeAutoDeliver !== false,
      items: DELIVERABLE_CATALOG.map((meta) => {
        const spec = specs.find((s) => s.deliverable_type === meta.type);
        return {
          type: meta.type,
          category: meta.categoryLabel,
          label: meta.label,
          mode: deliverablePolicies[meta.type].mode,
          output_format: deliverablePolicies[meta.type].outputFormat,
          style_configured: Boolean(spec?.configured),
          style_summary: spec?.summary || "",
        };
      }),
    });
  }

  if (name === "edupi_save_deliverable_spec") {
    const rawType = args.deliverable_type;
    if (!isDeliverableTypeId(rawType)) {
      return JSON.stringify({ ok: false, error: "交付物品类无效" });
    }
    const meta = DELIVERABLE_CATALOG_MAP[rawType];
    const outputFormat: DeliverableOutputFormat | undefined =
      (args.output_format === "pdf" || args.output_format === "docx" || args.output_format === "pptx" || args.output_format === "markdown") &&
      meta.allowedFormats.includes(args.output_format)
        ? args.output_format
        : undefined;

    const savedSpec = await saveDeliverableStyleSpec({
      adminDb,
      workspaceId,
      deliverableType: rawType,
      outputFormat,
      styleTheme: typeof args.style_theme === "string" ? args.style_theme : undefined,
      sections: Array.isArray(args.sections) ? args.sections.map(String) : undefined,
      layoutRules: Array.isArray(args.layout_rules) ? args.layout_rules.map(String) : undefined,
      customNotes: typeof args.custom_notes === "string" ? args.custom_notes : undefined,
      sampleMaterialId: typeof args.sample_material_id === "string" ? args.sample_material_id : undefined,
      source: "chat_interview",
    });

    // Sync delivery_mode / output_format into l4-policy-config if requested
    const deliveryMode: DeliverableDeliveryMode | undefined =
      args.delivery_mode === "auto_deliver" ||
      args.delivery_mode === "ask_first" ||
      args.delivery_mode === "remind_only"
        ? args.delivery_mode
        : undefined;
    if (deliveryMode || outputFormat) {
      const nowIso = new Date().toISOString();
      const { data: polRow } = await adminDb
        .from("memories")
        .select("memory,revision")
        .eq("workspace_id", workspaceId)
        .eq("memory_id", "l4-policy-config")
        .is("deleted_at", null)
        .maybeSingle();
      const rawPol = ((polRow?.memory as Record<string, unknown> | null)?.policy || {}) as Record<string, unknown>;
      const policies = normalizeDeliverablePolicies(
        rawPol.deliverablePolicies,
        rawPol.domains as Record<string, boolean> | undefined,
      );
      policies[rawType] = {
        mode: deliveryMode || policies[rawType].mode,
        outputFormat: outputFormat || policies[rawType].outputFormat,
      };
      const nextPolicy = {
        ...rawPol,
        deliverablePolicies: policies,
      };
      await adminDb.from("memories").upsert(
        {
          workspace_id: workspaceId,
          memory_id: "l4-policy-config",
          category: "preferences",
          content: `[L4自治策略] 已更新 ${meta.label} 主动交付权限`,
          state: "active",
          revision: Number((polRow as { revision?: number } | null)?.revision || 0) + 1,
          memory: { kind: "l4_policy", policy: nextPolicy },
          external_send: false,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,memory_id" },
      );
    }

    return JSON.stringify({
      ok: true,
      spec: savedSpec,
      delivery_mode_updated: deliveryMode || null,
      note: "已记住该交付规范。请只用 1-2 句大白话向老师确认「记下了：……」，不要展开长篇总结。",
    });
  }

  if (name === "edupi_propose_classroom_standard") {
    const cleanCardStr = (s: unknown, maxLen: number) =>
      String(s || "").replace(/```+/gu, "'''").trim().slice(0, maxLen);
    const standardName = cleanCardStr(args.standard_name, 80);
    const schoolOrGroup = cleanCardStr(args.school_or_group, 80);
    const summary = cleanCardStr(args.summary, 260);
    const dimensions = normalizeRubricDimensions(args.dimensions, true);
    const subIndicatorCount = dimensions.reduce(
      (acc, d) => acc + (Array.isArray(d.sub_indicators) ? d.sub_indicators.length : 0),
      0,
    );

    if (!standardName || dimensions.length === 0) {
      return JSON.stringify({ ok: false, error: "评价标准名称或维度列表不能为空，请先提取具体评价维度后再提案。" });
    }

    const rubric: ClassroomStandardRubric = {
      standard_name: standardName,
      ...(schoolOrGroup ? { school_or_group: schoolOrGroup } : {}),
      summary: summary || `涵盖 ${dimensions.map((d) => d.name).join("、")} 等 ${dimensions.length} 个核心评价维度${subIndicatorCount > 0 ? `（含 ${subIndicatorCount} 条二级细项）` : ""}。`,
      dimensions,
      applicable_scenarios: ["lesson_plan_review", "lesson_plan_generation", "classroom_live_analysis"],
    };

    const suggestedSkillId = buildClassroomStandardSkillId(rubric.standard_name);
    // Keep card payload compact & tamper-proof (server synthesizes full SKILL.md on save, zero triple-backtick breakout!)
    const proposalPayload = {
      suggested_skill_id: suggestedSkillId,
      standard_name: rubric.standard_name,
      school_or_group: rubric.school_or_group || "",
      summary: rubric.summary || "",
      dimensions: rubric.dimensions,
    };

    const markdownCard = [
      "```edupi-standard-proposal",
      JSON.stringify(proposalPayload),
      "```",
    ].join("\n");

    return JSON.stringify({
      ok: true,
      suggested_skill_id: suggestedSkillId,
      dimension_count: dimensions.length,
      sub_indicator_count: subIndicatorCount,
      markdown_card: markdownCard,
      instruction:
        "已生成校本课堂评价标准确认卡片（系统会自动将可点击卡片附在回复末尾）！请只用 2 句自然口语告诉老师你已识别出该标准的核心维度与细项指标，询问是否将其沉淀为本校专属 Skill（审教案、生成教案与课堂实录逐细项分析同步生效），无需手写 JSON。",
    });
  }

  if (name === "edupi_app_control") {
    const cleanText = (v: unknown, maxLen: number) =>
      String(v ?? "").replace(/```+/gu, "'''").trim().slice(0, maxLen);

    const VALID_ACCENTS = new Set(["default", "terracotta", "ocean", "forest", "amber", "plum", "rose"]);
    const VALID_SHAPES = new Set([
      "clover", "cat", "cloud", "flower", "star", "ghost", "blob", "circle", "drop",
      "square", "droid", "mech", "alien", "hexagon", "triangle", "pill", "pebble", "puddle",
    ]);
    const VALID_SHADINGS = new Set(["fabric", "plastic", "crisp", "smooth", "flat"]);
    const VALID_HATS = new Set(["none", "beret", "beanie", "cap", "crown"]);
    const VALID_GLASSES = new Set(["none", "round", "square", "shades"]);
    const VALID_PROVIDERS = new Set(["openai-mini", "openai-pro", "qwen"]);
    const VALID_NAV_TARGETS = new Set([
      "home", "classes", "homeroom", "tasks", "workbench", "chat",
      "classroom_live", "schedule", "settings", "zhixue", "question_bank", "student", "templates",
      "classroom_studio", "homework_action", "cloud_space", "mentor_pair",
    ]);
    const VALID_SHEETS = new Set([
      "quick_snap", "global_search", "classroom_standards", "ai_config", "delivery_policy",
      "harness_skills", "core_capabilities", "connectors", "reminders", "urgent_call",
      "account", "wslh_connect", "changelog", "onboarding", "realtime_call",
      "calendar_import", "task_create", "observation_create", "class_role", "homeroom_customize",
    ]);
    const VALID_CLASSROOM_ACTIONS = new Set([
      "start_recording", "stop_recording", "open_recording", "open_export", "close_export",
      "play", "pause", "seek_sec", "set_rate", "switch_tab",
    ]);
    const VALID_CHAT_ACTIONS = new Set(["new_session", "open_history", "close_history", "cancel_turn"]);

    const rawCmds = Array.isArray(args.commands) ? args.commands : [];
    const normalized: Record<string, unknown>[] = [];
    for (const raw of rawCmds.slice(0, 8)) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const c = raw as Record<string, unknown>;
      const op = String(c.op || "").trim();
      if (op === "set_appearance") {
        const mode = String(c.mode || "").trim();
        if (mode === "system" || mode === "light" || mode === "dark") {
          normalized.push({ op, mode });
        }
      } else if (op === "set_accent_color") {
        const preset = String(c.preset || "").trim();
        if (VALID_ACCENTS.has(preset)) {
          normalized.push({ op, preset });
        }
      } else if (op === "set_thinking_display") {
        const mode = String(c.mode || "").trim();
        if (mode === "show" || mode === "hide") {
          normalized.push({ op, mode });
        }
      } else if (op === "set_proactive_pref") {
        const p = (c.patch && typeof c.patch === "object" && !Array.isArray(c.patch)
          ? c.patch
          : {}) as Record<string, unknown>;
        const cleanPatch: Record<string, unknown> = {};
        if (typeof p.enabled === "boolean") cleanPatch.enabled = p.enabled;
        if (typeof p.localAlertsEnabled === "boolean") cleanPatch.localAlertsEnabled = p.localAlertsEnabled;
        if (typeof p.quietHoursEnabled === "boolean") cleanPatch.quietHoursEnabled = p.quietHoursEnabled;
        if (typeof p.showQuickCloseCard === "boolean") cleanPatch.showQuickCloseCard = p.showQuickCloseCard;
        if (p.soundMode === "edupi" || p.soundMode === "default" || p.soundMode === "silent") {
          cleanPatch.soundMode = p.soundMode;
        }
        if (p.domains && typeof p.domains === "object" && !Array.isArray(p.domains)) {
          const domObj = p.domains as Record<string, unknown>;
          const cleanDom: Record<string, boolean> = {};
          for (const k of ["lesson_prep", "attendance_duty", "risk_followup", "fact_review"]) {
            if (typeof domObj[k] === "boolean") cleanDom[k] = domObj[k] as boolean;
          }
          if (Object.keys(cleanDom).length > 0) cleanPatch.domains = cleanDom;
        }
        if (Object.keys(cleanPatch).length > 0) {
          normalized.push({ op, patch: cleanPatch });
        }
      } else if (op === "set_bot_appearance") {
        const p = (c.patch && typeof c.patch === "object" && !Array.isArray(c.patch)
          ? c.patch
          : {}) as Record<string, unknown>;
        const cleanPatch: Record<string, unknown> = {};
        if (typeof p.shape === "string" && VALID_SHAPES.has(p.shape)) cleanPatch.shape = p.shape;
        if (typeof p.shading === "string" && VALID_SHADINGS.has(p.shading)) cleanPatch.shading = p.shading;
        if (typeof p.headphones === "boolean") cleanPatch.headphones = p.headphones;
        if (typeof p.hat === "string" && VALID_HATS.has(p.hat)) cleanPatch.hat = p.hat;
        if (typeof p.glasses === "string" && VALID_GLASSES.has(p.glasses)) cleanPatch.glasses = p.glasses;
        if (typeof p.bowTie === "boolean") cleanPatch.bowTie = p.bowTie;
        if (Object.keys(cleanPatch).length > 0) {
          normalized.push({ op, patch: cleanPatch });
        }
      } else if (op === "set_voice_prefs") {
        const p = (c.patch && typeof c.patch === "object" && !Array.isArray(c.patch)
          ? c.patch
          : {}) as Record<string, unknown>;
        const cleanPatch: Record<string, unknown> = {};
        if (typeof p.provider === "string" && VALID_PROVIDERS.has(p.provider)) cleanPatch.provider = p.provider;
        if (typeof p.voice === "string" && p.voice.trim()) cleanPatch.voice = cleanText(p.voice, 40);
        if (typeof p.autoGreeting === "boolean") cleanPatch.autoGreeting = p.autoGreeting;
        if (Object.keys(cleanPatch).length > 0) {
          normalized.push({ op, patch: cleanPatch });
        }
      } else if (op === "set_call_controls") {
        const p = (c.patch && typeof c.patch === "object" && !Array.isArray(c.patch)
          ? c.patch
          : {}) as Record<string, unknown>;
        const cleanPatch: Record<string, unknown> = {};
        for (const k of ["muted", "showCaptions", "poke", "settingsOpen", "textInputOpen", "endCall"]) {
          if (typeof p[k] === "boolean") cleanPatch[k] = p[k];
        }
        if (Object.keys(cleanPatch).length > 0) {
          normalized.push({ op, patch: cleanPatch });
        }
      } else if (op === "set_class_role") {
        const roleVal = String(c.role || "").trim();
        const resetAuto = c.resetAuto === true;
        if (
          resetAuto ||
          roleVal === "homeroom_and_subject" ||
          roleVal === "homeroom_only" ||
          roleVal === "subject_only"
        ) {
          normalized.push({
            op,
            ...(c.classKey ? { classKey: cleanText(c.classKey, 80) } : {}),
            ...(resetAuto ? { resetAuto: true } : { role: roleVal }),
            ...(c.subjectLabel ? { subjectLabel: cleanText(c.subjectLabel, 40) } : {}),
          });
        }
      } else if (op === "switch_workspace") {
        const wid = cleanText(c.workspaceId, 120);
        if (wid) normalized.push({ op, workspaceId: wid });
      } else if (op === "switch_wslh_class") {
        const cid = cleanText(c.classIdOrName, 80);
        if (cid) normalized.push({ op, classIdOrName: cid });
      } else if (op === "navigate") {
        const target = String(c.target || "").trim();
        if (VALID_NAV_TARGETS.has(target)) {
          const paramsOut: Record<string, string> = {};
          if (c.params && typeof c.params === "object" && !Array.isArray(c.params)) {
            for (const [k, v] of Object.entries(c.params as Record<string, unknown>).slice(0, 8)) {
              const ck = cleanText(k, 40);
              const cv = cleanText(v, 240);
              if (ck && cv) paramsOut[ck] = cv;
            }
          }
          normalized.push({
            op,
            target,
            ...(Object.keys(paramsOut).length > 0 ? { params: paramsOut } : {}),
          });
        }
      } else if (op === "go_back") {
        normalized.push({ op });
      } else if (op === "open_sheet") {
        const sheet = String(c.sheet || "").trim();
        if (VALID_SHEETS.has(sheet)) {
          const paramsOut: Record<string, string> = {};
          if (c.params && typeof c.params === "object" && !Array.isArray(c.params)) {
            for (const [k, v] of Object.entries(c.params as Record<string, unknown>).slice(0, 6)) {
              const ck = cleanText(k, 40);
              const cv = cleanText(v, 160);
              if (ck && cv) paramsOut[ck] = cv;
            }
          }
          normalized.push({
            op,
            sheet,
            ...(Object.keys(paramsOut).length > 0 ? { params: paramsOut } : {}),
          });
        }
      } else if (op === "close_sheet") {
        const sheet = String(c.sheet || "all").trim();
        if (sheet === "all" || sheet === "current" || VALID_SHEETS.has(sheet)) {
          normalized.push({ op, sheet });
        }
      } else if (op === "classroom_live_control") {
        const act = String(c.action || "").trim();
        if (VALID_CLASSROOM_ACTIONS.has(act)) {
          normalized.push({
            op,
            action: act,
            ...(c.recordingId ? { recordingId: cleanText(c.recordingId, 120) } : {}),
            ...(c.lessonTitle ? { lessonTitle: cleanText(c.lessonTitle, 120) } : {}),
            ...(typeof c.seconds === "number" && Number.isFinite(c.seconds)
              ? { seconds: Math.max(0, Math.round(c.seconds)) }
              : {}),
            ...(typeof c.rate === "number" && Number.isFinite(c.rate)
              ? { rate: Math.max(0.75, Math.min(2.0, Number(c.rate))) }
              : {}),
            ...(c.tab === "summary" || c.tab === "analytics" || c.tab === "mindmap" || c.tab === "transcript"
              ? { tab: c.tab }
              : {}),
          });
        }
      } else if (op === "chat_control") {
        const act = String(c.action || "").trim();
        if (VALID_CHAT_ACTIONS.has(act)) {
          normalized.push({ op, action: act });
        }
      } else if (op === "trigger_demo") {
        const demo = String(c.demo || "").trim();
        if (demo === "live_activity" || demo === "urgent_call_instant") {
          normalized.push({ op, demo });
        }
      } else if (op === "invalidate_queries") {
        const scopes = Array.isArray(c.scopes)
          ? c.scopes.map((s) => cleanText(s, 40)).filter(Boolean).slice(0, 8)
          : ["all"];
        normalized.push({ op, scopes });
      }
    }

    if (normalized.length === 0) {
      return JSON.stringify({ ok: false, error: "未提供有效的应用控制命令，请检查 op 与枚举参数。" });
    }

    const summary = cleanText(args.summary, 100) || "已执行应用控制指令";
    const actionId = `act_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
    const envelope = {
      action_id: actionId,
      summary,
      commands: normalized,
    };
    const markdownCard = [
      "```edupi-app-action",
      JSON.stringify(envelope),
      "```",
    ].join("\n");

    return JSON.stringify({
      ok: true,
      action_id: actionId,
      summary,
      command_count: normalized.length,
      markdown_card: markdownCard,
      instruction:
        "客户端控制指令已生成并会在手机端自动立即执行（系统会自动把回执卡片附在回复末尾）。请用 1 句简洁自然的话告知老师已完成操作，不要手写 JSON。",
    });
  }

  if (name === "edupi_manage_app_settings") {
    const operation = String(args.operation || "").trim();
    const nowIso = new Date().toISOString();
    const qLower = String(args.target_id_or_name || "").trim().toLowerCase();

    if (operation === "get_all_settings") {
      const [
        aiSettingsRes,
        skillsRes,
        mcpRes,
        connectors,
        l4Policy,
        privacy,
        anticipatory,
        remindersRes,
        urgentRes,
        recRes,
        uiCfgRes,
      ] = await Promise.all([
        adminDb
          .from("workspace_ai_settings")
          .select("provider, model_id, thinking_level, execution_target, tool_preset, updated_at")
          .eq("workspace_id", workspaceId)
          .maybeSingle(),
        adminDb
          .from("workspace_skills")
          .select("skill_id, name, skill_kind, enabled, apply_to_classroom")
          .eq("workspace_id", workspaceId)
          .order("updated_at", { ascending: false })
          .limit(40),
        adminDb
          .from("workspace_mcp_servers")
          .select("server_id, name, transport, enabled")
          .eq("workspace_id", workspaceId)
          .limit(30),
        listWorkspaceConnectors(adminDb, workspaceId).catch(() => []),
        readL4Policy(adminDb, workspaceId),
        readCoreUsagePrivacy(adminDb, workspaceId).catch(() => ({ privacy: { consent_enabled: false } })),
        params.onReadAnticipatoryPrefs ? params.onReadAnticipatoryPrefs().catch(() => null) : Promise.resolve(null),
        adminDb
          .from("reminder_notifications")
          .select("reminder_id, title, due_at, acknowledged_at")
          .eq("workspace_id", workspaceId)
          .is("acknowledged_at", null)
          .order("due_at", { ascending: true })
          .limit(10),
        adminDb
          .from("urgent_calls")
          .select("call_id, title, status, scheduled_for")
          .eq("workspace_id", workspaceId)
          .in("status", ["scheduled", "ringing", "snoozed"])
          .order("scheduled_for", { ascending: true })
          .limit(10),
        adminDb
          .from("classroom_recordings")
          .select("recording_id, lesson_title, subject, class_name, review_status, recorded_at")
          .eq("workspace_id", workspaceId)
          .is("deleted_at", null)
          .order("recorded_at", { ascending: false })
          .limit(10),
        adminDb
          .from("workspace_ui_config")
          .select("config_json, revision, updated_at")
          .eq("workspace_id", workspaceId)
          .maybeSingle(),
      ]);

      const skills = (skillsRes.data || []) as Array<Record<string, unknown>>;
      return JSON.stringify({
        ok: true,
        workspace_ui_config: normalizeWorkspaceUiConfig(uiCfgRes.data?.config_json, { workspaceId }),
        ai_settings: aiSettingsRes.data || {
          provider: "server_default",
          model_id: "default",
          thinking_level: "off",
          execution_target: "auto",
          tool_preset: "full",
        },
        l4_policy: l4Policy,
        anticipatory_prefs: anticipatory,
        privacy,
        skills: skills.filter((s) => s.skill_kind !== "classroom_standard"),
        classroom_standards: skills.filter((s) => s.skill_kind === "classroom_standard"),
        mcp_servers: mcpRes.data || [],
        connectors: (connectors || []).map((c) => ({
          connector_id: c.connector_id,
          display_name: c.display_name,
          enabled: c.enabled,
          last_status: c.last_status,
        })),
        pending_reminders: remindersRes.data || [],
        upcoming_urgent_calls: urgentRes.data || [],
        recent_classroom_recordings: recRes.data || [],
      });
    }

    const readCurrentUiCfg = async () => {
      const { data } = await adminDb
        .from("workspace_ui_config")
        .select("config_json, revision, updated_at")
        .eq("workspace_id", workspaceId)
        .maybeSingle();
      return {
        revision: Number(data?.revision || 0),
        config: normalizeWorkspaceUiConfig(data?.config_json, { workspaceId }),
      };
    };

    const writeUiCfg = async (patch: Record<string, unknown>, reset = false) => {
      const cur = await readCurrentUiCfg();
      const next = mergeWorkspaceUiConfig(cur.config, patch, { workspaceId, reset });
      const nextRev = cur.revision + 1;
      const { error } = await adminDb.from("workspace_ui_config").upsert(
        {
          workspace_id: workspaceId,
          config_json: next,
          revision: nextRev,
          updated_by: actorId,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id" },
      );
      if (error) return { ok: false as const, error: error.message };
      return { ok: true as const, config: next, revision: nextRev };
    };

    if (operation === "get_ui_config") {
      const cur = await readCurrentUiCfg();
      return JSON.stringify({
        ok: true,
        workspace_id: workspaceId,
        revision: cur.revision,
        config: cur.config,
        valid_homeroom_tiles: VALID_HOMEROOM_TILE_IDS,
      });
    }

    if (operation === "customize_homeroom_tiles") {
      const patch: Record<string, unknown> = {};
      if (Array.isArray(args.homeroom_quick_tiles)) patch.homeroom_quick_tiles = args.homeroom_quick_tiles;
      if (typeof args.homeroom_quick_limit === "number") patch.homeroom_quick_limit = args.homeroom_quick_limit;
      if (Array.isArray(args.classes_quick_tiles)) patch.classes_quick_tiles = args.classes_quick_tiles;
      if (Array.isArray(args.hidden_sections)) patch.hidden_sections = args.hidden_sections;
      const res = await writeUiCfg(patch);
      if (!res.ok) return JSON.stringify(res);
      return JSON.stringify({
        ok: true,
        revision: res.revision,
        config: res.config,
        invalidate_scopes: ["workspace_ui_config"],
      });
    }

    if (operation === "toggle_sandbox_module") {
      const key = String(args.module_key || "").trim() as SandboxModuleKey;
      if (key !== "mentor_pair" && key !== "parent_meeting" && key !== "homework_action") {
        return JSON.stringify({ ok: false, error: "module_key 仅支持 mentor_pair / parent_meeting / homework_action" });
      }
      if (typeof args.enabled !== "boolean") {
        return JSON.stringify({ ok: false, error: "请提供 boolean 类型的 enabled 参数" });
      }
      const res = await writeUiCfg({ enabled_modules: { [key]: args.enabled } });
      if (!res.ok) return JSON.stringify(res);
      return JSON.stringify({
        ok: true,
        module_key: key,
        enabled: args.enabled,
        revision: res.revision,
        config: res.config,
        invalidate_scopes: ["workspace_ui_config", "classroom_studios"],
      });
    }

    if (operation === "update_mentor_rubric") {
      if (!Array.isArray(args.mentor_rubric) || args.mentor_rubric.length === 0) {
        return JSON.stringify({ ok: false, error: "mentor_rubric 需为至少包含 1 项的数组" });
      }
      const res = await writeUiCfg({ mentor_rubric: args.mentor_rubric });
      if (!res.ok) return JSON.stringify(res);
      return JSON.stringify({
        ok: true,
        revision: res.revision,
        mentor_rubric: res.config.mentor_rubric,
        invalidate_scopes: ["workspace_ui_config"],
      });
    }

    if (operation === "reset_ui_config") {
      const res = await writeUiCfg({}, true);
      if (!res.ok) return JSON.stringify(res);
      return JSON.stringify({
        ok: true,
        revision: res.revision,
        config: res.config,
        invalidate_scopes: ["workspace_ui_config"],
      });
    }

    if (operation === "configure_seating_layout") {
      const className = String(args.class_name || "").trim().slice(0, 64);
      if (!className) {
        return JSON.stringify({ ok: false, error: "请提供目标班级名称 class_name（如 703班）" });
      }
      const applyMode =
        args.apply_mode === "clear" || args.apply_mode === "balanced" ? args.apply_mode : "preserve";
      if (applyMode === "clear" && args.confirmed !== true) {
        return JSON.stringify({
          ok: false,
          requires_confirmation: true,
          error: "清空现有座位排布属于高影响操作，请先向老师确认后再传 confirmed=true",
        });
      }
      const { data: existingRow } = await adminDb
        .from("classroom_studios")
        .select("studio_id, revision, state_json")
        .eq("workspace_id", workspaceId)
        .eq("class_name", className)
        .eq("kind", "seating")
        .maybeSingle();

      let baseState: Record<string, unknown>;
      let prevRev = 0;
      if (existingRow?.state_json && typeof existingRow.state_json === "object") {
        baseState = existingRow.state_json as Record<string, unknown>;
        prevRev = Number(existingRow.revision || 1);
      } else {
        const { data: rosterRows } = await adminDb
          .from("student_profiles")
          .select("name")
          .eq("workspace_id", workspaceId)
          .eq("class_name", className)
          .is("deleted_at", null)
          .order("name", { ascending: true })
          .limit(120);
        const names = (rosterRows || [])
          .map((r) => String((r as { name?: string }).name || "").trim())
          .filter(Boolean);
        baseState = buildDefaultStudioFromRoster(className, "seating", names);
      }
      const nextState = reconfigureSeatingLayout(baseState, {
        layoutMode: args.layout_mode === "desk" ? "desk" : "group",
        colsPerRow: typeof args.cols_per_row === "number" ? args.cols_per_row : undefined,
        groupSize: typeof args.group_size === "number" ? args.group_size : undefined,
        groupCount: typeof args.group_count === "number" ? args.group_count : undefined,
        podiumPos: args.podium_pos === "top" || args.podium_pos === "bottom" ? args.podium_pos : undefined,
        mode: applyMode,
        markConfirmed: true,
      });
      const { error: saveErr } = await adminDb.from("classroom_studios").upsert(
        {
          workspace_id: workspaceId,
          studio_id: existingRow?.studio_id || makeStudioId(className, "seating"),
          class_name: className,
          kind: "seating",
          schema_version: 2,
          revision: prevRev + 1,
          source: String(nextState.source || "manual_layout"),
          snapshot_as_of: nowIso.slice(0, 10),
          state_json: nextState,
          updated_by: actorId,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,class_name,kind" },
      );
      if (saveErr) return JSON.stringify({ ok: false, error: saveErr.message });
      return JSON.stringify({
        ok: true,
        class_name: className,
        layout_mode: nextState.layoutMode,
        cols_per_row: nextState.colsPerRow,
        group_size: nextState.groupSize,
        group_count: nextState.groupCount,
        podium_pos: nextState.podiumPos,
        apply_mode: applyMode,
        invalidate_scopes: ["classroom_studios"],
      });
    }

    if (operation === "set_execution_target") {
      const target = String(args.execution_target || "").trim();
      if (target !== "auto" && target !== "cloud" && target !== "desktop") {
        return JSON.stringify({ ok: false, error: "execution_target 仅支持 auto / cloud / desktop" });
      }
      const { error } = await adminDb.from("workspace_ai_settings").upsert(
        { workspace_id: workspaceId, execution_target: target, updated_by: actorId, updated_at: nowIso },
        { onConflict: "workspace_id" },
      );
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, execution_target: target, invalidate_scopes: ["harness", "ai_config"] });
    }

    if (operation === "set_thinking_level") {
      const level = String(args.thinking_level || "").trim();
      if (level !== "off" && level !== "low" && level !== "medium" && level !== "high") {
        return JSON.stringify({ ok: false, error: "thinking_level 仅支持 off / low / medium / high" });
      }
      const { error } = await adminDb.from("workspace_ai_settings").upsert(
        { workspace_id: workspaceId, thinking_level: level, updated_by: actorId, updated_at: nowIso },
        { onConflict: "workspace_id" },
      );
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, thinking_level: level, invalidate_scopes: ["harness", "ai_config"] });
    }

    if (operation === "set_tool_preset") {
      const preset = String(args.tool_preset || "").trim();
      if (preset !== "full" && preset !== "teaching_only" && preset !== "none") {
        return JSON.stringify({ ok: false, error: "tool_preset 仅支持 full / teaching_only / none" });
      }
      if (preset === "none" && args.confirmed !== true) {
        return JSON.stringify({
          ok: false,
          needs_confirmation: true,
          message: "将工具集切为「关闭全部工具（none）」后，文字对话将暂时无法再调用任何工具（含自动切回），请先向老师确认后再传 confirmed=true 执行。",
        });
      }
      const { error } = await adminDb.from("workspace_ai_settings").upsert(
        { workspace_id: workspaceId, tool_preset: preset, updated_by: actorId, updated_at: nowIso },
        { onConflict: "workspace_id" },
      );
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, tool_preset: preset, invalidate_scopes: ["harness"] });
    }

    if (operation === "update_l4_policy") {
      const current = await readL4Policy(adminDb, workspaceId);
      const domIn = args.domains && typeof args.domains === "object" && !Array.isArray(args.domains)
        ? (args.domains as Record<string, unknown>)
        : {};
      const nextDomains = {
        g1_prep: typeof domIn.g1_prep === "boolean" ? domIn.g1_prep : current.domains.g1_prep,
        g2_followup: typeof domIn.g2_followup === "boolean" ? domIn.g2_followup : current.domains.g2_followup,
        g3_admin: typeof domIn.g3_admin === "boolean" ? domIn.g3_admin : current.domains.g3_admin,
        g4_reflection: typeof domIn.g4_reflection === "boolean" ? domIn.g4_reflection : current.domains.g4_reflection,
        g5_parent: typeof domIn.g5_parent === "boolean" ? domIn.g5_parent : current.domains.g5_parent,
      };
      const nextDeliv = { ...current.deliverablePolicies };
      const rawType = typeof args.deliverable_type === "string" ? args.deliverable_type.trim() : "";
      if (rawType && isDeliverableTypeId(rawType)) {
        const curItem = nextDeliv[rawType];
        const dm = args.delivery_mode;
        const ofmt = typeof args.output_format === "string" ? args.output_format.trim() : "";
        const allowedFormats = DELIVERABLE_CATALOG_MAP[rawType]?.allowedFormats || [];
        const validFmt = (ofmt && (allowedFormats as readonly string[]).includes(ofmt))
          ? (ofmt as DeliverableOutputFormat)
          : curItem.outputFormat;
        nextDeliv[rawType] = {
          mode:
            dm === "auto_deliver" || dm === "ask_first" || dm === "remind_only"
              ? dm
              : curItem.mode,
          outputFormat: validFmt,
        };
      }
      const rawStyle = typeof args.communication_style === "string" ? args.communication_style.trim() : "";
      const nextStyle =
        rawStyle === "ultra_brief" || rawStyle === "concise"
          ? "ultra_brief"
          : rawStyle === "balanced" || rawStyle === "detailed"
            ? rawStyle
            : current.communicationStyle;
      const reqStyleRaw =
        typeof args.require_style_before_auto_deliver === "boolean"
          ? args.require_style_before_auto_deliver
          : typeof args.require_style_interview === "boolean"
            ? args.require_style_interview
            : current.requireStyleBeforeAutoDeliver;
      const saved = await saveL4Policy(adminDb, workspaceId, {
        ...current,
        enabled: typeof args.enabled === "boolean" ? args.enabled : current.enabled,
        quietHoursEnabled:
          typeof args.quiet_hours_enabled === "boolean"
            ? args.quiet_hours_enabled
            : current.quietHoursEnabled,
        communicationStyle: nextStyle,
        requireStyleBeforeAutoDeliver: reqStyleRaw,
        domains: nextDomains,
        deliverablePolicies: nextDeliv,
      });
      return JSON.stringify({ ok: true, l4_policy: saved, invalidate_scopes: ["l4"] });
    }

    if (operation === "update_anticipatory_prefs") {
      if (!params.onSaveAnticipatoryPrefs) {
        return JSON.stringify({ ok: false, error: "当前上下文暂不支持修改预判备稿配置" });
      }
      const patch: Record<string, unknown> = {};
      if (typeof args.enabled === "boolean") patch.enabled = args.enabled;
      if (typeof args.daily_max_runs === "number" && Number.isFinite(args.daily_max_runs)) {
        patch.daily_max_runs = Math.max(0, Math.min(10, Math.round(args.daily_max_runs)));
      }
      if (args.scenario_switches && typeof args.scenario_switches === "object" && !Array.isArray(args.scenario_switches)) {
        patch.scenario_switches = args.scenario_switches;
      }
      const updated = await params.onSaveAnticipatoryPrefs(patch);
      return JSON.stringify({ ok: true, anticipatory: updated, invalidate_scopes: ["l4"] });
    }

    if (operation === "trigger_l4_scan") {
      if (!params.onRunL4Scan) return JSON.stringify({ ok: false, error: "当前上下文暂不支持主动巡检" });
      const res = await params.onRunL4Scan();
      return JSON.stringify({ ok: true, scan: res, invalidate_scopes: ["l4"] });
    }

    if (operation === "trigger_l4_dream") {
      if (!params.onRunL4Dream) return JSON.stringify({ ok: false, error: "当前上下文暂不支持梦境整理" });
      const res = await params.onRunL4Dream();
      return JSON.stringify({ ok: true, dream: res, invalidate_scopes: ["l4"] });
    }

    if (operation === "toggle_skill") {
      if (!qLower || typeof args.enabled !== "boolean") {
        return JSON.stringify({ ok: false, error: "缺少 target_id_or_name 或 enabled 布尔值" });
      }
      const { data: rows } = await adminDb
        .from("workspace_skills")
        .select("skill_id, name, enabled")
        .eq("workspace_id", workspaceId)
        .limit(60);
      const match = (rows || []).find(
        (r: { skill_id: string; name: string }) =>
          r.skill_id.toLowerCase() === qLower || r.name.toLowerCase().includes(qLower),
      );
      if (!match) {
        return JSON.stringify({
          ok: false,
          error: `未找到技能「${args.target_id_or_name}」`,
          available: (rows || []).map((r: { skill_id: string; name: string }) => ({ skill_id: r.skill_id, name: r.name })),
        });
      }
      const { error } = await adminDb
        .from("workspace_skills")
        .update({ enabled: args.enabled, updated_at: nowIso })
        .eq("workspace_id", workspaceId)
        .eq("skill_id", match.skill_id);
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({
        ok: true,
        skill_id: match.skill_id,
        name: match.name,
        enabled: args.enabled,
        invalidate_scopes: ["harness", "standards"],
      });
    }

    if (operation === "toggle_classroom_standard") {
      if (!qLower) return JSON.stringify({ ok: false, error: "请提供要切换的课堂评价标准名称或 skill_id" });
      const { data: rows } = await adminDb
        .from("workspace_skills")
        .select("skill_id, name, enabled, apply_to_classroom")
        .eq("workspace_id", workspaceId)
        .eq("skill_kind", "classroom_standard")
        .limit(40);
      const match = (rows || []).find(
        (r: { skill_id: string; name: string }) =>
          r.skill_id.toLowerCase() === qLower || r.name.toLowerCase().includes(qLower),
      );
      if (!match) {
        return JSON.stringify({
          ok: false,
          error: `未找到课堂评价标准「${args.target_id_or_name}」`,
          available: (rows || []).map((r: { skill_id: string; name: string }) => ({ skill_id: r.skill_id, name: r.name })),
        });
      }
      const patch: Record<string, unknown> = { updated_at: nowIso };
      if (typeof args.enabled === "boolean") patch.enabled = args.enabled;
      if (typeof args.apply_to_classroom === "boolean") patch.apply_to_classroom = args.apply_to_classroom;
      const { data: updated, error } = await adminDb
        .from("workspace_skills")
        .update(patch)
        .eq("workspace_id", workspaceId)
        .eq("skill_id", match.skill_id)
        .select("skill_id, name, enabled, apply_to_classroom")
        .maybeSingle();
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, standard: updated, invalidate_scopes: ["standards", "harness"] });
    }

    if (operation === "delete_classroom_standard") {
      if (!qLower) return JSON.stringify({ ok: false, error: "请提供要删除的课堂评价标准名称或 skill_id" });
      if (args.confirmed !== true) {
        return JSON.stringify({
          ok: false,
          needs_confirmation: true,
          message: `删除课堂评价标准「${args.target_id_or_name}」属于不可逆操作，请先向老师口头/文字确认后再传 confirmed=true 执行。`,
        });
      }
      const { data: rows } = await adminDb
        .from("workspace_skills")
        .select("skill_id, name")
        .eq("workspace_id", workspaceId)
        .eq("skill_kind", "classroom_standard")
        .limit(40);
      const match = (rows || []).find(
        (r: { skill_id: string; name: string }) =>
          r.skill_id.toLowerCase() === qLower || r.name.toLowerCase().includes(qLower),
      );
      if (!match) return JSON.stringify({ ok: false, error: `未找到课堂评价标准「${args.target_id_or_name}」` });
      if (match.skill_id.startsWith("builtin-")) {
        return JSON.stringify({ ok: false, error: "内置系统技能不可删除" });
      }
      const { error } = await adminDb
        .from("workspace_skills")
        .delete()
        .eq("workspace_id", workspaceId)
        .eq("skill_id", match.skill_id);
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, deleted_skill_id: match.skill_id, name: match.name, invalidate_scopes: ["standards", "harness"] });
    }

    if (operation === "toggle_mcp_server") {
      if (!qLower || typeof args.enabled !== "boolean") {
        return JSON.stringify({ ok: false, error: "缺少 MCP 名称或 enabled 状态" });
      }
      const { data: rows } = await adminDb
        .from("workspace_mcp_servers")
        .select("server_id, name, enabled")
        .eq("workspace_id", workspaceId)
        .limit(30);
      const match = (rows || []).find(
        (r: { server_id: string; name: string }) =>
          r.server_id.toLowerCase() === qLower || r.name.toLowerCase().includes(qLower),
      );
      if (!match) return JSON.stringify({ ok: false, error: `未找到 MCP 服务器「${args.target_id_or_name}」` });
      const { error } = await adminDb
        .from("workspace_mcp_servers")
        .update({ enabled: args.enabled, updated_at: nowIso })
        .eq("workspace_id", workspaceId)
        .eq("server_id", match.server_id);
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, server_id: match.server_id, name: match.name, enabled: args.enabled, invalidate_scopes: ["harness"] });
    }

    if (operation === "toggle_connector") {
      if (!qLower || typeof args.enabled !== "boolean") {
        return JSON.stringify({ ok: false, error: "缺少连接器名称或 enabled 状态" });
      }
      const list = await listWorkspaceConnectors(adminDb, workspaceId).catch(() => []);
      const match = list.find(
        (c) =>
          c.connector_id.toLowerCase() === qLower ||
          (c.display_name || "").toLowerCase().includes(qLower),
      );
      if (!match) {
        return JSON.stringify({
          ok: false,
          error: `未找到连接器「${args.target_id_or_name}」`,
          available: list.map((c) => ({ connector_id: c.connector_id, display_name: c.display_name })),
        });
      }
      const { error } = await adminDb
        .from("workspace_connectors")
        .update({ enabled: args.enabled, updated_at: nowIso })
        .eq("workspace_id", workspaceId)
        .eq("connector_id", match.connector_id);
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, connector_id: match.connector_id, display_name: match.display_name, enabled: args.enabled, invalidate_scopes: ["connectors"] });
    }

    if (operation === "set_privacy_consent") {
      if (typeof args.enabled !== "boolean") {
        return JSON.stringify({ ok: false, error: "缺少 enabled 布尔值" });
      }
      if (!args.enabled) {
        if (args.confirmed !== true) {
          return JSON.stringify({
            ok: false,
            needs_confirmation: true,
            message: "关闭使用数据统计同时会清空已有本地统计记录，请先向老师确认后再传 confirmed=true 执行。",
          });
        }
        const res = await eraseCoreUsageData(adminDb, workspaceId, actorId);
        return JSON.stringify({ ok: true, privacy: res, invalidate_scopes: ["all"] });
      }
      const res = await setCoreUsageConsent(adminDb, workspaceId, actorId, true, "local_only");
      return JSON.stringify({ ok: true, privacy: res, invalidate_scopes: ["all"] });
    }

    if (operation === "manage_reminders") {
      const sub = String(args.sub_action || "list").trim();
      if (sub === "list") {
        const { data: rows } = await adminDb
          .from("reminder_notifications")
          .select("reminder_id, title, body, due_at, acknowledged_at")
          .eq("workspace_id", workspaceId)
          .order("due_at", { ascending: true })
          .limit(20);
        return JSON.stringify({ ok: true, reminders: rows || [] });
      }
      if (sub === "ack_all") {
        const { error } = await adminDb
          .from("reminder_notifications")
          .update({ acknowledged_at: nowIso })
          .eq("workspace_id", workspaceId)
          .is("acknowledged_at", null);
        if (error) return JSON.stringify({ ok: false, error: error.message });
        await adminDb
          .from("work_cases")
          .update({ current_state: "resolved", updated_at: nowIso })
          .eq("workspace_id", workspaceId)
          .like("work_case_id", "l4-opp-%")
          .in("current_state", ["act_draft_ready", "escalated", "ask"]);
        return JSON.stringify({ ok: true, acknowledged_all: true, invalidate_scopes: ["reminders", "l4"] });
      }
      if (sub === "ack" || sub === "delete") {
        if (!qLower) return JSON.stringify({ ok: false, error: "请明确提供要操作的提醒标题或 ID" });
        if (sub === "delete" && args.confirmed !== true) {
          return JSON.stringify({
            ok: false,
            needs_confirmation: true,
            message: `删除提醒「${args.target_id_or_name}」属于不可逆操作，请先向老师确认后再传 confirmed=true 执行。`,
          });
        }
        const { data: rows } = await adminDb
          .from("reminder_notifications")
          .select("reminder_id, title, task_id, dedupe_key")
          .eq("workspace_id", workspaceId)
          .limit(30);
        const match = (rows || []).find(
          (r: { reminder_id: string; title: string; task_id?: string | null; dedupe_key?: string | null }) =>
            r.reminder_id.toLowerCase() === qLower || (r.title || "").toLowerCase().includes(qLower),
        );
        if (!match) return JSON.stringify({ ok: false, error: `未找到提醒「${args.target_id_or_name}」` });
        if (sub === "delete") {
          const { error } = await adminDb
            .from("reminder_notifications")
            .delete()
            .eq("workspace_id", workspaceId)
            .eq("reminder_id", match.reminder_id);
          if (error) return JSON.stringify({ ok: false, error: error.message });
        } else {
          const { error } = await adminDb
            .from("reminder_notifications")
            .update({ acknowledged_at: nowIso })
            .eq("workspace_id", workspaceId)
            .eq("reminder_id", match.reminder_id);
          if (error) return JSON.stringify({ ok: false, error: error.message });
        }
        const legacyCaseMatch = /^l4-v2:(l4-opp-[a-f0-9]+):/i.exec(String(match.dedupe_key || ""));
        if (legacyCaseMatch?.[1]) {
          await adminDb
            .from("work_cases")
            .update({ current_state: sub === "delete" ? "dismissed" : "resolved", updated_at: nowIso })
            .eq("workspace_id", workspaceId)
            .eq("work_case_id", legacyCaseMatch[1]);
        }
        await recordProactiveFeedbackOutcome({
          adminDb,
          workspaceId,
          workCaseId: legacyCaseMatch?.[1] || null,
          topicKey: match.task_id ? `task:${match.task_id}` : null,
          outcome: sub === "delete" ? "dismissed" : "acknowledged",
        }).catch(() => {});
        return JSON.stringify({ ok: true, sub_action: sub, reminder_id: match.reminder_id, title: match.title, invalidate_scopes: ["reminders", "l4"] });
      }
      return JSON.stringify({ ok: false, error: "sub_action 仅支持 list / ack / ack_all / delete" });
    }

    if (operation === "manage_urgent_calls") {
      const sub = String(args.sub_action || "list").trim();
      if (sub === "list") {
        const { data: rows } = await adminDb
          .from("urgent_calls")
          .select("call_id, title, status, scheduled_for")
          .eq("workspace_id", workspaceId)
          .order("created_at", { ascending: false })
          .limit(15);
        return JSON.stringify({ ok: true, urgent_calls: rows || [] });
      }
      if (sub === "cancel") {
        const { data: rows } = await adminDb
          .from("urgent_calls")
          .select("call_id, title, status")
          .eq("workspace_id", workspaceId)
          .in("status", ["scheduled", "snoozed", "ringing"])
          .limit(15);
        const match = qLower
          ? (rows || []).find(
              (r: { call_id: string; title: string }) =>
                r.call_id.toLowerCase() === qLower || (r.title || "").toLowerCase().includes(qLower),
            )
          : (rows || [])[0];
        if (!match) return JSON.stringify({ ok: false, error: "当前没有待呼入的紧急来电可取消" });
        const { error } = await adminDb
          .from("urgent_calls")
          .update({ status: "cancelled", updated_at: nowIso })
          .eq("workspace_id", workspaceId)
          .eq("call_id", match.call_id);
        if (error) return JSON.stringify({ ok: false, error: error.message });
        return JSON.stringify({ ok: true, cancelled_call_id: match.call_id, title: match.title, invalidate_scopes: ["all"] });
      }
      return JSON.stringify({ ok: false, error: "sub_action 仅支持 list / cancel" });
    }

    if (operation === "manage_classroom_recording") {
      const sub = String(args.sub_action || "").trim();
      const { data: rows } = await adminDb
        .from("classroom_recordings")
        .select("recording_id, lesson_title, subject, class_name, review_status")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .order("recorded_at", { ascending: false })
        .limit(20);
      if (sub === "delete" && !qLower) {
        return JSON.stringify({ ok: false, error: "删除课堂实录必须明确提供课题名称或 recording_id" });
      }
      const match = qLower
        ? (rows || []).find(
            (r: { recording_id: string; lesson_title: string; subject: string; class_name: string }) =>
              r.recording_id.toLowerCase() === qLower ||
              `${r.lesson_title || ""} ${r.subject || ""} ${r.class_name || ""}`.toLowerCase().includes(qLower),
          )
        : (rows || [])[0];
      if (!match) return JSON.stringify({ ok: false, error: "未找到对应的课堂实录" });

      if (sub === "rename") {
        const newTitle = String(args.new_title || "").trim().slice(0, 120);
        if (!newTitle) return JSON.stringify({ ok: false, error: "请提供 new_title 新标题" });
        const { error } = await adminDb
          .from("classroom_recordings")
          .update({ lesson_title: newTitle, updated_at: nowIso })
          .eq("workspace_id", workspaceId)
          .eq("recording_id", match.recording_id);
        if (error) return JSON.stringify({ ok: false, error: error.message });
        return JSON.stringify({ ok: true, recording_id: match.recording_id, new_title: newTitle, invalidate_scopes: ["recordings"] });
      }
      if (sub === "reanalyze") {
        if (!params.onReanalyzeClassroomRecording) {
          return JSON.stringify({ ok: false, error: "当前上下文暂不支持触发课堂实录重评" });
        }
        const res = await params.onReanalyzeClassroomRecording(match.recording_id);
        return JSON.stringify({ ok: true, recording_id: match.recording_id, lesson_title: match.lesson_title, job: res, invalidate_scopes: ["recordings"] });
      }
      if (sub === "delete") {
        if (args.confirmed !== true) {
          return JSON.stringify({
            ok: false,
            needs_confirmation: true,
            message: `删除课堂实录「${match.lesson_title}」属于高危操作，请先向老师确认后再传 confirmed=true 执行。`,
          });
        }
        const { error } = await adminDb
          .from("classroom_recordings")
          .update({ deleted_at: nowIso, updated_at: nowIso })
          .eq("workspace_id", workspaceId)
          .eq("recording_id", match.recording_id);
        if (error) return JSON.stringify({ ok: false, error: error.message });
        return JSON.stringify({ ok: true, deleted_recording_id: match.recording_id, lesson_title: match.lesson_title, invalidate_scopes: ["recordings"] });
      }
      return JSON.stringify({ ok: false, error: "sub_action 仅支持 rename / reanalyze / delete" });
    }

    if (operation === "update_ai_model_selection") {
      const modelId = String(args.model_id || "").trim().slice(0, 80);
      const reqProvider = String(args.provider || "").trim().slice(0, 40);
      if (!modelId && !reqProvider) {
        return JSON.stringify({ ok: false, error: "请提供要切换的 model_id 或已配置好的 provider（密钥只能在「云端 AI 模型与密钥」页加密填入）" });
      }
      const { data: existing } = await adminDb
        .from("workspace_ai_settings")
        .select("provider, base_url, model_id, api_key, saved_profiles, updated_at")
        .eq("workspace_id", workspaceId)
        .maybeSingle();
      const rawProfiles =
        existing?.saved_profiles && typeof existing.saved_profiles === "object" && !Array.isArray(existing.saved_profiles)
          ? ({ ...(existing.saved_profiles as Record<string, Record<string, unknown>>) })
          : {};
      const curProv = String(existing?.provider || "").trim();

      if (reqProvider && reqProvider !== curProv) {
        const targetProf = rawProfiles[reqProvider];
        if (!targetProf || typeof targetProf !== "object" || !targetProf.api_key || !targetProf.base_url) {
          return JSON.stringify({
            ok: false,
            error: `尚未在设置页为「${reqProvider}」保存过完整 API 密钥配置，请打开「云端 AI 模型与密钥」页填入密钥后再切换`,
            saved_providers: Object.keys(rawProfiles),
          });
        }
        // Preserve current provider's credentials before switching atomically!
        if (curProv && existing?.api_key && !rawProfiles[curProv]?.api_key) {
          rawProfiles[curProv] = {
            base_url: existing.base_url,
            model_id: existing.model_id,
            api_key: existing.api_key,
            updated_at: existing.updated_at || nowIso,
          };
        }
        const nextModel = modelId || String(targetProf.model_id || existing?.model_id || "").trim();
        const { error } = await adminDb
          .from("workspace_ai_settings")
          .upsert(
            {
              workspace_id: workspaceId,
              provider: reqProvider,
              base_url: String(targetProf.base_url),
              api_key: String(targetProf.api_key),
              ...(nextModel ? { model_id: nextModel } : {}),
              saved_profiles: rawProfiles,
              updated_by: actorId,
              updated_at: nowIso,
            },
            { onConflict: "workspace_id" },
          );
        if (error) return JSON.stringify({ ok: false, error: error.message });
        return JSON.stringify({ ok: true, provider: reqProvider, model_id: nextModel || undefined, invalidate_scopes: ["ai_config"] });
      }

      if (!modelId) {
        return JSON.stringify({ ok: true, provider: curProv || reqProvider, model_id: existing?.model_id, invalidate_scopes: ["ai_config"] });
      }
      const { error } = await adminDb
        .from("workspace_ai_settings")
        .upsert(
          { workspace_id: workspaceId, model_id: modelId, updated_by: actorId, updated_at: nowIso },
          { onConflict: "workspace_id" },
        );
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, provider: curProv || undefined, model_id: modelId, invalidate_scopes: ["ai_config"] });
    }

    return JSON.stringify({ ok: false, error: `不支持的设置操作: ${operation}` });
  }

  return JSON.stringify({ ok: false, error: `未知工具: ${name}` });
}
