import type { ParentTalkBrief } from '@/api';

/**
 * M86-B: Pure deterministic Markdown formatter for the 10-second Parent-Talk Brief,
 * feeding A4 PDF export (`exportArtifactPdfAndShare`) with clean print hierarchy.
 */
export function buildParentTalkBriefMarkdown(brief: ParentTalkBrief): string {
  const lines: string[] = [];
  const clsPart = brief.class_name ? ` · ${brief.class_name}` : '';
  lines.push(`# ${brief.student_name}${clsPart} · 家长谈话速览`);
  lines.push(`> 统计窗口：近 ${brief.window_days} 天 · ${brief.headline}`);
  lines.push('');

  lines.push('## 核心指标一览');
  lines.push('| 闪光表现 | 关注/请假 | 积分净值 | 值日参与 | 历史家校沟通 |');
  lines.push('| --- | --- | --- | --- | --- |');
  const netStr =
    brief.metrics.points_net > 0
      ? `+${brief.metrics.points_net}`
      : `${brief.metrics.points_net}`;
  lines.push(
    `| ${brief.strengths.length} 条 | ${brief.metrics.concern_count + brief.metrics.leave_count} 条 | ${netStr} 分 | ${brief.metrics.duty_count} 次 | ${brief.metrics.prior_parent_talks} 次 |`,
  );
  lines.push('');

  lines.push('## 先扬后抑 · 三步谈话提纲');
  for (const sec of brief.outline) {
    lines.push(`### ${sec.heading}`);
    for (const b of sec.bullets) {
      lines.push(`- ${b}`);
    }
    lines.push('');
  }

  if (brief.weak_points.length > 0) {
    lines.push('## 学情薄弱关注点');
    for (const wp of brief.weak_points) {
      lines.push(`- ${wp}`);
    }
    lines.push('');
  }

  if (brief.drafts.length > 0) {
    lines.push('## 参考沟通草稿（仅作参考，不自动发送）');
    for (const d of brief.drafts) {
      lines.push(`**${d.title}**`);
      lines.push(`> ${d.body}`);
      lines.push('');
    }
  }

  if (brief.prior_talks.length > 0) {
    lines.push('## 历史家校沟通衔接');
    for (const pt of brief.prior_talks) {
      lines.push(`- **${pt.date}**：${pt.summary}`);
    }
    lines.push('');
  }

  lines.push(`---`);
  lines.push(`建议复查日期：${brief.suggested_followup_date}（${brief.suggested_followup_title}）`);
  return lines.join('\n');
}
