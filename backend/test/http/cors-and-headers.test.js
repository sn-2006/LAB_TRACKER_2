'use strict';
// P4-2: CORS allow-list (SEC-07, D7) and security headers (S8).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('../../test-support/app-under-test');
const { SECURITY_HEADERS } = require('../../src/middleware/security-headers');

let h;
before(async () => { h = await startApp({ CORS_ORIGINS: 'http://localhost:5173,http://192.168.1.20:5173' }); });
after(async () => { await h.close(); });

const currentLab = (headers = {}) => {
  h.pool.reset([{ rows: [] }]);
  return fetch(h.baseUrl + '/api/current-lab', { headers });
};

test('a foreign origin gets no Access-Control-Allow-Origin header', async () => {
  const res = await currentLab({ Origin: 'http://evil.example' });
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('configured origins are echoed exactly, with Vary: Origin', async () => {
  for (const origin of ['http://localhost:5173', 'http://192.168.1.20:5173']) {
    const res = await currentLab({ Origin: origin });
    assert.equal(res.headers.get('access-control-allow-origin'), origin);
    assert.match(res.headers.get('vary') || '', /Origin/);
  }
});

test('requests without Origin (student agents, curl) work unchanged', async () => {
  const res = await currentLab();
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'null');
});

test('preflight: allowed origin approved, foreign origin not', async () => {
  const pre = (origin) => fetch(h.baseUrl + '/api/start-lab', {
    method: 'OPTIONS',
    headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' },
  });
  const ok = await pre('http://localhost:5173');
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const evil = await pre('http://evil.example');
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
});

test('default configuration allows only http://localhost:5173 (D7)', async () => {
  const d = await startApp();
  try {
    d.pool.reset([{ rows: [] }]);
    const res = await fetch(d.baseUrl + '/api/current-lab', { headers: { Origin: 'http://127.0.0.1:5173' } });
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    d.pool.reset([{ rows: [] }]);
    const res2 = await fetch(d.baseUrl + '/api/current-lab', { headers: { Origin: 'http://localhost:5173' } });
    assert.equal(res2.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  } finally {
    await d.close();
  }
});

test('security headers on success and error responses; no X-Powered-By', async () => {
  const ok = await currentLab();
  const err = await fetch(h.baseUrl + '/api/me');
  for (const res of [ok, err]) {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      assert.equal(res.headers.get(name), value, `${name} on ${res.status}`);
    }
    assert.equal(res.headers.get('x-powered-by'), null);
  }
});
