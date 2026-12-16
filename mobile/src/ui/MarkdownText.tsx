import React, { memo, useMemo } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type TextStyle,
} from 'react-native';

import { openInAppBrowserGlobal, shouldOpenInInAppBrowser } from '@/state/appControl';
import { fontFamilies, useTheme } from '@/theme';
import { copyTextToClipboard } from '@/utils/copyTemplates';
import {
  computeTableColumnWidths,
  parseInlineTokens,
  parseMarkdownBlocks,
  type TableAlign,
} from '@/utils/markdownParser';

import { triggerLightHaptic } from './haptics';
import { SymbolIcon } from './SymbolIcon';

function openInlineLink(url: string, label: string) {
  triggerLightHaptic();
  if (shouldOpenInInAppBrowser(url) && openInAppBrowserGlobal(url, label)) {
    return;
  }
  void Linking.openURL(url).catch(() => {});
}

function InlineSpans({
  text,
  baseStyle,
  codeBg,
  codeColor,
  linkColor,
}: {
  text: string;
  baseStyle: TextStyle;
  codeBg: string;
  codeColor: string;
  linkColor: string;
}) {
  const tokens = useMemo(() => parseInlineTokens(text), [text]);
  const hasLinks = useMemo(() => tokens.some((tok) => tok.kind === 'link'), [tokens]);

  // Pure standalone link line: wrap in native Pressable so iOS Fabric never drops taps
  if (tokens.length === 1 && tokens[0].kind === 'link') {
    const onlyLink = tokens[0];
    return (
      <Pressable
        accessibilityRole="link"
        hitSlop={6}
        onPress={() => openInlineLink(onlyLink.url, onlyLink.label)}
        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, alignSelf: 'flex-start' })}>
        <Text style={[baseStyle, styles.linkText, { color: linkColor }]}>{onlyLink.label}</Text>
      </Pressable>
    );
  }

  return (
    // IMPORTANT: On React Native iOS Fabric, `selectable` on parent <Text> swallows nested <Text onPress>.
    // Disable `selectable` only for paragraphs containing links (users still have the bubble Copy button).
    <Text selectable={!hasLinks} style={baseStyle}>
      {tokens.map((tok, idx) => {
        if (tok.kind === 'code') {
          return (
            <Text
              key={idx}
              style={[
                styles.inlineCode,
                {
                  backgroundColor: codeBg,
                  color: codeColor,
                  fontFamily: fontFamilies.mono,
                },
              ]}>
              {` ${tok.text} `}
            </Text>
          );
        }
        if (tok.kind === 'link') {
          return (
            <Text
              key={idx}
              suppressHighlighting={false}
              onPress={() => openInlineLink(tok.url, tok.label)}
              style={[styles.linkText, { color: linkColor }]}>
              {tok.label}
            </Text>
          );
        }
        if (tok.kind === 'bold_italic') {
          return (
            <Text key={idx} style={[styles.bold, styles.italic]}>
              {tok.text}
            </Text>
          );
        }
        if (tok.kind === 'bold') {
          return (
            <Text key={idx} style={styles.bold}>
              {tok.text}
            </Text>
          );
        }
        if (tok.kind === 'strike') {
          return (
            <Text key={idx} style={styles.strike}>
              {tok.text}
            </Text>
          );
        }
        if (tok.kind === 'italic') {
          return (
            <Text key={idx} style={styles.italic}>
              {tok.text}
            </Text>
          );
        }
        return <React.Fragment key={idx}>{tok.text}</React.Fragment>;
      })}
    </Text>
  );
}

function alignToTextAlign(align: TableAlign): 'left' | 'center' | 'right' {
  return align;
}

