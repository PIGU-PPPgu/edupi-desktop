// M57: Seewo-Inspired Interactive Horizontal Tree SVG Mind Map for Classroom Recordings
// Balanced left-right layout with smooth cubic Bezier connectors, clean zoom controls & outline toggle.

import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect, Text as SvgText } from 'react-native-svg';

import type { ClassroomMindMapData } from '@/api';
import { useTheme } from '@/theme';
import { Card, Pill, SymbolIcon, triggerLightHaptic, triggerSuccessHaptic, useToast } from '@/ui';
import { copyTextToClipboard } from '@/utils/copyTemplates';

interface ClassroomMindMapProps {
  data: ClassroomMindMapData | null | undefined;
  lessonTitle?: string;
}

function approxTextWidth(str: string, fontSize: number): number {
  let units = 0;
  for (const ch of str) {
    units += ch.charCodeAt(0) > 127 ? 1.02 : 0.56;
  }
  return Math.ceil(units * fontSize);
}

function truncateLabel(str: string, maxChars: number): string {
  const clean = str.trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1)}…`;
}

export function buildMindMapSvgMarkup(
  data: ClassroomMindMapData,
  opts?: { dark?: boolean },
): { svg: string; width: number; height: number } {
  const dark = Boolean(opts?.dark);
  const rootText = truncateLabel(data.root || '本节思维图谱', 20);
  const branches = (data.branches || []).filter((b) => b?.title?.trim()).slice(0, 6);
  const leftCount = Math.floor(branches.length / 2);
  const leftBranches = branches.slice(0, leftCount);
  const rightBranches = branches.slice(leftCount);

  const leafH = 28;
  const branchGap = 24;
  const branchBoxH = 36;
  const padX = 24;
  const padY = 24;
  const colGap = 44;
  const leafGap = 34;

  const sideBlockHeight = (list: typeof branches) => {
    if (list.length === 0) return 60;
    return (
      list.reduce((sum, b) => {
        const kids = Math.max(1, (b.children || []).length);
        return sum + Math.max(branchBoxH, kids * leafH) + branchGap;
      }, 0) - branchGap
    );
  };

  const leftTotalH = sideBlockHeight(leftBranches);
  const rightTotalH = sideBlockHeight(rightBranches);
  const contentH = Math.max(leftTotalH, rightTotalH, 120);
  const totalH = contentH + padY * 2;
  const centerY = totalH / 2;

  const rootW = Math.max(168, Math.min(270, approxTextWidth(rootText, 14) + 34));
  const rootH = 44;

  const maxBranchW = (list: typeof branches) =>
    list.reduce((m, b) => Math.max(m, approxTextWidth(truncateLabel(b.title, 14), 13) + 28), 112);
  const maxLeafW = (list: typeof branches) =>
    list.reduce((m, b) => {
      const kMax = (b.children || []).reduce(
        (km, c) => Math.max(km, approxTextWidth(truncateLabel(c, 16), 12) + 14),
        70,
      );
      return Math.max(m, kMax);
    }, 84);

  const lLeafW = leftBranches.length > 0 ? maxLeafW(leftBranches) : 0;
  const lBranchW = leftBranches.length > 0 ? maxBranchW(leftBranches) : 0;
  const rBranchW = rightBranches.length > 0 ? maxBranchW(rightBranches) : 0;
  const rLeafW = rightBranches.length > 0 ? maxLeafW(rightBranches) : 0;

  const leftSpan = leftBranches.length > 0 ? lLeafW + leafGap + lBranchW + colGap : 0;
  const rightSpan = rightBranches.length > 0 ? colGap + rBranchW + leafGap + rLeafW : 0;
  const totalW = Math.max(460, padX * 2 + leftSpan + rootW + rightSpan);

  const rootX = padX + leftSpan;
  const rootY = centerY - rootH / 2;

  const rootFill = dark ? '#109A5E' : '#0B9B59';
  const branchFill = dark ? '#163529' : '#E7F7EE';
  const branchStroke = dark ? '#1F5C43' : '#C4EAD6';
  const branchText = dark ? '#D6F5E3' : '#14532D';
  const leafText = dark ? '#E2E8F0' : '#1F2937';
  const lineColor = dark ? '#22B573' : '#16A364';
  const bgFill = dark ? '#16181D' : '#FFFFFF';

  const esc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const els: string[] = [];
  els.push(`<rect x="0" y="0" width="${totalW}" height="${totalH}" rx="14" fill="${bgFill}" />`);

  // Left side
  let curY = centerY - leftTotalH / 2;
  for (const b of leftBranches) {
    const kids = (b.children || []).filter(Boolean).slice(0, 5);
    const blockH = Math.max(branchBoxH, Math.max(1, kids.length) * leafH);
    const bCenterY = curY + blockH / 2;
    const bLabel = truncateLabel(b.title, 14);
    const bw = Math.max(108, Math.min(lBranchW, approxTextWidth(bLabel, 13) + 28));
    const bx = rootX - colGap - bw;
    const by = bCenterY - branchBoxH / 2;

    const c1x = rootX - colGap * 0.48;
    els.push(
      `<path d="M ${rootX} ${centerY} C ${c1x} ${centerY}, ${c1x} ${bCenterY}, ${bx + bw} ${bCenterY}" fill="none" stroke="${lineColor}" stroke-width="1.8" stroke-linecap="round" />`,
    );
    els.push(
      `<rect x="${bx}" y="${by}" width="${bw}" height="${branchBoxH}" rx="9" fill="${branchFill}" stroke="${branchStroke}" stroke-width="1" />`,
    );
    els.push(
      `<text x="${bx + bw / 2}" y="${bCenterY + 4.5}" text-anchor="middle" font-size="13" font-weight="600" fill="${branchText}">${esc(bLabel)}</text>`,
    );

    const kStart = bCenterY - ((kids.length - 1) * leafH) / 2;
    kids.forEach((kid, kIdx) => {
      const ky = kStart + kIdx * leafH;
      const kxEnd = bx - leafGap;
      const midX = bx - leafGap * 0.5;
      els.push(
        `<path d="M ${bx} ${bCenterY} C ${midX} ${bCenterY}, ${midX} ${ky}, ${kxEnd} ${ky}" fill="none" stroke="${lineColor}" stroke-width="1.4" stroke-linecap="round" />`,
      );
      els.push(
        `<text x="${kxEnd - 6}" y="${ky + 4}" text-anchor="end" font-size="12" fill="${leafText}">${esc(truncateLabel(kid, 16))}</text>`,
      );
    });
    curY += blockH + branchGap;
  }

  // Right side
  curY = centerY - rightTotalH / 2;
  for (const b of rightBranches) {
    const kids = (b.children || []).filter(Boolean).slice(0, 5);
    const blockH = Math.max(branchBoxH, Math.max(1, kids.length) * leafH);
    const bCenterY = curY + blockH / 2;
    const bLabel = truncateLabel(b.title, 14);
    const bw = Math.max(108, Math.min(rBranchW, approxTextWidth(bLabel, 13) + 28));
    const bx = rootX + rootW + colGap;
    const by = bCenterY - branchBoxH / 2;

    const c1x = rootX + rootW + colGap * 0.48;
    els.push(
      `<path d="M ${rootX + rootW} ${centerY} C ${c1x} ${centerY}, ${c1x} ${bCenterY}, ${bx} ${bCenterY}" fill="none" stroke="${lineColor}" stroke-width="1.8" stroke-linecap="round" />`,
    );
    els.push(
      `<rect x="${bx}" y="${by}" width="${bw}" height="${branchBoxH}" rx="9" fill="${branchFill}" stroke="${branchStroke}" stroke-width="1" />`,
    );
    els.push(
      `<text x="${bx + bw / 2}" y="${bCenterY + 4.5}" text-anchor="middle" font-size="13" font-weight="600" fill="${branchText}">${esc(bLabel)}</text>`,
    );

    const kStart = bCenterY - ((kids.length - 1) * leafH) / 2;
    kids.forEach((kid, kIdx) => {
      const ky = kStart + kIdx * leafH;
      const kxStart = bx + bw;
      const kxEnd = kxStart + leafGap;
      const midX = kxStart + leafGap * 0.5;
      els.push(
        `<path d="M ${kxStart} ${bCenterY} C ${midX} ${bCenterY}, ${midX} ${ky}, ${kxEnd} ${ky}" fill="none" stroke="${lineColor}" stroke-width="1.4" stroke-linecap="round" />`,
      );
      els.push(
        `<text x="${kxEnd + 6}" y="${ky + 4}" text-anchor="start" font-size="12" fill="${leafText}">${esc(truncateLabel(kid, 16))}</text>`,
      );
    });
    curY += blockH + branchGap;
  }

  // Root node on top
  els.push(`<rect x="${rootX}" y="${rootY}" width="${rootW}" height="${rootH}" rx="10" fill="${rootFill}" />`);
  els.push(
    `<text x="${rootX + rootW / 2}" y="${centerY + 5}" text-anchor="middle" font-size="14" font-weight="700" fill="#FFFFFF">${esc(rootText)}</text>`,
  );

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}" style="max-width:100%;height:auto;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Noto Sans CJK SC',sans-serif;">${els.join('')}</svg>`;
  return { svg, width: totalW, height: totalH };
}

