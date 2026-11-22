import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

interface ParticleSpec {
  angle: number;
  distance: number;
  size: number;
  color: string;
  shape: 'dot' | 'pill' | 'diamond';
  delay: number;
}

const PARTICLES: readonly ParticleSpec[] = [
  { angle: -155, distance: 56, size: 9, color: '#FFB020', shape: 'diamond', delay: 0 },
  { angle: -120, distance: 66, size: 7, color: '#FF6B9E', shape: 'dot', delay: 20 },
  { angle: -85, distance: 70, size: 10, color: '#4B7BFF', shape: 'pill', delay: 10 },
  { angle: -48, distance: 64, size: 8, color: '#22C58B', shape: 'diamond', delay: 25 },
  { angle: -18, distance: 56, size: 7, color: '#FF785A', shape: 'dot', delay: 15 },
  { angle: 16, distance: 52, size: 9, color: '#8C5CFF', shape: 'pill', delay: 30 },
  { angle: 150, distance: 54, size: 8, color: '#FFD24C', shape: 'dot', delay: 20 },
  { angle: 192, distance: 60, size: 9, color: '#FF785A', shape: 'diamond', delay: 5 },
  { angle: -140, distance: 42, size: 6, color: '#22C58B', shape: 'dot', delay: 35 },
  { angle: -65, distance: 46, size: 7, color: '#FF6B9E', shape: 'diamond', delay: 40 },
];

function BurstParticle({ spec, burstKey }: { spec: ParticleSpec; burstKey: number }) {
  const progress = useSharedValue(0);
  const opacity = useSharedValue(0);

  useEffect(() => {
    if (burstKey === 0) return;
    progress.set(0);
    opacity.set(0);
    progress.set(
      withDelay(
        spec.delay,
        withTiming(1, { duration: 640, easing: Easing.out(Easing.cubic) }),
      ),
    );
    opacity.set(
      withDelay(
        spec.delay,
        withSequence(
          withTiming(1, { duration: 90 }),
          withDelay(240, withTiming(0, { duration: 310 })),
        ),
      ),
    );
  }, [burstKey, opacity, progress, spec.delay]);

  const rad = (spec.angle * Math.PI) / 180;
  const dx = Math.cos(rad) * spec.distance;
  const dy = Math.sin(rad) * spec.distance;

  const animatedStyle = useAnimatedStyle(() => {
    const t = progress.value;
    const gravity = t * t * 24;
    const scale = t < 0.35 ? 0.4 + (t / 0.35) * 0.85 : 1.25 - ((t - 0.35) / 0.65) * 0.75;
    return {
      opacity: opacity.value,
      transform: [
        { translateX: dx * t },
        { translateY: dy * t + gravity },
        { rotate: `${t * 140 + (spec.shape === 'diamond' ? 45 : 0)}deg` },
        { scale },
      ],
    };
  });

  const shapeStyle =
    spec.shape === 'pill'
      ? { width: spec.size * 1.45, height: spec.size * 0.65, borderRadius: spec.size }
      : spec.shape === 'diamond'
        ? { width: spec.size, height: spec.size, borderRadius: 2.5 }
        : { width: spec.size, height: spec.size, borderRadius: spec.size / 2 };

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.particle,
        shapeStyle,
        { backgroundColor: spec.color },
        animatedStyle,
      ]}
    />
  );
}

interface SparkleBurstProps {
  /** Increment this number to trigger a fresh celebration burst. */
  burstKey: number;
}

export function SparkleBurst({ burstKey }: SparkleBurstProps) {
  return (
    <View pointerEvents="none" style={styles.host}>
      {PARTICLES.map((spec, idx) => (
        <BurstParticle key={idx} spec={spec} burstKey={burstKey} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  particle: {
    position: 'absolute',
  },
});
