import React, { useMemo } from 'react';
import { StyleSheet, Text, View, type TextStyle } from 'react-native';

import { useTheme } from '@/theme';

interface MarkdownTextProps {
  content: string;
}

type Block =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'bullet'; text: string }
  | { type: 'numbered'; index: string; text: string }
  | { type: 'quote'; text: string }
  | { type: 'code'; code: string; lang?: string }
  | { type: 'hr' }
  | { type: 'paragraph'; text: string };

function parseBlocks(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim() || undefined;
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', code: codeLines.join('\n'), lang });
      continue;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: Math.min(3, headingMatch[1].length) as 1 | 2 | 3,
        text: headingMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    if (trimmed.startsWith('> ')) {
      const quoteLines: string[] = [trimmed.slice(2)];
      i += 1;
      while (i < lines.length && lines[i].trim().startsWith('> ')) {
        quoteLines.push(lines[i].trim().slice(2));
        i += 1;
      }
      blocks.push({ type: 'quote', text: quoteLines.join('\n') });
      continue;
    }

    const bulletMatch = /^[-*•]\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      blocks.push({ type: 'bullet', text: bulletMatch[1] });
      i += 1;
      continue;
    }

    const numMatch = /^(\d+)[.)]\s+(.+)$/.exec(trimmed);
    if (numMatch) {
      blocks.push({ type: 'numbered', index: numMatch[1], text: numMatch[2] });
      i += 1;
      continue;
    }

    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        next.startsWith('```') ||
        next.startsWith('#') ||
        next.startsWith('> ') ||
        /^[-*•]\s+/.test(next) ||
        /^\d+[.)]\s+/.test(next) ||
        /^[-*_]{3,}$/.test(next)
      ) {
        break;
      }
      paraLines.push(next);
      i += 1;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join('\n') });
  }

  return blocks;
}

function InlineSpans({
  text,
  baseStyle,
  codeBg,
  codeColor,
}: {
  text: string;
  baseStyle: TextStyle;
  codeBg: string;
  codeColor: string;
}) {
  const parts = useMemo(() => {
    const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
    const out: { kind: 'text' | 'bold' | 'italic' | 'code'; value: string }[] = [];
    let last = 0;
    let match: RegExpExecArray | null = regex.exec(text);
    while (match) {
      if (match.index > last) {
        out.push({ kind: 'text', value: text.slice(last, match.index) });
      }
      const token = match[0];
      if (token.startsWith('**') && token.endsWith('**')) {
        out.push({ kind: 'bold', value: token.slice(2, -2) });
      } else if (token.startsWith('`') && token.endsWith('`')) {
        out.push({ kind: 'code', value: token.slice(1, -1) });
      } else if (token.startsWith('*') && token.endsWith('*')) {
        out.push({ kind: 'italic', value: token.slice(1, -1) });
      } else {
        out.push({ kind: 'text', value: token });
      }
      last = match.index + token.length;
      match = regex.exec(text);
    }
    if (last < text.length) {
      out.push({ kind: 'text', value: text.slice(last) });
    }
    return out;
  }, [text]);

  return (
    <Text selectable style={baseStyle}>
      {parts.map((part, idx) => {
        if (part.kind === 'bold') {
          return (
            <Text key={idx} style={styles.bold}>
              {part.value}
            </Text>
          );
        }
        if (part.kind === 'italic') {
          return (
            <Text key={idx} style={styles.italic}>
              {part.value}
            </Text>
          );
        }
        if (part.kind === 'code') {
          return (
            <Text
              key={idx}
              style={[
                styles.inlineCode,
                {
                  backgroundColor: codeBg,
                  color: codeColor,
                },
              ]}>
              {` ${part.value} `}
            </Text>
          );
        }
        return <React.Fragment key={idx}>{part.value}</React.Fragment>;
      })}
    </Text>
  );
}

export function MarkdownText({ content }: MarkdownTextProps) {
  const { colors, fonts, radii, typography } = useTheme();
  const blocks = useMemo(() => parseBlocks(content), [content]);

  return (
    <View style={styles.container}>
      {blocks.map((block, idx) => {
        if (block.type === 'hr') {
          return <View key={idx} style={[styles.hr, { backgroundColor: colors.separator }]} />;
        }

        if (block.type === 'code') {
          return (
            <View
              key={idx}
              style={[
                styles.codeBox,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.separator,
                  borderRadius: radii.md,
                },
              ]}>
              {block.lang ? (
                <Text style={[typography.caption2, { color: colors.textDim, marginBottom: 4 }]}>
                  {block.lang}
                </Text>
              ) : null}
              <Text
                selectable
                style={[
                  styles.codeText,
                  {
                    color: colors.text,
                    fontFamily: fonts.mono,
                  },
                ]}>
                {block.code}
              </Text>
            </View>
          );
        }

        if (block.type === 'heading') {
          const style: TextStyle =
            block.level === 1
              ? { ...typography.title3, color: colors.text, fontWeight: '700', marginTop: 4 }
              : block.level === 2
                ? { ...typography.headline, color: colors.text, fontWeight: '700', marginTop: 3 }
                : { ...typography.subheadline, color: colors.text, fontWeight: '600', marginTop: 2 };
          return (
            <InlineSpans
              key={idx}
              text={block.text}
              baseStyle={style}
              codeBg={colors.surfaceSoft}
              codeColor={colors.accent}
            />
          );
        }

        if (block.type === 'quote') {
          return (
            <View
              key={idx}
              style={[
                styles.quoteBox,
                {
                  borderLeftColor: colors.accent,
                  backgroundColor: colors.surfaceSoft,
                  borderRadius: radii.sm,
                },
              ]}>
              <InlineSpans
                text={block.text}
                baseStyle={{ ...typography.footnote, color: colors.textMuted }}
                codeBg={colors.surface}
                codeColor={colors.accent}
              />
            </View>
          );
        }

        if (block.type === 'bullet') {
          return (
            <View key={idx} style={styles.listRow}>
              <Text style={[typography.body, styles.bulletMark, { color: colors.accent }]}>•</Text>
              <View style={styles.listContent}>
                <InlineSpans
                  text={block.text}
                  baseStyle={{ ...typography.body, color: colors.text }}
                  codeBg={colors.surfaceSoft}
                  codeColor={colors.accent}
                />
              </View>
            </View>
          );
        }

        if (block.type === 'numbered') {
          return (
            <View key={idx} style={styles.listRow}>
              <Text style={[typography.footnote, styles.numMark, { color: colors.textMuted }]}>
                {block.index}.
              </Text>
              <View style={styles.listContent}>
                <InlineSpans
                  text={block.text}
                  baseStyle={{ ...typography.body, color: colors.text }}
                  codeBg={colors.surfaceSoft}
                  codeColor={colors.accent}
                />
              </View>
            </View>
          );
        }

        return (
          <InlineSpans
            key={idx}
            text={block.text}
            baseStyle={{ ...typography.body, color: colors.text }}
            codeBg={colors.surfaceSoft}
            codeColor={colors.accent}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 8,
  },
  bold: {
    fontWeight: '700',
  },
  italic: {
    fontStyle: 'italic',
  },
  inlineCode: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  codeBox: {
    padding: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  codeText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  quoteBox: {
    borderLeftWidth: 2.5,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingLeft: 2,
  },
  bulletMark: {
    fontWeight: '700',
    lineHeight: 22,
  },
  numMark: {
    minWidth: 18,
    fontWeight: '600',
    lineHeight: 22,
    fontVariant: ['tabular-nums'],
  },
  listContent: {
    flex: 1,
  },
  hr: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 4,
  },
});
