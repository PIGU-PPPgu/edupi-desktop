#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

function runPythonSnippet(code) {
  const out = execFileSync('python3', ['-c', code], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 20_000,
  });
  return out.trim();
}

// 1. Python Voice Relay: SSRF guard + URL builder + 4 protocols + minimal session fallback
console.log('1) Testing edupi-voice-relay.py custom duplex protocols, SSRF guard & fallback retry...');
const pyReport = runPythonSnippet(`
import asyncio
import importlib.util
import json
import pathlib

spec = importlib.util.spec_from_file_location("voice_relay", "scripts/edupi-voice-relay.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

# 1a. SSRF blocking matrix
bad_urls = [
    "",
    "ws://api.openai.com/v1/realtime",
    "https://api.openai.com/v1/realtime",
    "wss://user:pass@api.openai.com/v1/realtime",
    "wss://localhost/v1/realtime",
    "wss://foo.localhost/v1/realtime",
    "wss://127.0.0.1/v1/realtime",
    "wss://10.0.0.8/v1/realtime",
    "wss://172.18.0.2/v1/realtime",
    "wss://192.168.1.9/v1/realtime",
    "wss://100.64.1.2/v1/realtime",
    "wss://169.254.169.254/latest/meta-data",
    "wss://[::1]/v1/realtime",
    "wss://[fc00::1]/v1/realtime",
    "wss://[::ffff:127.0.0.1]/v1/realtime",
    "wss://supabase_kong/v1/realtime",
    "wss://service.internal/v1/realtime",
]
for u in bad_urls:
    try:
        mod.validate_and_resolve_public_wss_url(u)
        raise AssertionError(f"Expected SSRF block for {u}")
    except ValueError:
        pass

# Valid public IP literal passes
norm, host, port, ip = mod.validate_and_resolve_public_wss_url("wss://1.1.1.1/v1/realtime")
assert host == "1.1.1.1" and port == 443 and ip == "1.1.1.1", (norm, host, port, ip)

# 1b. build_realtime_upstream_url
assert mod.build_realtime_upstream_url("wss://api.openai.com/v1/realtime", "gpt-realtime-mini") == "wss://api.openai.com/v1/realtime?model=gpt-realtime-mini"
assert mod.build_realtime_upstream_url("wss://api.openai.com/v1/realtime?foo=1", "gpt-realtime") == "wss://api.openai.com/v1/realtime?foo=1&model=gpt-realtime"
assert mod.build_realtime_upstream_url("wss://api.openai.com/v1/realtime?model=custom-x", "gpt-realtime") == "wss://api.openai.com/v1/realtime?model=custom-x"

# 1c. resolve_provider_and_voice keeps custom untouched
pid, kind, voice = mod.resolve_provider_and_voice({}, "custom", "Cherry")
assert (pid, kind, voice) == ("custom", "custom", "Cherry")

# 1d. 4 protocol payloads + minimal fallback
sample_tools = [{"type": "function", "name": "end_call", "parameters": {"type": "object"}}]
p_ga = mod.build_upstream_session_payload("openai-ga", "inst", "coral", sample_tools, False)
assert p_ga["session"]["type"] == "realtime" and p_ga["session"]["output_modalities"] == ["audio"]
assert "tools" in p_ga["session"]
p_ga_min = mod.build_upstream_session_payload("openai-ga", "inst", "coral", sample_tools, True)
assert "tools" not in p_ga_min["session"]

p_beta = mod.build_upstream_session_payload("openai-beta", "inst", "alloy", sample_tools, False)
assert p_beta["session"]["modalities"] == ["text", "audio"] and p_beta["session"]["voice"] == "alloy"
assert p_beta["session"]["input_audio_format"] == "pcm16" and p_beta["session"]["output_audio_format"] == "pcm16"

p_omni = mod.build_upstream_session_payload("qwen-omni-native", "inst", "Cherry", sample_tools, False)
assert p_omni["session"]["modalities"] == ["text", "audio"] and p_omni["session"]["output_audio_format"] == "pcm24"
assert p_omni["session"]["voice"] == "Cherry" and "tools" in p_omni["session"]
p_omni_min = mod.build_upstream_session_payload("qwen-omni-native", "inst", "Cherry", sample_tools, True)
assert "tools" not in p_omni_min["session"]

p_qtts = mod.build_upstream_session_payload("qwen-text-tts", "inst", "longanqian", sample_tools, False)
assert p_qtts["session"]["modalities"] == ["text"]

# 1e. Live loopback test of configure_upstream_session fallback retry
async def test_fallback_handshake():
    received_payloads = []
    async def mock_upstream(reader, writer):
        # Receive first session.update (with tools) -> reject with error
        m1 = await mod.ws_recv_message(reader, writer, is_client_side=False)
        p1 = json.loads(m1[1].decode("utf-8"))
        received_payloads.append(p1)
        assert "tools" in p1["session"]
        await mod.ws_send_json(writer, {"type": "error", "error": {"code": "invalid_parameter", "message": "Unknown parameter: session.tools"}})
        # Receive second session.update (minimal_fallback=True, no tools) -> accept with session.updated
        m2 = await mod.ws_recv_message(reader, writer, is_client_side=False)
        p2 = json.loads(m2[1].decode("utf-8"))
        received_payloads.append(p2)
        assert "tools" not in p2["session"]
        await mod.ws_send_json(writer, {"type": "session.updated", "session": p2["session"]})
        writer.close()

    server = await asyncio.start_server(mock_upstream, "127.0.0.1", 0)
    port = server.sockets[0].getsockname()[1]
    try:
        r, w = await asyncio.open_connection("127.0.0.1", port)
        fallback_used = await mod.configure_upstream_session(
            u_reader=r,
            u_writer=w,
            u_lock=asyncio.Lock(),
            protocol="qwen-omni-native",
            instructions="test",
            voice="Cherry",
            tools=sample_tools,
            allow_minimal_fallback=True,
            timeout=3.0,
        )
        w.close()
        assert fallback_used is True
        assert len(received_payloads) == 2
    finally:
        server.close()
        await server.wait_closed()

asyncio.run(test_fallback_handshake())
print("RELAY_CUSTOM_TESTS_OK")
`);
assert.equal(pyReport, 'RELAY_CUSTOM_TESTS_OK');

