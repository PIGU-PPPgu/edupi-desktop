import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  type GestureResponderEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { useTheme } from '@/theme';

import { triggerLightHaptic } from './haptics';
import { SymbolIcon } from './SymbolIcon';

export type ThinkingShape = 'magnifier' | 'cube' | 'bricks' | 'arm' | 'gift';
export type ThinkingDisplayMode = 'show' | 'hide';

export interface ThinkingStepItem {
  label: string;
  shape: ThinkingShape;
  status: 'active' | 'done';
}

export interface ParsedThinkingBlock {
  state: 'thinking' | 'complete';
  elapsedMs: number;
  steps: ThinkingStepItem[];
  reasoning: string;
  activeSkills?: string[];
  isLegacy?: boolean;
}

const VALID_SHAPES: readonly ThinkingShape[] = ['magnifier', 'cube', 'bricks', 'arm', 'gift'];
const DISPLAY_MODE_KEY = 'edupi_chat_thinking_display_mode';
let cachedDisplayMode: ThinkingDisplayMode | null = null;
let displayModeHydrated = false;
let displayModeMutationEpoch = 0;
let displayModeHydratePromise: Promise<ThinkingDisplayMode> | null = null;
const displayModeListeners = new Set<(mode: ThinkingDisplayMode) => void>();

export function subscribeThinkingDisplayMode(
  listener: (mode: ThinkingDisplayMode) => void,
): () => void {
  displayModeListeners.add(listener);
  return () => {
    displayModeListeners.delete(listener);
  };
}

export function getThinkingDisplayModeSync(): ThinkingDisplayMode {
  return cachedDisplayMode ?? 'show';
}

export async function loadThinkingDisplayMode(): Promise<ThinkingDisplayMode> {
  if (displayModeHydrated && cachedDisplayMode) return cachedDisplayMode;
  if (displayModeHydratePromise) return displayModeHydratePromise;
  const startEpoch = displayModeMutationEpoch;
  displayModeHydratePromise = (async () => {
    try {
      const saved = await SecureStore.getItemAsync(DISPLAY_MODE_KEY);
      if (displayModeMutationEpoch === startEpoch) {
        cachedDisplayMode = saved === 'hide' ? 'hide' : 'show';
      }
      displayModeHydrated = true;
      return cachedDisplayMode ?? 'show';
    } catch {
      displayModeHydrated = true;
      return cachedDisplayMode ?? 'show';
    } finally {
      displayModeHydratePromise = null;
    }
  })();
  return displayModeHydratePromise;
}

export function saveThinkingDisplayMode(mode: ThinkingDisplayMode): void {
  displayModeMutationEpoch += 1;
  displayModeHydrated = true;
  cachedDisplayMode = mode;
  for (const fn of displayModeListeners) {
    try {
      fn(mode);
    } catch {
      // ignore
    }
  }
  void SecureStore.setItemAsync(DISPLAY_MODE_KEY, mode).catch(() => {});
}

function normalizeShape(raw: unknown, fallbackIndex = 0): ThinkingShape {
  if (typeof raw === 'string' && (VALID_SHAPES as readonly string[]).includes(raw)) {
    return raw as ThinkingShape;
  }
  return VALID_SHAPES[fallbackIndex % VALID_SHAPES.length];
}

export function stripDsmlTags(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<[|｜]{1,2}DSML[|｜]{1,2}function_calls>[\s\S]*?<\/[|｜]{1,2}DSML[|｜]{1,2}function_calls>/gu, '')
    .replace(/<\/?[|｜]{1,2}DSML[|｜]{1,2}[^>]*>/gu, '')
    .replace(/<[|｜]{1,2}DSML[|｜]{1,2}[\s\S]*$/gu, '')
    .trimEnd();
}

/**
 * Extracts structured `edupi-thinking` JSON envelopes OR legacy `> **思考摘要**` /
 * `> **深度思考中…**` blockquotes from assistant message markdown, returning clean
 * answer markdown free of raw thinking clutter or stray DSML tags.
 */
