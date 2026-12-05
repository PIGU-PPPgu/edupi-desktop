// M59: EduPi Customizable A4 Classroom Feedback Report PDF & Text Exporter
// Supports teacher-controlled module toggles, presets, multi-level standard sub-indicator score tables,
// and 4 transcript modes (none / polished / raw / both).

import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import type {
  ClassroomKnowledgePoint,
  ClassroomMindMapData,
  ClassroomTeachingAnalysis,
} from '@/api';
import { buildMindMapSvgMarkup } from '@/components/ClassroomMindMap';

export type TranscriptExportMode = 'none' | 'polished' | 'raw' | 'both';

export interface ClassroomExportOptions {
  includeOverviewAndKp: boolean;
  includeStandards: boolean;
  includeStandardSubDetails: boolean;
  includeTimeAndPta: boolean;
  includeMindMap: boolean;
  includePyramidAndCurriculum: boolean;
  includeQuestions: boolean;
  includeInteractionModels: boolean;
  includeSuggestions: boolean;
  transcriptMode: TranscriptExportMode;
}

export const EXPORT_PRESET_FULL: ClassroomExportOptions = {
  includeOverviewAndKp: true,
  includeStandards: true,
  includeStandardSubDetails: true,
  includeTimeAndPta: true,
  includeMindMap: true,
  includePyramidAndCurriculum: true,
  includeQuestions: true,
  includeInteractionModels: true,
  includeSuggestions: true,
  transcriptMode: 'polished',
};

export const EXPORT_PRESET_COMPACT: ClassroomExportOptions = {
  includeOverviewAndKp: true,
  includeStandards: true,
  includeStandardSubDetails: true,
  includeTimeAndPta: false,
  includeMindMap: true,
  includePyramidAndCurriculum: false,
  includeQuestions: false,
  includeInteractionModels: false,
  includeSuggestions: true,
  transcriptMode: 'none',
};

export const EXPORT_PRESET_STANDARDS_ONLY: ClassroomExportOptions = {
  includeOverviewAndKp: true,
  includeStandards: true,
  includeStandardSubDetails: true,
  includeTimeAndPta: false,
  includeMindMap: false,
  includePyramidAndCurriculum: false,
  includeQuestions: false,
  includeInteractionModels: false,
  includeSuggestions: true,
  transcriptMode: 'none',
};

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
  options?: Partial<ClassroomExportOptions>;
}

function resolveOptions(partial?: Partial<ClassroomExportOptions>): ClassroomExportOptions {
  return { ...EXPORT_PRESET_FULL, ...(partial ?? {}) };
}

