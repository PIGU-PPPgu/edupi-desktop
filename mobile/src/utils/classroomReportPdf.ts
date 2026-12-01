// M57: Print-Grade Seewo-Style A4 Classroom Intelligent Feedback Report PDF Exporter
// Embeds the SVG Mind Map, Classroom Time Allocation Bars, Bloom Questioning Chart,
// Knowledge Points, Key Questions & Suggestions, and Polished Transcript for 1-tap WeChat Share / AirPrint.

import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import type {
  ClassroomKnowledgePoint,
  ClassroomMindMapData,
  ClassroomTeachingAnalysis,
} from '@/api';
import { buildMindMapSvgMarkup } from '@/components/ClassroomMindMap';

function escHtml(raw: string): string {
  return (raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtMinSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}分${r}秒` : `${r}秒`;
}

export interface ClassroomPdfExportInput {
  lessonTitle: string;
  subject?: string;
  className?: string;
  recordedAtLabel?: string;
  durationSec: number;
  narrativeSummary: string;
  knowledgePoints?: ClassroomKnowledgePoint[];
  mindMap?: ClassroomMindMapData | null;
  teachingAnalysis?: ClassroomTeachingAnalysis | null;
  polishedTranscript?: string;
  rawTranscript?: string;
  reviewMarkdown?: string;
}

export async function exportClassroomFeedbackPdf(input: ClassroomPdfExportInput): Promise<void> {
  const mindMapHtml =
    input.mindMap && input.mindMap.branches?.length
      ? `<div class="section">
          <h2>二、本节思维图谱</h2>
          <div class="svg-box">${buildMindMapSvgMarkup(input.mindMap, { dark: false }).svg}</div>
        </div>`
      : '';

  const td = input.teachingAnalysis?.time_distribution;
  const sm = input.teachingAnalysis?.speech_metrics;
  const qa = input.teachingAnalysis?.question_analysis;
  const kps = input.knowledgePoints ?? [];
  const chapters = input.teachingAnalysis?.chapters ?? [];
  const suggestions = input.teachingAnalysis?.interaction_suggestions ?? [];

  const timeBarsHtml = td
    ? `<div class="bar-group">
        <div class="bar-row"><span class="bar-lbl">教师讲授</span><div class="bar-track"><div class="bar-fill" style="width:${td.teacher_pct}%;background:#10B981;"></div></div><span class="bar-val">${fmtMinSec(td.teacher_sec)} (${td.teacher_pct}%)</span></div>
        <div class="bar-row"><span class="bar-lbl">师生互动</span><div class="bar-track"><div class="bar-fill" style="width:${td.interaction_pct}%;background:#0EA5E9;"></div></div><span class="bar-val">${fmtMinSec(td.interaction_sec)} (${td.interaction_pct}%)</span></div>
        <div class="bar-row"><span class="bar-lbl">安静思考</span><div class="bar-track"><div class="bar-fill" style="width:${td.silence_pct}%;background:#8B5CF6;"></div></div><span class="bar-val">${fmtMinSec(td.silence_sec)} (${td.silence_pct}%)</span></div>
      </div>`
    : '';

  const kpiHtml = sm
    ? `<div class="kpi-row">
        <div class="kpi"><div class="kpi-k">课程时长</div><div class="kpi-v">${Math.max(1, Math.round(sm.duration_sec / 60))} 分钟</div></div>
        <div class="kpi"><div class="kpi-k">讲授字数</div><div class="kpi-v">${sm.word_count} 字</div></div>
        <div class="kpi"><div class="kpi-k">平均语速</div><div class="kpi-v">${sm.chars_per_sec || '--'} 字/秒</div></div>
        <div class="kpi"><div class="kpi-k">课堂类型</div><div class="kpi-v">${escHtml(td?.teaching_style || '混合均衡型')}</div></div>
      </div>`
    : '';

  const kpHtml =
    kps.length > 0
      ? `<div class="section">
          <h2>核心知识点</h2>
          <div class="kp-grid">
            ${kps
              .map(
                (kp) =>
                  `<div class="kp-card"><div class="kp-title">${escHtml(kp.title)}</div><div class="kp-desc">${escHtml(kp.desc)}</div></div>`,
              )
              .join('')}
          </div>
        </div>`
      : '';

  const chaptersHtml =
    chapters.length > 0
      ? `<div class="section">
          <h2>教学流程脉络</h2>
          <table><thead><tr><th style="width:74px;">时间点</th><th style="width:140px;">环节</th><th>核心内容</th></tr></thead><tbody>
          ${chapters
            .map(
              (c) =>
                `<tr><td><code>${escHtml(c.time_label)}</code></td><td><strong>${escHtml(c.title)}</strong></td><td>${escHtml(c.summary)}</td></tr>`,
            )
            .join('')}
          </tbody></table>
        </div>`
      : '';

  const questionsHtml =
    qa && (qa.key_questions?.length ?? 0) > 0
      ? `<div class="section">
          <h2>三、课堂关键提问与追问建议</h2>
          ${qa.summary ? `<p class="summary">${escHtml(qa.summary)}</p>` : ''}
          <table><thead><tr><th style="width:70px;">层级</th><th style="width:36%;">课堂原话提问</th><th style="width:27%;">点评</th><th>优化追问建议</th></tr></thead><tbody>
          ${qa.key_questions
            .map(
              (q) =>
                `<tr><td><span class="tag">${escHtml(q.bloom)}</span><br/><span class="tag-sub">${escHtml(q.four_mat)}</span></td><td>「${escHtml(q.quote)}」</td><td>${escHtml(q.evaluation)}</td><td>${escHtml(q.suggestion)}</td></tr>`,
            )
            .join('')}
          </tbody></table>
        </div>`
      : '';

  const suggestHtml =
    suggestions.length > 0
      ? `<div class="section">
          <h2>四、互动与教学微调建议</h2>
          ${suggestions
            .map(
              (s) =>
                `<div class="note-card"><strong>${escHtml(s.title)}</strong><p>${escHtml(s.suggestion)}</p></div>`,
            )
            .join('')}
        </div>`
      : '';

  const transcriptBody = (input.polishedTranscript || input.rawTranscript || '').trim();
  const transcriptHtml = transcriptBody
    ? `<div class="section page-break">
        <h2>附录：AI 润色课堂逐字稿</h2>
        <div class="transcript">${escHtml(transcriptBody).replace(/\n/g, '<br/>')}</div>
      </div>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4; margin: 16mm 14mm; }
  body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", sans-serif; color: #1F2937; font-size: 12.5px; line-height: 1.65; margin: 0; }
  .hero { background: linear-gradient(135deg, #0D6E4E 0%, #0B9B59 100%); color: #fff; padding: 22px 24px; border-radius: 14px; margin-bottom: 18px; }
  .hero-badge { font-size: 11px; opacity: 0.9; letter-spacing: 0.6px; margin-bottom: 6px; }
  .hero h1 { font-size: 20px; margin: 0 0 8px 0; line-height: 1.3; }
  .hero-meta { font-size: 12px; opacity: 0.92; }
  .section { margin-bottom: 18px; page-break-inside: avoid; }
  .page-break { page-break-before: always; page-break-inside: auto; }
  h2 { font-size: 15px; color: #0F172A; border-left: 4px solid #0B9B59; padding-left: 10px; margin: 0 0 10px 0; }
  .summary { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 12px 14px; margin: 0 0 12px 0; }
  .kpi-row { display: flex; gap: 10px; margin-bottom: 12px; }
  .kpi { flex: 1; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 10px 12px; }
  .kpi-k { font-size: 11px; color: #64748B; }
  .kpi-v { font-size: 15px; font-weight: 700; color: #0F172A; margin-top: 2px; }
  .bar-group { display: flex; flex-direction: column; gap: 8px; }
  .bar-row { display: flex; align-items: center; gap: 10px; }
  .bar-lbl { width: 62px; font-weight: 600; font-size: 12px; }
  .bar-track { flex: 1; height: 10px; background: #EEF2F6; border-radius: 6px; overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 6px; }
  .bar-val { width: 105px; text-align: right; font-size: 11.5px; color: #475569; }
  .svg-box { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; padding: 10px; text-align: center; }
  .kp-grid { display: flex; flex-wrap: wrap; gap: 10px; }
  .kp-card { width: calc(50% - 5px); box-sizing: border-box; background: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 10px; padding: 10px 12px; }
  .kp-title { font-weight: 700; color: #14532D; margin-bottom: 3px; }
  .kp-desc { font-size: 11.5px; color: #374151; }
  table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
  th, td { border: 1px solid #E2E8F0; padding: 7px 9px; text-align: left; vertical-align: top; }
  th { background: #F8FAFC; font-weight: 700; color: #334155; }
  .tag { display: inline-block; background: #E7F7EE; color: #0B9B59; padding: 1px 6px; border-radius: 6px; font-weight: 600; font-size: 10.5px; }
  .tag-sub { display: inline-block; color: #64748B; font-size: 10px; margin-top: 2px; }
  .note-card { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; }
  .note-card p { margin: 4px 0 0 0; color: #475569; }
  .transcript { background: #FAFAFA; border: 1px solid #E5E7EB; border-radius: 10px; padding: 12px 14px; font-size: 11.5px; line-height: 1.75; color: #374151; }
  .footer { margin-top: 20px; text-align: center; font-size: 10.5px; color: #94A3B8; }
</style>
</head>
<body>
  <div class="hero">
    <div class="hero-badge">EduPi 课堂实录智能反馈报告 · 仅教师内部教研使用</div>
    <h1>《${escHtml(input.lessonTitle)}》</h1>
    <div class="hero-meta">
      ${[input.className, input.subject, input.recordedAtLabel, `时长 ${fmtMinSec(input.durationSec)}`]
        .filter((x): x is string => Boolean(x))
        .map(escHtml)
        .join(' · ')}
    </div>
  </div>

  <div class="section">
    <h2>一、课程总览与课堂节奏</h2>
    <div class="summary">${escHtml(input.narrativeSummary || '本节课堂已完成自动转写、润色与结构化总结。')}</div>
    ${kpiHtml}
    ${timeBarsHtml}
  </div>

  ${mindMapHtml}
  ${kpHtml}
  ${chaptersHtml}
  ${questionsHtml}
  ${suggestHtml}
  ${transcriptHtml}

  <div class="footer">由 EduPi 自动整理生成 · 音频与报告均受教师私有工作区保护，不自动外发家长</div>
</body>
</html>`;

  const { uri } = await Print.printToFileAsync({ html });
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(uri, {
      UTI: 'com.adobe.pdf',
      mimeType: 'application/pdf',
      dialogTitle: `分享课堂反馈报告：${input.lessonTitle}`,
    });
  } else {
    await Print.printAsync({ html });
  }
}
