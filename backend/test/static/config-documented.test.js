'use strict';
// NFR-MAIN-04 static check (Phase 8.6): every parameter of SRS 02-functional-requirements §2.13 is documented
//   - server settings in backend/.env.example (with a value),
//   - agent constants in agent/README.md "Fixed parameters" (values checked against agent/src/constants.js),
//   - the dashboard poll interval in the frontend source.
// Every backend setting read by src/config.js is also in .env.example.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

const srs = read('docs', 'requirements', '02-functional-requirements.md');
const from = srs.indexOf('## 2.13');
const to = srs.indexOf('\n## ', from + 1);
const section = srs.slice(from, to === -1 ? undefined : to);
const parameters = [...section.matchAll(/^\| `([A-Z_]+)`(?: \/ `([A-Z_]+)`)? \|/gm)].flatMap((m) => [m[1], m[2]].filter(Boolean));
const envExample = read('backend', '.env.example');
const envKeys = new Set([...envExample.matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]));
const agentReadme = read('agent', 'README.md');
const fixed = agentReadme.slice(agentReadme.indexOf('## Fixed parameters'));

// Spec name -> name used in the implementation (unit suffix added).
const RENAMED = { SCHEDULE_PAST_TOLERANCE: 'SCHEDULE_PAST_TOLERANCE_SECONDS' };
const DASHBOARD = new Set(['DASHBOARD_POLL_SECONDS']);

test('§2.13 lists the expected parameters (parser sanity)', () => {
  assert.ok(parameters.length >= 20, `found ${parameters.length}`);
  for (const p of ['MAX_LAB_MINUTES', 'RETRY_MIN_SECONDS', 'RETRY_MAX_SECONDS', 'EVENT_BATCH_MAX_BYTES', 'CORS_ORIGINS']) assert.ok(parameters.includes(p), p);
});

test('every §2.13 parameter is documented (server .env.example, agent README or dashboard)', () => {
  const undocumented = [];
  for (const p of parameters) {
    const name = RENAMED[p] || p;
    if (envKeys.has(name)) continue;
    if (fixed.includes(`\`${name}\``)) continue;
    if (DASHBOARD.has(name)) continue;
    undocumented.push(p);
  }
  assert.deepEqual(undocumented, []);
});

test('dashboard poll interval matches DASHBOARD_POLL_SECONDS = 5', () => {
  assert.match(read('frontend', 'src', 'App.jsx'), /const POLL_MS = 5000;/);
});

test('agent README "Fixed parameters" values match agent/src/constants.js', () => {
  const { DEFAULT_TIMING: t, LIMITS: l } = require(path.join(ROOT, 'agent', 'src', 'constants.js'));
  const row = (name) => {
    const m = new RegExp(`\\| \`${name}\`[^|]*\\| ([^|]+) \\|`).exec(fixed);
    assert.ok(m, `row ${name}`);
    return m[1].trim();
  };
  assert.equal(row('HEARTBEAT_INTERVAL_SECONDS'), String(t.heartbeatMs / 1000));
  assert.equal(row('FILE_SCAN_INTERVAL_SECONDS'), String(t.fileScanMs / 1000));
  assert.equal(row('SHUTDOWN_FLUSH_SECONDS'), String(t.shutdownFlushMs / 1000));
  assert.equal(row('SHELL_TERMINATION_GRACE_SECONDS'), String(t.shellTerminationGraceMs / 1000));
  assert.equal(row('RETRY_MIN_SECONDS'), `${t.retryMinMs / 1000} / ${t.retryMaxMs / 1000}`);
  assert.equal(row('FILE_HASH_MAX_BYTES'), `${l.fileHashMaxBytes / 1024 / 1024} MB`);
  assert.equal(row('FILE_MAX_COUNT'), l.fileMaxCount.toLocaleString('en-US').replace(/,/g, ' '));
});

test('every setting read by backend/src/config.js appears in backend/.env.example', () => {
  const source = read('backend', 'src', 'config.js');
  const read_ = new Set([...source.matchAll(/(?:parseIntSetting|parseBoolSetting|parseListSetting)?\(env, '([A-Z][A-Z0-9_]+)'/g)].map((m) => m[1]));
  for (const m of source.matchAll(/env\.([A-Z][A-Z0-9_]+)/g)) read_.add(m[1]);
  read_.delete('NODE_ENV');
  assert.ok(read_.size >= 20, `parser found only ${read_.size} settings`);
  const missing = [...read_].filter((k) => !envKeys.has(k));
  assert.deepEqual(missing, []);
});
