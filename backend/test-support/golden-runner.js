'use strict';
// Shared golden-master runner (Phase 3 harness, extended in Phase 4).
// Records, for every case: status, response body, SQL sent to the fake pool, file effects and
// console output, and compares them with the approved golden file of the given set.
//   UPDATE_GOLDEN=1  -> writes the set's CANDIDATE file only (decision D10)
//   GOLDEN_PATH=...  -> compare with another recording (e.g. to confirm a candidate reproduces)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { startBackendCopy } = require('./backend-harness');
const { SETS } = require('./golden-files');

const TEST_SECRET = 'characterisation-test-secret-not-a-real-secret-abcdefghijkl';

// Run-specific values are replaced by placeholders: random correlation IDs (P4-2) and the
// timestamp of structured log lines.
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const LOG_TIME_RE = /"time":"[^"]*"/g;
const ISO_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

// Teacher token used for `auth: 'valid'` cases: since P4-7 exactly as issued by TokenService
// (role, sub, iss, aud, HS256). Tokens without these are rejected by the backend.
const VALID_TOKEN_CLAIMS = { teacher_id: 1, login_id: 'teacher.demo', name: 'Demo Teacher', role: 'teacher' };
const VALID_TOKEN_OPTIONS = { algorithm: 'HS256', expiresIn: '1h', subject: '1', issuer: 'lab-tracker', audience: 'lab-tracker-api' };

function normalise(value, tmpRoot) {
  const variants = [tmpRoot, tmpRoot.split(path.sep).join('/')];
  const walk = (v) => {
    if (typeof v === 'string') {
      // Phase 8: the application clock is passed as a query parameter (end-lab, attendance); a time within
      // 24 h of the run is "now". Fixed fixture dates (2020, 2026-01-05, 2099) are far from it.
      if (ISO_TIME_RE.test(v) && Math.abs(Date.parse(v) - Date.now()) < 24 * 3600 * 1000) return '<NOW>';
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

async function runCase(h, c) {
  for (const [rel, content] of Object.entries(c.setupFiles || {})) {
    fs.writeFileSync(path.join(h.tmpRoot, rel), content);
  }
  h.fakePool.reset(c.script || []);
  const headers = {};
  if (c.body !== undefined || c.rawBody !== undefined) headers['Content-Type'] = 'application/json';
  if (c.auth === 'valid') headers.Authorization = 'Bearer ' + jwt.sign(VALID_TOKEN_CLAIMS, TEST_SECRET, VALID_TOKEN_OPTIONS);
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

  const recording = {
    name: c.name,
    request: { method: c.method, path: c.path, auth: c.auth || 'none', body: c.body === undefined ? null : c.body },
    status: res.status,
    body,
    queries: h.fakePool.log,
    unusedScriptedResults: h.fakePool.script.length,
    fileChanges: diffFiles(filesBefore, h.snapshotFiles()),
    console: logs,
  };
  // Response headers are recorded only where a set asks for them (legacy deprecation headers).
  if (c.recordHeaders) {
    recording.headers = Object.fromEntries(c.recordHeaders.map((n) => [n, res.headers.get(n)]));
  }
  return normalise(recording, h.tmpRoot);
}

function defineGoldenTest({ set, cases, env = {}, title }) {
  const files = SETS[set];
  const golden = process.env.GOLDEN_PATH ? path.resolve(process.env.GOLDEN_PATH) : files.golden;
  const update = process.env.UPDATE_GOLDEN === '1';

  let h;
  before(async () => { h = await startBackendCopy({ jwtSecret: TEST_SECRET, env }); });
  after(async () => { if (h) await h.close(); });

  test(title, async (t) => {
    const recordings = [];
    for (const c of cases) recordings.push(await runCase(h, c));

    if (update) {
      fs.writeFileSync(files.candidate, JSON.stringify(recordings, null, 2) + '\n');
      t.diagnostic(`candidate written (${recordings.length} cases): review with \`npm run golden:diff -- --set ${set}\``);
      return;
    }
    assert.ok(fs.existsSync(golden), `approved golden master missing for set "${set}": ${golden} ` +
      '(record a candidate with `npm run test:update-golden` and promote it only after approval)');
    const approved = JSON.parse(fs.readFileSync(golden, 'utf8'));
    assert.equal(recordings.length, approved.length, 'number of cases changed');
    for (let i = 0; i < approved.length; i++) {
      await t.test(approved[i].name, () => assert.deepStrictEqual(recordings[i], approved[i]));
    }
  });
}

module.exports = { defineGoldenTest, TEST_SECRET, VALID_TOKEN_CLAIMS };
