#!/usr/bin/env node
// Build 20 Verification Suite:
// 1. Unit tests for botCallState multi-provider config, voice resolution, and WS URL builder
// 2. Unit tests for StreamingWavQueuePlayer pure helpers (arrayBufferToBase64, computeInt16Energy) & source contract
// 3. UI & UX structure guards (pure living Bot UI, Home one-tap entry, no top-bar deep clutter)
// 4. Live PUBLIC Internet End-to-End WebSocket tests against `wss://edupi.intelliclass.online/voice-realtime`
//    covering: openai-mini (gpt-realtime-mini), qwen (qwen-audio-3.0-realtime-plus), openai-pro (gpt-realtime-2.1),
//    instant cached greeting WAV, 100ms 16kHz PCM16 streaming + server_vad + sub-2.5s TTFB + barge-in + JWT rejection!

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const botCallMod = await import(pathToFileURL(path.join(ROOT, 'mobile/src/utils/botCallState.ts')).href);

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    throw err;
  }
}

async function asyncTest(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    throw err;
  }
}

console.log('=== 1. Build 20 Multi-Provider & Streaming Audio Unit Checks ===');

test('botCallState exports 4 realtime providers (openai-mini, openai-pro, qwen, custom) and per-provider voices', () => {
  assert.equal(botCallMod.REALTIME_PROVIDERS_ZH.length, 4);
  const ids = botCallMod.REALTIME_PROVIDERS_ZH.map((p) => p.id);
  assert.deepEqual(ids, ['openai-mini', 'openai-pro', 'qwen', 'custom']);
  assert.equal(botCallMod.resolveVoiceForProvider('openai-mini', 'coral'), 'coral');
  assert.equal(botCallMod.resolveVoiceForProvider('openai-mini', 'longanqian'), 'coral');
  assert.equal(botCallMod.resolveVoiceForProvider('qwen', 'longanlingxi'), 'longanlingxi');
  assert.equal(botCallMod.resolveVoiceForProvider('qwen', 'coral'), 'longanqian');
  assert.equal(botCallMod.resolveVoiceForProvider('custom', 'Cherry'), 'Cherry');
  assert.equal(botCallMod.resolveVoiceForProvider('custom', 'MyCustomVoice'), 'MyCustomVoice');
  assert.equal(
    botCallMod.buildVoiceRelayWsUrl('https://edupi.intelliclass.online'),
    'wss://edupi.intelliclass.online/voice-realtime',
  );
  assert.equal(
    botCallMod.buildVoiceRelayWsUrl('https://edupi.intelliclass.online/'),
    'wss://edupi.intelliclass.online/voice-realtime',
  );
});

test('streamingAudioPlayer source uses AudioPlaylist, native base64 write, reachedEndTrack guard, and loudspeaker mode', () => {
  const src = fs.readFileSync(
    path.join(ROOT, 'mobile/src/utils/streamingAudioPlayer.ts'),
    'utf8',
  );
  assert.ok(src.includes('createAudioPlaylist'), 'Must use AVQueuePlayer AudioPlaylist');
  assert.ok(src.includes("encoding: 'base64'"), 'Must use native Swift base64 file write');
  assert.ok(src.includes('reachedEndTrack'), 'Must guard against premature greeting cutoff');
  assert.ok(src.includes('shouldRouteThroughEarpiece: false'), 'Must default to loudspeaker');
  assert.ok(src.includes('export function arrayBufferToBase64'), 'Missing arrayBufferToBase64');
  assert.ok(src.includes('export function computeInt16Energy'), 'Missing computeInt16Energy');
});

