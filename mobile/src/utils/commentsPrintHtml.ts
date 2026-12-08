/**
 * M84-C: Pure A4 Print HTML builder for full-class final student comments PDF export.
 * Runtime-agnostic (React Native / Expo Print + Node 24 native TS unit testing).
 */

export interface CommentPdfStudentInput {
  name: string;
  studentId?: string | null;
  comment: string;
  approved?: boolean;
  richness?: string;
}

export interface BuildCommentsClassPrintHtmlParams {
  className: string;
  students: CommentPdfStudentInput[];
  onlyApproved?: boolean;
  generatedAtLabel?: string;
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildCommentsClassPrintHtml(
  params: BuildCommentsClassPrintHtmlParams,
): { html: string; includedCount: number; approvedCount: number } {
  const cls = String(params.className || '班级').trim() || '班级';
  const rawList = Array.isArray(params.students) ? params.students : [];
  const filtered = params.onlyApproved
    ? rawList.filter((s) => s.approved === true && String(s.comment || '').trim().length > 0)
    : rawList.filter((s) => String(s.comment || '').trim().length > 0);

  const approvedCount = filtered.filter((s) => s.approved === true).length;
  const dateLabel =
    params.generatedAtLabel ||
    new Date().toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });

  const cardsHtml = filtered
    .map((stu, idx) => {
      const cleanComment = String(stu.comment || '').trim();
      const charCount = cleanComment.length;
      const badge = stu.approved
        ? '<span class="badge badge-ok">已定稿</span>'
        : '<span class="badge badge-draft">草稿</span>';
      const idMeta = stu.studentId ? ` · 学号 ${escapeHtml(stu.studentId)}` : '';
      return `
      <article class="card">
        <div class="card-head">
          <div class="stu-name">${idx + 1}. ${escapeHtml(stu.name)}${idMeta}</div>
          <div class="meta-right">
            ${badge}
            <span class="chars">${charCount} 字</span>
          </div>
        </div>
        <p class="comment-body">${escapeHtml(cleanComment).replace(/\n+/g, '<br/>')}</p>
      </article>`;
    })
    .join('\n');

  const emptyBlock =
    filtered.length === 0
      ? '<p class="empty">当前筛选条件下暂无可导出的评语。</p>'
      : cardsHtml;

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(cls)} 期末评语汇总</title>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    color: #18181b;
    font-size: 13px;
    line-height: 1.72;
    margin: 0;
  }
  .doc-header {
    border-bottom: 1.5px solid #18181b;
    padding-bottom: 8px;
    margin-bottom: 14px;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
  }
  .doc-title {
    font-size: 19px;
    font-weight: 700;
    margin: 0;
  }
  .doc-meta {
    font-size: 11px;
    color: #52525b;
  }
  .grid {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .card {
    border: 1px solid #d4d4d8;
    border-radius: 6px;
    padding: 10px 12px;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .card-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 6px;
    gap: 8px;
  }
  .stu-name {
    font-size: 14px;
    font-weight: 700;
    color: #09090b;
  }
  .meta-right {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .badge {
    font-size: 10px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 999px;
  }
  .badge-ok {
    background: #ecfdf5;
    color: #047857;
    border: 1px solid #a7f3d0;
  }
  .badge-draft {
    background: #f4f4f5;
    color: #52525b;
    border: 1px solid #d4d4d8;
  }
  .chars {
    font-size: 11px;
    color: #71717a;
  }
  .comment-body {
    margin: 0;
    color: #27272a;
    text-align: justify;
  }
  .empty {
    color: #71717a;
    text-align: center;
    padding: 24px 0;
  }
  .doc-footer {
    margin-top: 18px;
    padding-top: 8px;
    border-top: 1px solid #e4e4e7;
    font-size: 10px;
    color: #71717a;
    text-align: right;
  }
</style>
</head>
<body>
  <header class="doc-header">
    <h1 class="doc-title">${escapeHtml(cls)} · 学生评语汇总</h1>
    <div class="doc-meta">共 ${filtered.length} 人（已定稿 ${approvedCount} 人） · ${escapeHtml(dateLabel)}</div>
  </header>
  <main class="grid">
    ${emptyBlock}
  </main>
  <footer class="doc-footer">由 EduPi 班务助手导出（仅教师审校与打印使用，不会自动外发） · ${escapeHtml(dateLabel)}</footer>
</body>
</html>`;

  return { html, includedCount: filtered.length, approvedCount };
}
