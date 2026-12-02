// Pure Markdown block & inline parser with full GFM Table, checklist, link, strikethrough,
// and clean inline math prettification (zero React Native imports for easy unit testing).

export type TableAlign = 'left' | 'center' | 'right';

export type MdBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: 'code'; lang: string; text: string }
  | { type: 'quote'; text: string }
  | { type: 'bullet'; text: string; indent: number }
  | { type: 'numbered'; index: string; text: string; indent: number }
  | { type: 'task'; checked: boolean; text: string; indent: number }
  | {
      type: 'table';
      headers: string[];
      alignments: TableAlign[];
      rows: string[][];
    }
  | { type: 'hr' }
  | { type: 'paragraph'; text: string };

export type InlineToken =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'italic'; text: string }
  | { kind: 'bold_italic'; text: string }
  | { kind: 'strike'; text: string }
  | { kind: 'link'; label: string; url: string };

const MATH_SYMBOL_MAP: readonly [RegExp, string][] = [
  [/\\times\b/g, '×'],
  [/\\cdot\b/g, '·'],
  [/\\div\b/g, '÷'],
  [/\\pm\b/g, '±'],
  [/\\mp\b/g, '∓'],
  [/\\leq?\b/g, '≤'],
  [/\\geq?\b/g, '≥'],
  [/\\neq?\b/g, '≠'],
  [/\\approx\b/g, '≈'],
  [/\\equiv\b/g, '≡'],
  [/\\infty\b/g, '∞'],
  [/\\rightarrow\b|\\to\b/g, '→'],
  [/\\leftarrow\b/g, '←'],
  [/\\Rightarrow\b/g, '⇒'],
  [/\\Leftrightarrow\b/g, '⇔'],
  [/\\degree\b|\^\\circ/g, '°'],
  [/\\angle\b/g, '∠'],
  [/\\triangle\b/g, '△'],
  [/\\perp\b/g, '⊥'],
  [/\\parallel\b/g, '∥'],
  [/\\pi\b/g, 'π'],
  [/\\alpha\b/g, 'α'],
  [/\\beta\b/g, 'β'],
  [/\\gamma\b/g, 'γ'],
  [/\\theta\b/g, 'θ'],
  [/\\Delta\b/g, 'Δ'],
  [/\\sum\b/g, '∑'],
  [/\\in\b/g, '∈'],
  [/\\subset\b/g, '⊂'],
  [/\\cup\b/g, '∪'],
  [/\\cap\b/g, '∩'],
  [/\\because\b/g, '∵'],
  [/\\therefore\b/g, '∴'],
];

const SUPERSCRIPTS: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  n: 'ⁿ',
};