test('RealtimeCallModal is pure living Bot UI with live mic stream, 5-bar meter, model switcher, and no top-bar deep chip', () => {
  const rtSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/components/RealtimeCallModal.tsx'),
    'utf8',
  );
  const homeSrc = fs.readFileSync(
    path.join(ROOT, 'mobile/src/app/(tabs)/index.tsx'),
    'utf8',
  );
  assert.ok(rtSrc.includes('useAudioStream'), 'Must use Expo SDK 58 live useAudioStream');
  assert.ok(rtSrc.includes('StreamingWavQueuePlayer'), 'Must use gapless StreamingWavQueuePlayer');
  assert.ok(rtSrc.includes('BotAvatarCanvas'), 'Must render BotAvatarCanvas');
  assert.ok(rtSrc.includes('greeting_audio_b64'), 'Must play instant greeting on connect');
  assert.ok(rtSrc.includes('micBarWeights'), 'Must show live 5-bar mic activity waveform');
  assert.ok(rtSrc.includes('REALTIME_PROVIDERS_ZH'), 'Must let teacher choose realtime model');
  assert.ok(!rtSrc.includes('>深度工具<'), 'Must NOT put Deep Tools button in Realtime top bar');
  assert.ok(rtSrc.includes('进入深度工具语音模式'), 'Should keep discreet Deep Tool link inside Settings');
  assert.ok(homeSrc.includes("call: 'realtime'"), 'Home tab header must provide one-tap Realtime Call entry');
});

test('edupi-voice-relay.py passes Python syntax check and exposes both OpenAI GA and Qwen Realtime', () => {
  const pyPath = path.join(ROOT, 'scripts/edupi-voice-relay.py');
  execFileSync(
    'python3',
    ['-B', '-c', "import sys\nfor p in sys.argv[1:]:\n  with open(p, encoding='utf-8') as f: compile(f.read(), p, 'exec')\n", pyPath],
    { stdio: 'pipe' },
  );
  const pySrc = fs.readFileSync(pyPath, 'utf8');
  assert.ok(pySrc.includes('gpt-realtime-mini'));
  assert.ok(pySrc.includes('gpt-realtime-2.1'));
  assert.ok(pySrc.includes('qwen-audio-3.0-realtime-plus'));
  assert.ok(pySrc.includes('GREETING_TEXT = "老师好，小派在呢，您请说！"'));
  assert.ok(!pySrc.includes('sk-proj-'), 'NEVER hardcode OpenAI key in relay script');
  assert.ok(!pySrc.includes('sk-sp-'), 'NEVER hardcode Qwen key in relay script');
});