const MarkdownTable = memo(function MarkdownTable({
  headers,
  alignments,
  rows,
}: {
  headers: string[];
  alignments: TableAlign[];
  rows: string[][];
}) {
  const { colors, isDark, radii, typography } = useTheme();
  const colWidths = useMemo(() => computeTableColumnWidths(headers, rows), [headers, rows]);
  const totalWidth = useMemo(() => colWidths.reduce((sum, w) => sum + w, 0), [colWidths]);
  const isWide = totalWidth > 320;

  return (
    <View
      style={[
        styles.tableFrame,
        {
          borderColor: colors.border,
          backgroundColor: colors.surface,
          borderRadius: radii.md,
        },
      ]}>
      <ScrollView
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator={isWide}
        contentContainerStyle={{ minWidth: '100%' }}>
        <View style={{ minWidth: totalWidth, flex: 1 }}>
          {/* Header Row */}
          <View
            style={[
              styles.tableRow,
              {
                backgroundColor: colors.surfaceSoft,
                borderBottomColor: colors.borderStrong,
                borderBottomWidth: StyleSheet.hairlineWidth,
              },
            ]}>
            {headers.map((head, cIdx) => {
              const align = alignments[cIdx] ?? 'left';
              return (
                <View
                  key={`h-${cIdx}`}
                  style={[
                    styles.tableCell,
                    {
                      width: colWidths[cIdx],
                      flexGrow: isWide ? 0 : 1,
                      borderRightColor: colors.separator,
                      borderRightWidth: cIdx < headers.length - 1 ? StyleSheet.hairlineWidth : 0,
                    },
                  ]}>
                  <InlineSpans
                    text={head}
                    baseStyle={{
                      ...typography.footnote,
                      color: colors.text,
                      fontWeight: '700',
                      textAlign: alignToTextAlign(align),
                    }}
                    codeBg={colors.surface}
                    codeColor={colors.accent}
                    linkColor={colors.accent}
                  />
                </View>
              );
            })}
          </View>

          {/* Data Rows */}
          {rows.map((row, rIdx) => {
            const isZebra = rIdx % 2 === 1;
            const rowBg = isZebra
              ? isDark
                ? 'rgba(255,255,255,0.025)'
                : 'rgba(17,17,17,0.024)'
              : 'transparent';
            return (
              <View
                key={`r-${rIdx}`}
                style={[
                  styles.tableRow,
                  {
                    backgroundColor: rowBg,
                    borderBottomColor: colors.separator,
                    borderBottomWidth: rIdx < rows.length - 1 ? StyleSheet.hairlineWidth : 0,
                  },
                ]}>
                {headers.map((_, cIdx) => {
                  const align = alignments[cIdx] ?? 'left';
                  return (
                    <View
                      key={`c-${rIdx}-${cIdx}`}
                      style={[
                        styles.tableCell,
                        {
                          width: colWidths[cIdx],
                          flexGrow: isWide ? 0 : 1,
                          borderRightColor: colors.separator,
                          borderRightWidth:
                            cIdx < headers.length - 1 ? StyleSheet.hairlineWidth : 0,
                        },
                      ]}>
                      <InlineSpans
                        text={row[cIdx] ?? ''}
                        baseStyle={{
                          ...typography.footnote,
                          color: colors.text,
                          lineHeight: 20,
                          textAlign: alignToTextAlign(align),
                        }}
                        codeBg={colors.surfaceSoft}
                        codeColor={colors.accent}
                        linkColor={colors.accent}
                      />
                    </View>
                  );
                })}
              </View>
            );
          })}
        </View>
      </ScrollView>
      {isWide ? (
        <View
          style={[
            styles.tableScrollHint,
            { borderTopColor: colors.separator, backgroundColor: colors.surfaceSoft },
          ]}>
          <SymbolIcon name="arrow.left.and.right" size={10} color={colors.textDim} />
          <Text style={[typography.caption2, { color: colors.textDim }]}>
            表格共 {headers.length} 列 · 可左右滑动查看
          </Text>
        </View>
      ) : null}
    </View>
  );
});

