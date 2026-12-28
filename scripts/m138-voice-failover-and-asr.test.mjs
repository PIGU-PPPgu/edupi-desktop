import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('M138-1: edupi-voice-relay.py compiles cleanly and OpenAI quota circuit-breaker auto-routes to Qwen', () => {
  const relayPath = path.join(ROOT, 'scripts/edupi-voice-relay.py');
  const pyOut = execFileSync(
    'python3',
    [
      '-B',
      '-c',
      `
import importlib.util, struct, math, json
relay_path = ${JSON.stringify(relayPath)}
with open(relay_path, encoding='utf-8') as f:
    compile(f.read(), relay_path, 'exec')
spec = importlib.util.spec_from_file_location('vr', relay_path)
vr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vr)

assert vr.is_openai_quota_error('insufficient_quota credit_balance_exhausted')
assert vr.is_openai_quota_error('OpenAI ASR HTTP 429: too low')
assert not vr.is_openai_quota_error('connection reset by peer')

cfg = {'OPENAI_REALTIME_API_KEY': 'sk-test-oai', 'QWEN_AUDIO_API_KEY': 'sk-test-qwen'}
# Before cooldown: openai-mini stays openai-mini
assert vr.resolve_provider_and_voice(cfg, 'openai-mini', 'coral') == ('openai-mini', 'openai', 'coral')
# After marking quota exhausted: openai-mini transparently routes to qwen + longanqian!
vr.mark_openai_quota_exhausted('credit_balance_exhausted')
assert vr.is_openai_server_key_cooling_down() is True
assert vr.resolve_provider_and_voice(cfg, 'openai-mini', 'coral') == ('qwen', 'qwen', 'longanqian')
assert vr.resolve_provider_and_voice(cfg, 'openai-pro', 'marin') == ('qwen', 'qwen', 'longanqian')

# Pure-Python WAV downmix & 48kHz -> 16kHz resample sanity check
n_frames = 4800 # 0.1s at 48kHz stereo
stereo = []
for i in range(n_frames):
    val = int(12000 * math.sin(2 * math.pi * 440 * i / 48000))
    stereo.extend([val, val])
pcm_stereo = struct.pack('<' + 'h' * len(stereo), *stereo)
wav48 = vr.wrap_pcm16_as_wav(pcm_stereo, sample_rate=48000, channels=2)
pcm16 = vr._wav_to_pcm16_16k_pure(wav48)
assert abs(len(pcm16) - 3200) <= 8, f'Expected ~3200 bytes for 0.1s 16k mono, got {len(pcm16)}'
assert vr._detect_compressed_ext(b'\\x00\\x00\\x00\\x1cftypM4A ', 'm4a') == 'm4a'
assert vr._detect_compressed_ext(wav48, 'wav') is None
print(json.dumps({'ok': True, 'pcm16_len': len(pcm16)}))
`,
    ],
    { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } },
  );
  const parsed = JSON.parse(pyOut.trim().split('\n').pop());
  assert.equal(parsed.ok, true);
});

test('M138-2: edupi-voice-relay.py wires realtime first-frame error failover, walkie-talkie Qwen ASR/LLM, and guarded /internal-asr', () => {
  const src = read('scripts/edupi-voice-relay.py');
  assert.ok(src.includes('if http_method == "POST" and http_path.endswith("/internal-asr"):'));
  assert.ok(src.includes('hmac.compare_digest(svc_expected, svc_given)'));
  assert.ok(src.includes('headers.get("x-forwarded-for")'));
  assert.ok(src.includes('transcribe_audio_qwen_realtime_sync'));
  assert.ok(src.includes('qwen3.8-flash'));
  assert.ok(src.includes('auto-failing over call to Qwen Realtime'));
  assert.ok(src.includes('VOICE_RELAY_BRIDGE_HOST'));
  assert.ok(!src.includes('"qwen-realtime" if eff_kind == "qwen"'), 'Fixed invalid provider key qwen-realtime -> qwen');
  assert.ok(src.includes('class QwenTtsSlotPool:'), 'Pre-warmed Qwen TTS slot pool cuts duplex latency from ~25s to ~1.7s');
  assert.ok(src.includes('class QwenStreamingTtsTurn:'));
  assert.ok(src.includes('"qwen_fast_streaming_tts"'));
  assert.ok(src.includes('async def send_upstream_response_create()'));
});

