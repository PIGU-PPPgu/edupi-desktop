import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('M138-1: edupi-voice-relay.py compiles cleanly and OpenAI quota circuit-breaker auto-routes to Qwen', () => {
  const pyOut = execFileSync(
    'python3',
    [
      '-c',
      `
import importlib.util, py_compile, struct, math, json
py_compile.compile(${JSON.stringify(path.join(ROOT, 'scripts/edupi-voice-relay.py'))}, doraise=True)
spec = importlib.util.spec_from_file_location('vr', ${JSON.stringify(path.join(ROOT, 'scripts/edupi-voice-relay.py'))})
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
    { encoding: 'utf8' },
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

test('M140: GlobalQwenTtsPool serves 0ms hot slots, prunes expired slots, and QwenStreamingTtsTurn flushes partial PCM within max-hold without stream corruption', () => {
  const pyOut = execFileSync(
    'python3',
    [
      '-c',
      `
import asyncio, importlib.util, json, time
spec = importlib.util.spec_from_file_location('vr', ${JSON.stringify(path.join(ROOT, 'scripts/edupi-voice-relay.py'))})
vr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vr)

class DummyReader:
    def __init__(self, eof=False):
        self._eof = eof
    def at_eof(self):
        return self._eof

class DummyWriter:
    def __init__(self):
        self.closed = False
        self.frames = []
    def is_closing(self):
        return self.closed
    def write(self, data):
        self.frames.append(data)
    async def drain(self):
        pass
    def close(self):
        self.closed = True

async def run_checks():
    assert vr.QwenStreamingTtsTurn.FIRST_PCM16_BYTES == 8000
    assert vr.QwenStreamingTtsTurn.FIRST_MAX_HOLD_SEC <= 0.2

    # 1. GlobalQwenTtsPool LIFO 0ms pop + expiry pruning
    pool = vr.GlobalQwenTtsPool({'QWEN_AUDIO_API_KEY': 'sk-test-qwen', 'QWEN_AUDIO_TTS_VOICE': 'longanqian'})
    now = time.monotonic()
    stale_w = DummyWriter()
    old_w = DummyWriter()
    fresh_w = DummyWriter()
    pool._slots['longanqian'] = [
        (DummyReader(), stale_w, 'tid-stale', now - 30.0, 'longanqian'),
        (DummyReader(), old_w, 'tid-old', now - 10.0, 'longanqian'),
        (DummyReader(), fresh_w, 'tid-fresh', now - 2.0, 'longanqian'),
    ]
    # Disable spawning real upstream WS during pop_ready
    pool._top_up_voice = lambda v: None
    snap = pool.status_snapshot()
    assert snap['longanqian'] == 2, f'Expected 2 alive slots after pruning stale, got {snap}'
    assert stale_w.closed is True
    r1, w1, tid1 = pool.pop_ready('longanqian')
    assert tid1 == 'tid-fresh', f'Expected freshest slot LIFO, got {tid1}'
    r2, w2, tid2 = pool.pop_ready('longanqian')
    assert tid2 == 'tid-old'
    assert pool.pop_ready('longanqian') is None
    pool.close()

    # 2. QwenStreamingTtsTurn non-cancelling max-hold flush (4KB partial frame flushes ~160ms, next frame intact!)
    events = [
        (0.02, (2, b'\\x01\\x02' * 2000)),  # 4000B < 8000B -> must flush on 160ms max-hold!
        (0.35, (2, b'\\x03\\x04' * 5000)),  # 10000B arrives AFTER max-hold -> must NOT be corrupted!
        (0.02, (1, json.dumps({'header': {'event': 'task-finished'}}).encode('utf-8'))),
    ]
    ev_idx = 0
    async def fake_recv(tr, tw, is_client_side=True):
        nonlocal ev_idx
        if ev_idx >= len(events):
            return None
        delay, payload = events[ev_idx]
        ev_idx += 1
        await asyncio.sleep(delay)
        return payload

    orig_recv = vr.ws_recv_message
    vr.ws_recv_message = fake_recv
    sent_client = []
    orig_send = vr.ws_send_json
    async def fake_send(writer, obj, mask_client=False, lock=None):
        if not mask_client:
            sent_client.append((time.monotonic(), obj))
    vr.ws_send_json = fake_send
    try:
        class FakePool:
            async def acquire(self):
                return (DummyReader(), DummyWriter(), 'tid-mock')
        done_flag = False
        async def on_done():
            nonlocal done_flag
            done_flag = True
        t0 = time.monotonic()
        turn = vr.QwenStreamingTtsTurn(FakePool(), 7, DummyWriter(), asyncio.Lock(), vr.VoiceAcousticGate(), ws_tag='test')
        turn.push_delta('好的老师')
        turn.finish(on_done_cb=on_done)
        await turn.task
        assert done_flag is True
        audio_chunks = [(ts - t0, o) for ts, o in sent_client if o.get('type') == 'audio_chunk']
        assert len(audio_chunks) >= 2, f'Expected >=2 chunks (partial max-hold + second frame), got {len(audio_chunks)}'
        assert audio_chunks[0][0] < 0.30, f'First chunk should flush by ~180ms max-hold, took {audio_chunks[0][0]:.3f}s'
        assert turn._total_pcm_bytes == 14000, f'Expected lossless 14000 PCM bytes, got {turn._total_pcm_bytes}'
        print(json.dumps({'ok': True, 'first_chunk_ms': round(audio_chunks[0][0]*1000), 'chunks': len(audio_chunks), 'bytes': turn._total_pcm_bytes}))
    finally:
        vr.ws_recv_message = orig_recv
        vr.ws_send_json = orig_send

    # 3. M141 Full-Duplex Barge-In Regression: streaming chunks MUST NOT wipe barge_streak,
    #    normal AEC-ducked speech (RMS ~0.032) MUST trigger barge-in in 200ms, and late chunks
    #    from the interrupted turn MUST NOT re-lock the acoustic gate!
    import struct, math
    def make_pcm_rms(target_rms, n=1600):
        amp = int(min(32000, target_rms * 32768.0 * math.sqrt(2.0)))
        samples = [int(amp * math.sin(2 * math.pi * 440 * i / 16000)) for i in range(n)]
        return struct.pack('<' + 'h' * n, *samples)

    gate = vr.VoiceAcousticGate(ws_tag='duplex')
    gate.noise_floor_rms = 0.003  # Matches real iOS .voiceChat hardware AEC floor
    t = 100.0
    # Turn 1 starts playing chunk 0 (0.35s)
    gate.note_ai_audio_sent(0.35, now=t, turn_id=1)
    assert gate.is_ai_audible(now=t + 0.05) is True
    # Echo residual (RMS 0.006) MUST stay suppressed
    out0, barge0, _, _ = gate.process_chunk(make_pcm_rms(0.006), response_active=True, now=t + 0.35)
    assert barge0 is False and not any(out0[0])
    # User starts normal-volume interruption (RMS 0.032) at t+0.40 -> streak=1
    out1, barge1, _, _ = gate.process_chunk(make_pcm_rms(0.032), response_active=True, now=t + 0.40)
    assert barge1 is False and gate.barge_streak == 1
    # CRITICAL: Next streaming TTS chunk of SAME turn arrives mid-interruption! Must NOT wipe barge_streak!
    gate.note_ai_audio_sent(0.35, now=t + 0.45, turn_id=1)
    assert gate.barge_streak == 1, f'Streaming chunk wiped barge_streak back to {gate.barge_streak}!'
    # Next 100ms of user speech (t+0.50, 200ms total) MUST trigger barge-in and flush 2 prebuf chunks!
    out2, barge2, _, _ = gate.process_chunk(make_pcm_rms(0.032), response_active=True, now=t + 0.50)
    assert barge2 is True and len(out2) == 2 and gate.barge_unlocked is True
    # Late in-flight chunk from interrupted turn_id=1 MUST NOT re-lock gate!
    gate.note_ai_audio_sent(0.35, now=t + 0.52, turn_id=1)
    assert gate.is_ai_audible(now=t + 0.53) is False
    # Brand-new turn_id=2 DOES re-arm gate cleanly!
    gate.note_ai_audio_sent(0.35, now=t + 2.0, turn_id=2)
    assert gate.is_ai_audible(now=t + 2.05) is True and gate.barge_unlocked is False

asyncio.run(run_checks())
`,
    ],
    { encoding: 'utf8' },
  );
  const parsed = JSON.parse(pyOut.trim().split('\n').pop());
  assert.equal(parsed.ok, true);
});
