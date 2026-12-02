// OpenMausBot-inspired spoken register rewriter, tool narrator, and strict spoken consent detector.
// Pure module — zero React Native imports so Node tests can verify every branch directly.

export type SpokenConsentDecision = 'approve' | 'reject' | 'unclear';

const TOOL_SPOKEN_NARRATIONS: Record<string, string> = {
  read_skill: '正在调用教学模板规范',
  lookup_student: '正在翻看学生档案',
  edupi_student_records: '正在核对学生成长与学情图谱',
  edupi_update_student_profile: '正在更新学生档案',
  edupi_create_task: '正在为你登记待办任务',
  edupi_update_task: '正在更新任务进度',
  edupi_calendar: '正在整理周课表与校历行事历',
  edupi_memory_write: '正在记下这条教学要点',
  edupi_memory_forget: '正在归档旧记忆',
  edupi_facts: '正在整理学情事实',
  edupi_preparation_artifact: '正在为你保存教学初稿到产物箱',
  edupi_classroom: '正在查看班级方案',
  edupi_materials: '正在翻阅教学材料库',
  edupi_reminders: '正在安排提醒',
  edupi_subconscious_note: '正在记下这条长期观察',
  edupi_subconscious_review: '正在翻看近期教学发现',
  edupi_get_deliverable_policy: '正在查看你的主动交付偏好',
  edupi_save_deliverable_spec: '正在记住你的交付版式偏好',
  edupi_connectors_list: '正在查看已接通的国内工具连接器',
  edupi_connector_read: '正在从外部连接器查资料',
  edupi_connector_propose_send: '正在为你起草外发确认卡，不会私自发送',
  wslh_class_brief: '正在读取今天万事留痕的班情概况',
  wslh_attendance_query: '正在核对今天的班级考勤明细',
  wslh_behavior_summary: '正在查看最近的行为积分排行',
  wslh_student_dossier: '正在调取万事留痕学生档案',
  wslh_homework_and_tasks: '正在检查作业提交与通知进度',
  wslh_risks_and_followups: '正在查看风险台账和待跟进事项',
  wslh_notes_and_recordings: '正在翻阅随手留痕和录音记录',
  wslh_grades_overview: '正在读取成绩分析概况',
  wslh_seating_and_timetable: '正在查看座位表与班级课表',
  wslh_duty_and_pe: '正在核对值日验收和体考记录',
  wslh_praises_and_shop: '正在查看成长表扬和积分商城',
  wslh_heartbeat_and_reminders: '正在读取班务主动提醒',
  wslh_propose_behavior_points: '已起草行为积分确认卡，等你确认',
  wslh_propose_praise: '已起草成长表扬确认卡，等你确认',
  wslh_propose_quick_note: '已起草随手留痕确认卡，等你确认',
  wslh_propose_followup: '已起草待跟进确认卡，等你确认',
  wslh_propose_risk_record: '已起草风险记录确认卡，等你确认',
  wslh_propose_notice_task: '已起草班级通知确认卡，等你确认',
  wslh_propose_duty_verify: '已起草值日验收确认卡，等你确认',
  wslh_propose_seat_swap: '已起草座位调整确认卡，等你确认',
};

export function narrateToolCall(toolName: string | null | undefined): string {
  if (!toolName) return '正在为你整理信息';
  const direct = TOOL_SPOKEN_NARRATIONS[toolName];
  if (direct) return direct;
  if (toolName.startsWith('mcp__')) {
    const clean = toolName.replace(/^mcp__[^_]+__/, '').replace(/[_-]+/g, ' ');
    return `正在调用外部扩展工具 ${clean}`;
  }
  return '正在为你查资料并整理回复';
}

export function rewriteMarkdownForSpeech(raw: string, maxChars = 700): string {
  let s = String(raw || '');
  s = s.replace(/```(?:edupi-thinking|edupi-wslh-action|edupi-connector-action|edupi-standard-proposal|edupi-app-action)[\s\S]*?```/gu, ' ');
  s = s.replace(/```[\w-]*\n?[\s\S]*?```/gu, '，详细代码内容已写在屏幕里，');
  s = s.replace(/(?:^|\n)\|[^\n]+\|\n\|[\s:|-]+\|(?:\n\|[^\n]+\|)*/gu, '，详细表格数据已呈现在屏幕上，');
  s = s.replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1');
  s = s.replace(/https?:\/\/\S+/gu, '');
  s = s.replace(/^#{1,6}\s+/gmu, '');
  s = s.replace(/^\s*[-*+]\s+/gmu, '');
  s = s.replace(/^\s*>\s*/gmu, '');
  s = s.replace(/[*_`~]/gu, '');
  s = s.replace(/\n{2,}/g, '。').replace(/\n/g, '，');
  s = s.replace(/[，,]{2,}/g, '，').replace(/[。]{2,}/g, '。').replace(/\s+/g, ' ').trim();
  if (s.length > maxChars) {
    const cut = s.slice(0, maxChars);
    const stop = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('！'), cut.lastIndexOf('？'));
    s = (stop > maxChars * 0.5 ? cut.slice(0, stop + 1) : `${cut}。`) + '完整文字已经留在对话里。';
  }
  return s || '已经为你处理好了，可以在屏幕上查看详情。';
}

/**
 * Strict OpenMausBot-style spoken approval classifier:
 * Never infers consent from vague filler like "嗯" / "好的" / "可以吧".
 * Requires explicit approve or reject intent for external sends & writes.
 */
export function detectSpokenConsent(transcript: string): SpokenConsentDecision {
  const clean = String(transcript || '')
    .trim()
    .replace(/[，。！？、,.!?\s]+/gu, '');
  if (!clean) return 'unclear';
  if (/^(?:取消|算了|不要|先不|别发|先别发|停止|拒绝|不同意|不执行|cancel|no|reject)/iu.test(clean)) {
    return 'reject';
  }
  if (/(?:不要发|别发送|先不发|不要执行|取消发送|撤回)/u.test(clean)) {
    return 'reject';
  }
  if (/^(?:确认|确认执行|确认发送|同意|同意执行|批准|发吧|发送吧|执行吧|就这么发|approve|confirm|yes)$/iu.test(clean)) {
    return 'approve';
  }
  if (/(?:确认发送|确认执行|同意发送|同意执行|帮我发出去|直接执行)/u.test(clean) && !/(?:不|别|先别)/u.test(clean)) {
    return 'approve';
  }
  return 'unclear';
}
