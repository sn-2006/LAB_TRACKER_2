'use strict';
// P4-6 static check (SEC-02 acceptance: "no code path compares plaintext"): application code never
// reads the plaintext column teachers.password and never compares a password with === / !==.
// Only the admin tool scripts/hash-teacher-passwords.js reads it (to hash and then clear it).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', '..', 'src');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []);
}

// `typeof x` expressions are type checks, not value comparisons: removed before matching.
const comparesPassword = (text) =>
  /password\s*(===|!==|==|!=)|(===|!==|==|!=)\s*\w*\.?password\b/.test(text.replace(/typeof\s+[\w.]+/g, 'TYPEOF'));

test('the check detects the former plaintext comparison and ignores type checks', () => {
  assert.equal(comparesPassword('if (teacher.password !== password) return { ok: false };'), true);
  assert.equal(comparesPassword("if (typeof password !== 'string') return;"), false);
});

test('no password equality comparisons in src/', () => {
  for (const file of walk(SRC)) {
    assert.ok(!comparesPassword(fs.readFileSync(file, 'utf8')), path.relative(SRC, file));
  }
});

test('no SQL in src/ reads the plaintext password column', () => {
  for (const file of walk(SRC)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/(['"`])([^'"`]*\bSELECT\b[^'"`]*)\1/gi)) {
      assert.ok(!/\bpassword\b(?!_hash)/i.test(m[2]), `${path.relative(SRC, file)}: ${m[2].trim().slice(0, 80)}`);
    }
  }
});