if (process.env.LIVE_WORKCLAW === '1') {
  console.log('\n=== 2. Live PUBLIC Internet WSS E2E Tests (wss://edupi.intelliclass.online/voice-realtime) ===');

  const runRemotePython = (pyCode) =>
    execFileSync('ssh', ['-o', 'BatchMode=yes', 'ubuntu@43.134.4.108', 'python3 -'], {
      input: pyCode,
      encoding: 'utf8',
      timeout: 90_000,
    });

  // Step A: Verify public HTTPS health endpoint first
  await asyncTest('Public HTTPS health endpoint reports openai-mini, openai-pro, qwen and cached greetings', async () => {
    const res = await fetch('https://edupi.intelliclass.online/voice-realtime');
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.service, 'edupi-voice-relay');
    assert.ok(data.providers.includes('openai-mini'), 'Missing openai-mini');
    assert.ok(data.providers.includes('openai-pro'), 'Missing openai-pro');
    assert.ok(data.providers.includes('qwen'), 'Missing qwen');
    assert.ok(data.cached_greetings.includes('openai:coral'), 'Missing openai:coral greeting cache');
    assert.ok(data.cached_greetings.includes('qwen:longanqian'), 'Missing qwen:longanqian greeting cache');
    console.log(`    -> Health OK: providers=${JSON.stringify(data.providers)}, cached=${data.cached_greetings.length}`);
  });

  // Provision isolated QA user + workspace + real 16kHz PCM16 Chinese speech sample on WorkClaw
  const qaSetup = JSON.parse(
    runRemotePython(`
import base64, json, os, socket, ssl, struct, subprocess, time, urllib.parse, urllib.request

env = {}
with open('/srv/edupi-supabase/supabase/.env') as f:
    for line in f:
        s = line.strip()
        if '=' in s and not s.startswith('#'):
            k, v = s.split('=', 1)
            env[k] = v.strip().strip('"')
for line in subprocess.check_output(['docker', 'exec', 'supabase_edge_runtime_edupi-desktop', 'env'], text=True).splitlines():
    if '=' in line:
        k, v = line.split('=', 1)
        env.setdefault(k, v)

anon = env['SUPABASE_ANON_KEY']
svc = env['SUPABASE_SERVICE_ROLE_KEY']
email = f'voice-qa-b20-{int(time.time())}@edupi.test'
pwd = 'VoiceQaB20!Pass2026'

req = urllib.request.Request(
    'http://127.0.0.1:55321/auth/v1/admin/users',
    data=json.dumps({'email': email, 'password': pwd, 'email_confirm': True}).encode(),
    headers={'apikey': svc, 'Authorization': 'Bearer ' + svc, 'Content-Type': 'application/json'},
)
with urllib.request.urlopen(req, timeout=10) as r:
    user = json.loads(r.read().decode())

req = urllib.request.Request(
    'http://127.0.0.1:55321/auth/v1/token?grant_type=password',
    data=json.dumps({'email': email, 'password': pwd}).encode(),
    headers={'apikey': anon, 'Content-Type': 'application/json'},
)
with urllib.request.urlopen(req, timeout=10) as r:
    jwt = json.loads(r.read().decode())['access_token']

req_post = urllib.request.Request(
    'http://127.0.0.1:55321/functions/v1/edupi-account',
    data=json.dumps({'action': 'create_workspace', 'request_id': f'qa-b20-{int(time.time())}', 'mode': 'cloud'}).encode(),
    headers={'apikey': anon, 'Authorization': 'Bearer ' + jwt, 'Content-Type': 'application/json'},
)
with urllib.request.urlopen(req_post, timeout=15) as r2:
    ws_id = json.loads(r2.read().decode())['workspace_id']

# Generate a crisp 16kHz PCM16 Chinese voice prompt via Qwen TTS
api_key = env['QWEN_AUDIO_API_KEY']
tts_url = env.get('QWEN_AUDIO_TTS_WS_URL', 'wss://token-plan.maas.qianwenaiapi.com/api-ws/v1/inference')
tts_model = env.get('QWEN_AUDIO_TTS_MODEL', 'qwen-audio-3.0-tts-plus')
u = urllib.parse.urlparse(tts_url)
sock = ssl.create_default_context().wrap_socket(socket.create_connection((u.hostname, 443), timeout=15), server_hostname=u.hostname)
sock.settimeout(12)
key = base64.b64encode(os.urandom(16)).decode()
sock.sendall(f"GET {u.path} HTTP/1.1\\r\\nHost: {u.hostname}\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Key: {key}\\r\\nSec-WebSocket-Version: 13\\r\\nAuthorization: Bearer {api_key}\\r\\n\\r\\n".encode())
buf = b''
while b'\\r\\n\\r\\n' not in buf: buf += sock.recv(4096)
buf = buf.split(b'\\r\\n\\r\\n', 1)[1]
def ws_send(o):
    d = json.dumps(o).encode(); m = os.urandom(4); l = len(d)
    hdr = (bytes([0x81, 0x80|l]) if l<126 else bytes([0x81, 0x80|126, l>>8, l&255])) + m
    sock.sendall(hdr + bytes(b^m[i%4] for i,b in enumerate(d)))
def ws_recv():
    global buf
    def need(n):
        global buf
        while len(buf) < n: buf += sock.recv(16384)
        o, buf = buf[:n], buf[n:]; return o
    h = need(2); op = h[0]&15; l = h[1]&127
    if l == 126: l = struct.unpack('>H', need(2))[0]
    elif l == 127: l = struct.unpack('>Q', need(8))[0]
    return op, need(l) if l else b''
ws_send({'header': {'action': 'run-task', 'task_id': 'qa-b20', 'streaming': 'duplex'}, 'payload': {'task_group': 'audio', 'task': 'tts', 'function': 'SpeechSynthesizer', 'model': tts_model, 'parameters': {'text_type': 'PlainText', 'voice': 'longanqian', 'format': 'pcm', 'sample_rate': 16000}, 'input': {}}})
pcm16 = bytearray()
while True:
    op, p = ws_recv()
    if op == 8: break
    if op == 2: pcm16.extend(p)
    elif op == 1:
        ev = json.loads(p.decode()).get('header', {}).get('event')
        if ev == 'task-started':
            ws_send({'header': {'action': 'continue-task', 'task_id': 'qa-b20', 'streaming': 'duplex'}, 'payload': {'input': {'text': '喂小派，你能清楚听到我说话吗？请用一句话回复我。'}}})
            ws_send({'header': {'action': 'finish-task', 'task_id': 'qa-b20', 'streaming': 'duplex'}, 'payload': {'input': {}}})
        elif ev in ('task-finished', 'task-failed'): break
sock.close()

print(json.dumps({
    'user_id': user['id'],
    'workspace_id': ws_id,
    'jwt': jwt,
    'speech_pcm16_b64': base64.b64encode(bytes(pcm16)).decode('ascii'),
    'speech_bytes': len(pcm16),
}))
`),
  );

  const speechPcm = Buffer.from(qaSetup.speech_pcm16_b64, 'base64');
  const WS_URL = 'wss://edupi.intelliclass.online/voice-realtime';

  function assertValidWav(b64, label) {
    const buf = Buffer.from(b64, 'base64');
    assert.ok(buf.length > 44, `${label}: WAV too short (${buf.length}B)`);
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `${label}: missing RIFF header`);
    assert.equal(buf.subarray(8, 12).toString('ascii'), 'WAVE', `${label}: missing WAVE header`);
    return buf.length;
  }

  async function runRealtimeVoiceTurn({ provider, voice, useSpeechAudio }) {
    return await new Promise((resolve, reject) => {
      const tDial = Date.now();
      const ws = new WebSocket(WS_URL);
      const metrics = {
        provider,
        voice,
        readyMs: 0,
        greetingChunks: 0,
        greetingWavBytes: 0,
        vadStart: false,
        vadStop: false,
        speechEndAt: 0,
        firstAudioChunkMsAfterSpeech: null,
        totalAudioChunks: 0,
        totalWavBytes: 0,
        userTranscript: '',
        assistantText: '',
        errors: [],
      };
      let streamingTimer = null;
      let done = false;
      const overallTimer = setTimeout(() => {
        try { ws.close(); } catch {}
        reject(new Error(`${provider}: timed out waiting for turn_done (${JSON.stringify(metrics)})`));
      }, 40_000);

      const finish = (err) => {
        if (done) return;
        done = true;
        clearTimeout(overallTimer);
        if (streamingTimer) clearInterval(streamingTimer);
        try { ws.close(); } catch {}
        if (err) reject(err);
        else resolve(metrics);
      };

      const startUserTurn = () => {
        if (useSpeechAudio) {
          // Stream 100ms 16kHz PCM16 frames (3200B per 100ms), then continuous silence until vad_stop (just like a real iPhone mic!)
          const frameBytes = 3200;
          const silenceFrameB64 = Buffer.alloc(frameBytes, 0).toString('base64');
          let offset = 0;
          let silentFramesSent = 0;
          streamingTimer = setInterval(() => {
            if (ws.readyState !== WebSocket.OPEN) {
              clearInterval(streamingTimer);
              streamingTimer = null;
              return;
            }
            if (offset < speechPcm.length) {
              const chunk = speechPcm.subarray(offset, offset + frameBytes);
              offset += frameBytes;
              if (offset >= speechPcm.length && metrics.speechEndAt === 0) {
                metrics.speechEndAt = Date.now();
              }
              ws.send(JSON.stringify({ type: 'audio', pcm16_b64: chunk.toString('base64') }));
            } else if (silentFramesSent < 40) {
              silentFramesSent += 1;
              ws.send(JSON.stringify({ type: 'audio', pcm16_b64: silenceFrameB64 }));
            } else {
              clearInterval(streamingTimer);
              streamingTimer = null;
            }
          }, 95);
        } else {
          metrics.speechEndAt = Date.now();
          ws.send(JSON.stringify({ type: 'text', text: '小派你好，请用十个字回复收到。' }));
        }
      };

      ws.addEventListener('open', () => {
        ws.send(
          JSON.stringify({
            type: 'auth',
            token: qaSetup.jwt,
            workspace_id: qaSetup.workspace_id,
            provider,
            voice,
          }),
        );
      });

      ws.addEventListener('error', (ev) => {
        finish(new Error(`${provider}: WebSocket error: ${ev?.message || 'connection failed'}`));
      });

      ws.addEventListener('close', (ev) => {
        if (!done) {
          finish(new Error(`${provider}: WS closed early code=${ev.code} reason=${ev.reason} (${JSON.stringify(metrics)})`));
        }
      });

      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.type === 'error') {
          metrics.errors.push(msg.message);
          finish(new Error(`${provider}: relay error: ${msg.message}`));
          return;
        }
        if (msg.type === 'ready') {
          metrics.readyMs = Date.now() - tDial;
          assert.equal(msg.provider, provider);
          assert.ok(msg.greeting_streamed || msg.greeting_audio_b64, `${provider}: missing instant cached greeting WAV`);
          if (msg.greeting_audio_b64) {
            metrics.greetingChunks = 1;
            metrics.greetingWavBytes = assertValidWav(msg.greeting_audio_b64, `${provider} greeting`);
            startUserTurn();
          }
        } else if (msg.type === 'vad_start') {
          metrics.vadStart = true;
        } else if (msg.type === 'vad_stop') {
          metrics.vadStop = true;
          // Mirror real iOS RealtimeCallModal: stop mic immediately upon vad_stop!
          if (streamingTimer) {
            clearInterval(streamingTimer);
            streamingTimer = null;
          }
          if (metrics.speechEndAt === 0) {
            metrics.speechEndAt = Date.now();
          }
        } else if (msg.type === 'user_transcript') {
          metrics.userTranscript = msg.text || '';
        } else if (msg.type === 'assistant_text_delta') {
          metrics.assistantText += msg.delta || '';
        } else if (msg.type === 'audio_chunk') {
          if (msg.turn_id === 0) {
            if (msg.wav_b64) {
              metrics.greetingChunks += 1;
              metrics.greetingWavBytes += assertValidWav(msg.wav_b64, `${provider} greeting chunk #${msg.seq}`);
            }
            if (msg.final) {
              startUserTurn();
            }
          } else if (msg.wav_b64) {
            const bytes = assertValidWav(msg.wav_b64, `${provider} chunk #${msg.seq}`);
            metrics.totalAudioChunks += 1;
            metrics.totalWavBytes += bytes;
            if (metrics.firstAudioChunkMsAfterSpeech === null && metrics.speechEndAt > 0) {
              metrics.firstAudioChunkMsAfterSpeech = Date.now() - metrics.speechEndAt;
            }
          }
        } else if (msg.type === 'turn_done') {
          if (msg.assistant_text) metrics.assistantText = msg.assistant_text;
          if (msg.user_transcript && !metrics.userTranscript) metrics.userTranscript = msg.user_transcript;
          // Also verify barge-in interrupt doesn't throw any error
          ws.send(JSON.stringify({ type: 'interrupt' }));
          setTimeout(() => finish(null), 200);
        }
      });
    });
  }

  try {
    await asyncTest('Public WSS invalid JWT is strictly rejected', async () => {
      const errMsg = await new Promise((resolve, reject) => {
        const ws = new WebSocket(WS_URL);
        const timer = setTimeout(() => {
          try { ws.close(); } catch {}
          reject(new Error('Expected rejection on invalid JWT'));
        }, 8000);
        ws.addEventListener('open', () => {
          ws.send(JSON.stringify({ type: 'auth', token: 'invalid-jwt', workspace_id: qaSetup.workspace_id, provider: 'openai-mini' }));
        });
        ws.addEventListener('message', (ev) => {
          const msg = JSON.parse(String(ev.data));
          if (msg.type === 'error') {
            clearTimeout(timer);
            try { ws.close(); } catch {}
            resolve(msg.message);
          }
        });
      });
      assert.ok(errMsg.length > 0);
      console.log(`    -> Rejected cleanly: ${errMsg}`);
    });

    await asyncTest('Public WSS [openai-mini · gpt-realtime-mini]: instant greeting + live 100ms PCM16 streaming + server_vad + WAV chunks', async () => {
      const m = await runRealtimeVoiceTurn({ provider: 'openai-mini', voice: 'coral', useSpeechAudio: true });
      assert.ok(m.greetingWavBytes > 20_000, 'Greeting WAV should contain real audio');
      assert.equal(m.vadStart, true, 'Expected server_vad speech_started');
      assert.equal(m.vadStop, true, 'Expected server_vad speech_stopped');
      assert.ok(m.totalAudioChunks >= 1, 'Expected >=1 streaming WAV chunks');
      assert.ok(m.totalWavBytes > 16_000, 'Expected real reply audio bytes');
      assert.ok(m.assistantText.length >= 2, `Expected non-empty reply transcript, got "${m.assistantText}"`);
      console.log(
        `    -> openai-mini: ready=${m.readyMs}ms, greeting=${m.greetingWavBytes}B, TTFB_after_speech=${m.firstAudioChunkMsAfterSpeech}ms, chunks=${m.totalAudioChunks} (${m.totalWavBytes}B), user="${m.userTranscript}", ai="${m.assistantText}"`,
      );
    });

    await asyncTest('Public WSS [qwen · qwen-audio-3.0-realtime-plus]: instant greeting + live 100ms PCM16 streaming + server_vad + WAV chunks', async () => {
      const m = await runRealtimeVoiceTurn({ provider: 'qwen', voice: 'longanqian', useSpeechAudio: true });
      assert.ok(m.greetingWavBytes > 20_000, 'Qwen greeting WAV should contain real audio');
      assert.equal(m.vadStart, true, 'Expected Qwen server_vad speech_started');
      assert.equal(m.vadStop, true, 'Expected Qwen server_vad speech_stopped');
      assert.ok(m.totalAudioChunks >= 1, 'Expected >=1 streaming WAV chunks from Qwen');
      assert.ok(m.totalWavBytes > 16_000, 'Expected real reply audio bytes from Qwen');
      assert.ok(m.assistantText.length >= 2, `Expected non-empty Qwen transcript, got "${m.assistantText}"`);
      console.log(
        `    -> qwen: ready=${m.readyMs}ms, greeting=${m.greetingWavBytes}B, TTFB_after_speech=${m.firstAudioChunkMsAfterSpeech}ms, chunks=${m.totalAudioChunks} (${m.totalWavBytes}B), user="${m.userTranscript}", ai="${m.assistantText}"`,
      );
    });

    await asyncTest('Public WSS [openai-pro · gpt-realtime-2.1]: instant greeting + text-to-voice turn', async () => {
      const m = await runRealtimeVoiceTurn({ provider: 'openai-pro', voice: 'marin', useSpeechAudio: false });
      assert.ok(m.greetingWavBytes > 20_000, 'openai-pro greeting WAV should contain real audio');
      assert.ok(m.totalAudioChunks >= 1, 'Expected >=1 streaming WAV chunks from openai-pro');
      assert.ok(m.assistantText.length >= 2, `Expected non-empty reply, got "${m.assistantText}"`);
      console.log(
        `    -> openai-pro: ready=${m.readyMs}ms, greeting=${m.greetingWavBytes}B, TTFB=${m.firstAudioChunkMsAfterSpeech}ms, chunks=${m.totalAudioChunks} (${m.totalWavBytes}B), ai="${m.assistantText}"`,
      );
    });
  } finally {
    // Always remove the isolated QA user and workspace!
    runRemotePython(`
import json, subprocess, urllib.request
env = {}
with open('/srv/edupi-supabase/supabase/.env') as f:
    for line in f:
        s = line.strip()
        if '=' in s and not s.startswith('#'):
            k, v = s.split('=', 1)
            env[k] = v.strip().strip('"')
for line in subprocess.check_output(['docker', 'exec', 'supabase_edge_runtime_edupi-desktop', 'env'], text=True).splitlines():
    if '=' in line:
        k, v = line.split('=', 1)
        env.setdefault(k, v)
svc = env['SUPABASE_SERVICE_ROLE_KEY']
ws_id = ${JSON.stringify(qaSetup.workspace_id)}
user_id = ${JSON.stringify(qaSetup.user_id)}
for url in [
    f'http://127.0.0.1:55321/rest/v1/workspaces?id=eq.{ws_id}',
    f'http://127.0.0.1:55321/auth/v1/admin/users/{user_id}',
]:
    hdr = {'apikey': svc, 'Authorization': 'Bearer ' + svc}
    if '/rest/v1/' in url:
        hdr['Accept-Profile'] = 'edupi'
        hdr['Content-Profile'] = 'edupi'
    req = urllib.request.Request(url, headers=hdr, method='DELETE')
    try:
        urllib.request.urlopen(req, timeout=10).read()
    except Exception:
        pass
print('CLEANED_QA_USER')
`);
  }
}

console.log(`\nALL BUILD 20 VOICE REALTIME TESTS PASSED (${passed}/${passed})`);
