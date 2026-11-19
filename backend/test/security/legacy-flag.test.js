'use strict';
// P4-4: legacy student endpoints disabled by default (SEC-12, FR-LG-01), loopback-only when
// enabled (D8), validated and deprecated when enabled (FR-LG-02, SEC-06).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startApp } = require('../../test-support/app-under-test');
const { createLegacyGuard, LEGACY_PATHS, LEGACY_SUNSET } = require('../../src/routes/legacy-student.routes');

const post = (h, p, body) => fetch(h.baseUrl + p, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

test('default configuration: all four legacy routes return the same 404 as an unknown route', async () => {
  const h = await startApp();
  try {
    const unknown = await (await post(h, '/api/no-such-route', {})).text();
    for (const p of LEGACY_PATHS) {
      h.pool.reset([{ rows: [] }, { rows: [] }]);
      const res = await post(h, p, { login_id: 'demo_student1', session_id: 8, command: 'ls', content: 'x' });
      assert.equal(res.status, 404, p);
      assert.equal((await res.text()).replace(p, '/api/no-such-route'), unknown, p);
      assert.equal(res.headers.get('deprecation'), null);
      assert.equal(h.pool.log.length, 0, 'no database access');
    }
    assert.deepEqual(fs.readdirSync(h.sessionsDir), [], 'no file written');
    assert.equal(h.logs.filter((e) => e.event.startsWith('legacy.')).length, 0);
  } finally {
    await h.close();
  }
});

test('enabled: startup warning, deprecation headers and one warning per call', async () => {
  const h = await startApp({ LEGACY_STUDENT_API: 'true' });
  try {
    assert.equal(h.logs.filter((e) => e.event === 'legacy.enabled' && e.level === 'warn').length, 1);
    h.pool.reset([{ rows: [{ student_lab_id: 8, logout_time: null }] }]);
    const res = await post(h, '/api/log-command', { session_id: 8, command: 'ls' });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('deprecation'), 'true');
    assert.equal(res.headers.get('sunset'), LEGACY_SUNSET);
    const calls = h.logs.filter((e) => e.event === 'legacy.call');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].path, '/api/log-command');
    assert.equal(fs.readFileSync(path.join(h.sessionsDir, '8_commands.log'), 'utf8'), 'ls\n');
  } finally {
    await h.close();
  }
});

test('enabled: traversal and malformed IDs -> 400, unknown -> 404, closed -> 409; files only inside sessions/', async () => {
  const h = await startApp({ LEGACY_STUDENT_API: 'true' });
  try {
    for (const p of ['/api/end-session', '/api/log-command', '/api/log-file']) {
      for (const session_id of ['../x', '1/..', '-1', '1;rm', '0', 1.5, '%2e%2e', { a: 1 }]) {
        h.pool.reset();
        const res = await post(h, p, { session_id, command: 'x', content: 'x' });
        assert.equal(res.status, 400, `${p} ${JSON.stringify(session_id)}`);
        assert.equal((await res.json()).code, 'VALIDATION');
        assert.equal(h.pool.log.length, 0);
      }
      h.pool.reset([{ rows: [], rowCount: 0 }]);
      const unknown = await post(h, p, { session_id: 99, command: 'x', content: 'x' });
      assert.equal(unknown.status, 404);
      assert.equal((await unknown.json()).code, 'SESSION_NOT_FOUND');
      h.pool.reset([{ rows: [{ student_lab_id: 8, logout_time: new Date() }] }]);
      const closed = await post(h, p, { session_id: 8, command: 'x', content: 'x' });
      assert.equal(closed.status, 409);
      assert.equal((await closed.json()).code, 'SESSION_CLOSED');
    }
    assert.deepEqual(fs.readdirSync(h.sessionsDir), []);
    assert.deepEqual(fs.readdirSync(h.root), ['sessions'], 'nothing created outside sessions/');
  } finally {
    await h.close();
  }
});

test('enabled: a request from a non-loopback address is treated as an unknown route', () => {
  const warnings = [];
  const guard = createLegacyGuard({ warn: (...a) => warnings.push(a) });
  for (const address of ['192.168.1.20', '10.0.0.5', '::ffff:192.168.1.20', 'fe80::1']) {
    const headers = {};
    let nextArg = 'not-called';
    guard({ socket: { remoteAddress: address }, originalUrl: '/api/start-session' }, { setHeader: (k, v) => { headers[k] = v; } }, (a) => { nextArg = a; });
    assert.equal(nextArg, 'router', address);
    assert.deepEqual(headers, {});
  }
  assert.equal(warnings.length, 0);
  for (const address of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
    let nextArg = 'not-called';
    guard({ socket: { remoteAddress: address }, originalUrl: '/api/start-session' }, { setHeader: () => {} }, (a) => { nextArg = a; });
    assert.equal(nextArg, undefined, address);
  }
});
