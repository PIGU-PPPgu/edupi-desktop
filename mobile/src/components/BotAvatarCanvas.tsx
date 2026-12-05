// Living 60fps Canvas 2D Bot Avatar rendered via offline WebView
// Engine: bot-avatars@0.2.2 · Jakub Antalik · https://libraries.dev/bots (MIT License)
// Uses React Native core Animated API only.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { BOT_AVATARS_ENGINE_JS } from '@/utils/botAvatarsEngineSource';
import { useTheme } from '@/theme';
import {
  DEFAULT_BOT_APPEARANCE,
  mapCallStateToBotVisual,
  type BotAvatarAppearance,
  type BotCallState,
} from '@/utils/botCallState';

export interface BotAvatarCanvasProps {
  callState: BotCallState;
  appearance?: Partial<BotAvatarAppearance>;
  micLevel?: number; // 0..1 live microphone energy
  size?: number;
  pokeToken?: number; // increment to trigger a joyful hop+spin
  fps?: number; // target animation frame cap (default 30; use 18-20 for floating FAB)
  paused?: boolean; // pause rAF loop when hidden or app backgrounded
  interactive?: boolean; // set false inside draggable FAB so touches bubble to RN responder
  hideHalo?: boolean; // hide inner halo when parent renders custom status breathing ring
  onPress?: () => void;
}

function buildBotAvatarHtml(initialConfigJson: string): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; user-select: none; -webkit-user-select: none; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent !important;
    display: flex;
    align-items: center;
    justify-content: center;
    touch-action: none;
  }
  canvas {
    display: block;
    background: transparent;
    cursor: pointer;
    transition: opacity 0.25s ease-out;
  }