export function extractThinkingFromMarkdown(raw: string): {
  thinking: ParsedThinkingBlock | null;
  cleanMarkdown: string;
} {
  if (!raw) return { thinking: null, cleanMarkdown: '' };
  const sanitized = stripDsmlTags(raw);

  // 1. New structured ```edupi-thinking ... ``` envelope (completed)
  const closedMatch = sanitized.match(/^```edupi-thinking\s*\n([\s\S]*?)\n```(?:\s*\n)?([\s\S]*)$/u);
  if (closedMatch) {
    const jsonRaw = closedMatch[1].trim();
    const rest = closedMatch[2].trim();
    try {
      const parsed = JSON.parse(jsonRaw) as {
        state?: unknown;
        elapsedMs?: unknown;
        steps?: { label?: unknown; shape?: unknown; status?: unknown }[];
        reasoning?: unknown;
        activeSkills?: unknown;
      };
      const state: 'thinking' | 'complete' = parsed.state === 'complete' ? 'complete' : 'thinking';
      const elapsedMs =
        typeof parsed.elapsedMs === 'number' && Number.isFinite(parsed.elapsedMs)
          ? Math.max(0, parsed.elapsedMs)
          : 0;
      const activeSkills = Array.isArray(parsed.activeSkills)
        ? parsed.activeSkills
            .map((v) => (typeof v === 'string' ? v.trim().slice(0, 32) : ''))
            .filter(Boolean)
            .slice(0, 3)
        : [];
      const steps: ThinkingStepItem[] = Array.isArray(parsed.steps)
        ? parsed.steps
            .map((item, idx): ThinkingStepItem | null => {
              const label = typeof item?.label === 'string' ? item.label.trim() : '';
              if (!label) return null;
              return {
                label,
                shape: normalizeShape(item?.shape, idx),
                status: state === 'complete' || item?.status === 'done' ? 'done' : 'active',
              };
            })
            .filter((x): x is ThinkingStepItem => x !== null)
        : [];
      const reasoning = typeof parsed.reasoning === 'string' ? parsed.reasoning.trim() : '';
      return {
        thinking: {
          state,
          elapsedMs,
          steps:
            steps.length > 0
              ? steps
              : [
                  {
                    label: state === 'complete' ? '完成分析与结论核对' : '正在思考与梳理依据',
                    shape: state === 'complete' ? 'gift' : 'cube',
                    status: state === 'complete' ? 'done' : 'active',
                  },
                ],
          reasoning,
          ...(activeSkills.length > 0 ? { activeSkills } : {}),
        },
        cleanMarkdown: rest,
      };
    } catch {
      return {
        thinking: {
          state: 'thinking',
          elapsedMs: 0,
          steps: [{ label: '正在思考与读取上下文', shape: 'magnifier', status: 'active' }],
          reasoning: '',
        },
        cleanMarkdown: rest,
      };
    }
  }

  // 2. Partial streaming ```edupi-thinking envelope before closing fence arrives
  if (sanitized.startsWith('```edupi-thinking')) {
    return {
      thinking: {
        state: 'thinking',
        elapsedMs: 0,
        steps: [{ label: '正在思考与梳理上下文', shape: 'magnifier', status: 'active' }],
        reasoning: '',
      },
      cleanMarkdown: '',
    };
  }

  // 3. Legacy blockquote thinking format saved in older conversations
  const legacyMatch = sanitized.match(/^> \*\*(思考摘要|深度思考中…)\*\*\n((?:>.*(?:\n|$))*)([\s\S]*)$/u);
  if (legacyMatch) {
    const isLive = legacyMatch[1] === '深度思考中…';
    const quoted = legacyMatch[2]
      .split('\n')
      .map((line) => line.replace(/^>\s?/u, ''))
      .join('\n')
      .trim();
    const rest = legacyMatch[3].trim();
    const snippetLines = quoted
      .split(/\n+/u)
      .map((l) => l.trim())
      .filter((l) => l.length > 4)
      .slice(0, 3);
    const derivedSteps: ThinkingStepItem[] =
      snippetLines.length > 0
        ? snippetLines.map((line, idx) => ({
            label: line.length > 26 ? `${line.slice(0, 26)}…` : line,
            shape: VALID_SHAPES[idx % 4],
            status: isLive && idx === snippetLines.length - 1 ? 'active' : 'done',
          }))
        : [
            {
              label: isLive ? '深度思考与学情分析中' : '已完成深度思考与校核',
              shape: isLive ? 'cube' : 'gift',
              status: isLive ? 'active' : 'done',
            },
          ];
    if (!isLive) {
      derivedSteps.push({ label: '整理最终回复', shape: 'gift', status: 'done' });
    }
    return {
      thinking: {
        state: isLive ? 'thinking' : 'complete',
        elapsedMs: Math.max(1200, Math.min(28_000, quoted.length * 14)),
        steps: derivedSteps,
        reasoning: quoted,
        isLegacy: true,
      },
      cleanMarkdown: rest,
    };
  }

  return { thinking: null, cleanMarkdown: sanitized };
}

// ============================================================================
// 3D Particle Geometry Engine (68 particles across 5 recognizable 3D sculptures)
// Pure deterministic math — zero external font/runtime dependencies, Fabric-safe
// ============================================================================
const PARTICLE_COUNT = 68;
type Vec3 = [number, number, number];

function resampleToCount(points: Vec3[], count: number): Vec3[] {
  if (points.length === 0) {
    return Array.from({ length: count }, () => [0, 0, 0] as Vec3);
  }
  const out: Vec3[] = [];
  for (let i = 0; i < count; i += 1) {
    const idx = Math.floor((i * points.length) / count) % points.length;
    out.push(points[idx]);
  }
  return out;
}

function addSegment(out: Vec3[], a: Vec3, b: Vec3, steps: number) {
  for (let i = 0; i <= steps; i += 1) {
    const t = steps === 0 ? 0 : i / steps;
    out.push([
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ]);
  }
}