export function ClassroomMindMap({ data, lessonTitle }: ClassroomMindMapProps) {
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const [zoom, setZoom] = useState<number>(1);
  const [viewMode, setViewMode] = useState<'graph' | 'outline'>('graph');

  const layout = useMemo(() => {
    if (!data || !Array.isArray(data.branches) || data.branches.length === 0) return null;
    const rootText = truncateLabel(data.root || lessonTitle || '本节思维图谱', 20);
    const branches = data.branches.filter((b) => b?.title?.trim()).slice(0, 6);
    const leftCount = Math.floor(branches.length / 2);
    const leftBranches = branches.slice(0, leftCount);
    const rightBranches = branches.slice(leftCount);

    const leafH = 28;
    const branchGap = 22;
    const branchBoxH = 36;
    const padX = 22;
    const padY = 22;
    const colGap = 40;
    const leafGap = 32;

    const sideHeight = (list: typeof branches) => {
      if (list.length === 0) return 60;
      return (
        list.reduce((sum, b) => {
          const kids = Math.max(1, (b.children || []).length);
          return sum + Math.max(branchBoxH, kids * leafH) + branchGap;
        }, 0) - branchGap
      );
    };

    const leftTotalH = sideHeight(leftBranches);
    const rightTotalH = sideHeight(rightBranches);
    const totalH = Math.max(leftTotalH, rightTotalH, 130) + padY * 2;
    const centerY = totalH / 2;
    const rootW = Math.max(164, Math.min(260, approxTextWidth(rootText, 14) + 32));
    const rootH = 44;

    const maxBW = (list: typeof branches) =>
      list.reduce((m, b) => Math.max(m, approxTextWidth(truncateLabel(b.title, 14), 13) + 28), 108);
    const maxLW = (list: typeof branches) =>
      list.reduce(
        (m, b) =>
          Math.max(
            m,
            (b.children || []).reduce(
              (km, c) => Math.max(km, approxTextWidth(truncateLabel(c, 16), 12) + 14),
              68,
            ),
          ),
        84,
      );

    const lLW = leftBranches.length > 0 ? maxLW(leftBranches) : 0;
    const lBW = leftBranches.length > 0 ? maxBW(leftBranches) : 0;
    const rBW = rightBranches.length > 0 ? maxBW(rightBranches) : 0;
    const rLW = rightBranches.length > 0 ? maxLW(rightBranches) : 0;
    const leftSpan = leftBranches.length > 0 ? lLW + leafGap + lBW + colGap : 0;
    const rightSpan = rightBranches.length > 0 ? colGap + rBW + leafGap + rLW : 0;
    const totalW = Math.max(460, padX * 2 + leftSpan + rootW + rightSpan);
    const rootX = padX + leftSpan;
    const rootY = centerY - rootH / 2;

    type NodeBox = { x: number; y: number; w: number; h: number; cy: number; label: string };
    type LeafLabel = { x: number; y: number; align: 'start' | 'end'; label: string };
    const paths: { d: string; strokeWidth: number }[] = [];
    const branchNodes: NodeBox[] = [];
    const leaves: LeafLabel[] = [];

    let curY = centerY - leftTotalH / 2;
    for (const b of leftBranches) {
      const kids = (b.children || []).filter(Boolean).slice(0, 5);
      const blockH = Math.max(branchBoxH, Math.max(1, kids.length) * leafH);
      const bCy = curY + blockH / 2;
      const label = truncateLabel(b.title, 14);
      const bw = Math.max(104, Math.min(lBW, approxTextWidth(label, 13) + 28));
      const bx = rootX - colGap - bw;
      const by = bCy - branchBoxH / 2;
      const c1x = rootX - colGap * 0.48;
      paths.push({
        d: `M ${rootX} ${centerY} C ${c1x} ${centerY}, ${c1x} ${bCy}, ${bx + bw} ${bCy}`,
        strokeWidth: 1.8,
      });
      branchNodes.push({ x: bx, y: by, w: bw, h: branchBoxH, cy: bCy, label });

      const kStart = bCy - ((kids.length - 1) * leafH) / 2;
      kids.forEach((kid, idx) => {
        const ky = kStart + idx * leafH;
        const kxEnd = bx - leafGap;
        const midX = bx - leafGap * 0.5;
        paths.push({
          d: `M ${bx} ${bCy} C ${midX} ${bCy}, ${midX} ${ky}, ${kxEnd} ${ky}`,
          strokeWidth: 1.4,
        });
        leaves.push({ x: kxEnd - 6, y: ky + 4, align: 'end', label: truncateLabel(kid, 16) });
      });
      curY += blockH + branchGap;
    }

    curY = centerY - rightTotalH / 2;
    for (const b of rightBranches) {
      const kids = (b.children || []).filter(Boolean).slice(0, 5);
      const blockH = Math.max(branchBoxH, Math.max(1, kids.length) * leafH);
      const bCy = curY + blockH / 2;
      const label = truncateLabel(b.title, 14);
      const bw = Math.max(104, Math.min(rBW, approxTextWidth(label, 13) + 28));
      const bx = rootX + rootW + colGap;
      const by = bCy - branchBoxH / 2;
      const c1x = rootX + rootW + colGap * 0.48;
      paths.push({
        d: `M ${rootX + rootW} ${centerY} C ${c1x} ${centerY}, ${c1x} ${bCy}, ${bx} ${bCy}`,
        strokeWidth: 1.8,
      });
      branchNodes.push({ x: bx, y: by, w: bw, h: branchBoxH, cy: bCy, label });

      const kStart = bCy - ((kids.length - 1) * leafH) / 2;
      kids.forEach((kid, idx) => {
        const ky = kStart + idx * leafH;
        const kxStart = bx + bw;
        const kxEnd = kxStart + leafGap;
        const midX = kxStart + leafGap * 0.5;
        paths.push({
          d: `M ${kxStart} ${bCy} C ${midX} ${bCy}, ${midX} ${ky}, ${kxEnd} ${ky}`,
          strokeWidth: 1.4,
        });
        leaves.push({ x: kxEnd + 6, y: ky + 4, align: 'start', label: truncateLabel(kid, 16) });
      });
      curY += blockH + branchGap;
    }

    return {
      totalW,
      totalH,
      centerY,
      root: { x: rootX, y: rootY, w: rootW, h: rootH, label: rootText },
      paths,
      branchNodes,
      leaves,
      branches,
    };
  }, [data, lessonTitle]);

  if (!layout) {
    return (
      <Card variant="soft" padding="lg">
        <View style={{ alignItems: 'center', gap: 6, paddingVertical: 14 }}>
          <SymbolIcon name="point.3.connected.trianglepath.dotted" size={26} color={colors.textDim} />
          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
            暂未生成思维图谱
          </Text>
          <Text style={[typography.caption1, { color: colors.textMuted, textAlign: 'center' }]}>
            云端完成自动转写与分析后，将自动呈现本节课的知识脉络思维导图。
          </Text>
        </View>
      </Card>
    );
  }

  const rootFill = isDark ? '#109A5E' : '#0B9B59';
  const branchFill = isDark ? '#163529' : '#E7F7EE';
  const branchStroke = isDark ? '#1F5C43' : '#C4EAD6';
  const branchTextColor = isDark ? '#D6F5E3' : '#14532D';
  const leafTextColor = isDark ? '#E2E8F0' : '#1F2937';
  const lineColor = isDark ? '#22B573' : '#16A364';

  const handleCopyOutline = () => {
    const lines = [
      `# ${layout.root.label}`,
      ...layout.branches.flatMap((b) => [
        `- ${b.title}`,
        ...(b.children || []).map((c) => `  - ${c}`),
      ]),
    ];
    void copyTextToClipboard(lines.join('\n')).then((ok) => {
      if (ok) {
        triggerSuccessHaptic();
        showToast('已复制思维图谱 Markdown 大纲', 'success');
      }
    });
  };

  return (
    <View style={{ gap: spacing.sm }}>
      <View style={styles.toolbar}>
        <View style={styles.toolbarLeft}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setViewMode('graph');
            }}
            style={[
              styles.modeBtn,
              {
                backgroundColor: viewMode === 'graph' ? colors.accentSoft : colors.surfaceSoft,
                borderRadius: radii.pill,
              },
            ]}>
            <Text
              style={[
                typography.caption2,
                { color: viewMode === 'graph' ? colors.accent : colors.textMuted, fontWeight: '600' },
              ]}>
              导图视图
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setViewMode('outline');
            }}
            style={[
              styles.modeBtn,
              {
                backgroundColor: viewMode === 'outline' ? colors.accentSoft : colors.surfaceSoft,
                borderRadius: radii.pill,
              },
            ]}>
            <Text
              style={[
                typography.caption2,
                { color: viewMode === 'outline' ? colors.accent : colors.textMuted, fontWeight: '600' },
              ]}>
              大纲视图
            </Text>
          </Pressable>
        </View>

        <View style={styles.toolbarRight}>
          {viewMode === 'graph' ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                setZoom((z) => (z === 1 ? 1.25 : z === 1.25 ? 0.8 : 1));
              }}>
              <Pill label={`${Math.round(zoom * 100)}%`} tone="neutral" size="sm" />
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" hitSlop={8} onPress={handleCopyOutline}>
            <Pill label="复制大纲" icon="doc.on.doc" tone="neutral" size="sm" />
          </Pressable>
        </View>
      </View>

      {viewMode === 'graph' ? (
        <Card variant="surface" padding="sm">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingVertical: 6 }}>
            <Svg
              width={Math.round(layout.totalW * zoom)}
              height={Math.round(layout.totalH * zoom)}
              viewBox={`0 0 ${layout.totalW} ${layout.totalH}`}>
              {layout.paths.map((p, idx) => (
                <Path
                  key={`p-${idx}`}
                  d={p.d}
                  fill="none"
                  stroke={lineColor}
                  strokeWidth={p.strokeWidth}
                  strokeLinecap="round"
                />
              ))}
              {layout.branchNodes.map((b, idx) => (
                <React.Fragment key={`b-${idx}`}>
                  <Rect
                    x={b.x}
                    y={b.y}
                    width={b.w}
                    height={b.h}
                    rx={9}
                    fill={branchFill}
                    stroke={branchStroke}
                    strokeWidth={1}
                  />
                  <SvgText
                    x={b.x + b.w / 2}
                    y={b.cy + 4.5}
                    textAnchor="middle"
                    fontSize={13}
                    fontWeight="600"
                    fill={branchTextColor}>
                    {b.label}
                  </SvgText>
                </React.Fragment>
              ))}
              {layout.leaves.map((lf, idx) => (
                <SvgText
                  key={`l-${idx}`}
                  x={lf.x}
                  y={lf.y}
                  textAnchor={lf.align}
                  fontSize={12}
                  fill={leafTextColor}>
                  {lf.label}
                </SvgText>
              ))}
              <Rect
                x={layout.root.x}
                y={layout.root.y}
                width={layout.root.w}
                height={layout.root.h}
                rx={10}
                fill={rootFill}
              />
              <SvgText
                x={layout.root.x + layout.root.w / 2}
                y={layout.centerY + 5}
                textAnchor="middle"
                fontSize={14}
                fontWeight="700"
                fill="#FFFFFF">
                {layout.root.label}
              </SvgText>
            </Svg>
          </ScrollView>
          <Text style={[typography.caption2, { color: colors.textDim, textAlign: 'center', marginTop: 4 }]}>
            左右滑动查看完整导图 · 点击右上角缩放比例或切换大纲
          </Text>
        </Card>
      ) : (
        <Card variant="surface" padding="md">
          <View style={{ gap: 12 }}>
            <Text style={[typography.headline, { color: colors.text }]}>{layout.root.label}</Text>
            {layout.branches.map((b, idx) => (
              <View
                key={`ob-${idx}`}
                style={[
                  styles.outlineBranch,
                  { borderLeftColor: lineColor, paddingLeft: 10 },
                ]}>
                <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                  {b.title}
                </Text>
                <View style={{ gap: 4, marginTop: 4 }}>
                  {(b.children || []).map((c, cIdx) => (
                    <Text key={`oc-${cIdx}`} style={[typography.footnote, { color: colors.textMuted }]}>
                      · {c}
                    </Text>
                  ))}
                </View>
              </View>
            ))}
          </View>
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  toolbarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  toolbarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  modeBtn: {
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  outlineBranch: {
    borderLeftWidth: 2.5,
  },
});
