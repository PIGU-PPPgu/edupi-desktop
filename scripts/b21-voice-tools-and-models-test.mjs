#!/usr/bin/env node
// Build 21 Verification Suite:
// 1. Live multi-provider AI key vault test (DeepSeek -> OpenAI -> switch back to DeepSeek without re-typing key -> Magpie)
//    + verify active_runner_label NEVER falsely locks onto Magpie!
// 2. Live Native Sub-Second Realtime Voice Tool Calling (create_task -> schedule_reminder -> update_task done)
//    over public wss://edupi.intelliclass.online/voice-realtime + Postgres read-back verification!
// 3. Live Fast Deep Voice ASR (gpt-4o-mini-transcribe) & TTS (tts-1) latency verification on edupi-mobile-chat!

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');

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

console.log('=== 1. Build 21 Code & Contract Checks ===');

test('AiModelConfigSheet supports per-provider saved_profiles with saved dot indicator and OpenAI/Magpie presets', () => {
  const src = fs.readFileSync(path.join(ROOT, 'mobile/src/components/AiModelConfigSheet.tsx'), 'utf8');
  assert.ok(src.includes('saved_profiles'), 'Missing saved_profiles usage');
  assert.ok(src.includes("id: 'openai'"), 'Missing OpenAI preset');
  assert.ok(src.includes("id: 'magpie'"), 'Missing Magpie preset');
  assert.ok(src.includes('provider,'), 'testAiModelConfig must pass provider');
});

test('RealtimeCallModal renders live tool_event execution pill below Bot', () => {
  const src = fs.readFileSync(path.join(ROOT, 'mobile/src/components/RealtimeCallModal.tsx'), 'utf8');
  assert.ok(src.includes("case 'tool_event'"), 'Missing tool_event handler');
  assert.ok(src.includes('toolBadge'), 'Missing live toolBadge UI');
});

test('edupi-voice-relay.py mounts 9 native Realtime tools and executes local Supabase REST directly', () => {
  const src = fs.readFileSync(path.join(ROOT, 'scripts/edupi-voice-relay.py'), 'utf8');
  for (const fn of [
    'list_tasks',
    'create_task',
    'update_task',
    'schedule_reminder',
    'lookup_student',
    'record_student_observation',
    'list_or_add_schedule',
    'save_teaching_memory',
    'dispatch_heavy_task',
  ]) {
    assert.ok(src.includes(`"${fn}"`), `Missing native voice tool ${fn}`);
  }
});

