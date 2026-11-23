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

interface PixelSparkSpec {
  angle: number;
  distance: number;
  size: number;
  color: string;
  delay: number;
}

const PIXEL_SPARKS: readonly PixelSparkSpec[] = [
  { angle: -158, distance: 56, size: 7, color: '#F2C14E', delay: 0 },
  { angle: -124, distance: 66, size: 5, color: '#2DD4BF', delay: 20 },
  { angle: -88, distance: 70, size: 8, color: '#FFD970', delay: 10 },
  { angle: -50, distance: 64, size: 6, color: '#2DD4BF', delay: 25 },
  { angle: -16, distance: 56, size: 6, color: '#F59E42', delay: 15 },
  { angle: 18, distance: 52, size: 5, color: '#F2C14E', delay: 30 },
  { angle: 155, distance: 54, size: 6, color: '#5EEAD4', delay: 20 },
  { angle: 196, distance: 60, size: 7, color: '#F59E42', delay: 5 },
  { angle: -138, distance: 42, size: 4, color: '#FFF3CF', delay: 35 },
  { angle: -66, distance: 46, size: 5, color: '#F2C14E', delay: 40 },
];

function PixelSpark({ spec, burstKey }: { spec: PixelSparkSpec; burstKey: number }) {
  const progress = useSharedValue(0);
  const opacity = useSharedValue(0);

  useEffect(() => {
    if (burstKey === 0) return;
    progress.set(0);
    opacity.set(0);
    progress.set(
      withDelay(
        spec.delay,
        withTiming(1, { duration: 600, easing: Easing.out(Easing.cubic) }),
      ),
    );
    opacity.set(
      withDelay(
        spec.delay,
        withSequence(
          withTiming(1, { duration: 80 }),
          withDelay(230, withTiming(0, { duration: 290 })),
        ),
      ),
    );
  }, [burstKey, opacity, progress, spec.delay]);

  const rad = (spec.angle * Math.PI) / 180;
  const dx = Math.cos(rad) * spec.distance;
  const dy = Math.sin(rad) * spec.distance;

  const animatedStyle = useAnimatedStyle(() => {
    const t = progress.value;
    const gravity = t * t * 20;
    const scale = t < 0.35 ? 0.5 + (t / 0.35) * 0.75 : 1.25 - ((t - 0.35) / 0.65) * 0.75;
    return {
      opacity: opacity.value,
      transform: [
        { translateX: dx * t },
        { translateY: dy * t + gravity },
        { rotate: `${t * 90}deg` },
        { scale },
      ],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.pixel,
        {
          width: spec.size,
          height: spec.size,
          backgroundColor: spec.color,
        },
        animatedStyle,
      ]}
    />
  );
}

interface SparkleBurstProps {
  /** Increment this number to trigger a gilded pixel sparkle burst. */
  burstKey: number;
}

export function SparkleBurst({ burstKey }: SparkleBurstProps) {
  return (
    <View pointerEvents="none" style={styles.host}>
      {PIXEL_SPARKS.map((spec, idx) => (
        <PixelSpark key={idx} spec={spec} burstKey={burstKey} />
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
  pixel: {
    position: 'absolute',
    borderRadius: 1,
  },
});
