import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.join(ROOT, 'scripts/ios-testflight-upload.sh');

test('M123: ios-testflight-upload.sh passes bash syntax check & detects fallback when no .p8 configured', () => {
  execFileSync('bash', ['-n', SCRIPT_PATH], { stdio: 'pipe' });

  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'edupi-asc-empty-'));
  try {
    const out = execFileSync('bash', [SCRIPT_PATH, '--check-auth'], {
      env: { ...process.env, HOME: fakeHome, ASC_KEY_PATH: '', ASC_KEY_ID: '', ASC_ISSUER_ID: '' },
      encoding: 'utf8',
    });
    assert.match(out, /AUTH_MODE=xcode_account_fallback/);
    assert.match(out, /App Store Connect API Key/);
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('M123: ios-testflight-upload.sh auto-discovers AuthKey_*.p8 + asc-api.env and enables api_key_flags in dry-run', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'edupi-asc-ready-'));
  try {
    const keyDir = path.join(fakeHome, '.appstoreconnect', 'private_keys');
    const cfgDir = path.join(fakeHome, '.config', 'edupi');
    fs.mkdirSync(keyDir, { recursive: true });
    fs.mkdirSync(cfgDir, { recursive: true });
    const mockKeyFile = path.join(keyDir, 'AuthKey_AB12CD34EF.p8');
    fs.writeFileSync(mockKeyFile, '-----BEGIN PRIVATE KEY-----\nMOCK\n-----END PRIVATE KEY-----\n', {
      mode: 0o600,
    });
    fs.writeFileSync(
      path.join(cfgDir, 'asc-api.env'),
      'ASC_ISSUER_ID=11111111-2222-3333-4444-555555555555\n',
      { mode: 0o600 },
    );

    const checkOut = execFileSync('bash', [SCRIPT_PATH, '--check-auth'], {
      env: { ...process.env, HOME: fakeHome, ASC_KEY_PATH: '', ASC_KEY_ID: '', ASC_ISSUER_ID: '' },
      encoding: 'utf8',
    });
    assert.match(checkOut, /AUTH_MODE=asc_api_key/);
    assert.match(checkOut, /ASC_KEY_ID_MASKED=AB\*\*\*EF/);
    assert.match(checkOut, /UNATTENDED_TESTFLIGHT_READY=true/);
    assert.doesNotMatch(checkOut, /11111111-2222-3333-4444-555555555555/);

    const dryOut = execFileSync('bash', [SCRIPT_PATH, '--dry-run'], {
      env: { ...process.env, HOME: fakeHome, ASC_KEY_PATH: '', ASC_KEY_ID: '', ASC_ISSUER_ID: '' },
      encoding: 'utf8',
    });
    assert.match(dryOut, /DRY_RUN_EXPORT_AUTH=api_key_flags_enabled/);
    const buildMatch = dryOut.match(/APP_BUILD=(\d+)/);
    assert.ok(buildMatch && Number(buildMatch[1]) >= 110, `expected APP_BUILD>=110, got: ${dryOut}`);
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('M123: setup documentation exists & Build 110 release metadata is wired cleanly', () => {
  const docPath = path.join(ROOT, 'docs/ios-testflight-unattended-setup.md');
  assert.ok(fs.existsSync(docPath));
  const doc = fs.readFileSync(docPath, 'utf8');
  assert.match(doc, /AuthKey_<KEYID>\.p8/);
  assert.match(doc, /chmod 600/);
  assert.match(doc, /--check-auth/);

  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/app.json'), 'utf8'));
  assert.ok(Number(appJson.expo.ios.buildNumber) >= 110);

  const rnSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/utils/releaseNotes.ts'), 'utf8');
  assert.match(rnSrc, /build_number:\s*110/);
  assert.match(rnSrc, /无人值守发布通道/);
});