function buildMagnifier(): Vec3[] {
  const pts: Vec3[] = [];
  const cx = -0.18;
  const cy = -0.18;
  const r = 0.56;
  // Double-depth 3D glass rim
  for (let i = 0; i < 36; i += 1) {
    const a = (i / 36) * Math.PI * 2;
    const z = i % 2 === 0 ? 0.08 : -0.08;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, z]);
  }
  // Inner lens shimmer arc
  for (let i = 0; i < 10; i += 1) {
    const a = -Math.PI * 0.85 + (i / 9) * Math.PI * 0.55;
    pts.push([cx + Math.cos(a) * (r * 0.62), cy + Math.sin(a) * (r * 0.62), 0.14]);
  }
  // Cylindrical diagonal handle
  for (let i = 0; i < 22; i += 1) {
    const t = i / 21;
    const base = 0.24 + t * 0.66;
    const angle = (i * 1.9) % (Math.PI * 2);
    const rad = 0.075;
    pts.push([
      base + Math.cos(angle) * rad * 0.5,
      base + Math.sin(angle) * rad * 0.5,
      Math.sin(angle) * rad,
    ]);
  }
  return resampleToCount(pts, PARTICLE_COUNT);
}

function buildCube(): Vec3[] {
  const pts: Vec3[] = [];
  const s = 0.58;
  const corners: Vec3[] = [
    [-s, -s, -s],
    [s, -s, -s],
    [s, s, -s],
    [-s, s, -s],
    [-s, -s, s],
    [s, -s, s],
    [s, s, s],
    [-s, s, s],
  ];
  const edges: [number, number][] = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  for (const [u, v] of edges) {
    addSegment(pts, corners[u], corners[v], 3);
  }
  // Subtle Rubik-style center grid dots on each face
  const faceOffsets = [-0.22, 0.22];
  for (const a of faceOffsets) {
    for (const b of faceOffsets) {
      pts.push([a, b, s], [a, b, -s], [s, a, b], [-s, a, b]);
    }
  }
  return resampleToCount(pts, PARTICLE_COUNT);
}

function buildBricks(): Vec3[] {
  const pts: Vec3[] = [];
  const addBrick = (cx: number, cy: number, cz: number, w: number, h: number, d: number) => {
    const hw = w / 2;
    const hh = h / 2;
    const hd = d / 2;
    const c: Vec3[] = [
      [cx - hw, cy - hh, cz - hd],
      [cx + hw, cy - hh, cz - hd],
      [cx + hw, cy + hh, cz - hd],
      [cx - hw, cy + hh, cz - hd],
      [cx - hw, cy - hh, cz + hd],
      [cx + hw, cy - hh, cz + hd],
      [cx + hw, cy + hh, cz + hd],
      [cx - hw, cy + hh, cz + hd],
    ];
    const edges: [number, number][] = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    for (const [u, v] of edges) {
      addSegment(pts, c[u], c[v], 1);
    }
    // Top studs
    pts.push([cx - hw * 0.45, cy - hh - 0.08, cz]);
    pts.push([cx + hw * 0.45, cy - hh - 0.08, cz]);
  };
  // Bottom row (2 bricks) + top interlocking brick
  addBrick(-0.36, 0.34, 0, 0.64, 0.32, 0.44);
  addBrick(0.36, 0.34, 0, 0.64, 0.32, 0.44);
  addBrick(0, -0.14, 0, 0.72, 0.32, 0.44);
  return resampleToCount(pts, PARTICLE_COUNT);
}

function buildArm(): Vec3[] {
  const pts: Vec3[] = [];
  // Circular rotary base plinth
  for (let i = 0; i < 14; i += 1) {
    const a = (i / 14) * Math.PI * 2;
    pts.push([-0.38 + Math.cos(a) * 0.34, 0.66, Math.sin(a) * 0.34]);
  }
  // Lower boom arm
  addSegment(pts, [-0.38, 0.62, 0.06], [-0.46, 0.04, 0.06], 7);
  addSegment(pts, [-0.38, 0.62, -0.06], [-0.46, 0.04, -0.06], 7);
  // Elbow joint ring
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * Math.PI * 2;
    pts.push([-0.46 + Math.cos(a) * 0.14, 0.02 + Math.sin(a) * 0.14, 0]);
  }
  // Forearm extending up-right
  addSegment(pts, [-0.42, 0.0, 0.05], [0.22, -0.44, 0.05], 8);
  addSegment(pts, [-0.42, 0.0, -0.05], [0.22, -0.44, -0.05], 8);
  // Wrist joint + twin claw gripper
  addSegment(pts, [0.22, -0.44, 0], [0.56, -0.58, 0.1], 4);
  addSegment(pts, [0.56, -0.58, 0.1], [0.74, -0.34, 0.06], 3);
  addSegment(pts, [0.22, -0.44, 0], [0.52, -0.18, -0.1], 4);
  addSegment(pts, [0.52, -0.18, -0.1], [0.74, -0.22, -0.06], 3);
  return resampleToCount(pts, PARTICLE_COUNT);
}

function buildGift(): Vec3[] {
  const pts: Vec3[] = [];
  const w = 0.56;
  const top = -0.24;
  const bot = 0.66;
  const d = 0.5;
  const corners: Vec3[] = [
    [-w, top, -d], [w, top, -d], [w, bot, -d], [-w, bot, -d],
    [-w, top, d], [w, top, d], [w, bot, d], [-w, bot, d],
  ];
  const edges: [number, number][] = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  for (const [u, v] of edges) {
    addSegment(pts, corners[u], corners[v], 2);
  }
  // Cross ribbon bands
  addSegment(pts, [0, top, d], [0, bot, d], 4);
  addSegment(pts, [0, top, -d], [0, bot, -d], 4);
  addSegment(pts, [-w, top, 0], [w, top, 0], 4);
  // Twin bow loops on top
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * Math.PI * 2;
    pts.push([-0.24 + Math.cos(a) * 0.22, top - 0.22 + Math.sin(a) * 0.18, Math.sin(a) * 0.12]);
    pts.push([0.24 + Math.cos(a) * 0.22, top - 0.22 + Math.sin(a) * 0.18, -Math.sin(a) * 0.12]);
  }
  return resampleToCount(pts, PARTICLE_COUNT);
}

