'use strict';
// P4-3 static check (SEC-11): no SQL text is built by string interpolation.
// Every template literal or string concatenation that contains SQL must be free of `${` and `+ var`.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', '..', 'src');
const SQL_WORD = /\b(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|WHERE|VALUES|ALTER\s+TABLE|CREATE\s+TABLE|DROP)\b/;

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []);
}

test('no interpolated values inside SQL template literals', () => {
  const offenders = [];
  for (const file of walk(SRC)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/`([^`]*)`/g)) {
      if (SQL_WORD.test(m[1]) && m[1].includes('${')) offenders.push(path.relative(SRC, file));
    }
  }
  assert.deepEqual(offenders, []);
});

test('no SQL built by string concatenation', () => {
  const offenders = [];
  for (const file of walk(SRC)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/(["'])((?:(?!\1).)*)\1\s*\+/g)) {
      if (SQL_WORD.test(m[2])) offenders.push(path.relative(SRC, file));
    }
  }
  assert.deepEqual(offenders, []);
});

test('the check itself detects the former S9 pattern', () => {
  const former = "`INSERT INTO t (a) VALUES (${startExpr})`";
  const m = [...former.matchAll(/`([^`]*)`/g)][0];
  assert.ok(SQL_WORD.test(m[1]) && m[1].includes('${'));
});