/** Build plain-text summary matching the exact same export toggles for WeChat / Notes sharing */
export function buildClassroomTextExport(input: ClassroomPdfExportInput): string {
  const opts = resolveOptions(input.options);
  const ta = input.teachingAnalysis;
  const stdEvals = ta?.standard_evaluations ?? [];
  const kps = input.knowledgePoints ?? [];
  const suggestions = ta?.interaction_suggestions ?? [];
  const qa = ta?.question_analysis;
  const mm = input.mindMap;

  const blocks: string[] = [
    `《${input.lessonTitle}》课堂实录反馈`,
    [input.className, input.subject, input.recordedAtLabel, `时长 ${fmtMinSec(input.durationSec)}`]
      .filter(Boolean)
      .join(' · '),
  ];

  if (opts.includeOverviewAndKp) {
    if (input.narrativeSummary) {
      blocks.push(`\n【课程总览】\n${input.narrativeSummary}`);
    }
    if (kps.length > 0) {
      blocks.push(`\n【核心知识点】\n${kps.map((k) => `• ${k.title}：${k.desc}`).join('\n')}`);
    }
    const chapters = ta?.chapters ?? [];
    if (chapters.length > 0) {
      blocks.push(
        `\n【教学流程脉络】\n${chapters.map((c) => `• [${c.time_label}] ${c.title}：${c.summary}`).join('\n')}`,
      );
    }
  }

  if (opts.includeStandards && stdEvals.length > 0) {
    for (const se of stdEvals) {
      const lines = [
        `\n【校本评价标准：${se.standard_name}（${Math.round(safeNum(se.overall_score, 0))}分 · ${se.overall_verdict || ''}）】`,
      ];
      if (se.summary) lines.push(se.summary);
      for (const d of se.dimensions || []) {
        const lv = d.level ? ` · ${d.level}` : '';
        lines.push(`• ${d.name}（${Math.round(safeNum(d.score, 0))}分${lv} · ${d.status}）：${d.evidence}`);
        if (opts.includeStandardSubDetails && Array.isArray(d.sub_scores) && d.sub_scores.length > 0) {
          for (const ss of d.sub_scores) {
            const pfx = ss.code ? `${ss.code} ` : '';
            const slv = ss.level ? ` · ${ss.level}` : '';
            lines.push(`  - ${pfx}${ss.name}（${Math.round(safeNum(ss.score, 0))}分${slv}）：${ss.evidence}`);
          }
        }
      }
      blocks.push(lines.join('\n'));
    }
  }

  if (opts.includeTimeAndPta) {
    const bt = ta?.behavior_timeline ?? [];
    const td = ta?.time_distribution;
    const ptaActive = (ta?.pta_model ?? []).filter((p) => safeNum(p.sec, 0) > 0);
    const timeLines: string[] = [];
    if (bt.length > 0) {
      timeLines.push(...bt.map((l) => `• ${l.label}：${fmtMinSec(l.sec)}（${safeNum(l.pct, 0)}%）`));
    } else if (td) {
      timeLines.push(
        `• 教师讲授：${fmtMinSec(td.teacher_sec)}（${safeNum(td.teacher_pct, 0)}%）`,
        `• 师生互动：${fmtMinSec(td.interaction_sec)}（${safeNum(td.interaction_pct, 0)}%）`,
        `• 思考留白：${fmtMinSec(td.silence_sec)}（${safeNum(td.silence_pct, 0)}%）`,
      );
    }
    if (ptaActive.length > 0) {
      timeLines.push(`• PTA 活动：${ptaActive.map((p) => `${p.label} ${safeNum(p.pct, 0)}%`).join(' / ')}`);
    }
    if (timeLines.length > 0) {
      blocks.push(`\n【课堂时间脉络与 PTA 过程】\n${timeLines.join('\n')}`);
    }
  }

  if (opts.includeMindMap && mm?.branches?.length) {
    blocks.push(
      [
        `\n【思维图谱：${mm.root}】`,
        ...mm.branches.map((b) => `• ${b.title}：${(b.children || []).join(' / ')}`),
      ].join('\n'),
    );
  }

  if (opts.includePyramidAndCurriculum) {
    const lp = ta?.learning_pyramid;
    const ca = ta?.curriculum_alignment;
    const pr = ta?.process_reconstruction;
    const pcLines: string[] = [];
    if (lp) {
      pcLines.push(
        `• 学习投入：被动接收 ${safeNum(lp.passive_pct, 0)}% · 主动建构 ${safeNum(lp.active_pct, 0)}% · 估算知识留存率 ${safeNum(lp.estimated_retention_pct, 0)}%`,
      );
      if (lp.comment) pcLines.push(`  ${lp.comment}`);
    }
    if (ca?.summary) {
      pcLines.push(`• 新课标与核心素养：${ca.summary}`);
    }
    if (pr) {
      pcLines.push(
        `• 流程重构：课前→课中（${pr.pre_in_level}） · 课中→课后（${pr.in_post_level}）${pr.comment ? ` — ${pr.comment}` : ''}`,
      );
    }
    if (pcLines.length > 0) {
      blocks.push(`\n【学习留存、新课标与流程重构】\n${pcLines.join('\n')}`);
    }
  }

  if (opts.includeQuestions && qa?.key_questions?.length) {
    blocks.push(
      [
        `\n【关键提问摘录（共 ${qa.total_questions || qa.key_questions.length} 次 · 均分 ${qa.avg_effectiveness || 0} 分）】`,
        ...qa.key_questions.slice(0, 8).map(
          (q) => `• ${q.time_label ? `[${q.time_label}] ` : ''}「${q.quote}」（${q.bloom}/${q.four_mat}）${q.suggestion ? ` → 建议：${q.suggestion}` : ''}`,
        ),
      ].join('\n'),
    );
  }

  if (opts.includeInteractionModels) {
    const fl = ta?.flanders;
    const st = ta?.st_rt_ch;
    const mLines: string[] = [];
    if (fl) {
      mLines.push(
        `• 弗兰德斯 5 维：I/D=${safeFixed(fl.id_ratio)} · PSSR=${safeFixed(fl.pssr)} · CCR=${safeFixed(fl.ccr)} · PIR=${safeFixed(fl.pir)} · TQR=${safeFixed(fl.tqr)}`,
      );
      if (fl.summary) mLines.push(`  ${fl.summary}`);
    }
    if (st) {
      mLines.push(
        `• S-T / Rt-Ch 模式：${st.mode_label || '混合型'}（Rt=${safeFixed(st.rt)}，Ch=${safeFixed(st.ch)}）${st.comment ? ` — ${st.comment}` : ''}`,
      );
    }
    if (mLines.length > 0) {
      blocks.push(`\n【弗兰德斯与 S-T / Rt-Ch 互动模型】\n${mLines.join('\n')}`);
    }
  }

  if (opts.includeSuggestions && suggestions.length > 0) {
    blocks.push(
      `\n【下节课优化建议】\n${suggestions.map((s, i) => `${i + 1}. ${s.title}：${s.suggestion}`).join('\n')}`,
    );
  }

  const polished = (input.polishedTranscript || '').trim();
  const raw = (input.rawTranscript || '').trim();
  if (opts.transcriptMode === 'polished' && (polished || raw)) {
    blocks.push(`\n【AI 润色逐字稿】\n${polished || raw}`);
  } else if (opts.transcriptMode === 'raw' && raw) {
    blocks.push(`\n【原始转写逐字稿】\n${raw}`);
  } else if (opts.transcriptMode === 'both') {
    if (polished) blocks.push(`\n【AI 润色逐字稿】\n${polished}`);
    if (raw) blocks.push(`\n【原始转写逐字稿】\n${raw}`);
  }

  return blocks.filter(Boolean).join('\n');
}

