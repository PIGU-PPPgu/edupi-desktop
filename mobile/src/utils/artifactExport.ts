import { File as ExpoFile, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Share } from 'react-native';

export {
  buildCommentsClassPrintHtml,
  type BuildCommentsClassPrintHtmlParams,
  type CommentPdfStudentInput,
} from './commentsPrintHtml';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInlineMarkdown(line: string): string {
  let out = escapeHtml(line);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return out;
}

/**
 * Converts Chinese teaching Markdown (lesson plans, quizzes, tables, checklists)
 * into clean print-grade A4 HTML ready for PDF export, WeChat sharing, or AirPrint.
 */
export function buildArtifactPrintHtml(params: {
  title: string;
  markdown: string;
  subtitle?: string;
}): string {
  const lines = (params.markdown || '').replace(/\r\n/g, '\n').split('\n');
  const htmlParts: string[] = [];
  let inUl = false;
  let inOl = false;
  let inCode = false;
  let codeLines: string[] = [];
  let tableRows: string[][] = [];

  const closeLists = () => {
    if (inUl) {
      htmlParts.push('</ul>');
      inUl = false;
    }
    if (inOl) {
      htmlParts.push('</ol>');
      inOl = false;
    }
  };

  const flushTable = () => {
    if (tableRows.length === 0) return;
    htmlParts.push('<table>');
    tableRows.forEach((cells, rowIdx) => {
      if (rowIdx === 1 && cells.every((c) => /^:?-+:?$/.test(c.trim()))) {
        return;
      }
      const tag = rowIdx === 0 ? 'th' : 'td';
      htmlParts.push(
        `<tr>${cells.map((c) => `<${tag}>${renderInlineMarkdown(c.trim())}</${tag}>`).join('')}</tr>`,
      );
    });
    htmlParts.push('</table>');
    tableRows = [];
  };

  for (const rawLine of lines) {
    if (rawLine.trim().startsWith('```')) {
      closeLists();
      flushTable();
      if (inCode) {
        htmlParts.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(rawLine);
      continue;
    }

    const trimmed = rawLine.trim();
    if (!trimmed) {
      closeLists();
      flushTable();
      continue;
    }

    // Markdown table row
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.includes('|')) {
      closeLists();
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((s) => s.trim());
      tableRows.push(cells);
      continue;
    }
    flushTable();

    const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      closeLists();
      const level = Math.min(4, heading[1].length + 1);
      htmlParts.push(`<h${level}>${renderInlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }

    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      closeLists();
      htmlParts.push('<hr/>');
      continue;
    }

    if (trimmed.startsWith('>')) {
      closeLists();
      htmlParts.push(`<blockquote>${renderInlineMarkdown(trimmed.replace(/^>\s*/, ''))}</blockquote>`);
      continue;
    }

    const checkMatch = trimmed.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (checkMatch) {
      if (inOl) {
        htmlParts.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        htmlParts.push('<ul class="checklist">');
        inUl = true;
      }
      const mark = checkMatch[1].toLowerCase() === 'x' ? '☑' : '☐';
      htmlParts.push(`<li><span class="chk">${mark}</span> ${renderInlineMarkdown(checkMatch[2])}</li>`);
      continue;
    }

    const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (inOl) {
        htmlParts.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        htmlParts.push('<ul>');
        inUl = true;
      }
      htmlParts.push(`<li>${renderInlineMarkdown(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = trimmed.match(/^\d+[.)、]\s+(.+)$/);
    if (olMatch) {
      if (inUl) {
        htmlParts.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        htmlParts.push('<ol>');
        inOl = true;
      }
      htmlParts.push(`<li>${renderInlineMarkdown(olMatch[1])}</li>`);
      continue;
    }

    closeLists();
    htmlParts.push(`<p>${renderInlineMarkdown(trimmed)}</p>`);
  }

  closeLists();
  flushTable();
  if (inCode && codeLines.length > 0) {
    htmlParts.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }

  const nowStr = new Date().toLocaleDateString('zh-CN');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(params.title)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  body {
    font-family: -apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    color: #1A1A18;
    line-height: 1.72;
    font-size: 13.5px;
    margin: 0;
    padding: 0;
  }
  .doc-header {
    border-bottom: 1.5px solid #D9541E;
    padding-bottom: 10px;
    margin-bottom: 18px;
  }
  .doc-title {
    font-size: 20px;
    font-weight: 700;
    margin: 0 0 4px 0;
    color: #111111;
  }
  .doc-meta {
    font-size: 11px;
    color: #777268;
  }
  h2 { font-size: 16px; margin: 18px 0 8px; color: #111111; border-left: 3px solid #D9541E; padding-left: 8px; }
  h3 { font-size: 14.5px; margin: 14px 0 6px; color: #222220; }
  h4 { font-size: 13.5px; margin: 12px 0 4px; color: #333330; }
  p { margin: 6px 0; }
  ul, ol { margin: 6px 0 10px 20px; padding: 0; }
  ul.checklist { list-style: none; margin-left: 4px; }
  .chk { color: #D9541E; margin-right: 4px; }
  li { margin: 4px 0; }
  blockquote {
    margin: 10px 0;
    padding: 8px 12px;
    background: #F8F6F1;
    border-left: 3px solid #C8C1B4;
    color: #4A4740;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 12px 0;
    font-size: 12.5px;
  }
  th, td {
    border: 1px solid #DCD6CB;
    padding: 6px 8px;
    text-align: left;
  }
  th { background: #F5F1E8; font-weight: 600; }
  code {
    background: #F4F1EA;
    padding: 1px 4px;
    border-radius: 3px;
    font-family: ui-monospace, Menlo, monospace;
    font-size: 12px;
  }
  pre {
    background: #F6F4EE;
    padding: 10px 12px;
    border-radius: 6px;
    overflow-x: auto;
  }
  hr { border: 0; border-top: 1px solid #E5E0D5; margin: 14px 0; }
  .doc-footer {
    margin-top: 24px;
    padding-top: 8px;
    border-top: 1px solid #E8E3D8;
    font-size: 10.5px;
    color: #8E897E;
    text-align: right;
  }
</style>
</head>
<body>
  <div class="doc-header">
    <h1 class="doc-title">${escapeHtml(params.title)}</h1>
    <div class="doc-meta">${escapeHtml(params.subtitle || `EduPi 教学产物 · ${nowStr}`)}</div>
  </div>
  ${htmlParts.join('\n')}
  <div class="doc-footer">由 EduPi 教学协作空间导出 · ${nowStr}</div>
</body>
</html>`;
}

export async function exportArtifactPdfAndShare(params: {
  title: string;
  markdown: string;
  subtitle?: string;
}): Promise<{ uri?: string; shared: boolean }> {
  const html = buildArtifactPrintHtml(params);
  const { uri } = await Print.printToFileAsync({ html });
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle: `分享 PDF · ${params.title}`,
      UTI: 'com.adobe.pdf',
    });
    return { uri, shared: true };
  }
  await Share.share({
    title: params.title,
    message: `${params.title}\n\n${params.markdown}`,
  });
  return { uri, shared: true };
}

export async function exportHtmlPdfAndShare(params: {
  html: string;
  dialogTitle?: string;
}): Promise<{ uri?: string; shared: boolean }> {
  const { uri } = await Print.printToFileAsync({ html: params.html });
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle: params.dialogTitle || '分享 PDF',
      UTI: 'com.adobe.pdf',
    });
    return { uri, shared: true };
  }
  await Share.share({
    title: params.dialogTitle || 'EduPi PDF',
    url: uri,
  });
  return { uri, shared: true };
}

export async function printArtifactDocument(params: {
  title: string;
  markdown: string;
  subtitle?: string;
}): Promise<void> {
  const html = buildArtifactPrintHtml(params);
  await Print.printAsync({ html });
}

/**
 * M97 (P1-5): Writes a UTF-8 BOM CSV file into cache and shares it natively so Excel / WPS
 * on Windows & macOS opens Chinese columns with zero mojibake.
 */
export async function exportUtf8BomCsvAndShare(params: {
  fileName: string;
  csvText: string;
  dialogTitle?: string;
}): Promise<{ uri?: string; shared: boolean }> {
  const safeName =
    params.fileName.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || 'edupi_export';
  const finalName = safeName.endsWith('.csv') ? safeName : `${safeName}.csv`;
  const file = new ExpoFile(Paths.cache, finalName);
  const bomPayload = params.csvText.startsWith('\uFEFF') ? params.csvText : `\uFEFF${params.csvText}`;
  file.write(bomPayload);
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(file.uri, {
      mimeType: 'text/csv',
      dialogTitle: params.dialogTitle || finalName,
      UTI: 'public.comma-separated-values-text',
    });
    return { uri: file.uri, shared: true };
  }
  await Share.share({
    title: params.dialogTitle || finalName,
    message: params.csvText,
  });
  return { uri: file.uri, shared: true };
}
