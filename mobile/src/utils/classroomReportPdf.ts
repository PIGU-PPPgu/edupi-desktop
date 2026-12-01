// M58: Print-Grade Seewo-Depth A4 Classroom Intelligent Feedback Report PDF Exporter
// Embeds:
//   - 本校/集团课堂评价标准逐项达标卡（如 心动课堂3.0）
//   - 课程总览、语速指标、课堂时间分配与 PTA 教学过程模型
//   - SVG 思维图谱
//   - 学习金字塔 7 层与平均知识留存率 + 新课标核心素养 + 流程重构
//   - 提问有效性（布鲁姆 / 4MAT / IRE / 理答 5 分类 / 全量提问清单）
//   - 弗兰德斯 5 维互动对比表 + S-T / Rt-Ch 教学模式
//   - AI 润色课堂逐字稿（支持一键发微信 / AirPrint）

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

function safeNum(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function safeFixed(v: unknown, digits = 2, fallback = '0.00'): string {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n.toFixed(digits) : fallback;
}

function fmtMinSec(sec: number): string {
  const s = Math.max(0, Math.round(safeNum(sec, 0)));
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
  const ta = input.teachingAnalysis;
  const td = ta?.time_distribution;
  const sm = ta?.speech_metrics;
  const qa = ta?.question_analysis;
  const bt = ta?.behavior_timeline ?? [];
  const pta = ta?.pta_model ?? [];
  const lp = ta?.learning_pyramid;
  const ca = ta?.curriculum_alignment;
  const pr = ta?.process_reconstruction;
  const fl = ta?.flanders;
  const st = ta?.st_rt_ch;
  const stdEvals = ta?.standard_evaluations ?? [];
  const kps = input.knowledgePoints ?? [];
  const chapters = ta?.chapters ?? [];
  const suggestions = ta?.interaction_suggestions ?? [];

  const stdEvalHtml =
    stdEvals.length > 0
      ? stdEvals
          .map(
            (se) => `<div class="section">
          <h2>本校课堂评价标准评估：${escHtml(se.standard_name)}（${Math.round(safeNum(se.overall_score, 0))}分 · ${escHtml(se.overall_verdict || '')}）</h2>
          ${se.summary ? `<div class="summary">${escHtml(se.summary)}</div>` : ''}
          <table>
            <thead><tr><th style="width:120px;">评价维度</th><th style="width:68px;">得分</th><th style="width:36%;">实录原话依据</th><th>改进建议</th></tr></thead>
            <tbody>
              ${(Array.isArray(se.dimensions) ? se.dimensions : [])
                .map(
                  (d) =>
                    `<tr><td><strong>${escHtml(d.name)}</strong>${d.weight ? `<br/><span class="tag-sub">权重 ${safeNum(d.weight, 0)}</span>` : ''}</td><td><span class="tag">${Math.round(safeNum(d.score, 0))}分</span><br/><span class="tag-sub">${escHtml(d.status || '')}</span></td><td>${escHtml(d.evidence || '')}</td><td>${escHtml(d.suggestion || '')}</td></tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>`,
          )
          .join('')
      : '';

  const timeBarsHtml =
    bt.length > 0
      ? `<div class="bar-group">
          ${bt
            .map(
              (lane, i) =>
                `<div class="bar-row"><span class="bar-lbl">${escHtml(lane.label)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, Math.min(100, safeNum(lane.pct, 0)))}%;background:${['#10B981', '#0EA5E9', '#8B5CF6', '#F59E0B', '#6366F1'][i % 5]};"></div></div><span class="bar-val">${fmtMinSec(lane.sec)} (${safeNum(lane.pct, 0)}%)</span></div>`,
            )
            .join('')}
        </div>`
      : td
        ? `<div class="bar-group">
            <div class="bar-row"><span class="bar-lbl">教师讲授</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, Math.min(100, safeNum(td.teacher_pct, 0)))}%;background:#10B981;"></div></div><span class="bar-val">${fmtMinSec(td.teacher_sec)} (${safeNum(td.teacher_pct, 0)}%)</span></div>
            <div class="bar-row"><span class="bar-lbl">师生互动</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, Math.min(100, safeNum(td.interaction_pct, 0)))}%;background:#0EA5E9;"></div></div><span class="bar-val">${fmtMinSec(td.interaction_sec)} (${safeNum(td.interaction_pct, 0)}%)</span></div>
            <div class="bar-row"><span class="bar-lbl">安静思考</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, Math.min(100, safeNum(td.silence_pct, 0)))}%;background:#8B5CF6;"></div></div><span class="bar-val">${fmtMinSec(td.silence_sec)} (${safeNum(td.silence_pct, 0)}%)</span></div>
          </div>`
        : '';

  const ptaActive = pta.filter((p) => safeNum(p.sec, 0) > 0 || (Array.isArray(p.segments) && p.segments.length > 0));
  const ptaHtml =
    ptaActive.length > 0
      ? `<div class="section section-keep">
          <h2>PTA 教学过程模型</h2>
          <div class="bar-group">
            ${ptaActive
              .map(
                (p, i) =>
                  `<div class="bar-row"><span class="bar-lbl">${escHtml(p.label)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, Math.min(100, safeNum(p.pct, 0)))}%;background:${['#0EA5E9', '#10B981', '#8B5CF6', '#F59E0B', '#6366F1', '#14B8A6'][i % 6]};"></div></div><span class="bar-val">${fmtMinSec(p.sec)} (${safeNum(p.pct, 0)}%)</span></div>`,
              )
              .join('')}
          </div>
        </div>`
      : '';

  const pyramidHtml =
    lp && Array.isArray(lp.tiers) && lp.tiers.length > 0
      ? `<div class="section section-keep">
          <h2>学习行为分布与知识留存率（学习金字塔）</h2>
          <div class="kpi-row">
            <div class="kpi"><div class="kpi-k">被动学习</div><div class="kpi-v">${safeNum(lp.passive_pct, 0)}%</div></div>
            <div class="kpi"><div class="kpi-k">主动学习</div><div class="kpi-v">${safeNum(lp.active_pct, 0)}%</div></div>
            <div class="kpi"><div class="kpi-k">估算平均留存率</div><div class="kpi-v">${safeNum(lp.estimated_retention_pct, 0)}%</div></div>
          </div>
          <table><thead><tr><th>层级</th><th>学习方式</th><th>本节占比</th><th>理论留存率</th></tr></thead><tbody>
            ${lp.tiers
              .slice(0, 7)
              .map(
                (t) =>
                  `<tr><td>${t.kind === 'active' ? '主动学习' : '被动学习'}</td><td><strong>${escHtml(t.label)}</strong></td><td>${safeNum(t.pct, 0)}%</td><td>${safeNum(t.retention_rate, 0)}%</td></tr>`,
              )
              .join('')}
          </tbody></table>
          ${lp.comment ? `<p class="summary" style="margin-top:8px;">${escHtml(lp.comment)}</p>` : ''}
        </div>`
      : '';

  const curriculumHtml =
    (ca && ca.summary) || pr
      ? `<div class="section section-keep">
          <h2>${ca && ca.summary ? '新课标与核心素养落实' : '课堂流程重构评估'}${ca && ca.summary && pr ? ` · 流程重构（课前-课中：${escHtml(pr.pre_in_level || '')} / 课中-课后：${escHtml(pr.in_post_level || '')}）` : ''}</h2>
          ${ca && ca.summary ? `<div class="summary">${escHtml(ca.summary)}</div>` : ''}
          ${ca && Array.isArray(ca.suggestions) && ca.suggestions.length ? `<ul>${ca.suggestions.map((s) => `<li>${escHtml(s)}</li>`).join('')}</ul>` : ''}
          ${
            pr
              ? `<div class="note-card"><strong>课堂流程重构：课前-课中（${escHtml(pr.pre_in_level || '进阶')}） · 课中-课后（${escHtml(pr.in_post_level || '进阶')}）</strong>${pr.comment ? `<p>${escHtml(pr.comment)}</p>` : ''}${pr.suggestion ? `<p>改进建议：${escHtml(pr.suggestion)}</p>` : ''}</div>`
              : ''
          }
        </div>`
      : '';

  const flandersStHtml =
    fl || st
      ? `<div class="section section-keep">
          <h2>弗兰德斯 5 维互动与 S-T / Rt-Ch 教学模式</h2>
          ${
            fl
              ? `<table><thead><tr><th>启发/指导比(I/D)</th><th>学生稳态比(PSSR)</th><th>教学内容比(CCR)</th><th>学生发言比(PIR)</th><th>教师提问比(TQR)</th></tr></thead><tbody>
                  <tr><td><strong>${safeFixed(fl.id_ratio)}</strong> (常模3.14)</td><td><strong>${safeFixed(fl.pssr)}</strong> (常模0.83)</td><td><strong>${safeFixed(fl.ccr)}</strong> (常模0.85)</td><td><strong>${safeFixed(fl.pir)}</strong> (常模0.70)</td><td><strong>${safeFixed(fl.tqr)}</strong> (常模0.68)</td></tr>
                </tbody></table>
                ${fl.summary ? `<p class="summary" style="margin-top:8px;">${escHtml(fl.summary)}</p>` : ''}`
              : ''
          }
          ${
            st
              ? `<div class="note-card"><strong>S-T / Rt-Ch 模式判定：${escHtml(st.mode_label || '混合型')}（Rt = ${safeFixed(st.rt)}，Ch = ${safeFixed(st.ch)}）</strong><p>${escHtml(st.comment || '')}</p></div>`
              : ''
          }
        </div>`
      : '';

  const mindMapHtml =
    input.mindMap && Array.isArray(input.mindMap.branches) && input.mindMap.branches.length
      ? `<div class="section section-keep">
          <h2>本节思维图谱</h2>
          <div class="svg-box">${buildMindMapSvgMarkup(input.mindMap, { dark: false }).svg}</div>
        </div>`
      : '';

  const kpiHtml = sm
    ? `<div class="kpi-row">
        <div class="kpi"><div class="kpi-k">课程时长</div><div class="kpi-v">${Math.max(1, Math.round(safeNum(sm.duration_sec, 60) / 60))} 分钟</div></div>
        <div class="kpi"><div class="kpi-k">转写字数</div><div class="kpi-v">${Math.round(safeNum(sm.word_count, 0))} 字</div></div>
        <div class="kpi"><div class="kpi-k">平均语速</div><div class="kpi-v">${safeNum(sm.chars_per_sec, 0) > 0 ? safeNum(sm.chars_per_sec, 0) : '--'} 字/秒</div></div>
        <div class="kpi"><div class="kpi-k">教学模式</div><div class="kpi-v">${escHtml(st?.mode_label || td?.teaching_style || '混合型')}</div></div>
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
          <h2>课堂提问有效性清单（核心提问 ${qa.total_questions} 次 · 均分 ${qa.avg_effectiveness} 分）</h2>
          ${qa.summary ? `<p class="summary">${escHtml(qa.summary)}</p>` : ''}
          <table><thead><tr><th style="width:76px;">分类</th><th style="width:36%;">课堂原话提问</th><th style="width:26%;">点评</th><th>优化追问建议</th></tr></thead><tbody>
          ${qa.key_questions
            .map(
              (q) =>
                `<tr><td><span class="tag">${escHtml(q.bloom)}</span><br/><span class="tag-sub">${escHtml(q.four_mat)}${q.ire ? ` · ${escHtml(q.ire)}` : ''}</span></td><td>${q.time_label ? `<code>${escHtml(q.time_label)}</code> ` : ''}「${escHtml(q.quote)}」</td><td>${escHtml(q.evaluation)}</td><td>${escHtml(q.suggestion)}</td></tr>`,
            )
            .join('')}
          </tbody></table>
        </div>`
      : '';

  const suggestHtml =
    suggestions.length > 0
      ? `<div class="section">
          <h2>下节课互动与教学微调建议</h2>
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
  body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", sans-serif; color: #1F2937; font-size: 12px; line-height: 1.62; margin: 0; }
  .hero { background: linear-gradient(135deg, #0D6E4E 0%, #0B9B59 100%); color: #fff; padding: 20px 22px; border-radius: 14px; margin-bottom: 16px; }
  .hero-badge { font-size: 11px; opacity: 0.9; letter-spacing: 0.6px; margin-bottom: 6px; }
  .hero h1 { font-size: 19px; margin: 0 0 8px 0; line-height: 1.3; }
  .hero-meta { font-size: 11.5px; opacity: 0.92; }
  .section { margin-bottom: 16px; }
  .section-keep { page-break-inside: avoid; break-inside: avoid; }
  .page-break { page-break-before: always; break-before: page; page-break-inside: auto; }
  h2 { font-size: 14.5px; color: #0F172A; border-left: 4px solid #0B9B59; padding-left: 10px; margin: 0 0 9px 0; page-break-after: avoid; break-after: avoid; }
  .summary { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 11px 13px; margin: 0 0 10px 0; }
  .kpi-row { display: flex; gap: 9px; margin-bottom: 10px; }
  .kpi { flex: 1; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 9px 11px; }
  .kpi-k { font-size: 10.5px; color: #64748B; }
  .kpi-v { font-size: 14.5px; font-weight: 700; color: #0F172A; margin-top: 2px; }
  .bar-group { display: flex; flex-direction: column; gap: 7px; }
  .bar-row { display: flex; align-items: center; gap: 9px; }
  .bar-lbl { width: 66px; font-weight: 600; font-size: 11.5px; }
  .bar-track { flex: 1; height: 9px; background: #EEF2F6; border-radius: 6px; overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 6px; }
  .bar-val { width: 105px; text-align: right; font-size: 11px; color: #475569; }
  .svg-box { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; padding: 10px; text-align: center; }
  .kp-grid { display: flex; flex-wrap: wrap; gap: 9px; }
  .kp-card { width: calc(50% - 4.5px); box-sizing: border-box; background: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 10px; padding: 9px 11px; page-break-inside: avoid; break-inside: avoid; }
  .kp-title { font-weight: 700; color: #14532D; margin-bottom: 3px; }
  .kp-desc { font-size: 11px; color: #374151; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  tr { page-break-inside: avoid; break-inside: avoid; }
  th, td { border: 1px solid #E2E8F0; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #F8FAFC; font-weight: 700; color: #334155; }
  .tag { display: inline-block; background: #E7F7EE; color: #0B9B59; padding: 1px 6px; border-radius: 6px; font-weight: 600; font-size: 10px; }
  .tag-sub { display: inline-block; color: #64748B; font-size: 9.5px; margin-top: 2px; }
  .note-card { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 9px 11px; margin-bottom: 8px; page-break-inside: avoid; break-inside: avoid; }
  .note-card p { margin: 4px 0 0 0; color: #475569; }
  ul { margin: 4px 0 8px 18px; padding: 0; }
  li { margin-bottom: 4px; color: #334155; }
  .transcript { background: #FAFAFA; border: 1px solid #E5E7EB; border-radius: 10px; padding: 11px 13px; font-size: 11px; line-height: 1.72; color: #374151; }
  .footer { margin-top: 18px; text-align: center; font-size: 10px; color: #94A3B8; }
</style>
</head>
<body>
  <div class="hero">
    <div class="hero-badge">EduPi 课堂实录全维度智能反馈报告 · 仅教师内部教研使用</div>
    <h1>《${escHtml(input.lessonTitle)}》</h1>
    <div class="hero-meta">
      ${[input.className, input.subject, input.recordedAtLabel, `时长 ${fmtMinSec(input.durationSec)}`]
        .filter((x): x is string => Boolean(x))
        .map(escHtml)
        .join(' · ')}
    </div>
  </div>

  ${stdEvalHtml}

  <div class="section">
    <h2>课程总览与课堂节奏</h2>
    <div class="summary">${escHtml(input.narrativeSummary || '本节课堂已完成自动转写、润色与全维度结构化分析。')}</div>
    ${kpiHtml}
    ${timeBarsHtml}
  </div>

  ${ptaHtml}
  ${mindMapHtml}
  ${pyramidHtml}
  ${curriculumHtml}
  ${kpHtml}
  ${chaptersHtml}
  ${questionsHtml}
  ${flandersStHtml}
  ${suggestHtml}
  ${transcriptHtml}

  <div class="footer">由 EduPi 自动整理生成 · 所有指标均源自真实音频与逐字稿 · 仅限教师私有工作区查阅</div>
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