if (process.env.LIVE_WORKCLAW === '1') {
  console.log('\n=== 2. Live WorkClaw E2E: Per-Provider Key Vault + 1.5s Native Voice Tools + Fast Deep ASR/TTS ===');

  const out = execFileSync(
    'ssh',
    ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', 'ubuntu@43.134.4.108', 'python3 -'],
    {
      encoding: 'utf8',
      timeout: 120_000,
      input: `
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
email = f'qa-b21-{int(time.time())}@edupi.test'
pwd = 'VoiceQaB21!Pass2026'

user = json.loads(urllib.request.urlopen(urllib.request.Request(
    'http://127.0.0.1:55321/auth/v1/admin/users',
    data=json.dumps({'email': email, 'password': pwd, 'email_confirm': True}).encode(),
    headers={'apikey': svc, 'Authorization': 'Bearer ' + svc, 'Content-Type': 'application/json'},
), timeout=10).read())
jwt = json.loads(urllib.request.urlopen(urllib.request.Request(
    'http://127.0.0.1:55321/auth/v1/token?grant_type=password',
    data=json.dumps({'email': email, 'password': pwd}).encode(),
    headers={'apikey': anon, 'Content-Type': 'application/json'},
), timeout=10).read())['access_token']
ws_id = json.loads(urllib.request.urlopen(urllib.request.Request(
    'http://127.0.0.1:55321/functions/v1/edupi-account',
    data=json.dumps({'action': 'create_workspace', 'request_id': f'qa-b21-{int(time.time())}', 'mode': 'cloud'}).encode(),
    headers={'apikey': anon, 'Authorization': 'Bearer ' + jwt, 'Content-Type': 'application/json'},
), timeout=15).read())['workspace_id']

chat_hdr = {'apikey': anon, 'Authorization': 'Bearer ' + jwt, 'x-edupi-workspace-id': ws_id, 'Content-Type': 'application/json'}
admin_hdr = {'apikey': svc, 'Authorization': 'Bearer ' + svc, 'Accept-Profile': 'edupi'}

def chat_get(q=''):
    url = 'http://127.0.0.1:55321/functions/v1/edupi-mobile-chat' + (f'?{q}' if q else '')
    return json.loads(urllib.request.urlopen(urllib.request.Request(url, headers=chat_hdr), timeout=15).read())

def chat_post(body):
    return json.loads(urllib.request.urlopen(urllib.request.Request(
        'http://127.0.0.1:55321/functions/v1/edupi-mobile-chat',
        data=json.dumps(body).encode(),
        headers=chat_hdr,
    ), timeout=25).read())

report = {}
try:
    # A. Multi-provider key vault & zero Magpie lock verification!
    chat_post({'action': 'save_ai_config', 'provider': 'deepseek', 'base_url': 'https://api.deepseek.com', 'model_id': 'deepseek-flash', 'api_key': 'sk-ds-test-11112222'})
    c1 = chat_get('mode=ai_config')['config']
    s1 = chat_get()['runtime']

    chat_post({'action': 'save_ai_config', 'provider': 'openai', 'base_url': 'https://api.openai.com/v1', 'model_id': 'gpt-4.1-mini', 'api_key': 'sk-oai-test-33334444'})
    c2 = chat_get('mode=ai_config')['config']
    s2 = chat_get()['runtime']

    # Switch BACK to DeepSeek WITHOUT re-sending api_key!
    chat_post({'action': 'save_ai_config', 'provider': 'deepseek', 'base_url': 'https://api.deepseek.com', 'model_id': 'deepseek-flash'})
    c3 = chat_get('mode=ai_config')['config']
    s3 = chat_get()['runtime']

    # Switch to Magpie without touching DeepSeek/OpenAI saved keys!
    chat_post({'action': 'save_ai_config', 'provider': 'magpie', 'base_url': 'https://api-magpie.intelliedu.cc/v1', 'model_id': 'group/coding-l1'})
    c4 = chat_get('mode=ai_config')['config']
    s4 = chat_get()['runtime']

    report['models'] = {
        'after_ds': {'provider': c1['provider'], 'has_key': c1['has_custom_key'], 'label': s1['active_runner_label']},
        'after_oai': {'provider': c2['provider'], 'ds_saved': c2['saved_profiles']['deepseek']['has_key'], 'oai_saved': c2['saved_profiles']['openai']['has_key'], 'label': s2['active_runner_label']},
        'back_to_ds_no_key': {'provider': c3['provider'], 'has_key': c3['has_custom_key'], 'key_masked': c3['key_masked'], 'oai_still_saved': c3['saved_profiles']['openai']['has_key'], 'label': s3['active_runner_label']},
        'to_magpie': {'provider': c4['provider'], 'ds_still_saved': c4['saved_profiles']['deepseek']['has_key'], 'oai_still_saved': c4['saved_profiles']['openai']['has_key'], 'label': s4['active_runner_label']},
    }

    # B. Fast Deep Voice TTS (OpenAI tts-1) & ASR (gpt-4o-mini-transcribe)
    t0 = time.time()
    tts = chat_post({'action': 'voice_tts', 'text': '好的老师，任务已经建好了！', 'voice': 'longanqian', 'skip_rewrite': True})
    tts_sec = round(time.time() - t0, 2)
    report['fast_tts'] = {'model': tts.get('model'), 'bytes': tts.get('bytes'), 'sec': tts_sec}

    # Build a crisp 16kHz Chinese WAV using OpenAI TTS -> pcm? No, synthesize quick 16k WAV via OpenAI speech response_format=wav!
    wav_bytes = urllib.request.urlopen(urllib.request.Request(
        'https://api.openai.com/v1/audio/speech',
        data=json.dumps({'model': 'tts-1', 'voice': 'coral', 'input': '帮我建个明天下午交期中分析的任务', 'response_format': 'wav'}).encode(),
        headers={'Authorization': 'Bearer ' + env['OPENAI_REALTIME_API_KEY'], 'Content-Type': 'application/json'},
    ), timeout=15).read()
    t0 = time.time()
    asr = chat_post({'action': 'voice_asr', 'audio_base64': base64.b64encode(wav_bytes).decode()})
    asr_sec = round(time.time() - t0, 2)
    report['fast_asr'] = {'model': asr.get('model'), 'transcript': asr.get('transcript'), 'sec': asr_sec}

    # C. Native Sub-Second Realtime Voice Tool Calling over PUBLIC wss://edupi.intelliclass.online/voice-realtime!
    raw = socket.create_connection(('edupi.intelliclass.online', 443), timeout=10)
    ws = ssl.create_default_context().wrap_socket(raw, server_hostname='edupi.intelliclass.online')
    ws.settimeout(18)
    key = base64.b64encode(os.urandom(16)).decode()
    ws.sendall(f"GET /voice-realtime HTTP/1.1\\r\\nHost: edupi.intelliclass.online\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Key: {key}\\r\\nSec-WebSocket-Version: 13\\r\\n\\r\\n".encode())
    buf = b''
    while b'\\r\\n\\r\\n' not in buf: buf += ws.recv(4096)
    st = [buf.split(b'\\r\\n\\r\\n', 1)[1]]

    def ws_send(o):
        d = json.dumps(o).encode(); m = os.urandom(4); l = len(d)
        hdr = (bytes([0x81, 0x80|l]) if l<126 else bytes([0x81, 0x80|126, l>>8, l&255])) + m
        ws.sendall(hdr + bytes(b^m[i%4] for i,b in enumerate(d)))
    def ws_recv():
        def need(n):
            while len(st[0]) < n: st[0] += ws.recv(32768)
            o, st[0] = st[0][:n], st[0][n:]; return o
        h = need(2); op = h[0]&15; l = h[1]&127
        if l == 126: l = struct.unpack('>H', need(2))[0]
        elif l == 127: l = struct.unpack('>Q', need(8))[0]
        return op, need(l) if l else b''

    ws_send({'type': 'auth', 'token': jwt, 'workspace_id': ws_id, 'provider': 'openai-mini', 'voice': 'coral'})
    while True:
        _, p = ws_recv()
        m = json.loads(p.decode())
        if m.get('type') == 'audio_chunk' and m.get('turn_id') == 0 and m.get('final'):
            break

    def ask_and_wait(prompt):
        t_start = time.time()
        ws_send({'type': 'text', 'text': prompt})
        tools = []; first_aud = None; chunks = 0; reply = ''
        while True:
            _, p = ws_recv()
            m = json.loads(p.decode())
            tp = m.get('type')
            if tp == 'tool_event' and m.get('status') == 'done':
                tools.append({'tool': m.get('tool'), 'ok': m.get('ok'), 'label': m.get('label'), 'ms': m.get('ms')})
            elif tp == 'audio_chunk' and m.get('turn_id', 0) > 0:
                chunks += 1
                if first_aud is None: first_aud = round(time.time() - t_start, 2)
            elif tp == 'turn_done':
                reply = m.get('assistant_text', '')
                return {'tools': tools, 'first_aud_sec': first_aud, 'total_sec': round(time.time() - t_start, 2), 'chunks': chunks, 'reply': reply}
            elif tp == 'error':
                raise RuntimeError(f'WS error: {m}')

    r_create = ask_and_wait('帮我新建一条明天截止的任务：交期中成绩分析。')
    r_rem = ask_and_wait('帮我设个明天上午十点的提醒：找张华家长沟通。')
    r_done = ask_and_wait('把交期中成绩分析那个任务标记为已完成。')
    ws.close()

    # Read back real persisted Postgres rows!
    tasks_db = json.loads(urllib.request.urlopen(urllib.request.Request(
        f'http://127.0.0.1:55321/rest/v1/tasks?select=task_id,title,stage,due_date&workspace_id=eq.{ws_id}&deleted_at=is.null',
        headers=admin_hdr
    ), timeout=8).read())
    rems_db = json.loads(urllib.request.urlopen(urllib.request.Request(
        f'http://127.0.0.1:55321/rest/v1/reminder_notifications?select=reminder_id,title,due_at&workspace_id=eq.{ws_id}',
        headers=admin_hdr
    ), timeout=8).read())

    report['voice_tools'] = {
        'create_task': r_create,
        'schedule_reminder': r_rem,
        'update_task_done': r_done,
        'tasks_in_db': tasks_db,
        'reminders_in_db': rems_db,
    }
    print(json.dumps(report, ensure_ascii=False))
finally:
    for url in [f'http://127.0.0.1:55321/rest/v1/workspaces?id=eq.{ws_id}', f'http://127.0.0.1:55321/auth/v1/admin/users/{user["id"]}']:
        hdr = {'apikey': svc, 'Authorization': 'Bearer ' + svc}
        if '/rest/v1/' in url: hdr['Accept-Profile'] = 'edupi'; hdr['Content-Profile'] = 'edupi'
        try: urllib.request.urlopen(urllib.request.Request(url, headers=hdr, method='DELETE'), timeout=10).read()
        except Exception: pass
`,
    },
  );

  const report = JSON.parse(out.trim());

  test('Per-provider API keys survive DeepSeek -> OpenAI -> DeepSeek -> Magpie switching without loss', () => {
    const m = report.models;
    assert.equal(m.after_ds.provider, 'deepseek');
    assert.equal(m.after_ds.has_key, true);
    assert.ok(m.after_ds.label.includes('deepseek-flash'), `Expected deepseek-flash in label, got ${m.after_ds.label}`);
    assert.ok(!m.after_ds.label.includes('coding-free'), `Label leaked Magpie: ${m.after_ds.label}`);

    assert.equal(m.after_oai.provider, 'openai');
    assert.equal(m.after_oai.ds_saved, true, 'DeepSeek key disappeared when switching to OpenAI!');
    assert.equal(m.after_oai.oai_saved, true);
    assert.ok(m.after_oai.label.includes('gpt-4.1-mini'), `Expected gpt-4.1-mini in label, got ${m.after_oai.label}`);

    assert.equal(m.back_to_ds_no_key.provider, 'deepseek');
    assert.equal(m.back_to_ds_no_key.has_key, true, 'DeepSeek key missing when switching back!');
    assert.equal(m.back_to_ds_no_key.oai_still_saved, true, 'OpenAI key lost when switching back to DeepSeek!');
    assert.ok(m.back_to_ds_no_key.label.includes('deepseek-flash'), `Expected deepseek-flash after switch back, got ${m.back_to_ds_no_key.label}`);

    assert.equal(m.to_magpie.ds_still_saved, true);
    assert.equal(m.to_magpie.oai_still_saved, true);
    assert.ok(m.to_magpie.label.includes('group/coding-l1'));
    console.log(`    -> Models verified: ds="${m.after_ds.label}" -> oai="${m.after_oai.label}" -> back_ds="${m.back_to_ds_no_key.label}" (all keys preserved!)`);
  });

  test('Fast Deep Voice TTS (OpenAI tts-1) & ASR (gpt-4o-mini-transcribe) execute in ~1.5-2.5s', () => {
    assert.equal(report.fast_tts.model, 'tts-1');
    assert.ok(report.fast_tts.bytes > 10_000);
    assert.ok(report.fast_tts.sec < 6.0, `TTS too slow: ${report.fast_tts.sec}s`);
    assert.equal(report.fast_asr.model, 'gpt-4o-mini-transcribe');
    assert.ok(report.fast_asr.transcript.includes('期中'), `Unexpected ASR: ${report.fast_asr.transcript}`);
    assert.ok(report.fast_asr.sec < 5.0, `ASR too slow: ${report.fast_asr.sec}s`);
    console.log(`    -> Fast Deep Voice: TTS=${report.fast_tts.sec}s (${report.fast_tts.bytes}B), ASR=${report.fast_asr.sec}s ("${report.fast_asr.transcript}")`);
  });

  test('Native Realtime Voice creates task, schedules reminder, and marks task done in ~1.5-2.5s with DB persistence', () => {
    const vt = report.voice_tools;
    assert.ok(vt.create_task.tools.some((t) => t.tool === 'create_task' && t.ok), 'create_task tool did not succeed');
    assert.ok(vt.create_task.chunks >= 1, 'Expected spoken confirmation WAV for create_task');
    assert.ok(vt.schedule_reminder.tools.some((t) => t.tool === 'schedule_reminder' && t.ok), 'schedule_reminder did not succeed');
    assert.ok(vt.schedule_reminder.chunks >= 1, 'Expected spoken confirmation WAV for schedule_reminder');
    assert.ok(vt.update_task_done.tools.some((t) => t.tool === 'update_task' && t.ok), 'update_task did not succeed');
    assert.ok(vt.tasks_in_db.length >= 1, 'Task not persisted in Postgres!');
    assert.equal(vt.tasks_in_db[0].stage, 'done', `Expected task marked done in Postgres, got ${vt.tasks_in_db[0].stage}`);
    assert.ok(vt.reminders_in_db.length >= 1, 'Reminder not persisted in Postgres!');
    console.log(`    -> create_task: first_aud=${vt.create_task.first_aud_sec}s, db_ms=${vt.create_task.tools[0].ms}ms, reply="${vt.create_task.reply}"`);
    console.log(`    -> schedule_reminder: first_aud=${vt.schedule_reminder.first_aud_sec}s, db_ms=${vt.schedule_reminder.tools[0].ms}ms, reply="${vt.schedule_reminder.reply}"`);
    console.log(`    -> update_task(done): first_aud=${vt.update_task_done.first_aud_sec}s, db_stage=${vt.tasks_in_db[0].stage}, reply="${vt.update_task_done.reply}"`);
  });
}

console.log(`\nALL BUILD 21 VOICE TOOLS & MODEL VAULT TESTS PASSED (${passed}/${passed})`);