const SHAPE_POINTS: Record<ThinkingShape, Vec3[]> = {
  magnifier: buildMagnifier(),
  cube: buildCube(),
  bricks: buildBricks(),
  arm: buildArm(),
  gift: buildGift(),
};

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// ============================================================================
// 3×3 Pulsing Dot Grid (Reference tp-grid — pure RN Animated, zero Reanimated)
// ============================================================================
function ThinkingDotGrid({
  active,
  color,
  accentColor,
}: {
  active: boolean;
  color: string;
  accentColor: string;
}) {
  const [anims] = useState(() => Array.from({ length: 9 }, () => new Animated.Value(0.45)));

  useEffect(() => {
    if (!active) {
      anims.forEach((a) => {
        a.stopAnimation();
        a.setValue(0.65);
      });
      return;
    }
    const maxDelay = 4 * 110;
    const loops = anims.map((anim, idx) => {
      const row = Math.floor(idx / 3);
      const col = idx % 3;
      const delay = (row + col) * 110;
      const trail = Math.max(0, maxDelay - delay);
      const loop = Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(anim, {
            toValue: 1,
            duration: 380,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(anim, {
            toValue: 0.24,
            duration: 440,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.delay(trail),
        ]),
      );
      loop.start();
      return loop;
    });
    return () => {
      loops.forEach((l) => l.stop());
    };
  }, [active, anims]);

  return (
    <View style={styles.dotGrid} accessibilityElementsHidden>
      {anims.map((opacity, idx) => (
        <Animated.View
          key={idx}
          style={[
            styles.dotCell,
            {
              backgroundColor: idx === 4 ? accentColor : color,
              opacity,
            },
          ]}
        />
      ))}
    </View>
  );
}

interface ProjectedParticle {
  id: number;
  cx: number;
  cy: number;
  r: number;
  opacity: number;
  z: number;
  accent: boolean;
}

function projectParticles(
  fromPts: Vec3[],
  toPts: Vec3[],
  currentOut: Vec3[],
  rawT: number,
  yaw: number,
  pitch: number,
  size: number,
): ProjectedParticle[] {
  const t = easeInOutCubic(Math.max(0, Math.min(1, rawT)));
  const swirl = Math.sin(Math.PI * Math.max(0, Math.min(1, rawT))) * 0.14;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosX = Math.cos(pitch);
  const sinX = Math.sin(pitch);
  const half = size / 2;
  const scale = size * 0.36;

  const out: ProjectedParticle[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const a = fromPts[i];
    const b = toPts[i];
    const phase = (i / PARTICLE_COUNT) * Math.PI * 2;
    const mx = a[0] + (b[0] - a[0]) * t + Math.cos(phase) * swirl;
    const my = a[1] + (b[1] - a[1]) * t + Math.sin(phase) * swirl;
    const mz = a[2] + (b[2] - a[2]) * t;

    currentOut[i][0] = mx;
    currentOut[i][1] = my;
    currentOut[i][2] = mz;

    const rx = mx * cosY + mz * sinY;
    const rz1 = -mx * sinY + mz * cosY;
    const ry = my * cosX - rz1 * sinX;
    const rz = my * sinX + rz1 * cosX;

    const persp = 2.65 / (2.65 - rz);
    const sx = half + rx * scale * persp;
    const sy = half + ry * scale * persp;
    const depthNorm = Math.max(0, Math.min(1, (rz + 1.1) / 2.2));

    out.push({
      id: i,
      cx: sx,
      cy: sy,
      r: 1.35 + depthNorm * 1.65,
      opacity: 0.24 + depthNorm * 0.72,
      z: rz,
      accent: i % 5 === 0,
    });
  }
  out.sort((p, q) => p.z - q.z);
  return out;
}

// ============================================================================
// Interactive 3D Particle Morph SVG Stage
// ============================================================================
function ParticleMorphStage({
  shape,
  animating,
  size = 98,
  primaryColor,
  accentColor,
  haloColor,
}: {
  shape: ThinkingShape;
  animating: boolean;
  size?: number;
  primaryColor: string;
  accentColor: string;
  haloColor: string;
}) {
  const fromRef = useRef<Vec3[]>(SHAPE_POINTS[shape]);
  const toRef = useRef<Vec3[]>(SHAPE_POINTS[shape]);
  const currentRef = useRef<Vec3[]>(SHAPE_POINTS[shape].map((p) => [...p] as Vec3));
  const morphStartRef = useRef<number>(0);
  const yawRef = useRef<number>(0.45);
  const pitchRef = useRef<number>(0.24);
  const velYawRef = useRef<number>(0);
  const velPitchRef = useRef<number>(0);
  const draggingRef = useRef<boolean>(false);
  const lastTouchRef = useRef<{ x: number; y: number } | null>(null);
  const [projected, setProjected] = useState<ProjectedParticle[]>(() =>
    projectParticles(
      SHAPE_POINTS[shape],
      SHAPE_POINTS[shape],
      SHAPE_POINTS[shape].map((p) => [...p] as Vec3),
      1,
      0.45,
      0.24,
      size,
    ),
  );

  const renderFrame = useCallback(() => {
    const elapsed = morphStartRef.current === 0 ? 720 : Date.now() - morphStartRef.current;
    const rawT = Math.min(1, elapsed / 720);
    setProjected(
      projectParticles(
        fromRef.current,
        toRef.current,
        currentRef.current,
        rawT,
        yawRef.current,
        pitchRef.current,
        size,
      ),
    );
  }, [size]);

  // Trigger smooth 3D particle morph whenever target shape changes
  useEffect(() => {
    fromRef.current = currentRef.current.map((p) => [...p] as Vec3);
    toRef.current = SHAPE_POINTS[shape];
    morphStartRef.current = Date.now();
    const id = requestAnimationFrame(() => renderFrame());
    return () => cancelAnimationFrame(id);
  }, [renderFrame, shape]);

  const handleTouchStart = useCallback((e: GestureResponderEvent) => {
    draggingRef.current = true;
    lastTouchRef.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
  }, []);

  const handleTouchMove = useCallback(
    (e: GestureResponderEvent) => {
      const prev = lastTouchRef.current;
      const nx = e.nativeEvent.pageX;
      const ny = e.nativeEvent.pageY;
      lastTouchRef.current = { x: nx, y: ny };
      if (!prev) return;
      const ddx = nx - prev.x;
      const ddy = ny - prev.y;
      yawRef.current += ddx * 0.022;
      pitchRef.current = Math.max(-1.1, Math.min(1.1, pitchRef.current + ddy * 0.018));
      velYawRef.current = ddx * 0.008;
      velPitchRef.current = ddy * 0.006;
      renderFrame();
    },
    [renderFrame],
  );

  const handleTouchEnd = useCallback(() => {
    draggingRef.current = false;
    lastTouchRef.current = null;
  }, []);

  useEffect(() => {
    if (!animating) return;
    let rafId = 0;
    let lastDraw = 0;

    const tick = (now: number) => {
      if (now - lastDraw >= 33) {
        lastDraw = now;
        if (!draggingRef.current) {
          yawRef.current += 0.019 + velYawRef.current;
          pitchRef.current = Math.max(
            -0.95,
            Math.min(0.95, pitchRef.current + velPitchRef.current + Math.sin(now * 0.0012) * 0.002),
          );
          velYawRef.current *= 0.9;
          velPitchRef.current *= 0.9;
        }
        renderFrame();
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [animating, renderFrame]);

  return (
    <View
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={handleTouchStart}
      onResponderMove={handleTouchMove}
      onResponderRelease={handleTouchEnd}
      onResponderTerminate={handleTouchEnd}
      accessibilityLabel="思考粒子形态动画，可左右拖动旋转视角"
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Circle cx={size / 2} cy={size / 2} r={size * 0.4} fill={haloColor} />
        {projected.map((p) => (
          <Circle
            key={p.id}
            cx={p.cx}
            cy={p.cy}
            r={p.r}
            fill={p.accent ? accentColor : primaryColor}
            opacity={p.opacity}
          />
        ))}
      </Svg>
    </View>
  );
}

// ============================================================================
// Main Component: ThinkingMorphCard
// ============================================================================
export interface ThinkingMorphCardProps {
  thinking: ParsedThinkingBlock;
  /** Live turn still streaming from server */
  isStreaming: boolean;
  /** True once clean answer prose has begun streaming (prevents fighting between thinking & answer) */
  answerStarted?: boolean;
  /** True while a backend tool call is actively executing */
  activeToolRunning?: boolean;
  /** User global preference: 'show' expands while thinking, 'hide' keeps minimal 1-line bar */
  displayMode: ThinkingDisplayMode;
  /** Increment externally (e.g. from answer action bar) to trigger particle replay */
  replayNonce?: number;
}

function areThinkingPropsEqual(
  prev: ThinkingMorphCardProps,
  next: ThinkingMorphCardProps,
): boolean {
  if (
    prev.isStreaming !== next.isStreaming ||
    Boolean(prev.answerStarted) !== Boolean(next.answerStarted) ||
    Boolean(prev.activeToolRunning) !== Boolean(next.activeToolRunning) ||
    prev.displayMode !== next.displayMode ||
    (prev.replayNonce ?? 0) !== (next.replayNonce ?? 0)
  ) {
    return false;
  }
  const pt = prev.thinking;
  const nt = next.thinking;
  if (
    pt.state !== nt.state ||
    pt.steps.length !== nt.steps.length ||
    pt.reasoning.length !== nt.reasoning.length ||
    (pt.activeSkills?.join('|') ?? '') !== (nt.activeSkills?.join('|') ?? '')
  ) {
    return false;
  }
  // Ignore tiny elapsedMs jitter once settled so answer token streaming never re-renders the card
  const settled = (!next.isStreaming || (Boolean(next.answerStarted) && !next.activeToolRunning)) && nt.state === 'complete';
  if (!settled && Math.abs(pt.elapsedMs - nt.elapsedMs) >= 250) {
    return false;
  }
  const pLast = pt.steps[pt.steps.length - 1];
  const nLast = nt.steps[nt.steps.length - 1];
  if (pLast?.label !== nLast?.label || pLast?.status !== nLast?.status || pLast?.shape !== nLast?.shape) {
    return false;
  }
  return true;
}

export const ThinkingMorphCard = React.memo(function ThinkingMorphCard({
  thinking,
  isStreaming,
  answerStarted = false,
  activeToolRunning = false,
  displayMode,
  replayNonce = 0,
}: ThinkingMorphCardProps) {
  const { colors, radii, typography } = useTheme();
  // Once answer prose has begun streaming and no tool is actively running, settle thinking cleanly
  // so the thinking card never flickers or fights the streamed answer underneath.
  const isActivelyThinking =
    isStreaming &&
    (activeToolRunning || (thinking.state === 'thinking' && !answerStarted));
  const currentPhase: 'thinking' | 'complete' = isActivelyThinking ? 'thinking' : 'complete';

  // Phase-scoped manual override: automatically resets to collapsed when thinking completes!
  const [manualToggle, setManualToggle] = useState<{
    phase: 'thinking' | 'complete';
    expanded: boolean;
  } | null>(null);
  const [reasoningOpen, setReasoningOpen] = useState(false);

  // Replay sequence state (morphs smoothly through steps like the reference video!)
  const [replaying, setReplaying] = useState(false);
  const [replayStepIdx, setReplayStepIdx] = useState(0);
  const [replayClockMs, setReplayClockMs] = useState(0);

  // Live ticking clock while actively thinking (monotonic, never resets across synthetic->parsed)
  const liveOriginRef = useRef<number | null>(null);
  const maxClockRef = useRef<number>(Math.max(100, thinking.elapsedMs));
  const [liveClockMs, setLiveClockMs] = useState<number>(Math.max(100, thinking.elapsedMs));

  useEffect(() => {
    if (!isActivelyThinking) {
      liveOriginRef.current = null;
      return;
    }
    const now = Date.now();
    if (liveOriginRef.current === null) {
      const seed = Math.max(thinking.elapsedMs, maxClockRef.current);
      liveOriginRef.current = now - seed;
    } else if (thinking.elapsedMs > 0) {
      const candidateOrigin = now - thinking.elapsedMs;
      if (Math.abs(candidateOrigin - liveOriginRef.current) > 1500) {
        liveOriginRef.current = Math.min(liveOriginRef.current, candidateOrigin);
      }
    }
    const timer = setInterval(() => {
      const origin = liveOriginRef.current ?? Date.now();
      const nextMs = Math.max(maxClockRef.current, Date.now() - origin, 100);
      maxClockRef.current = nextMs;
      setLiveClockMs(nextMs);
    }, 100);
    return () => clearInterval(timer);
  }, [isActivelyThinking, thinking.elapsedMs]);

  // Steps used for replay (ensure at least 3 morph shapes for rich replay playback)
  const replaySteps = useMemo<ThinkingStepItem[]>(() => {
    if (thinking.steps.length >= 2) return thinking.steps;
    const baseLabel = thinking.steps[0]?.label || '梳理工作区上下文与教学依据';
    return [
      { label: '检索相关档案与上下文', shape: 'magnifier', status: 'done' },
      { label: baseLabel, shape: 'cube', status: 'done' },
      { label: '整理最终回复', shape: 'gift', status: 'done' },
    ];
  }, [thinking.steps]);

  const startReplay = useCallback(() => {
    triggerLightHaptic();
    setManualToggle({ phase: currentPhase, expanded: true });
    setReplaying(true);
    setReplayStepIdx(0);
    setReplayClockMs(0);
  }, [currentPhase]);

  // Respond to external replay button click in answer footer
  const lastNonceRef = useRef(replayNonce);
  useEffect(() => {
    if (replayNonce !== lastNonceRef.current) {
      lastNonceRef.current = replayNonce;
      if (replayNonce > 0) {
        const raf = requestAnimationFrame(() => startReplay());
        return () => cancelAnimationFrame(raf);
      }
    }
  }, [replayNonce, startReplay]);

  // Drive replay progression across steps then settle cleanly
  useEffect(() => {
    if (!replaying) return;
    const stepMs = 1150;
    const totalMs = replaySteps.length * stepMs;
    const started = Date.now();
    const timer = setInterval(() => {
      const elapsed = Date.now() - started;
      const idx = Math.min(replaySteps.length - 1, Math.floor(elapsed / stepMs));
      setReplayStepIdx(idx);
      setReplayClockMs(Math.min(Math.max(thinking.elapsedMs, totalMs), elapsed));
      if (elapsed >= totalMs + 500) {
        clearInterval(timer);
        setReplaying(false);
      }
    }, 90);
    return () => clearInterval(timer);
  }, [replaying, replaySteps.length, thinking.elapsedMs]);

  const manualExpandedForPhase =
    manualToggle && manualToggle.phase === currentPhase ? manualToggle.expanded : null;
  // M105: Default to sleek 1-line progress bar during streaming & after completion so thinking NEVER
  // eats half the screen or causes layout jumps; tapping "展开" or "重播" still opens the full stage on demand.
  const isExpanded = replaying || manualExpandedForPhase === true;

  const visibleSteps = useMemo<ThinkingStepItem[]>(() => {
    if (replaying) {
      return replaySteps.slice(0, replayStepIdx + 1).map((s, idx) => ({
        ...s,
        status: idx === replayStepIdx ? 'active' : 'done',
      }));
    }
    return thinking.steps;
  }, [replaying, replayStepIdx, replaySteps, thinking.steps]);

  const activeShape: ThinkingShape = useMemo(() => {
    if (replaying) {
      return replaySteps[replayStepIdx]?.shape ?? 'magnifier';
    }
    const current = [...thinking.steps].reverse().find((s) => s.status === 'active');
    if (current) return current.shape;
    return thinking.steps[thinking.steps.length - 1]?.shape ?? 'gift';
  }, [replaying, replayStepIdx, replaySteps, thinking.steps]);

  const displayMs = replaying
    ? replayClockMs
    : isActivelyThinking
      ? liveClockMs
      : Math.max(thinking.elapsedMs, liveClockMs);
  const formattedSec = `${(Math.max(100, displayMs) / 1000).toFixed(1)}s`;
  const currentStepLabel = visibleSteps[visibleSteps.length - 1]?.label || '深度思考中';
  const activeSkills = Array.isArray(thinking.activeSkills)
    ? thinking.activeSkills.filter(Boolean).slice(0, 3)
    : [];

  // Collapsed sleek 1-line summary / compact live progress bar
  if (!isExpanded) {
    // When user explicitly chose "隐藏思考" and the turn is already settled with no active skill badges, keep it whisper-quiet
    if (displayMode === 'hide' && !isActivelyThinking && activeSkills.length === 0) {
      return (
        <View style={styles.collapsedBlock}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="查看思考过程"
            onPress={() => {
              triggerLightHaptic();
              setManualToggle({ phase: currentPhase, expanded: true });
            }}
            style={styles.quietSummaryBtn}>
            <SymbolIcon name="chevron.right" size={10} color={colors.textDim} weight="semibold" />
            <Text style={[typography.caption2, styles.tabularText, { color: colors.textDim }]}>
              已用 {formattedSec}
            </Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View style={styles.collapsedBlock}>
        <View style={styles.collapsedRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isActivelyThinking ? '展开思考过程' : '展开已思考步骤'}
            onPress={() => {
              triggerLightHaptic();
              setManualToggle({ phase: currentPhase, expanded: true });
            }}
            style={({ pressed }) => [
              styles.summaryPill,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: isActivelyThinking ? colors.accent : colors.separator,
                borderRadius: radii.md,
                opacity: pressed ? 0.78 : 1,
              },
            ]}>
            {isActivelyThinking ? (
              <ThinkingDotGrid active color={colors.text} accentColor={colors.accent} />
            ) : (
              <SymbolIcon name="chevron.right" size={11} color={colors.textMuted} weight="semibold" />
            )}
            <Text
              numberOfLines={1}
              style={[
                typography.caption1,
                styles.tabularText,
                { color: isActivelyThinking ? colors.text : colors.textMuted, fontWeight: '600', flexShrink: 1 },
              ]}>
              {isActivelyThinking
                ? `${currentStepLabel} · ${formattedSec}`
                : `已用 ${formattedSec}${thinking.steps.length > 0 ? ` · ${thinking.steps.length} 步` : ''}`}
            </Text>
            {isActivelyThinking ? (
              <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                展开
              </Text>
            ) : null}
          </Pressable>

          {!isActivelyThinking ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="重播思考动画"
              hitSlop={8}
              onPress={startReplay}
              style={({ pressed }) => [
                styles.miniIconBtn,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.separator,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}>
              <SymbolIcon name="arrow.counterclockwise" size={11} color={colors.textDim} />
            </Pressable>
          ) : null}
        </View>
        {activeSkills.length > 0 ? (
          <View style={styles.skillBadgeRow}>
            {activeSkills.map((skillName, idx) => (
              <View
                key={`collapsed-skill-${idx}-${skillName}`}
                style={[
                  styles.skillBadgePill,
                  {
                    backgroundColor: colors.accentSoft,
                    borderColor: colors.separator,
                    borderRadius: radii.sm,
                  },
                ]}>
                <SymbolIcon name="sparkles" size={10} color={colors.accent} />
                <Text
                  numberOfLines={1}
                  style={[typography.caption2, { color: colors.accent, fontWeight: '600', flexShrink: 1 }]}>
                  {idx === 0 ? `已按《${skillName}》执行` : `《${skillName}》`}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    );
  }

  // Expanded Thinking Step Particle Morph Stage
  return (
    <View
      style={[
        styles.expandedCard,
        {
          backgroundColor: colors.surfaceSoft,
          borderColor: isActivelyThinking || replaying ? colors.accent : colors.separator,
          borderRadius: radii.md,
        },
      ]}>
      <View style={styles.stageRow}>
        {/* Left: 3D Morphing Particle Sculpture (drag to rotate!) */}
        <View
          style={[
            styles.visualFrame,
            {
              backgroundColor: colors.surface,
              borderColor: colors.separator,
              borderRadius: radii.sm,
            },
          ]}>
          <ParticleMorphStage
            shape={activeShape}
            animating={isExpanded && (isActivelyThinking || replaying)}
            size={92}
            primaryColor={colors.text}
            accentColor={colors.accent}
            haloColor={colors.accentSoft}
          />
        </View>

        {/* Right: 3x3 Pulsing Grid + Tabular Clock + Progressive Steps */}
        <View style={styles.stepsCol}>
          <View style={styles.stageHead}>
            <ThinkingDotGrid
              active={isActivelyThinking || replaying}
              color={colors.text}
              accentColor={colors.accent}
            />
            <Text
              style={[
                typography.caption1,
                styles.tabularText,
                { color: colors.text, fontWeight: '700' },
              ]}>
              {replaying ? '重播思考' : isActivelyThinking ? '思考中' : '已思考'}
            </Text>
            <Text
              style={[
                typography.caption1,
                styles.tabularText,
                { color: colors.textMuted, fontWeight: '500' },
              ]}>
              {formattedSec}
            </Text>
            <View style={{ flex: 1 }} />
            {!isActivelyThinking ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="重播粒子动画"
                hitSlop={6}
                onPress={startReplay}
                style={{ paddingHorizontal: 4 }}>
                <SymbolIcon
                  name="arrow.counterclockwise"
                  size={12}
                  color={replaying ? colors.accent : colors.textDim}
                />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="收起思考过程"
              hitSlop={6}
              onPress={() => {
                triggerLightHaptic();
                setReplaying(false);
                setManualToggle({ phase: currentPhase, expanded: false });
              }}
              style={styles.collapseBtn}>
              <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
                收起
              </Text>
              <SymbolIcon name="chevron.up" size={10} color={colors.textMuted} weight="semibold" />
            </Pressable>
          </View>

          {activeSkills.length > 0 ? (
            <View style={styles.skillBadgeRow}>
              {activeSkills.map((skillName, idx) => (
                <View
                  key={`expanded-skill-${idx}-${skillName}`}
                  style={[
                    styles.skillBadgePill,
                    {
                      backgroundColor: colors.accentSoft,
                      borderColor: colors.separator,
                      borderRadius: radii.sm,
                    },
                  ]}>
                  <SymbolIcon name="sparkles" size={10} color={colors.accent} />
                  <Text
                    numberOfLines={1}
                    style={[typography.caption2, { color: colors.accent, fontWeight: '600', flexShrink: 1 }]}>
                    {idx === 0 ? `已按《${skillName}》执行` : `《${skillName}》`}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          <View style={styles.stepList}>
            {visibleSteps.map((step, idx) => {
              const isCurrent =
                (isActivelyThinking || replaying) && idx === visibleSteps.length - 1;
              return (
                <View key={`${idx}-${step.label}`} style={styles.stepLine}>
                  <View
                    style={[
                      styles.stepDot,
                      {
                        backgroundColor: isCurrent ? colors.accent : colors.textDim,
                        opacity: isCurrent ? 1 : 0.45,
                      },
                    ]}
                  />
                  <Text
                    numberOfLines={2}
                    style={[
                      typography.caption1,
                      {
                        color: isCurrent ? colors.text : colors.textMuted,
                        fontWeight: isCurrent ? '600' : '400',
                        flex: 1,
                        lineHeight: 17,
                      },
                    ]}>
                    {step.label}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      </View>

      {/* Optional collapsible raw chain-of-thought notes */}
      {thinking.reasoning ? (
        <View style={[styles.reasoningWrap, { borderTopColor: colors.separator }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setReasoningOpen((prev) => !prev);
            }}
            style={styles.reasoningToggle}>
            <SymbolIcon
              name={reasoningOpen ? 'chevron.down' : 'chevron.right'}
              size={10}
              color={colors.textDim}
              weight="semibold"
            />
            <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
              {reasoningOpen ? '隐藏推理原文' : '查看推理原文'}
            </Text>
          </Pressable>
          {reasoningOpen ? (
            <Text
              selectable
              style={[
                typography.caption1,
                {
                  color: colors.textMuted,
                  lineHeight: 18,
                  marginTop: 6,
                },
              ]}>
              {thinking.reasoning}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}, areThinkingPropsEqual);

const styles = StyleSheet.create({
  collapsedBlock: {
    marginBottom: 6,
    gap: 5,
  },
  collapsedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  quietSummaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: 2,
  },
  skillBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
  },
  skillBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: '100%',
  },
  summaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
    flexShrink: 1,
  },
  miniIconBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandedCard: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    marginBottom: 8,
    gap: 8,
  },
  stageRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  visualFrame: {
    width: 92,
    height: 92,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  stepsCol: {
    flex: 1,
    gap: 6,
    minWidth: 0,
  },
  stageHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  collapseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  dotGrid: {
    width: 14,
    height: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 1.8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotCell: {
    width: 3.3,
    height: 3.3,
    borderRadius: 1,
  },
  tabularText: {
    fontVariant: ['tabular-nums'],
  },
  stepList: {
    gap: 4,
  },
  stepLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  stepDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    marginTop: 6,
  },
  reasoningWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 7,
  },
  reasoningToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
});