export async function exportClassroomFeedbackPdf(input: ClassroomPdfExportInput): Promise<void> {
  const opts = resolveOptions(input.options);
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
    opts.includeStandards && stdEvals.length > 0
      ? stdEvals
          .map(
            (se) => `<div class="section">
          <h2>校本课堂评价标准评估：${escHtml(se.standard_name)}（${Math.round(safeNum(se.overall_score, 0))}分 · ${escHtml(se.overall_verdict || '')}）</h2>
          ${se.summary ? `<div class="summary">${escHtml(se.summary)}</div>` : ''}
          <table>
            <thead><tr><th style="width:136px;">评价维度 / 细项</th><th style="width:76px;">得分 / 等级</th><th style="width:35%;">实录原话依据</th><th>改进建议</th></tr></thead>
            <tbody>
              ${(Array.isArray(se.dimensions) ? se.dimensions : [])
                .map((d) => {
                  const parentRow = `<tr class="dim-parent"><td><strong>${escHtml(d.name)}</strong>${d.weight ? `<br/><span class="tag-sub">权重 ${safeNum(d.weight, 0)}</span>` : ''}</td><td><span class="tag">${Math.round(safeNum(d.score, 0))}分</span><br/><span class="tag-sub">${escHtml(d.level || d.status || '')}</span></td><td>${escHtml(d.evidence || '')}</td><td>${escHtml(d.suggestion || '')}</td></tr>`;
                  const subRows =
                    opts.includeStandardSubDetails && Array.isArray(d.sub_scores) && d.sub_scores.length > 0
                      ? d.sub_scores
                          .map(
                            (ss) =>
                              `<tr class="dim-sub"><td style="padding-left:18px;">↳ ${ss.code ? `<strong>${escHtml(ss.code)}</strong> ` : ''}${escHtml(ss.name)}${ss.weight ? ` <span class="tag-sub">(权${safeNum(ss.weight, 0)})</span>` : ''}</td><td><strong>${Math.round(safeNum(ss.score, 0))}分</strong><br/><span class="tag-sub">${escHtml(ss.level || ss.status || '')}</span></td><td>${escHtml(ss.evidence || '')}</td><td>${escHtml(ss.suggestion || '')}</td></tr>`,
                          )
                          .join('')
                      : '';
                  return parentRow + subRows;
                })
                .join('')}
            </tbody>
          </table>
        </div>`,
          )
          .join('')
      : '';

  const barPalette = ['#3D5A80', '#2E6F5E', '#C68B2C', '#6E5A8A', '#3A7D8C', '#C45A3B'];

  const timeBarsHtml =
    opts.includeTimeAndPta && bt.length > 0
      ? `<div class="bar-group">
          ${bt
            .map(
              (lane, i) =>
                `<div class="bar-row"><span class="bar-lbl">${escHtml(lane.label)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, Math.min(100, safeNum(lane.pct, 0)))}%;background:${barPalette[i % barPalette.length]};"></div></div><span class="bar-val">${fmtMinSec(lane.sec)} (${safeNum(lane.pct, 0)}%)</span></div>`,
            )
            .join('')}
        </div>`
      : opts.includeTimeAndPta && td
        ? `<div class="bar-group">
            <div class="bar-row"><span class="bar-lbl">教师讲授</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, Math.min(100, safeNum(td.teacher_pct, 0)))}%;background:#3D5A80;"></div></div><span class="bar-val">${fmtMinSec(td.teacher_sec)} (${safeNum(td.teacher_pct, 0)}%)</span></div>
            <div class="bar-row"><span class="bar-lbl">师生互动</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, Math.min(100, safeNum(td.interaction_pct, 0)))}%;background:#2E6F5E;"></div></div><span class="bar-val">${fmtMinSec(td.interaction_sec)} (${safeNum(td.interaction_pct, 0)}%)</span></div>
            <div class="bar-row"><span class="bar-lbl">思考留白</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, Math.min(100, safeNum(td.silence_pct, 0)))}%;background:#C68B2C;"></div></div><span class="bar-val">${fmtMinSec(td.silence_sec)} (${safeNum(td.silence_pct, 0)}%)</span></div>
          </div>`
        : '';

  const ptaActive = pta.filter((p) => safeNum(p.sec, 0) > 0 || (Array.isArray(p.segments) && p.segments.length > 0));
  const ptaHtml =
    opts.includeTimeAndPta && ptaActive.length > 0
      ? `<div class="section section-keep">
          <h2>PTA 教学过程轨迹</h2>
          <div class="bar-group">
            ${ptaActive
              .map(
                (p, i) =>
                  `<div class="bar-row"><span class="bar-lbl">${escHtml(p.label)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, Math.min(100, safeNum(p.pct, 0)))}%;background:${barPalette[i % barPalette.length]};"></div></div><span class="bar-val">${fmtMinSec(p.sec)} (${safeNum(p.pct, 0)}%)</span></div>`,
              )
              .join('')}
          </div>
        </div>`
      : '';

  const pyramidHtml =
    opts.includePyramidAndCurriculum && lp && Array.isArray(lp.tiers) && lp.tiers.length > 0
      ? `<div class="section section-keep">
          <h2>学习投入分布与知识留存率</h2>
          <div class="kpi-row">
            <div class="kpi"><div class="kpi-k">被动接收占比</div><div class="kpi-v">${safeNum(lp.passive_pct, 0)}%</div></div>
            <div class="kpi"><div class="kpi-k">主动建构占比</div><div class="kpi-v">${safeNum(lp.active_pct, 0)}%</div></div>
            <div class="kpi"><div class="kpi-k">估算平均留存率</div><div class="kpi-v">${safeNum(lp.estimated_retention_pct, 0)}%</div></div>
          </div>
          <table><thead><tr><th>层级</th><th>学习方式</th><th>本节占比</th><th>理论留存率</th></tr></thead><tbody>
            ${lp.tiers
              .slice(0, 7)
              .map(
                (t) =>
                  `<tr><td>${t.kind === 'active' ? '主动建构' : '被动接收'}</td><td><strong>${escHtml(t.label)}</strong></td><td>${safeNum(t.pct, 0)}%</td><td>${safeNum(t.retention_rate, 0)}%</td></tr>`,
              )
              .join('')}
          </tbody></table>
          ${lp.comment ? `<p class="summary" style="margin-top:8px;">${escHtml(lp.comment)}</p>` : ''}
        </div>`
      : '';

  const curriculumHtml =
    opts.includePyramidAndCurriculum && ((ca && ca.summary) || pr)
      ? `<div class="section section-keep">
          <h2>${ca && ca.summary ? '新课标与核心素养落实' : '课堂流程重构评估'}${ca && ca.summary && pr ? ` · 流程重构（课前-课中：${escHtml(pr.pre_in_level || '')} / 课中-课后：${escHtml(pr.in_post_level || '')}）` : ''}</h2>
          ${ca && ca.summary ? `<div class="summary">${escHtml(ca.summary)}</div>` : ''}
          ${ca && Array.isArray(ca.suggestions) && ca.suggestions.length ? `<ul>${ca.suggestions.map((s) => `<li>${escHtml(s)}</li>`).join('')}</ul>` : ''}
          ${
            pr
              ? `<div class="note-card"><strong>课堂流程重构：课前→课中（${escHtml(pr.pre_in_level || '进阶')}） · 课中→课后（${escHtml(pr.in_post_level || '进阶')}）</strong>${pr.comment ? `<p>${escHtml(pr.comment)}</p>` : ''}${pr.suggestion ? `<p>改进建议：${escHtml(pr.suggestion)}</p>` : ''}</div>`
              : ''
          }
        </div>`
      : '';

  const flandersStHtml =
    opts.includeInteractionModels && (fl || st)
      ? `<div class="section section-keep">
          <h2>弗兰德斯 5 维互动常模与 S-T / Rt-Ch 教学模式</h2>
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
    opts.includeMindMap && input.mindMap && Array.isArray(input.mindMap.branches) && input.mindMap.branches.length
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

  const overviewSectionHtml =
    opts.includeOverviewAndKp || (opts.includeTimeAndPta && Boolean(timeBarsHtml))
      ? `<div class="section">
          <h2>${opts.includeOverviewAndKp ? '课程总览与课堂节奏' : '课堂时间脉络'}</h2>
          ${opts.includeOverviewAndKp ? `<div class="summary">${escHtml(input.narrativeSummary || '本节课堂已完成自动转写、润色与结构化教学分析。')}</div>` : ''}
          ${opts.includeOverviewAndKp ? kpiHtml : ''}
          ${timeBarsHtml}
        </div>`
      : '';

  const kpHtml =
    opts.includeOverviewAndKp && kps.length > 0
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
    opts.includeOverviewAndKp && chapters.length > 0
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
    opts.includeQuestions && qa && (qa.key_questions?.length ?? 0) > 0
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
    opts.includeSuggestions && suggestions.length > 0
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

  const polishedBody = (input.polishedTranscript || '').trim();
  const rawBody = (input.rawTranscript || '').trim();
  let transcriptHtml = '';
  if (opts.transcriptMode === 'polished') {
    const body = polishedBody || rawBody;
    if (body) {
      transcriptHtml = `<div class="section page-break">
        <h2>附录：AI 润色课堂逐字稿</h2>
        <div class="transcript">${escHtml(body).replace(/\n/g, '<br/>')}</div>
      </div>`;
    }
  } else if (opts.transcriptMode === 'raw' && rawBody) {
    transcriptHtml = `<div class="section page-break">
      <h2>附录：原始课堂转写逐字稿</h2>
      <div class="transcript">${escHtml(rawBody).replace(/\n/g, '<br/>')}</div>
    </div>`;
  } else if (opts.transcriptMode === 'both') {
    const parts: string[] = [];
    if (polishedBody) {
      parts.push(`<div class="section page-break">
        <h2>附录一：AI 润色课堂逐字稿</h2>
        <div class="transcript">${escHtml(polishedBody).replace(/\n/g, '<br/>')}</div>
      </div>`);
    }
    if (rawBody) {
      parts.push(`<div class="section page-break">
        <h2>${polishedBody ? '附录二：原始课堂转写逐字稿' : '附录：原始课堂转写逐字稿'}</h2>
        <div class="transcript">${escHtml(rawBody).replace(/\n/g, '<br/>')}</div>
      </div>`);
    }
    transcriptHtml = parts.join('');
  }

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4; margin: 16mm 14mm; }
  body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", sans-serif; color: #26231F; font-size: 12px; line-height: 1.62; margin: 0; background: #FFFFFF; }
  .hero { background: linear-gradient(135deg, #2D3B4E 0%, #3E5368 100%); color: #FAF7F2; padding: 20px 22px; border-radius: 12px; margin-bottom: 16px; border-bottom: 4px solid #C45A3B; }
  .hero-badge { font-size: 10.5px; opacity: 0.88; letter-spacing: 0.6px; margin-bottom: 6px; }
  .hero h1 { font-size: 19px; margin: 0 0 8px 0; line-height: 1.3; }
  .hero-meta { font-size: 11.5px; opacity: 0.92; }
  .section { margin-bottom: 16px; }
  .section-keep { page-break-inside: avoid; break-inside: avoid; }
  .page-break { page-break-before: always; break-before: page; page-break-inside: auto; }
  h2 { font-size: 14.5px; color: #26231F; border-left: 4px solid #C45A3B; padding-left: 10px; margin: 0 0 9px 0; page-break-after: avoid; break-after: avoid; }
  .summary { background: #FAF7F2; border: 1px solid #E8E1D5; border-radius: 9px; padding: 11px 13px; margin: 0 0 10px 0; }
  .kpi-row { display: flex; gap: 9px; margin-bottom: 10px; }
  .kpi { flex: 1; background: #FAF7F2; border: 1px solid #E8E1D5; border-radius: 9px; padding: 9px 11px; }
  .kpi-k { font-size: 10.5px; color: #787066; }
  .kpi-v { font-size: 14.5px; font-weight: 700; color: #26231F; margin-top: 2px; }
  .bar-group { display: flex; flex-direction: column; gap: 7px; }
  .bar-row { display: flex; align-items: center; gap: 9px; }
  .bar-lbl { width: 66px; font-weight: 600; font-size: 11.5px; }
  .bar-track { flex: 1; height: 9px; background: #EAE4D8; border-radius: 5px; overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 5px; }
  .bar-val { width: 105px; text-align: right; font-size: 11px; color: #57524B; }
  .svg-box { background: #FFFFFF; border: 1px solid #E8E1D5; border-radius: 10px; padding: 10px; text-align: center; }
  .kp-grid { display: flex; flex-wrap: wrap; gap: 9px; }
  .kp-card { width: calc(50% - 4.5px); box-sizing: border-box; background: #F3F8F5; border: 1px solid #C8E2D7; border-radius: 9px; padding: 9px 11px; page-break-inside: avoid; break-inside: avoid; }
  .kp-title { font-weight: 700; color: #225447; margin-bottom: 3px; }
  .kp-desc { font-size: 11px; color: #3D3A34; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  tr { page-break-inside: avoid; break-inside: avoid; }
  th, td { border: 1px solid #E5DFD3; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #FAF7F2; font-weight: 700; color: #3D3A34; }
  tr.dim-parent td { background: #FCFBF8; }
  tr.dim-sub td { background: #FFFFFF; font-size: 10.5px; color: #4A463F; }
  .tag { display: inline-block; background: #EEF6F2; color: #2E6F5E; padding: 1px 6px; border-radius: 5px; font-weight: 700; font-size: 10px; }
  .tag-sub { display: inline-block; color: #787066; font-size: 9.5px; margin-top: 2px; }
  .note-card { background: #FAF7F2; border: 1px solid #E8E1D5; border-radius: 9px; padding: 9px 11px; margin-bottom: 8px; page-break-inside: avoid; break-inside: avoid; }
  .note-card p { margin: 4px 0 0 0; color: #57524B; }
  ul { margin: 4px 0 8px 18px; padding: 0; }
  li { margin-bottom: 4px; color: #3D3A34; }
  .transcript { background: #FAF9F6; border: 1px solid #E8E1D5; border-radius: 9px; padding: 11px 13px; font-size: 11px; line-height: 1.72; color: #3D3A34; }
  .footer { margin-top: 18px; text-align: center; font-size: 10px; color: #8C857A; }
</style>
</head>
<body>
  <div class="hero">
    <div class="hero-badge">EduPi 课堂实录智能教研报告 · 仅教师内部教研使用</div>
    <h1>《${escHtml(input.lessonTitle)}》</h1>
    <div class="hero-meta">
      ${[input.className, input.subject, input.recordedAtLabel, `时长 ${fmtMinSec(input.durationSec)}`]
        .filter((x): x is string => Boolean(x))
        .map(escHtml)
        .join(' · ')}
    </div>
  </div>

  ${stdEvalHtml}
  ${overviewSectionHtml}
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
      dialogTitle: `分享课堂教研报告：${input.lessonTitle}`,
    });
  } else {
    await Print.printAsync({ html });
  }
}
