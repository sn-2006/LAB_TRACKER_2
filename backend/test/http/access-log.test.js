'use strict';
// P4-2: access log and structured logger (SEC-13). Never headers, tokens, query strings or bodies.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('../../test-support/app-under-test');
const { createLogger } = require('../../src/utils/logger');

test('one access-log entry per request with the documented fields only', async () => {
  const h = await startApp();
  try {
    const token = h.teacherToken();
    h.pool.reset([{ rows: [], rowCount: 0 }]);
    const res = await fetch(h.baseUrl + '/api/login?debug=querysecretvalue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ login_id: 'teacher.demo', password: 'bodysecretvalue' }),
    });
    await res.text();
    await new Promise((r) => setImmediate(r)); // 'finish' fires after the response is flushed
    const entries = h.logs.filter((e) => e.event === 'http.request');
    assert.equal(entries.length, 1);
    const e = entries[0];
    assert.deepEqual(Object.keys(e).sort(), ['correlation_id', 'duration_ms', 'event', 'ip', 'level', 'method', 'path', 'status']);
    assert.equal(e.method, 'POST');
    assert.equal(e.path, '/api/login');
    assert.equal(e.status, 401);
    assert.equal(e.correlation_id, res.headers.get('x-correlation-id'));
    const all = JSON.stringify(h.logs);
    for (const secret of ['querysecretvalue', 'bodysecretvalue', token]) assert.ok(!all.includes(secret), 'secret in log');
  } finally {
    await h.close();
  }
});

test('ACCESS_LOG=false disables the access log', async () => {
  const h = await startApp({ ACCESS_LOG: 'false' });
  try {
    h.pool.reset([{ rows: [] }]);
    await (await fetch(h.baseUrl + '/api/current-lab')).text();
    await new Promise((r) => setImmediate(r));
    assert.equal(h.logs.filter((e) => e.event === 'http.request').length, 0);
  } finally {
    await h.close();
  }
});

test('createLogger writes one JSON line: info/warn to stdout, error to stderr', (t) => {
  const out = t.mock.method(console, 'log', () => {});
  const err = t.mock.method(console, 'error', () => {});
  const logger = createLogger({ now: () => new Date('2020-01-01T00:00:00.000Z') });
  logger.info('x.info', { a: 1 });
  logger.warn('x.warn');
  logger.error('x.error', { b: 'two' });
  assert.deepEqual(out.mock.calls.map((c) => JSON.parse(c.arguments[0])), [
    { time: '2020-01-01T00:00:00.000Z', level: 'info', event: 'x.info', a: 1 },
    { time: '2020-01-01T00:00:00.000Z', level: 'warn', event: 'x.warn' },
  ]);
  assert.deepEqual(JSON.parse(err.mock.calls[0].arguments[0]), { time: '2020-01-01T00:00:00.000Z', level: 'error', event: 'x.error', b: 'two' });
});