function prettifyLatexExpr(expr: string): string {
  let out = expr.trim();
  // \frac{a}{b} -> (a)/(b) or a/b
  out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, (_m, a: string, b: string) => {
    const cleanA = a.trim();
    const cleanB = b.trim();
    const wrapA = cleanA.length > 2 && /[+\-\s]/.test(cleanA) ? `(${cleanA})` : cleanA;
    const wrapB = cleanB.length > 2 && /[+\-\s]/.test(cleanB) ? `(${cleanB})` : cleanB;
    return `${wrapA}/${wrapB}`;
  });
  // \sqrt{x} -> √(x) or √x
  out = out.replace(/\\sqrt\{([^{}]+)\}/g, (_m, inner: string) => {
    const clean = inner.trim();
    return clean.length <= 2 ? `√${clean}` : `√(${clean})`;
  });
  // \text{...} or \mathrm{...}
  out = out.replace(/\\(?:text|mathrm|mathbf|operatorname)\{([^{}]+)\}/g, '$1');
  out = out.replace(/\\left|\\right/g, '');
  for (const [re, sym] of MATH_SYMBOL_MAP) {
    out = out.replace(re, sym);
  }
  // Simple superscripts like x^2 or x^{2}
  out = out.replace(/\^\{([0-9+\-n]+)\}/g, (_m, chars: string) =>
    chars
      .split('')
      .map((c) => SUPERSCRIPTS[c] ?? c)
      .join(''),
  );
  out = out.replace(/\^([0-9n])(?![0-9a-zA-Z])/g, (_m, c: string) => SUPERSCRIPTS[c] ?? `^${c}`);
  out = out.replace(/\\([%$&#_{}])/g, '$1');
  return out.replace(/\s{2,}/g, ' ').trim();
}

/**
 * Gently prettifies inline `$...$` / `\(...\)` and display `$$...$$` math formulas into readable
 * teaching notation while leaving currency (`$100`) and backtick code spans untouched.
 */
export function prettifyMathText(raw: string): string {
  if (!raw || (!raw.includes('$') && !raw.includes('\\(') && !raw.includes('\\['))) return raw;
  // Preserve inline code spans verbatim
  const parts = raw.split(/(`[^`]+`)/g);
  return parts
    .map((part) => {
      if (part.startsWith('`') && part.endsWith('`')) return part;
      let next = part.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => prettifyLatexExpr(expr));
      next = next.replace(/\\\[([\s\S]+?)\\\]/g, (_m, expr: string) => prettifyLatexExpr(expr));
      next = next.replace(/\\\((.+?)\\\)/g, (_m, expr: string) => prettifyLatexExpr(expr));
      // Inline $...$: require non-space borders and not pure currency ($100 ... $200)
      next = next.replace(
        /(?<![\\$])\$([^\s$][^$\n]*?[^\s$]|[^\s$0-9])\$(?![0-9])/g,
        (full, expr: string) => {
          if (/^\d+(?:[.,]\d+)?$/.test(expr.trim())) return full;
          return prettifyLatexExpr(expr);
        },
      );
      return next;
    })
    .join('');
}

/**
 * Splits a Markdown table row into cells while respecting escaped pipes `\|` and inline code `` `a|b` ``.
 */
export function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let buf = '';
  let inCode = false;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '\\' && i + 1 < trimmed.length && trimmed[i + 1] === '|') {
      buf += '|';
      i += 1;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      buf += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(buf.trim());
      buf = '';
      continue;
    }
    buf += ch;
  }
  cells.push(buf.trim());
  return cells;
}

/**
 * Checks whether a line is a valid GFM table alignment separator row (e.g. `| --- | :---: | ---: |`).
 */
export function parseTableSeparator(line: string): TableAlign[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return null;
  if (!trimmed.includes('|') && !/^:?-{3,}:?$/.test(trimmed)) return null;
  const cells = splitTableRow(trimmed);
  if (cells.length === 0) return null;
  const aligns: TableAlign[] = [];
  for (const cell of cells) {
    const c = cell.trim();
    if (!/^:?-{2,}:?$/.test(c)) return null;
    if (c.startsWith(':') && c.endsWith(':')) {
      aligns.push('center');
    } else if (c.endsWith(':')) {
      aligns.push('right');
    } else {
      aligns.push('left');
    }
  }
  return aligns;
}

function isPotentialTableRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('```')) return false;
  return trimmed.includes('|');
}

function normalizeRowCellCount(cells: string[], colCount: number): string[] {
  if (cells.length === colCount) return cells;
  if (cells.length > colCount) return cells.slice(0, colCount);
  return [...cells, ...Array.from({ length: colCount - cells.length }, () => '')];
}

export function parseMarkdownBlocks(raw: string): MdBlock[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: MdBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block (supports unclosed streaming fence gracefully)
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', lang, text: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Headings # through ######
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = Math.min(6, Math.max(1, headingMatch[1].length)) as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ type: 'heading', level, text: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    // GFM Table: header row + separator row (+ 0 or more data rows, resilient while streaming)
    if (
      i + 1 < lines.length &&
      isPotentialTableRow(line) &&
      parseTableSeparator(lines[i + 1]) !== null
    ) {
      const sepAligns = parseTableSeparator(lines[i + 1])!;
      const rawHeaders = splitTableRow(line);
      const colCount = Math.max(rawHeaders.length, sepAligns.length);
      const headers = normalizeRowCellCount(rawHeaders, colCount);
      const alignments: TableAlign[] = Array.from(
        { length: colCount },
        (_, idx) => sepAligns[idx] ?? 'left',
      );
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isPotentialTableRow(lines[i])) {
        // Stop if another heading or code fence begins
        const rowTrim = lines[i].trim();
        if (rowTrim.startsWith('#') || rowTrim.startsWith('```')) break;
        const cells = splitTableRow(lines[i]);
        if (cells.length === 1 && !rowTrim.startsWith('|') && !rowTrim.endsWith('|')) break;
        rows.push(normalizeRowCellCount(cells, colCount));
        i += 1;
      }
      blocks.push({ type: 'table', headers, alignments, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'quote', text: quoteLines.join('\n') });
      continue;
    }

    // Checklist task item: - [x] or - [ ]
    const taskMatch = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.+)$/.exec(line);
    if (taskMatch) {
      const indent = Math.min(2, Math.floor(taskMatch[1].length / 2));
      blocks.push({
        type: 'task',
        checked: taskMatch[2].toLowerCase() === 'x',
        text: taskMatch[3].trim(),
        indent,
      });
      i += 1;
      continue;
    }

    // Bullet list
    const bulletMatch = /^(\s*)[-*+•]\s+(.+)$/.exec(line);
    if (bulletMatch) {
      const indent = Math.min(2, Math.floor(bulletMatch[1].length / 2));
      blocks.push({ type: 'bullet', text: bulletMatch[2].trim(), indent });
      i += 1;
      continue;
    }

    // Ordered list
    const numMatch = /^(\s*)(\d+)[.)、]\s+(.+)$/.exec(line);
    if (numMatch) {
      const indent = Math.min(2, Math.floor(numMatch[1].length / 2));
      blocks.push({ type: 'numbered', index: numMatch[2], text: numMatch[3].trim(), indent });
      i += 1;
      continue;
    }

    // Paragraph (stops before tables, headings, fences, lists, quotes, hrs)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (
        !curTrim ||
        curTrim.startsWith('```') ||
        curTrim.startsWith('>') ||
        /^(#{1,6})\s+/.test(curTrim) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(curTrim) ||
        /^(\s*)[-*+•]\s+/.test(cur) ||
        /^(\s*)(\d+)[.)、]\s+/.test(cur) ||
        (i + 1 < lines.length && isPotentialTableRow(cur) && parseTableSeparator(lines[i + 1]) !== null)
      ) {
        break;
      }
      paraLines.push(curTrim);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paraLines.join('\n') });
    } else {
      blocks.push({ type: 'paragraph', text: trimmed });
      i += 1;
    }
  }

  return blocks;
}