export const MarkdownText = memo(function MarkdownText({ content }: { content: string }) {
  const { colors, radii, typography } = useTheme();
  const blocks = useMemo(() => parseMarkdownBlocks(content || ''), [content]);

  return (
    <View style={styles.container}>
      {blocks.map((block, idx) => {
        if (block.type === 'hr') {
          return <View key={idx} style={[styles.hr, { backgroundColor: colors.separator }]} />;
        }

        if (block.type === 'table') {
          return (
            <MarkdownTable
              key={idx}
              headers={block.headers}
              alignments={block.alignments}
              rows={block.rows}
            />
          );
        }

        if (block.type === 'math_block') {
          const joinedFormula = block.lines.join('\n');
          return (
            <View
              key={idx}
              style={[
                styles.mathBlockWrap,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}>
              <ScrollView
                horizontal
                nestedScrollEnabled
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.mathBlockScroll}>
                {block.isCases ? (
                  <View style={styles.mathCasesRow}>
                    <View
                      style={[
                        styles.mathCasesBrace,
                        { borderLeftColor: colors.accent },
                      ]}
                    />
                    <View style={styles.mathCasesLines}>
                      {block.lines.map((line, lIdx) => (
                        <Text
                          key={lIdx}
                          selectable
                          style={[
                            typography.body,
                            styles.mathLineText,
                            { color: colors.text },
                          ]}>
                          {line}
                        </Text>
                      ))}
                    </View>
                  </View>
                ) : (
                  <View style={styles.mathCenterCol}>
                    {block.lines.map((line, lIdx) => (
                      <Text
                        key={lIdx}
                        selectable
                        style={[
                          typography.body,
                          styles.mathLineText,
                          { color: colors.text, textAlign: 'center' },
                        ]}>
                        {line}
                      </Text>
                    ))}
                  </View>
                )}
              </ScrollView>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="复制公式"
                hitSlop={8}
                onPress={() => {
                  triggerLightHaptic();
                  void copyTextToClipboard(joinedFormula);
                }}
                style={styles.mathCopyBtn}>
                <SymbolIcon name="doc.on.doc" size={11} color={colors.textDim} />
              </Pressable>
            </View>
          );
        }

        if (block.type === 'code') {
          return (
            <View
              key={idx}
              style={[
                styles.codeWrap,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}>
              <View style={[styles.codeHead, { borderBottomColor: colors.separator }]}>
                <Text
                  style={[
                    typography.caption2,
                    { color: colors.textDim, fontFamily: fontFamilies.mono, fontWeight: '600' },
                  ]}>
                  {block.lang || 'code'}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="复制代码"
                  hitSlop={8}
                  onPress={() => {
                    triggerLightHaptic();
                    void copyTextToClipboard(block.text);
                  }}
                  style={styles.codeCopyBtn}>
                  <SymbolIcon name="doc.on.doc" size={11} color={colors.textMuted} />
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>复制</Text>
                </Pressable>
              </View>
              <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false}>
                <Text
                  selectable
                  style={[
                    styles.codeText,
                    { color: colors.text, fontFamily: fontFamilies.mono },
                  ]}>
                  {block.text}
                </Text>
              </ScrollView>
            </View>
          );
        }

        if (block.type === 'heading') {
          const style: TextStyle =
            block.level === 1
              ? { ...typography.title3, color: colors.text, fontWeight: '700', marginTop: 6 }
              : block.level === 2
                ? { ...typography.headline, color: colors.text, fontWeight: '700', marginTop: 5 }
                : block.level === 3
                  ? {
                      ...typography.subheadline,
                      color: colors.text,
                      fontWeight: '700',
                      marginTop: 3,
                    }
                  : {
                      ...typography.footnote,
                      color: colors.textMuted,
                      fontWeight: '700',
                      marginTop: 2,
                    };
          return (
            <InlineSpans
              key={idx}
              text={block.text}
              baseStyle={style}
              codeBg={colors.surfaceSoft}
              codeColor={colors.accent}
              linkColor={colors.accent}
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
                baseStyle={{ ...typography.footnote, color: colors.textMuted, lineHeight: 20 }}
                codeBg={colors.surface}
                codeColor={colors.accent}
                linkColor={colors.accent}
              />
            </View>
          );
        }

        if (block.type === 'task') {
          return (
            <View key={idx} style={[styles.listRow, { paddingLeft: 2 + block.indent * 14 }]}>
              <View
                style={[
                  styles.taskBox,
                  {
                    borderColor: block.checked ? colors.accent : colors.borderStrong,
                    backgroundColor: block.checked ? colors.accent : 'transparent',
                  },
                ]}>
                {block.checked ? (
                  <SymbolIcon name="checkmark" size={9} color="#FFFFFF" weight="bold" />
                ) : null}
              </View>
              <View style={styles.listContent}>
                <InlineSpans
                  text={block.text}
                  baseStyle={{
                    ...typography.body,
                    color: block.checked ? colors.textMuted : colors.text,
                    textDecorationLine: block.checked ? 'line-through' : 'none',
                  }}
                  codeBg={colors.surfaceSoft}
                  codeColor={colors.accent}
                  linkColor={colors.accent}
                />
              </View>
            </View>
          );
        }

        if (block.type === 'bullet') {
          return (
            <View key={idx} style={[styles.listRow, { paddingLeft: 2 + block.indent * 14 }]}>
              <Text style={[typography.body, styles.bulletMark, { color: colors.accent }]}>
                {block.indent > 0 ? '◦' : '•'}
              </Text>
              <View style={styles.listContent}>
                <InlineSpans
                  text={block.text}
                  baseStyle={{ ...typography.body, color: colors.text }}
                  codeBg={colors.surfaceSoft}
                  codeColor={colors.accent}
                  linkColor={colors.accent}
                />
              </View>
            </View>
          );
        }

        if (block.type === 'numbered') {
          return (
            <View key={idx} style={[styles.listRow, { paddingLeft: 2 + block.indent * 14 }]}>
              <Text style={[typography.footnote, styles.numMark, { color: colors.textMuted }]}>
                {block.index}.
              </Text>
              <View style={styles.listContent}>
                <InlineSpans
                  text={block.text}
                  baseStyle={{ ...typography.body, color: colors.text }}
                  codeBg={colors.surfaceSoft}
                  codeColor={colors.accent}
                  linkColor={colors.accent}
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
            linkColor={colors.accent}
          />
        );
      })}
    </View>
  );
});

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
  strike: {
    textDecorationLine: 'line-through',
    opacity: 0.72,
  },
  linkText: {
    textDecorationLine: 'underline',
    fontWeight: '500',
  },
  inlineCode: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  codeWrap: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  codeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  codeCopyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  codeText: {
    fontSize: 12.5,
    lineHeight: 18.5,
    padding: 11,
  },
  mathBlockWrap: {
    borderWidth: StyleSheet.hairlineWidth,
    marginVertical: 4,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 30,
    position: 'relative',
  },
  mathBlockScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mathCenterCol: {
    alignItems: 'center',
    gap: 4,
  },
  mathCasesRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  mathCasesBrace: {
    width: 4,
    borderLeftWidth: 2.5,
    borderTopLeftRadius: 6,
    borderBottomLeftRadius: 6,
  },
  mathCasesLines: {
    gap: 4,
    justifyContent: 'center',
  },
  mathLineText: {
    fontWeight: '600',
    letterSpacing: 0.3,
    lineHeight: 23,
  },
  mathCopyBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    padding: 4,
  },
  quoteBox: {
    borderLeftWidth: 2.5,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  tableFrame: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    marginVertical: 2,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  tableCell: {
    paddingHorizontal: 11,
    paddingVertical: 9,
    justifyContent: 'center',
  },
  tableScrollHint: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 5,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  taskBox: {
    width: 15,
    height: 15,
    borderRadius: 4,
    borderWidth: 1.4,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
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
