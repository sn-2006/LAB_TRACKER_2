'use strict';
// Phase 7: event envelope validation (FR-ED-01/06, privacy rule "no file contents").
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { validateEnvelope } = require('../../src/validation/event-schema');

const T = '2026-11-22T10:00:00.000Z';
const cmd = (data = {}, extra = {}) => ({ event_id: crypto.randomUUID(), type: 'command.executed', seq: 1, occurred_at: T,
  data: { command: 'gcc main.c -o main', cwd: 'src', exit_code: 0, shell: 'bash', history_id: 12, redacted: false, ...data }, ...extra });
const file = (type, data = {}) => ({ event_id: crypto.randomUUID(), type, seq: 2, occurred_at: T,
  data: { path: 'src/main.c', size: 120, sha256: 'a'.repeat(64), binary: false, ...data } });
const reason = (env) => { const r = validateEnvelope(env); return r.ok ? 'OK' : r.reason; };

test('valid command, file, agent and gap envelopes are accepted and normalised', () => {
  const c = validateEnvelope(cmd());
  assert.equal(c.ok, true);
  assert.deepEqual([c.event.kind, c.event.data.command, c.event.data.exitCode, c.event.data.shell], ['command', 'gcc main.c -o main', 0, 'bash']);
  for (const t of ['file.baseline', 'file.created', 'file.modified']) assert.equal(reason(file(t)), 'OK', t);
  assert.equal(reason({ ...file('file.deleted', { size: undefined, sha256: undefined, last_sha256: 'b'.repeat(64) }) }), 'OK');
  assert.equal(reason({ event_id: crypto.randomUUID(), type: 'agent.started', seq: 0, occurred_at: T, data: { reason: 'login', platform: 'linux', agent_version: '0.1.0' } }), 'OK');
  assert.equal(reason({ event_id: crypto.randomUUID(), type: 'monitor.gap', seq: 3, occurred_at: T, data: { reason: 'watch_unavailable', from: T, to: T } }), 'OK');
  const upper = cmd({}, { event_id: crypto.randomUUID().toUpperCase() });
  assert.equal(validateEnvelope(upper).event.eventId, upper.event_id.toLowerCase());
});

test('command text is kept exactly (quotes, $, backslashes, unicode, newlines)', () => {
  const text = `echo "it's \\$HOME" | grep -v 'x\\y' && printf 'été ✓\\n'\nsecond line`;
  assert.equal(validateEnvelope(cmd({ command: text })).event.data.command, text);
});

test('malformed envelopes are rejected with MALFORMED', () => {
  const bad = [null, 'x', [], {}, cmd({}, { event_id: 'not-a-uuid' }), cmd({}, { event_id: 42 }), cmd({}, { seq: -1 }), cmd({}, { seq: 1.5 }),
    cmd({}, { seq: undefined }), cmd({}, { occurred_at: 'yesterday' }), cmd({}, { occurred_at: '2026-11-22T10:00:00' }), cmd({}, { data: 'x' }),
    cmd({ command: '' }), cmd({ command: 5 }), cmd({ shell: 'cmd.exe' }), cmd({ exit_code: '0' }), cmd({ history_id: 0 }), cmd({ redacted: 'yes' }),
    cmd({ command: 'a\u0000b' }), file('file.created', { size: -1 }), file('file.created', { sha256: 'xyz' }), file('file.created', { size: undefined })];
  for (const env of bad) assert.equal(reason(env), 'MALFORMED', JSON.stringify(env));
});

test('unknown types are rejected with UNKNOWN_TYPE', () => {
  assert.equal(reason(cmd({}, { type: 'keystroke.logged' })), 'UNKNOWN_TYPE');
  assert.equal(reason(cmd({}, { type: 'command' })), 'UNKNOWN_TYPE');
});

test('paths must stay inside the workspace (PATH_OUTSIDE_WORKSPACE)', () => {
  for (const p of ['/etc/passwd', '../secret', 'a/../../b', 'C:/Windows/x', 'c:x', 'a\\b', './a', 'a//b', 'a/./b', 'a/']) {
    assert.equal(reason(file('file.modified', { path: p })), 'PATH_OUTSIDE_WORKSPACE', p);
  }
  assert.equal(reason(file('file.modified', { path: '.hidden/notes.txt' })), 'OK');
  assert.equal(reason(file('file.modified', { path: '' })), 'MALFORMED');
});

test('file contents are refused (metadata only)', () => {
  assert.equal(reason(file('file.modified', { content: 'int main(){}' })), 'MALFORMED');
  assert.equal(reason(file('file.modified', { content: null })), 'MALFORMED');
});

test('oversized fields and envelopes are rejected with PAYLOAD_TOO_LARGE', () => {
  assert.equal(reason(cmd({ command: 'x'.repeat(16385) })), 'PAYLOAD_TOO_LARGE');
  assert.equal(reason(cmd({ command: 'x'.repeat(16384) })), 'OK');
  assert.equal(reason(cmd({ cwd: 'd'.repeat(4097) })), 'PAYLOAD_TOO_LARGE');
  assert.equal(reason(cmd({ extra: 'y'.repeat(40000) })), 'PAYLOAD_TOO_LARGE');
});

test('the event id is reported back when it is readable', () => {
  const env = cmd({ shell: 'zsh' });
  assert.deepEqual(validateEnvelope(env), { ok: false, eventId: env.event_id, reason: 'MALFORMED' });
  assert.equal(validateEnvelope({ event_id: 'x'.repeat(100) }).eventId, null);
});