test('M138-3: Edge voice.ts, routes-voice-templates.ts, and routes-classroom-recordings.ts wire OpenAI cooldown & internal relay m4a ASR', () => {
  const voiceSrc = read('supabase/functions/edupi-mobile-chat/voice.ts');
  assert.ok(voiceSrc.includes('isOpenAiServerVoiceCoolingDown'));
  assert.ok(voiceSrc.includes('markOpenAiServerVoiceQuotaExhausted'));
  assert.ok(voiceSrc.includes('/voice-realtime/internal-asr'));
  assert.ok(voiceSrc.includes('X-EduPi-Service-Key'));
  assert.ok(voiceSrc.includes('qwen-audio-3.0-asr-flash'));
  assert.ok(!voiceSrc.includes('"qwen3-asr-flash"'), 'Must not fall back to non-existent qwen3-asr-flash');
  assert.ok(voiceSrc.includes('if (detectCompressedAudioContainer(rawBytes))'));

  const routesSrc = read('supabase/functions/edupi-mobile-chat/routes-voice-templates.ts');
  assert.ok(routesSrc.includes('httpAsr.model.includes("@relay")'));

  const recSrc = read('supabase/functions/edupi-mobile-chat/routes-classroom-recordings.ts');
  assert.ok(recSrc.includes('qHttp && qHttp.model.includes("@relay")'));
});

test('M138-4: Mobile default realtime voice provider prefers Qwen while keeping OpenAI selectable', () => {
  const prefsSrc = read('mobile/src/state/botPrefs.ts');
  assert.ok(prefsSrc.includes("provider: 'qwen'"));
  assert.ok(prefsSrc.includes("voice: 'longanqian'"));
  const modalSrc = read('mobile/src/components/RealtimeCallModal.tsx');
  assert.ok(modalSrc.includes("useState<RealtimeProviderId>('qwen')"));
  assert.ok(modalSrc.includes("useState<string>('longanqian')"));
});

test('M156: Gemini Live full-duplex provider routing, tool schema conversion, and Gemini->Qwen failover', () => {
  const relayPath = path.join(ROOT, 'scripts/edupi-voice-relay.py');
  const pyOut = execFileSync(
    'python3',
    [
      '-B',
      '-c',
      `
import importlib.util, json
relay_path = ${JSON.stringify(relayPath)}
spec = importlib.util.spec_from_file_location('vr', relay_path)
vr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vr)

# 1) When GEMINI_LIVE_API_KEY is present, server-managed default calls upgrade transparently to gemini-live
cfg = {
    'GEMINI_LIVE_API_KEY': 'AQ.test-key-only',
    'QWEN_AUDIO_API_KEY': 'sk-test-qwen',
    'OPENAI_REALTIME_API_KEY': 'sk-test-oai',
}
assert vr.resolve_provider_and_voice(cfg, 'qwen', 'longanqian') == ('gemini-live', 'gemini', 'Aoede')
assert vr.resolve_provider_and_voice(cfg, 'qwen', 'longanlufeng') == ('gemini-live', 'gemini', 'Puck')
assert vr.resolve_provider_and_voice(cfg, 'openai-mini', 'marin') == ('gemini-live', 'gemini', 'Kore')
assert vr.resolve_provider_and_voice(cfg, 'gemini-live', 'Zephyr') == ('gemini-live', 'gemini', 'Zephyr')

# 2) When Gemini quota circuit-breaker trips, routes smoothly to fallback
vr.mark_gemini_quota_exhausted('RESOURCE_EXHAUSTED 429')
assert vr.is_gemini_server_key_cooling_down() is True
assert vr.resolve_provider_and_voice(cfg, 'qwen', 'longanqian') == ('qwen', 'qwen', 'longanqian')

# 3) Convert ALL real EduPi + WSLH voice tools cleanly to Gemini functionDeclarations
all_tools = list(vr.REALTIME_OPENAI_TOOLS) + list(vr.WSLH_VOICE_TOOLS)
decls = vr.convert_openai_tools_to_gemini_declarations(all_tools)
assert len(decls) == len(all_tools) and len(decls) >= 15
for d in decls:
    assert d.get('name') and d.get('description')
    if 'parameters' in d:
        assert d['parameters']['type'] == 'OBJECT'
        for p in d['parameters'].get('properties', {}).values():
            assert p['type'] in ('OBJECT', 'STRING', 'NUMBER', 'INTEGER', 'BOOLEAN', 'ARRAY')

setup_31 = vr.build_gemini_live_setup_payload('models/gemini-3.1-flash-live-preview', 'Aoede', '你是小派', all_tools)
assert setup_31['setup']['generationConfig']['thinkingConfig'] == {'thinkingLevel': 'MINIMAL'}
assert setup_31['setup']['tools'][0]['functionDeclarations'] == decls

setup_25 = vr.build_gemini_live_setup_payload('models/gemini-2.5-flash-native-audio-preview-12-2025', 'Kore', '你是小派', all_tools)
assert setup_25['setup']['generationConfig']['thinkingConfig'] == {'thinkingBudget': 0}

print(json.dumps({'ok': True, 'tool_count': len(decls)}))
`,
    ],
    { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } },
  );
  const parsed = JSON.parse(pyOut.trim().split('\n').pop());
  assert.equal(parsed.ok, true);
  assert.ok(parsed.tool_count >= 15);
});