/**
 * Tokenizes inline Markdown: `code`, [label](url), ***bold italic***, **bold**, ~~strike~~, *italic*.
 */
export function parseInlineTokens(rawText: string): InlineToken[] {
  const text = prettifyMathText(rawText);
  const tokens: InlineToken[] = [];
  const pattern =
    /(`[^`\n]+`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>()[\]"'，。；！？、）】》]+|\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'text', text: text.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push({ kind: 'code', text: token.slice(1, -1) });
    } else if (match[2] && match[3]) {
      tokens.push({ kind: 'link', label: match[2], url: match[3] });
    } else if (token.startsWith('http://') || token.startsWith('https://')) {
      const cleanUrl = token.replace(/[.,;:!?]+$/, '');
      const trailing = token.slice(cleanUrl.length);
      tokens.push({ kind: 'link', label: cleanUrl, url: cleanUrl });
      if (trailing) {
        tokens.push({ kind: 'text', text: trailing });
      }
    } else if (token.startsWith('***') && token.endsWith('***')) {
      tokens.push({ kind: 'bold_italic', text: token.slice(3, -3) });
    } else if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push({ kind: 'bold', text: token.slice(2, -2) });
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      tokens.push({ kind: 'strike', text: token.slice(2, -2) });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push({ kind: 'italic', text: token.slice(1, -1) });
    } else {
      tokens.push({ kind: 'text', text: token });
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ kind: 'text', text: text.slice(lastIndex) });
  }
  return tokens;
}

/**
 * Estimates display width units for table column auto-sizing (CJK counts ~1.85 units, Latin ~1).
 */
export function estimateTextUnits(text: string): number {
  // Strip inline markdown markers before measuring
  const clean = prettifyMathText(text).replace(/[*`~]/g, '');
  let units = 0;
  for (const ch of clean) {
    const code = ch.codePointAt(0) ?? 0;
    units += code > 0x2e80 ? 1.85 : 1.0;
  }
  return units;
}

