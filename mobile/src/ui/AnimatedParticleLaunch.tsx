/**
 * EduPi 3-Beat Living Particle Cold-Start Launch Screen (M48)
 *
 * Eliminates the awkward static square splash icon with a zero-flash, 1-frame native handoff:
 *  - Beat 1 (0–540ms): 84 luminous depth-projected stardust particles swirl inward along calligraphic arcs
 *    to assemble the sculptural π glyph + signature corner accent ember.
 *  - Beat 2 (360ms -> ready): Pure typographic "EduPi" wordmark springs in smoothly while π stays alive
 *    with gentle 3D tilt & travelling warm shimmer. Zero stacked spinners.
 *  - Beat 3A (-> Home): Radial particle dissolve outward + camera push-through veil reveal straight into
 *    the 0ms-hydrated Home workspace, then cleanly unmounts (0 background CPU).
 *  - Beat 3B (-> Login): Continuous spatial lift handoff aligning π seamlessly with Login's orbHero.
 *
 * Built with 100% React Native Core Animated (`useNativeDriver: true`) + lightweight 30fps Float32Array SVG.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  AppState,
  Easing,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { useTheme } from '@/theme';

import { ASTRYX_EASING, SPRING_CONFIGS, useReducedMotion } from './motionHooks';

export interface AnimatedParticleLaunchProps {
  ready: boolean;
  destination: 'home' | 'login';
  onFirstFrame?: () => void;
  onComplete: () => void;
}

const STAGE_SIZE = 164;
const PARTICLE_COUNT = 84;
const GLYPH_COUNT = 72; // Calligraphic π strokes
const HALO_COUNT = 11; // Soft orbital stardust
// Index 83 is the signature precision corner accent orb (echoes BrandMark without clunky box)
const TAU = Math.PI * 2;
const MIN_DISPLAY_MS = 720;

const PI_STROKES: readonly (readonly [number, number][])[] = [
  // Top wave crossbar
  [
    [-0.82, -0.32],
    [-0.62, -0.5],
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
    [0.3, 0.56],
    [0.48, 0.73],
    [0.68, 0.64],
    [0.76, 0.48],
  ],
];

interface RenderedParticle {
  cx: number;
  cy: number;
  r: number;
  opacity: number;
  kind: 'ink' | 'accent' | 'orb';
}

function clamp(v: number, min = 0, max = 1): number {
  return v < min ? min : v > max ? max : v;
}

function easeOutCubic(t: number): number {
  const c = clamp(t);
  return 1 - Math.pow(1 - c, 3);
}

function easeInQuad(t: number): number {
  const c = clamp(t);
  return c * c;
}

export function AnimatedParticleLaunch({
  ready,
  destination,
  onFirstFrame,
  onComplete,
}: AnimatedParticleLaunchProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reduced = useReducedMotion();

  const [slowHintVisible, setSlowHintVisible] = useState(false);
  const [particles, setParticles] = useState<RenderedParticle[]>([]);

  const firstFrameFiredRef = useRef(false);
  const exitStartedRef = useRef(false);
  const exitModeRef = useRef<'none' | 'dissolve' | 'handoff'>('none');
  const exitStartMsRef = useRef(0);
  const mountMsRef = useRef(0);
  const appActiveRef = useRef(AppState.currentState === 'active');

  // Native UI-thread animated layers (60/120Hz ProMotion)
  const [veilOpacity] = useState(() => new RNAnimated.Value(1));
  const [veilScale] = useState(() => new RNAnimated.Value(1));
  const [stageTranslateY] = useState(() => new RNAnimated.Value(0));
  const [auraOpacity] = useState(() => new RNAnimated.Value(0));
  const [wordmarkOpacity] = useState(() => new RNAnimated.Value(0));
  const [wordmarkY] = useState(() => new RNAnimated.Value(10));
  const [slowHintOpacity] = useState(() => new RNAnimated.Value(0));

  // Precompute deterministic start vortex + calligraphic π targets
  const geometry = useMemo(() => {
    const startX = new Float32Array(PARTICLE_COUNT);
    const startY = new Float32Array(PARTICLE_COUNT);
    const startZ = new Float32Array(PARTICLE_COUNT);
    const targetX = new Float32Array(PARTICLE_COUNT);
    const targetY = new Float32Array(PARTICLE_COUNT);
    const targetZ = new Float32Array(PARTICLE_COUNT);
    const burstAngle = new Float32Array(PARTICLE_COUNT);
    const burstSpeed = new Float32Array(PARTICLE_COUNT);
    const phase = new Float32Array(PARTICLE_COUNT);
    const accentMask = new Uint8Array(PARTICLE_COUNT);
    const haloMask = new Uint8Array(PARTICLE_COUNT);

    let seed = 20261130;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const segs: [readonly [number, number], readonly [number, number], number][] = [];
    let totalLen = 0;
    for (const stroke of PI_STROKES) {
      for (let k = 0; k < stroke.length - 1; k += 1) {
        const a = stroke[k];
        const b = stroke[k + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        segs.push([a, b, len]);
        totalLen += len;
      }
    }

    for (let i = 0; i < PARTICLE_COUNT; i += 1) {
      const r1 = rand();
      const r2 = rand();
      phase[i] = r1 * TAU;

      if (i < GLYPH_COUNT) {
        let s = ((i + 0.5) / GLYPH_COUNT) * totalLen;
        let k = 0;
        while (k < segs.length - 1 && s > segs[k][2]) {
          s -= segs[k][2];
          k += 1;
        }
        const [a, b, len] = segs[k];
        const u = len > 0 ? s / len : 0;
        const nx = len > 0 ? -(b[1] - a[1]) / len : 0;
        const ny = len > 0 ? (b[0] - a[0]) / len : 0;
        const spread = (r1 - 0.5) * 0.14;
        targetX[i] = a[0] + (b[0] - a[0]) * u + nx * spread;
        targetY[i] = a[1] + (b[1] - a[1]) * u + ny * spread;
        targetZ[i] = (r2 - 0.5) * 0.36;
        // ~14% warm ember highlights distributed evenly along strokes
        accentMask[i] = i % 7 === 2 ? 1 : 0;
      } else if (i < GLYPH_COUNT + HALO_COUNT) {
        const hIdx = i - GLYPH_COUNT;
        const ang = (hIdx / HALO_COUNT) * TAU + r1 * 0.35;
        const dist = 0.98 + r2 * 0.2;
        targetX[i] = Math.cos(ang) * dist;
        targetY[i] = Math.sin(ang) * dist;
        targetZ[i] = -0.3 + (r1 - 0.5) * 0.35;
        haloMask[i] = 1;
        accentMask[i] = hIdx % 4 === 0 ? 1 : 0;
      } else {
        // Signature precision corner accent orb at upper-right of π crossbar
        targetX[i] = 0.78;
        targetY[i] = -0.74;
        targetZ[i] = 0.28;
        accentMask[i] = 1;
      }

      // Radial vortex spawn positions
      const baseAng = Math.atan2(targetY[i], targetX[i]);
      const swirlAng = baseAng + (r1 - 0.5) * 1.1 + 0.55;
      const spawnDist = 1.38 + r2 * 0.85;
      startX[i] = Math.cos(swirlAng) * spawnDist;
      startY[i] = Math.sin(swirlAng) * spawnDist;
      startZ[i] = (r1 - 0.5) * 1.6;

      burstAngle[i] = baseAng + (r2 - 0.5) * 0.45;
      burstSpeed[i] = 0.75 + r1 * 0.85;
    }

    return {
      startX,
      startY,
      startZ,
      targetX,
      targetY,
      targetZ,
      burstAngle,
      burstSpeed,
      phase,
      accentMask,
      haloMask,
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      appActiveRef.current = st === 'active';
    });
    return () => sub.remove();
  }, []);

  // Beat 1 & Beat 2 native-driver bloom + typographic EduPi wordmark rise
  useEffect(() => {
    if (reduced) {
      auraOpacity.setValue(0.06);
      wordmarkOpacity.setValue(1);
      wordmarkY.setValue(0);
      return;
    }
    const auraAnim = RNAnimated.timing(auraOpacity, {
      toValue: 0.08,
      duration: 440,
      easing: ASTRYX_EASING.entrance,
      useNativeDriver: true,
    });
    const wordmarkTimer = setTimeout(() => {
      RNAnimated.parallel([
        RNAnimated.timing(wordmarkOpacity, {
          toValue: 1,
          duration: 300,
          easing: ASTRYX_EASING.entrance,
          useNativeDriver: true,
        }),
        RNAnimated.spring(wordmarkY, {
          toValue: 0,
          ...SPRING_CONFIGS.gentle,
        }),
      ]).start();
    }, 340);

    auraAnim.start();
    return () => {
      auraAnim.stop();
      clearTimeout(wordmarkTimer);
    };
  }, [auraOpacity, reduced, wordmarkOpacity, wordmarkY]);

  // Slow-network subtle reassurance (only if restore exceeds 1.6s)
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => {
      if (exitStartedRef.current) return;
      setSlowHintVisible(true);
      RNAnimated.timing(slowHintOpacity, {
        toValue: 1,
        duration: 240,
        easing: ASTRYX_EASING.entrance,
        useNativeDriver: true,
      }).start();
    }, 1600);
    return () => clearTimeout(timer);
  }, [ready, slowHintOpacity]);

  // Lightweight 30fps SVG particle engine (Float32Array + rAF, auto-pauses in background)
  useEffect(() => {
    if (!mountMsRef.current) {
      mountMsRef.current = Date.now();
    }
    const radius = STAGE_SIZE * 0.42;
    const half = STAGE_SIZE / 2;
    const baseDot = STAGE_SIZE * 0.0145;

    const renderFrame = (nowMs: number) => {
      const elapsed = nowMs - mountMsRef.current;
      const exitMode = exitModeRef.current;
      const exitElapsed = exitMode !== 'none' ? nowMs - exitStartMsRef.current : 0;
      const dissolveT = exitMode === 'dissolve' ? easeInQuad(exitElapsed / 320) : 0;

      // Gentle alive 3D tilt once coalescing settles
      const tiltActive = reduced ? 0 : clamp((elapsed - 260) / 400);
      const yaw = Math.sin(elapsed * 0.00095) * 0.16 * tiltActive;
      const pitch = Math.cos(elapsed * 0.00072) * 0.08 * tiltActive;
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      const cxp = Math.cos(pitch);
      const sxp = Math.sin(pitch);
      const breath = reduced ? 1 : 1 + Math.sin(elapsed * 0.0022) * 0.025 * tiltActive;

      const out: RenderedParticle[] = new Array(PARTICLE_COUNT);

      for (let i = 0; i < PARTICLE_COUNT; i += 1) {
        const isOrb = i === PARTICLE_COUNT - 1;
        const delayMs = reduced ? 0 : isOrb ? 240 : i * 2.0;
        const u = reduced ? 1 : easeOutCubic((elapsed - delayMs) / 420);

        // Decaying calligraphic tangential swirl during Beat 1
        let px = geometry.startX[i] + (geometry.targetX[i] - geometry.startX[i]) * u;
        let py = geometry.startY[i] + (geometry.targetY[i] - geometry.startY[i]) * u;
        let pz = geometry.startZ[i] + (geometry.targetZ[i] - geometry.startZ[i]) * u;

        if (u < 1 && !reduced) {
          const swirl = Math.sin(Math.PI * u) * (1 - u) * 0.42;
          const cosS = Math.cos(swirl);
          const sinS = Math.sin(swirl);
          const rx = px * cosS - py * sinS;
          const ry = px * sinS + py * cosS;
          px = rx;
          py = ry;
        }

        // Subtle organic drift on outer stardust
        if (geometry.haloMask[i] && !reduced) {
          const drift = elapsed * 0.0005 + geometry.phase[i];
          px += Math.cos(drift) * 0.035;
          py += Math.sin(drift * 1.2) * 0.035;
        }

        // Beat 3A radial dissolve burst into Home
        if (dissolveT > 0) {
          const push = dissolveT * geometry.burstSpeed[i] * 1.05;
          px += Math.cos(geometry.burstAngle[i]) * push;
          py += Math.sin(geometry.burstAngle[i]) * push - dissolveT * 0.18;
          pz += dissolveT * 0.55;
        }

        // Apply 3D breath + sculptural tilt + perspective projection
        px *= breath;
        py *= breath;
        const tx = px * cy + pz * sy;
        const tz1 = -px * sy + pz * cy;
        const ty = py * cxp - tz1 * sxp;
        const tz = py * sxp + tz1 * cxp;

        const persp = 2.6 / Math.max(0.8, 2.6 - tz);
        const depth = clamp((tz + 1.1) / 2.2);

        // Travelling shimmer on accent ember dots
        const shimmer =
          geometry.accentMask[i] && !reduced
            ? 0.72 + 0.28 * Math.sin(elapsed * 0.0042 + geometry.phase[i])
            : 1;

        const baseOpacity = isOrb
          ? 0.96
          : geometry.haloMask[i]
            ? 0.22 + depth * 0.24
            : (0.48 + depth * 0.5) * shimmer;

        const appearFade = reduced ? 1 : clamp(u * 1.4);
        const dissolveFade = 1 - dissolveT;

        out[i] = {
          cx: half + tx * radius * persp,
          cy: half + ty * radius * persp,
          r: isOrb
            ? 4.1 * (0.85 + 0.2 * depth)
            : baseDot * (geometry.haloMask[i] ? 0.72 : 0.74 + 0.5 * depth),
          opacity: clamp(baseOpacity * appearFade * dissolveFade),
          kind: isOrb ? 'orb' : geometry.accentMask[i] ? 'accent' : 'ink',
        };
      }

      setParticles(out);
    };

    // Draw initial frame synchronously
    renderFrame(Date.now());
    if (reduced) return;

    let rafId = 0;
    let lastDraw = 0;

    const loop = () => {
      rafId = requestAnimationFrame(loop);
      if (!appActiveRef.current) return;
      const now = Date.now();
      if (now - lastDraw < 32) return; // Cap cleanly at ~30fps
      lastDraw = now;
      renderFrame(now);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [geometry, reduced]);

  // Beat 3 Exit Choreography once session/navigation is ready
  useEffect(() => {
    if (!ready || exitStartedRef.current) return;

    const elapsed = Date.now() - mountMsRef.current;
    const holdRemaining = reduced ? 0 : Math.max(0, MIN_DISPLAY_MS - elapsed);

    const timer = setTimeout(() => {
      if (exitStartedRef.current) return;
      exitStartedRef.current = true;
      exitStartMsRef.current = Date.now();

      if (reduced) {
        RNAnimated.timing(veilOpacity, {
          toValue: 0,
          duration: 180,
          easing: ASTRYX_EASING.exit,
          useNativeDriver: true,
        }).start(() => onComplete());
        return;
      }

      if (destination === 'login') {
        // Beat 3B: Continuous spatial lift handoff aligning π with Login's orbHero
        exitModeRef.current = 'handoff';
        const loginOrbCenterY = Math.max(120, insets.top + 24 + STAGE_SIZE / 2);
        const currentCenterY = windowHeight / 2 - 22;
        const deltaY = Math.max(-180, Math.min(0, loginOrbCenterY - currentCenterY));

        RNAnimated.parallel([
          RNAnimated.spring(stageTranslateY, {
            toValue: deltaY,
            ...SPRING_CONFIGS.gentle,
          }),
          RNAnimated.timing(wordmarkOpacity, {
            toValue: 0,
            duration: 170,
            easing: ASTRYX_EASING.exit,
            useNativeDriver: true,
          }),
          RNAnimated.timing(auraOpacity, {
            toValue: 0,
            duration: 200,
            useNativeDriver: true,
          }),
          RNAnimated.timing(veilOpacity, {
            toValue: 0,
            duration: 240,
            delay: 110,
            easing: ASTRYX_EASING.exit,
            useNativeDriver: true,
          }),
        ]).start(() => onComplete());
      } else {
        // Beat 3A: Radial particle dissolve + camera push-through reveal into Home
        exitModeRef.current = 'dissolve';
        RNAnimated.parallel([
          RNAnimated.timing(wordmarkOpacity, {
            toValue: 0,
            duration: 160,
            easing: ASTRYX_EASING.exit,
            useNativeDriver: true,
          }),
          RNAnimated.timing(auraOpacity, {
            toValue: 0,
            duration: 220,
            useNativeDriver: true,
          }),
          RNAnimated.timing(veilScale, {
            toValue: 1.045,
            duration: 340,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          RNAnimated.timing(veilOpacity, {
            toValue: 0,
            duration: 290,
            delay: 50,
            easing: ASTRYX_EASING.exit,
            useNativeDriver: true,
          }),
        ]).start(() => onComplete());
      }
    }, holdRemaining);

    return () => clearTimeout(timer);
  }, [
    auraOpacity,
    destination,
    insets.top,
    onComplete,
    ready,
    reduced,
    stageTranslateY,
    veilOpacity,
    veilScale,
    windowHeight,
    wordmarkOpacity,
  ]);

  const orbParticle = particles.length === PARTICLE_COUNT ? particles[PARTICLE_COUNT - 1] : null;

  return (
    <RNAnimated.View
      pointerEvents="auto"
      onLayout={() => {
        if (firstFrameFiredRef.current) return;
        firstFrameFiredRef.current = true;
        requestAnimationFrame(() => {
          onFirstFrame?.();
        });
      }}
      style={[
        StyleSheet.absoluteFill,
        styles.root,
        {
          backgroundColor: colors.canvasPlain,
          opacity: veilOpacity,
          transform: [{ scale: veilScale }],
        },
      ]}>
      <RNAnimated.View style={[styles.centerCluster, { transform: [{ translateY: stageTranslateY }] }]}>
        <View style={styles.stageWrap}>
          {/* Native-driver soft ambient ember bloom behind π */}
          <RNAnimated.View
            pointerEvents="none"
            style={[
              styles.aura,
              {
                backgroundColor: colors.accent,
                opacity: auraOpacity,
              },
            ]}
          />
          <Svg width={STAGE_SIZE} height={STAGE_SIZE} viewBox={`0 0 ${STAGE_SIZE} ${STAGE_SIZE}`}>
            {orbParticle && orbParticle.opacity > 0.05 ? (
              <Circle
                cx={orbParticle.cx}
                cy={orbParticle.cy}
                r={orbParticle.r * 2.15}
                fill={colors.accent}
                opacity={orbParticle.opacity * 0.2}
              />
            ) : null}
            {particles.map((p, idx) => (
              <Circle
                key={idx}
                cx={p.cx}
                cy={p.cy}
                r={p.r}
                fill={p.kind === 'ink' ? colors.text : colors.accent}
                opacity={p.opacity}
              />
            ))}
          </Svg>
        </View>

        <RNAnimated.View
          style={[
            styles.wordmarkWrap,
            {
              opacity: wordmarkOpacity,
              transform: [{ translateY: wordmarkY }],
            },
          ]}>
          <Text style={[styles.wordmark, { color: colors.text }]}>EduPi</Text>
        </RNAnimated.View>

        {slowHintVisible ? (
          <RNAnimated.Text style={[styles.slowHint, { color: colors.textDim, opacity: slowHintOpacity }]}>
            正在同步工作区…
          </RNAnimated.Text>
        ) : null}
      </RNAnimated.View>
    </RNAnimated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 300,
  },
  centerCluster: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -20,
  },
  stageWrap: {
    width: STAGE_SIZE,
    height: STAGE_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aura: {
    position: 'absolute',
    width: 196,
    height: 196,
    borderRadius: 98,
  },
  wordmarkWrap: {
    marginTop: 16,
    alignItems: 'center',
  },
  wordmark: {
    fontSize: 24,
    lineHeight: 28,
    fontWeight: '700',
    letterSpacing: -0.45,
  },
  slowHint: {
    position: 'absolute',
    bottom: -40,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
});
