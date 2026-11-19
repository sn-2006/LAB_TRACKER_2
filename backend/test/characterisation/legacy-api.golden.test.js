'use strict';
// Golden-master characterisation test (Phase 3, D-T1).
// Proves that structural refactoring does not change API behaviour: status codes, response bodies,
// SQL sent to the database (via a fake pool), file effects and console output must stay identical.
//   npm test                    -> compare with golden/legacy-api.json
//   npm run test:update-golden  -> record a CANDIDATE (golden/legacy-api.candidate.json); the approved
//                                  golden file is never overwritten here (Phase 4 decision D10)
//   npm run golden:diff         -> per-case differences golden vs candidate, for review
//   npm run golden:promote -- --approved   -> replace the golden file, only after approval
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { startBackendCopy } = require('../../test-support/backend-harness');
const cases = require('../../test-support/legacy-api-cases');
const { GOLDEN_FILE, CANDIDATE_FILE } = require('../../test-support/golden-files');

const TEST_SECRET = 'characterisation-test-secret-not-a-real-secret-abcdefghijkl';
// GOLDEN_PATH (optional) compares against another recording, e.g. to confirm a candidate reproduces.
const GOLDEN = process.env.GOLDEN_PATH ? path.resolve(process.env.GOLDEN_PATH) : GOLDEN_FILE;
const UPDATE = process.env.UPDATE_GOLDEN === '1';

// Run-specific values are replaced by placeholders: random correlation IDs (P4-2) and the
// timestamp of structured log lines.
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const LOG_TIME_RE = /"time":"[^"]*"/g;

let h;
before(async () => { h = await startBackendCopy({ jwtSecret: TEST_SECRET }); });
after(async () => { if (h) await h.close(); });

function normalise(value, tmpRoot) {
  const variants = [tmpRoot, tmpRoot.split(path.sep).join('/')];
  const walk = (v) => {
    if (typeof v === 'string') {
      let s = v.replace(UUID_RE, '<UUID>').replace(LOG_TIME_RE, '"time":"<TIME>"');
      for (const t of variants) s = s.split(t).join('<TMP>');
      return s.includes('<TMP>') ? s.replace(/\\/g, '/') : s;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  // JSON round-trip: `undefined` query parameters become null (both are SQL NULL for pg), and the
  // live recording then has exactly the shape stored in the golden file.
  return JSON.parse(JSON.stringify(walk(value)));
}

function diffFiles(before, after) {
  const changes = {};
  for (const [file, content] of Object.entries(after)) if (before[file] !== content) changes[file] = content;
  for (const file of Object.keys(before)) if (!(file in after)) changes[file] = '<deleted>';
  return changes;
}

async function runCase(c) {
  for (const [rel, content] of Object.entries(c.setupFiles || {})) {
    fs.writeFileSync(path.join(h.tmpRoot, rel), content);
  }
  h.fakePool.reset(c.script || []);
  const headers = {};
  if (c.body !== undefined || c.rawBody !== undefined) headers['Content-Type'] = 'application/json';
  if (c.auth === 'valid') headers.Authorization = 'Bearer ' + jwt.sign({ teacher_id: 1, login_id: 'teacher.demo', name: 'Demo Teacher' }, TEST_SECRET, { expiresIn: '1h' });
  if (c.auth === 'invalid') headers.Authorization = 'Bearer not-a-valid-token';

  const filesBefore = h.snapshotFiles();
  const logs = [];
  const origLog = console.log; const origErr = console.error;
  // First line only: keeps the message, drops machine-specific stack traces (local paths).
  const firstLine = (a) => a.map(String).join(' ').split('\n')[0];
  console.log = (...a) => logs.push(['log', firstLine(a)]);
  console.error = (...a) => logs.push(['error', firstLine(a)]);
  let res, text;
  try {
    res = await fetch(h.baseUrl + c.path, {
      method: c.method, headers,
      body: c.rawBody !== undefined ? c.rawBody : (c.body !== undefined ? JSON.stringify(c.body) : undefined),
    });
    text = await res.text();
  } finally {
    console.log = origLog; console.error = origErr;
  }

  let body;
  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  if (isJson) {
    body = JSON.parse(text);
    if (body && typeof body.token === 'string') {
      const claims = jwt.verify(body.token, TEST_SECRET);
      delete claims.iat; delete claims.exp;
      body = { ...body, token: '<jwt signed with configured secret>', tokenClaims: claims };
    }
    if (body && body.teacher && typeof body.teacher === 'object') {
      delete body.teacher.iat; delete body.teacher.exp;
    }
  } else {
    body = { nonJsonBodyStartsWith: text.slice(0, 40) };
  }

  return normalise({
    name: c.name,
    request: { method: c.method, path: c.path, auth: c.auth || 'none', body: c.body === undefined ? null : c.body },
    status: res.status,
    body,
    queries: h.fakePool.log,
    unusedScriptedResults: h.fakePool.script.length,
    fileChanges: diffFiles(filesBefore, h.snapshotFiles()),
    console: logs,
  }, h.tmpRoot);
}

test('legacy API behaviour matches the golden master', async (t) => {
  const recordings = [];
  for (const c of cases) recordings.push(await runCase(c));

  if (UPDATE) {
    fs.writeFileSync(CANDIDATE_FILE, JSON.stringify(recordings, null, 2) + '\n');
    t.diagnostic(`candidate written (${recordings.length} cases): review with \`npm run golden:diff\``);
    return;
  }
  assert.ok(fs.existsSync(GOLDEN), `golden master missing: ${GOLDEN}`);
  const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
  assert.equal(recordings.length, golden.length, 'number of cases changed');
  for (let i = 0; i < golden.length; i++) {
    await t.test(golden[i].name, () => assert.deepStrictEqual(recordings[i], golden[i]));
  }
});
