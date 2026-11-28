/*!
 * Native React Native SVG port of LeiBox's Dissolve ThinkingOrb (dissolve-ui@0.0.6)
 * Original algorithm: MIT License, Copyright (c) 2026 Rayan Selmi (curated via LeiBox).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { useTheme } from '@/theme';

export type DissolveOrbState = 'idle' | 'thinking' | 'searching' | 'done' | 'error';
export type DissolveOrbVariant = 'orb' | 'pi';

interface DissolveOrbProps {
  state?: DissolveOrbState;
  variant?: DissolveOrbVariant;
  size?: number;
  dots?: number;
  interactive?: boolean;
  paused?: boolean;
  style?: ViewStyle;
}

const TAU = Math.PI * 2;
const GA = Math.PI * (3 - Math.sqrt(5));
const RING_SPD = [0.0021, -0.0016, 0.0012];
const RING_TZ = [0, 1.05, -1.05];
const CHECK: readonly [number, number][] = [
  [-0.52, 0.02],
  [-0.16, 0.38],
  [0.56, -0.36],
];

// Sculptural calligraphic π strokes in normalized [-1, 1] coordinates
const PI_STROKES: readonly (readonly [number, number][])[] = [
  // Top wave crossbar
  [
    [-0.82, -0.32],
    [-0.62, -0.50],
    [-0.12, -0.52],
    [0.46, -0.52],
    [0.82, -0.56],
  ],
  // Sweeping left leg
  [
    [-0.28, -0.46],
    [-0.31, -0.02],
    [-0.41, 0.44],
    [-0.58, 0.74],
  ],
  // Right leg with classic upturned hook
  [
    [0.26, -0.46],
    [0.24, 0.16],
    [0.30, 0.56],
    [0.48, 0.73],
    [0.68, 0.64],
    [0.76, 0.48],
  ],
];

interface RenderedDot {
  cx: number;
  cy: number;
  r: number;
  opacity: number;
  accent: boolean;
}

function clamp(x: number, a = 0, b = 1): number {
  return x < a ? a : x > b ? b : x;
}

function easeOutCubic(x: number): number {
  const c = clamp(x);
  return 1 - Math.pow(1 - c, 3);
}

export function DissolveOrb({
  state = 'idle',
  variant = 'orb',
  size = 132,
  dots = 96,
  interactive = false,
  paused = false,
  style,
}: DissolveOrbProps) {
  const { colors } = useTheme();
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      setAppActive(next === 'active');
    });
    return () => sub.remove();
  }, []);

  const isRunning = !paused && appActive;
  const radius = size * (variant === 'pi' ? 0.43 : 0.4);
  const baseDot = Math.max(1.4, size * (variant === 'pi' ? 0.0145 : 0.0155));

  const precomputed = useMemo(() => {
    const n = Math.max(24, Math.min(160, Math.round(dots)));
    const fib = new Float32Array(n * 3);
    const check = new Float32Array(n * 3);
    const piPts = new Float32Array(n * 3);
    const piHalo = new Uint8Array(n);
    const r1 = new Float32Array(n);
    const r2 = new Float32Array(n);

    // Deterministic pseudo-random for stable cross-render seeding
    let seed = 1337;
    const nextRand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < n; i += 1) {
      r1[i] = nextRand();
      r2[i] = nextRand();
      const y = 1 - ((i + 0.5) / n) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const th = i * GA;
      fib[i * 3] = Math.cos(th) * r;
      fib[i * 3 + 1] = y;
      fib[i * 3 + 2] = Math.sin(th) * r;
    }

    const segs: [readonly [number, number], readonly [number, number], number][] = [];
    let tot = 0;
    for (let k = 0; k < 2; k += 1) {
      const a = CHECK[k];
      const b = CHECK[k + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      segs.push([a, b, len]);
      tot += len;
    }
    for (let i = 0; i < n; i += 1) {
      let s = ((i + 0.5) / n) * tot;
      let k = 0;
      while (k < 1 && s > segs[k][2]) {
        s -= segs[k][2];
        k += 1;
      }
      const [a, b, len] = segs[k];
      const u = s / len;
      const nx = -(b[1] - a[1]) / len;
      const ny = (b[0] - a[0]) / len;
      const j = (r1[i] - 0.5) * 0.11;
      check[i * 3] = a[0] + (b[0] - a[0]) * u + nx * j;
      check[i * 3 + 1] = a[1] + (b[1] - a[1]) * u + ny * j;
      check[i * 3 + 2] = (r2[i] - 0.5) * 0.5;
    }

    // Sample π glyph strokes (88% of particles) + soft ambient orbital halo (12% of particles)
    const piSegs: [readonly [number, number], readonly [number, number], number][] = [];
    let piTotalLen = 0;
    for (const stroke of PI_STROKES) {
      for (let k = 0; k < stroke.length - 1; k += 1) {
        const a = stroke[k];
        const b = stroke[k + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        piSegs.push([a, b, len]);
        piTotalLen += len;
      }
    }
    const glyphCount = Math.max(20, Math.round(n * 0.88));
    for (let i = 0; i < n; i += 1) {
      if (i < glyphCount) {
        let s = ((i + 0.5) / glyphCount) * piTotalLen;
        let k = 0;
        while (k < piSegs.length - 1 && s > piSegs[k][2]) {
          s -= piSegs[k][2];
          k += 1;
        }
        const [a, b, len] = piSegs[k];
        const u = len > 0 ? s / len : 0;
        const nx = len > 0 ? -(b[1] - a[1]) / len : 0;
        const ny = len > 0 ? (b[0] - a[0]) / len : 0;
        const spread = (r1[i] - 0.5) * 0.16;
        piPts[i * 3] = a[0] + (b[0] - a[0]) * u + nx * spread;
        piPts[i * 3 + 1] = a[1] + (b[1] - a[1]) * u + ny * spread;
        piPts[i * 3 + 2] = (r2[i] - 0.5) * 0.42;
        piHalo[i] = 0;
      } else {
        const haloIdx = i - glyphCount;
        const haloTotal = Math.max(1, n - glyphCount);
        const ang = (haloIdx / haloTotal) * TAU + r1[i] * 0.4;
        const dist = 0.96 + r2[i] * 0.22;
        piPts[i * 3] = Math.cos(ang) * dist;
        piPts[i * 3 + 1] = Math.sin(ang) * dist;
        piPts[i * 3 + 2] = -0.35 + (r1[i] - 0.5) * 0.4;
        piHalo[i] = 1;
      }
    }
    return { n, fib, check, piPts, piHalo, r1, r2 };
  }, [dots]);

  const simRef = useRef<{
    cur: Float32Array;
    from: Float32Array;
    off: Float32Array;
    offV: Float32Array;
    shape: DissolveOrbState;
    t0: number;
    epoch: number;
    last: number;
    ptr: { x: number; y: number } | null;
  } | null>(null);

  const shapeRef = useRef<DissolveOrbState>(state);

  useEffect(() => {
    shapeRef.current = state;
    const sim = simRef.current;
    if (!sim || sim.shape === state) return;
    sim.from.set(sim.cur);
    sim.shape = state;
    sim.t0 = Date.now();
  }, [state]);

  const [rendered, setRendered] = useState<RenderedDot[]>([]);

  useEffect(() => {
    const cur = new Float32Array(precomputed.n * 4);
    const from = new Float32Array(precomputed.n * 4);
    const initSrc = variant === 'pi' ? precomputed.piPts : precomputed.fib;
    for (let i = 0; i < precomputed.n; i += 1) {
      cur[i * 4] = initSrc[i * 3];
      cur[i * 4 + 1] = initSrc[i * 3 + 1];
      cur[i * 4 + 2] = initSrc[i * 3 + 2];
      cur[i * 4 + 3] = 1;
    }
    from.set(cur);
    const initNow = Date.now();
    simRef.current = {
      cur,
      from,
      off: new Float32Array(precomputed.n * 2),
      offV: new Float32Array(precomputed.n * 2),
      shape: shapeRef.current,
      t0: initNow - 1000,
      epoch: initNow,
      last: initNow,
      ptr: null,
    };

    let rafId = 0;
    let frameSkip = 0;

    const tick = () => {
      rafId = requestAnimationFrame(tick);
      // 30fps SVG particle redraw keeps JS thread super light while staying silky smooth
      frameSkip = (frameSkip + 1) % 2;
      if (frameSkip !== 0) return;

      const sim = simRef.current;
      if (!sim) return;
      const now = Date.now();
      const dt = Math.min(0.05, Math.max(0.008, (now - sim.last) / 1000));
      sim.last = now;
      const tm = now - sim.epoch;
      const { n, fib, check, piPts, piHalo, r1, r2 } = precomputed;
      const st = sim.shape;
      const nextDots: RenderedDot[] = new Array(n);

      for (let i = 0; i < n; i += 1) {
        let tx: number;
        let ty: number;
        let tz: number;
        let ta = 1;

        if (st === 'thinking') {
          const rIdx = i % 3;
          const ang = (Math.floor(i / 3) / (n / 3)) * TAU + tm * RING_SPD[rIdx];
          const x0 = Math.cos(ang) * 0.95;
          const z0 = Math.sin(ang) * 0.95;
          const y1 = -z0 * Math.sin(0.45);
          const z1 = z0 * Math.cos(0.45);
          const c2 = Math.cos(RING_TZ[rIdx]);
          const s2 = Math.sin(RING_TZ[rIdx]);
          tx = x0 * c2 - y1 * s2;
          ty = x0 * s2 + y1 * c2;
          tz = z1;
        } else if (st === 'searching') {
          const rd = 0.95 * Math.sqrt((i + 0.5) / n);
          const th = i * GA;
          tx = Math.cos(th) * rd;
          ty = Math.sin(th) * rd;
          let d = ((tm / 1000) * TAU - th) % TAU;
          if (d < 0) d += TAU;
          ta = 0.3 + 0.7 * Math.exp(-d * 1.4);
          tz = ta * 0.6 - 0.3;
        } else if (st === 'done') {
          tx = check[i * 3];
          ty = check[i * 3 + 1];
          tz = check[i * 3 + 2];
        } else if (variant === 'pi') {
          const isHaloDot = piHalo[i] === 1;
          const breath = 0.965 + 0.035 * Math.sin((tm / 2600) * TAU);
          if (isHaloDot) {
            const orbitAng = tm * 0.00038 + r1[i] * TAU;
            const cO = Math.cos(orbitAng);
            const sO = Math.sin(orbitAng);
            const hx = piPts[i * 3] * breath;
            const hy = piPts[i * 3 + 1] * breath;
            tx = hx * cO - hy * sO;
            ty = hx * sO + hy * cO;
            tz = piPts[i * 3 + 2];
            ta = 0.32 + 0.22 * Math.sin(tm * 0.002 + r2[i] * TAU);
          } else {
            const phase = tm * 0.0018 + r1[i] * TAU;
            const bx = piPts[i * 3] * breath + Math.cos(phase) * 0.018;
            const by = piPts[i * 3 + 1] * breath + Math.sin(phase * 0.9) * 0.018;
            const bz = piPts[i * 3 + 2] + Math.sin(phase * 0.7) * 0.06;
            // Gentle 3D sculptural tilt that keeps π crisp & front-facing at all times
            const yaw = 0.2 * Math.sin(tm * 0.00085);
            const pitch = 0.1 * Math.cos(tm * 0.00065);
            const cy = Math.cos(yaw);
            const sy = Math.sin(yaw);
            const cp = Math.cos(pitch);
            const sp = Math.sin(pitch);
            const xr = bx * cy + bz * sy;
            const zr = -bx * sy + bz * cy;
            tx = xr;
            ty = by * cp - zr * sp;
            tz = by * sp + zr * cp + 0.32;
            ta = 0.88 + 0.12 * Math.sin(phase);
          }
        } else {
          const breath = 0.96 + 0.04 * Math.sin((tm / 2400) * TAU);
          const bx = fib[i * 3] * breath;
          const by = fib[i * 3 + 1] * breath;
          const bz = fib[i * 3 + 2] * breath;
          const ra = tm * 0.00048;
          const c = Math.cos(ra);
          const sn = Math.sin(ra);
          const xr = bx * c + bz * sn;
          const zr = -bx * sn + bz * c;
          const cb = Math.cos(0.32);
          const sb = Math.sin(0.32);
          tx = xr;
          tz = by * sb + zr * cb;
          ty = by * cb - zr * sb;
        }

        const k4 = i * 4;
        const e = easeOutCubic((now - sim.t0 - i * 1.8) / 560);
        sim.cur[k4] = sim.from[k4] + (tx - sim.from[k4]) * e;
        sim.cur[k4 + 1] = sim.from[k4 + 1] + (ty - sim.from[k4 + 1]) * e;
        sim.cur[k4 + 2] = sim.from[k4 + 2] + (tz - sim.from[k4 + 2]) * e;
        sim.cur[k4 + 3] = sim.from[k4 + 3] + (ta - sim.from[k4 + 3]) * e;

        let px = size / 2 + sim.cur[k4] * radius;
        let py = size / 2 + sim.cur[k4 + 1] * radius;

        let gx = 0;
        let gy = 0;
        if (interactive && sim.ptr) {
          const dx = px - sim.ptr.x;
          const dy = py - sim.ptr.y;
          const d2 = Math.hypot(dx, dy);
          const flee = size * 0.36;
          if (d2 < flee && d2 > 0.1) {
            gx = (dx / d2) * (flee - d2) * 0.72;
            gy = (dy / d2) * (flee - d2) * 0.72;
          }
        }

        const j = i * 2;
        sim.offV[j] += (220 * (gx - sim.off[j]) - 18 * sim.offV[j]) * dt;
        sim.off[j] += sim.offV[j] * dt;
        sim.offV[j + 1] += (220 * (gy - sim.off[j + 1]) - 18 * sim.offV[j + 1]) * dt;
        sim.off[j + 1] += sim.offV[j + 1] * dt;

        px += sim.off[j];
        py += sim.off[j + 1];

        const depth = clamp((sim.cur[k4 + 2] + 1) / 2);
        const isAccent =
          st === 'done' || st === 'error'
            ? true
            : variant === 'pi'
              ? piHalo[i] === 0 && i % 5 === 0
              : i % 7 === 0 && depth > 0.55;
        nextDots[i] = {
          cx: px,
          cy: py,
          r:
            baseDot *
            (variant === 'pi' && piHalo[i] === 1 ? 0.62 : 0.78 + 0.46 * depth) *
            (isAccent ? 1.16 : 1),
          opacity: (0.28 + 0.72 * depth) * sim.cur[k4 + 3],
          accent: isAccent,
        };
      }

      setRendered(nextDots);
    };

    if (!isRunning) {
      // Compute one crisp static frame and stop looping while unfocused/backgrounded
      frameSkip = 1;
      tick();
      cancelAnimationFrame(rafId);
      return;
    }

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [baseDot, interactive, isRunning, precomputed, radius, size, variant]);

  const accentFill = state === 'error' ? colors.danger : colors.accent;

  return (
    <View
      onStartShouldSetResponder={() => interactive}
      onMoveShouldSetResponder={() => interactive}
      onResponderGrant={(evt) => {
        if (interactive && simRef.current) {
          simRef.current.ptr = {
            x: evt.nativeEvent.locationX,
            y: evt.nativeEvent.locationY,
          };
        }
      }}
      onResponderMove={(evt) => {
        if (interactive && simRef.current) {
          simRef.current.ptr = {
            x: evt.nativeEvent.locationX,
            y: evt.nativeEvent.locationY,
          };
        }
      }}
      onResponderRelease={() => {
        if (simRef.current) simRef.current.ptr = null;
      }}
      onResponderTerminate={() => {
        if (simRef.current) simRef.current.ptr = null;
      }}
      style={[styles.host, { width: size, height: size }, style]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {rendered.map((dot, idx) => (
          <Circle
            key={idx}
            cx={dot.cx}
            cy={dot.cy}
            r={dot.r}
            fill={dot.accent ? accentFill : colors.text}
            opacity={dot.opacity}
          />
        ))}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