export function computeTableColumnWidths(headers: string[], rows: string[][]): number[] {
  const colCount = headers.length;
  return Array.from({ length: colCount }, (_, colIdx) => {
    let maxUnits = estimateTextUnits(headers[colIdx] || '');
    for (const row of rows) {
      const cell = row[colIdx] ?? '';
      // Consider longest line in multi-part cell
      const u = estimateTextUnits(cell);
      if (u > maxUnits) maxUnits = u;
    }
    // ~8.2px per unit + 24px horizontal cell padding, clamped nicely between 84px and 228px
    return Math.round(Math.max(84, Math.min(228, maxUnits * 8.2 + 26)));
  });
}

export interface QuestionBankExtractedLink {
  label: string;
  url: string;
  provider: 'jyeoo' | '21cnjy';
  host: string;
}

/**
 * Extracts deduplicated Jyeoo (`jyeoo.com`) & 21cnjy (`21cnjy.com`) links from assistant markdown
 * so the chat bubble can render large, 1-tap native action cards below the message.
 */
export function extractQuestionBankLinks(markdown: string): QuestionBankExtractedLink[] {
  if (!markdown || (!markdown.includes('jyeoo.com') && !markdown.includes('21cnjy.com'))) {
    return [];
  }
  const stripped = markdown.replace(/```[\s\S]*?```/g, ' ');
  const seen = new Set<string>();
  const results: QuestionBankExtractedLink[] = [];

  const pushIfMatch = (rawUrl: string, rawLabel?: string) => {
    const cleanUrl = rawUrl.trim().replace(/[.,;:!?]+$/, '');
    if (!/^https?:\/\//i.test(cleanUrl)) return;
    let parsed: URL;
    try {
      parsed = new URL(cleanUrl);
    } catch {
      return;
    }
    const host = parsed.hostname.toLowerCase();
    let provider: 'jyeoo' | '21cnjy' | null = null;
    if (host === 'jyeoo.com' || host.endsWith('.jyeoo.com')) {
      provider = 'jyeoo';
    } else if (host === '21cnjy.com' || host.endsWith('.21cnjy.com')) {
      provider = '21cnjy';
    }
    if (!provider) return;

    parsed.protocol = 'https:';
    const normalizedUrl = parsed.toString();
    if (seen.has(normalizedUrl)) return;
    seen.add(normalizedUrl);

    const cleanedLabel = (rawLabel || '').trim();
    const isUrlLike = /^https?:\/\//i.test(cleanedLabel);
    const label =
      cleanedLabel && !isUrlLike
        ? cleanedLabel
        : provider === 'jyeoo'
          ? '菁优网试卷 / 在线预览与下载'
          : '21 世纪教育资源页';
    results.push({ label, url: normalizedUrl, provider, host });
  };

  // 1. Markdown links [label](url) first so we keep rich titles
  const mdLinkRe = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = mdLinkRe.exec(stripped)) !== null) {
    pushIfMatch(m[2], m[1]);
  }
  // 2. Bare URLs
  const bareUrlRe = /https?:\/\/[^\s<>()[\]"'，。；！？、）】》]+/g;
  while ((m = bareUrlRe.exec(stripped)) !== null) {
    pushIfMatch(m[0]);
  }
  return results.slice(0, 4);
}

export interface ParsedUserAttachment {
  kind: 'image' | 'file';
  name: string;
  badge: string;
  extractedText?: string;
  charCount: number;
}