</style>
</head>
<body>
<canvas id="botCanvas"></canvas>
<script>${BOT_AVATARS_ENGINE_JS}</script>
<script>
(function() {
  var core = window.__BotAvatarsCore;
  var canvas = document.getElementById('botCanvas');
  if (!core || !canvas) return;

  var cfg = ${initialConfigJson};
  var sim = new core.BotAvatarSim(0.37, cfg.simState || 'default');
  var micLevel = 0;
  var smoothMic = 0;
  var speakPhase = 0;
  var warmedKey = '';

  function buildDrawOpts() {
    var shapeKey = core.presets[cfg.shape] ? cfg.shape : 'clover';
    var preset = core.presets[shapeKey];
    var shading = cfg.shading || 'fabric';
    var baseColor = preset.color;
    var brightness = preset.brightness != null ? preset.brightness : 1;
    var saturation = preset.saturation != null ? preset.saturation : 1.5;
    var vivid = core.clamp(saturation, 1.5, 2.5) - 1.5;
    var color = core.vividColor(
      brightness === 1 && saturation === 1
        ? baseColor
        : core.shade(
            baseColor,
            (Math.min(2, Math.max(0, brightness)) - 1) * 0.35,
            (Math.min(1.5, Math.max(0, saturation)) - 1) * 0.5
          ),
      vivid
    );
    var oo = core.shadingDefaults[shading === 'fabric' ? 'fabric' : 'other'];
    var partsStr = core.parts[shapeKey];
    return {
      path: core.getPath(core.shapes[shapeKey] || core.shapes.clover),
      face: cfg.face || 'eyes',
      faceX: preset.faceX,
      faceY: preset.faceY,
      faceScale: preset.faceScale,
      color: color,
      ink: core.autoInk(color),
      shading: shading,
      shadow: oo.shadow,
      highlight: oo.highlight,
      depth: 0.68,
      roundness: 1,
      fur: { length: 1, density: 1.55, fuzz: 0.9, clumps: 0.4, curl: 0.7, gravity: 0.9 },
      vivid: vivid,
      light: oo.light,
      rim: oo.rim,
      spread: oo.spread,
      typeKey: shapeKey,
      still: false,
      furOnIdle: true,
      theme: cfg.theme || 'light',
      whirl: { strength: cfg.whirl || 0, size: 1, width: 1, length: 1, tilt: 1 },
      parts: partsStr ? core.getParts(partsStr) : undefined,
      wear: {
        hat: cfg.hat || 'none',
        glasses: cfg.glasses || 'none',
        headphones: cfg.headphones !== false,
        bowTie: Boolean(cfg.bowTie),
        color: cfg.theme === 'dark' ? '#E4E2DC' : '#27272B',
        fabric: shading === 'fabric'
      }
    };
  }

  var drawOpts = buildDrawOpts();

  function ensureWarmed(botSize, dpr) {
    var shading = drawOpts.shading;
    if (shading !== 'fabric' && shading !== 'plastic') return;
    var key = shading + '|' + drawOpts.typeKey + '|' + Math.round(botSize);
    if (key === warmedKey) return;
    warmedKey = key;
    var lt = drawOpts.light || 300;
    var rad = lt * Math.PI / 180;
    var dir = core.lightDir(Math.sin(rad), -Math.cos(rad));
    core.setWarmBoost(true);
    core.warmPlastic(drawOpts.typeKey, drawOpts.path, botSize * dpr, drawOpts.depth, shading === 'fabric', drawOpts.fur, lt, dir);
  }

  function layoutCanvas() {
    var vw = Math.max(64, window.innerWidth || cfg.size || 220);
    var vh = Math.max(64, window.innerHeight || cfg.size || 220);
    var cssBox = Math.min(vw, vh);
    var botSize = cssBox / core.overscan;
    var dpr = Math.min(1.5, window.devicePixelRatio || 1.5);
    var px = Math.round(cssBox * dpr);
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
      canvas.style.width = cssBox + 'px';
      canvas.style.height = cssBox + 'px';
    }
    return { botSize: botSize, dpr: dpr };
  }

  var pointerActive = false;
  var pointerX = 0;
  var pointerY = 0;

  function updatePointerFromEvent(ev) {
    var pt = ev.touches && ev.touches[0] ? ev.touches[0] : ev;
    if (!pt) return;
    var rect = canvas.getBoundingClientRect();
    var botSize = rect.width / core.overscan || 1;
    var ux = (pt.clientX - (rect.left + rect.width / 2)) / botSize;
    var uy = (pt.clientY - (rect.top + rect.height / 2 + core.rise * botSize)) / botSize;
    var dist = Math.hypot(ux, uy);
    pointerX = ux / Math.max(1, dist);
    pointerY = uy / Math.max(1, dist);
    pointerActive = true;
  }

  canvas.addEventListener('pointerdown', function(ev) {
    updatePointerFromEvent(ev);
    sim.poke();
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage('poke');
    }
  });
  canvas.addEventListener('pointermove', function(ev) {
    if (pointerActive) updatePointerFromEvent(ev);
  });
  canvas.addEventListener('pointerup', function() {
    pointerActive = false;
  });
  canvas.addEventListener('pointercancel', function() {
    pointerActive = false;
  });

  window.__setBotConfig = function(next) {
    var prevState = cfg.callState;
    cfg = Object.assign({}, cfg, next || {});
    sim.setState(cfg.simState || 'default');
    drawOpts = buildDrawOpts();
    if (prevState === 'connecting' && (cfg.callState === 'listening' || cfg.callState === 'waiting')) {
      sim.poke();
    }
  };

  window.__setMicLevel = function(lvl) {
    micLevel = Math.max(0, Math.min(1, Number(lvl) || 0));
  };

  window.__pokeBot = function() {
    sim.poke();
  };

  var lastTs = performance.now();
  var lastDraw = 0;
  function tick(now) {
    requestAnimationFrame(tick);
    if (cfg.paused) return;
    var minGap = Math.max(31, Math.round(1000 / Math.max(8, Math.min(30, Number(cfg.fps) || 30))) - 2);
    if (now - lastDraw < minGap) return;
    lastDraw = now;
    var dt = Math.min(0.06, Math.max(0.008, (now - lastTs) / 1000));
    lastTs = now;
    smoothMic += (micLevel - smoothMic) * Math.min(1, dt * 14);
    speakPhase += dt * (cfg.callState === 'speaking' ? 9.2 : 3.0);

    if (pointerActive) {
      sim.setPointer(pointerX, pointerY, 0.9);
    } else if (cfg.callState === 'connecting') {
      sim.setPointer(Math.sin(now * 0.0022) * 0.55, -0.18, 0.55);
    } else if (cfg.callState === 'listening') {
      sim.setPointer(0, -0.15 - smoothMic * 0.25, 0.35 + smoothMic * 0.45);
    } else {
      sim.setPointer(0, 0, 0);
    }

    var speed = cfg.speed || 1;
    sim.update(dt * speed);

    var dims = layoutCanvas();
    ensureWarmed(dims.botSize, dims.dpr);

    var ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(dims.dpr, 0, 0, dims.dpr, 0, 0);
      drawOpts.dpr = dims.dpr;
      var pose = Object.assign({}, sim.pose);

      // Expressive organic modulation per call state
      if (cfg.callState === 'speaking') {
        var syllable = 0.5 + 0.5 * Math.sin(speakPhase) * (0.65 + 0.35 * Math.cos(speakPhase * 0.43));
        pose.breath = 0.35 + syllable * 1.15;
        pose.y = (pose.y || 0) - syllable * 4.5;
        pose.pitch = (pose.pitch || 0) + Math.sin(speakPhase * 0.5) * 0.06;
        pose.sx = (pose.sx || 1) * (1 + syllable * 0.032);
        pose.sy = (pose.sy || 1) * (1 - syllable * 0.02);
      } else if (cfg.callState === 'listening') {
        var lift = smoothMic;
        pose.sx = (pose.sx || 1) * (1 + lift * 0.055);
        pose.sy = (pose.sy || 1) * (1 + lift * 0.045);
        pose.y = (pose.y || 0) - lift * 6;
      } else if (cfg.callState === 'thinking') {
        pose.roll = (pose.roll || 0) + Math.sin(now * 0.004) * 0.05;
      }

      core.drawFrame(ctx, dims.botSize, pose, drawOpts);
    }
  }
  requestAnimationFrame(tick);
})();
</script>
</body>
</html>`;
}

export function BotAvatarCanvas({
  callState,
  appearance,
  micLevel = 0,
  size = 240,
  pokeToken = 0,
  fps = 30,
  paused = false,
  interactive = true,
  hideHalo = false,
  onPress,
}: BotAvatarCanvasProps) {
  const { colors, isDark } = useTheme();
  const webViewRef = useRef<React.ComponentRef<typeof WebView>>(null);
  const loadedRef = useRef(false);
  const [haloScale] = useState(() => new Animated.Value(1));
  const [haloOpacity] = useState(() => new Animated.Value(0.22));

  const merged: BotAvatarAppearance = useMemo(
    () => ({
      ...DEFAULT_BOT_APPEARANCE,
      ...appearance,
    }),
    [appearance],
  );

  const visual = useMemo(() => mapCallStateToBotVisual(callState), [callState]);

  const liveConfig = useMemo(
    () => ({
      callState,
      simState: visual.simState,
      face: visual.face,
      speed: visual.speed,
      whirl: visual.whirl,
      shape: merged.shape,
      shading: merged.shading,
      headphones: merged.headphones,
      hat: merged.hat,
      glasses: merged.glasses,
      bowTie: merged.bowTie,
      theme: isDark ? 'dark' : 'light',
      size,
      fps,
      paused,
    }),
    [callState, visual, merged, isDark, size, fps, paused],
  );

  // Build HTML once on mount; all subsequent state/shape/shading updates stream via injectJavaScript
  const initialHtml = useMemo(
    () => buildBotAvatarHtml(JSON.stringify(liveConfig)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    if (!loadedRef.current) return;
    webViewRef.current?.injectJavaScript(
      `window.__setBotConfig && window.__setBotConfig(${JSON.stringify(liveConfig)}); true;`,
    );
  }, [liveConfig]);

  useEffect(() => {
    if (!loadedRef.current) return;
    webViewRef.current?.injectJavaScript(
      `window.__setMicLevel && window.__setMicLevel(${Number(micLevel.toFixed(3))}); true;`,
    );
  }, [micLevel]);

  useEffect(() => {
    if (!loadedRef.current || pokeToken <= 0) return;
    webViewRef.current?.injectJavaScript('window.__pokeBot && window.__pokeBot(); true;');
  }, [pokeToken]);

  // Ambient halo pulse synchronized to call state (decoupled from micLevel; skipped when hideHalo/paused!)
  useEffect(() => {
    if (hideHalo || paused || callState === 'listening') return;
    if (callState === 'sleeping') {
      Animated.parallel([
        Animated.timing(haloScale, { toValue: 0.9, duration: 400, useNativeDriver: true }),
        Animated.timing(haloOpacity, { toValue: 0.08, duration: 400, useNativeDriver: true }),
      ]).start();
      return;
    }
    const peakScale = callState === 'speaking' ? 1.15 : callState === 'thinking' ? 1.09 : 1.05;
    const dur = callState === 'speaking' ? 540 : callState === 'connecting' ? 760 : 1200;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.parallel([
          Animated.timing(haloScale, {
            toValue: peakScale,
            duration: dur,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(haloOpacity, {
            toValue: callState === 'speaking' ? 0.34 : 0.22,
            duration: dur,
            useNativeDriver: true,
          }),
        ]),
        Animated.parallel([
          Animated.timing(haloScale, {
            toValue: 0.96,
            duration: dur,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(haloOpacity, {
            toValue: 0.1,
            duration: dur,
            useNativeDriver: true,
          }),
        ]),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [callState, haloScale, haloOpacity, hideHalo, paused]);

  // Separate lightweight mic-level halo responder exclusively while listening
  useEffect(() => {
    if (hideHalo || paused || callState !== 'listening') return;
    Animated.parallel([
      Animated.timing(haloScale, {
        toValue: 1 + micLevel * 0.22,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.timing(haloOpacity, {
        toValue: 0.16 + micLevel * 0.3,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start();
  }, [callState, micLevel, haloScale, haloOpacity, hideHalo, paused]);

  const haloColor =
    visual.ringTone === 'speaking'
      ? colors.accent
      : visual.ringTone === 'listening'
        ? colors.success
        : visual.ringTone === 'accent'
          ? colors.accent
          : colors.textDim;

  const handleMessage = (ev: WebViewMessageEvent) => {
    if (ev.nativeEvent.data === 'poke') {
      onPress?.();
    }
  };

  return (
    <View
      pointerEvents={interactive ? 'auto' : 'none'}
      style={[styles.wrap, { width: size, height: size }]}>
      {!hideHalo ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.halo,
            {
              width: size * 0.86,
              height: size * 0.86,
              borderRadius: (size * 0.86) / 2,
              backgroundColor: haloColor,
              opacity: haloOpacity,
              transform: [{ scale: haloScale }],
            },
          ]}
        />
      ) : null}
      <WebView
        ref={webViewRef}
        originWhitelist={['*']}
        source={{ html: initialHtml }}
        onLoadEnd={() => {
          loadedRef.current = true;
          webViewRef.current?.injectJavaScript(
            `window.__setBotConfig && window.__setBotConfig(${JSON.stringify(liveConfig)}); true;`,
          );
        }}
        onMessage={handleMessage}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        javaScriptEnabled
        domStorageEnabled={false}
        allowsInlineMediaPlayback
        pointerEvents={interactive ? 'auto' : 'none'}
        style={[styles.webView, { width: size, height: size }]}
        containerStyle={styles.webViewContainer}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: {
    position: 'absolute',
  },
  webViewContainer: {
    backgroundColor: 'transparent',
  },
  webView: {
    backgroundColor: 'transparent',
  },
});