// 2. Edge Function static + runtime contract checks (security-guards, crypto-quota, routes-core-bucket, index)
console.log('2) Verifying Edge Function security-guards, crypto-quota, routes-core-bucket & index.ts contracts...');
const edgeDir = path.join(repoRoot, 'supabase/functions/edupi-mobile-chat');
const secSrc = fs.readFileSync(path.join(edgeDir, 'security-guards.ts'), 'utf8');
const cqSrc = fs.readFileSync(path.join(edgeDir, 'crypto-quota.ts'), 'utf8');
const rcbSrc = fs.readFileSync(path.join(edgeDir, 'routes-core-bucket.ts'), 'utf8');
const idxSrc = fs.readFileSync(path.join(edgeDir, 'index.ts'), 'utf8');

assert.match(secSrc, /export function validateSafeExternalWssUrl\(/);
assert.match(secSrc, /parsed\.protocol !== "wss:"/);
assert.match(cqSrc, /export const VOICE_REALTIME_PROFILE_KEY = "__voice_realtime__"/);
assert.match(cqSrc, /export async function sanitizeVoiceRealtimeConfigForClient\(/);
assert.match(cqSrc, /effective_kind: "custom"/);
assert.match(cqSrc, /allow_server_fallback: false/);
assert.match(rcbSrc, /if \(action === "get_voice_config"\)/);
assert.match(rcbSrc, /if \(action === "save_voice_config"\)/);
assert.match(rcbSrc, /validateSafeExternalWssUrl\(/);
assert.match(rcbSrc, /assertHostnameResolvesPublic\(/);
assert.match(rcbSrc, /reenter_api_key_required/);
assert.match(rcbSrc, /custom_api_key: isTrustedInternal \? authz\.custom_api_key : null/);
assert.match(idxSrc, /key === VOICE_REALTIME_PROFILE_KEY/);
assert.match(idxSrc, /savedProfilesToPersist\[VOICE_REALTIME_PROFILE_KEY\]/);
assert.match(idxSrc, /if \(mode === "voice_config"\)/);

// 3. Mobile UI & helper checks
console.log('3) Verifying Mobile 3 prominent entry points & VoiceModelConfigSheet...');
const botStateSrc = fs.readFileSync(path.join(repoRoot, 'mobile/src/utils/botCallState.ts'), 'utf8');
const settingsSrc = fs.readFileSync(path.join(repoRoot, 'mobile/src/app/settings.tsx'), 'utf8');
const aiSheetSrc = fs.readFileSync(path.join(repoRoot, 'mobile/src/components/AiModelConfigSheet.tsx'), 'utf8');
const callModalSrc = fs.readFileSync(path.join(repoRoot, 'mobile/src/components/RealtimeCallModal.tsx'), 'utf8');
const voiceSheetSrc = fs.readFileSync(path.join(repoRoot, 'mobile/src/components/VoiceModelConfigSheet.tsx'), 'utf8');

assert.match(botStateSrc, /'openai-mini' \| 'openai-pro' \| 'qwen' \| 'custom'/);
assert.match(botStateSrc, /CUSTOM_REALTIME_TEMPLATES_ZH/);
assert.match(botStateSrc, /qwen-omni-turbo-realtime/);
assert.match(settingsSrc, /title="实时语音双工模型"/);
assert.match(settingsSrc, /<VoiceModelConfigSheet/);
assert.match(aiSheetSrc, /label=\{voiceJumpBadge\}/);
assert.match(callModalSrc, /自定义双工模型 \/ WSS 地址 \/ 一键测速/);
assert.match(callModalSrc, /<VoiceModelConfigSheet/);
assert.match(voiceSheetSrc, /一键测速连通/);
assert.match(voiceSheetSrc, /AES-256-GCM/);

console.log('ALL M142 CUSTOM VOICE DUPLEX TESTS PASSED!');