export interface ParsedUserMessage {
  text: string;
  attachments: ParsedUserAttachment[];
}

function resolveAttachmentBadge(kind: 'image' | 'file', name: string): string {
  if (kind === 'image') return '图片';
  const lower = name.toLowerCase();
  if (lower.endsWith('.docx') || lower.endsWith('.doc')) return 'WORD';
  if (lower.endsWith('.pdf')) return 'PDF';
  if (lower.endsWith('.pptx') || lower.endsWith('.ppt')) return 'PPT';
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) return 'EXCEL';
  if (lower.endsWith('.zip') || lower.endsWith('.rar')) return 'ZIP';
  return '文档';
}

/**
 * Separates user prompt text from persisted attachment headers (`📎 附件：...`) and extracted
 * document blocks (`--- 附件内容：filename ---`) so user chat bubbles render compact file cards
 * instead of dumping 10,000+ characters of parsed document text into the conversation thread.
 */
export function parseUserMessageAttachments(rawContent: string): ParsedUserMessage {
  const raw = rawContent || '';
  if (!raw.includes('📎 附件：') && !raw.includes('--- 附件内容：')) {
    return { text: raw, attachments: [] };
  }

  const badgeMatch = /\n*📎 附件：/.exec(raw);
  const blockMatch = /\n*--- 附件内容：[^\n]+ ---/.exec(raw);
  const candidates = [badgeMatch?.index, blockMatch?.index].filter(
    (v): v is number => typeof v === 'number' && v >= 0,
  );
  if (candidates.length === 0) {
    return { text: raw, attachments: [] };
  }

  const cutIdx = Math.min(...candidates);
  const userText = raw.slice(0, cutIdx).trim();
  const tail = raw.slice(cutIdx);

  const attachments: ParsedUserAttachment[] = [];
  const byName = new Map<string, ParsedUserAttachment>();

  // 1. Parse header summary line: `📎 附件：🖼 a.jpg · 📄 b.docx`
  const headerLineMatch = /📎 附件：([^\n]+)/.exec(tail);
  if (headerLineMatch) {
    const items = headerLineMatch[1]
      .split(/\s+·\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const item of items) {
      const isImg = item.startsWith('🖼');
      const cleanName = item.replace(/^(?:🖼|📄)\s*/u, '').trim() || '附件';
      const kind: 'image' | 'file' = isImg ? 'image' : 'file';
      const entry: ParsedUserAttachment = {
        kind,
        name: cleanName,
        badge: resolveAttachmentBadge(kind, cleanName),
        charCount: 0,
      };
      attachments.push(entry);
      if (!byName.has(cleanName)) {
        byName.set(cleanName, entry);
      }
    }
  }

  // 2. Parse extracted text blocks: `--- 附件内容：<name> ---\n<content>`
  const blockRe = /--- 附件内容：([^\n]+?) ---\r?\n?/g;
  const blockHits: { name: string; contentStart: number; matchStart: number }[] = [];
  let bm: RegExpExecArray | null;
  while ((bm = blockRe.exec(tail)) !== null) {
    blockHits.push({
      name: bm[1].trim(),
      contentStart: bm.index + bm[0].length,
      matchStart: bm.index,
    });
  }

  for (let i = 0; i < blockHits.length; i += 1) {
    const hit = blockHits[i];
    const nextStart = i + 1 < blockHits.length ? blockHits[i + 1].matchStart : tail.length;
    const extracted = tail
      .slice(hit.contentStart, nextStart)
      .replace(/^\[原文件存储路径:[^\n]+\]\r?\n?/gm, '')
      .trim();
    let target = byName.get(hit.name);
    if (!target) {
      target = {
        kind: 'file',
        name: hit.name || '附件',
        badge: resolveAttachmentBadge('file', hit.name),
        charCount: 0,
      };
      attachments.push(target);
      byName.set(hit.name, target);
    }
    if (extracted) {
      target.extractedText = extracted;
      target.charCount = extracted.length;
    }
  }

  return { text: userText, attachments };
}
