'use strict';
// P4-2 static check (SEC-09): routes and middleware never put internal error text into responses.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', '..', 'src');

function filesIn(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => path.join(dir, f));
}

test('no `details:` or `error.message` / `err.message` in route responses', () => {
  for (const file of filesIn(path.join(SRC, 'routes'))) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!/details\s*:/.test(text), `${path.basename(file)} returns details`);
    assert.ok(!/\b(error|err)\.message\b/.test(text), `${path.basename(file)} uses error.message`);
  }
});

test('routes send errors only through next(new AppError(...))', () => {
  for (const file of filesIn(path.join(SRC, 'routes'))) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!/res\.status\(\s*[45]\d\d\s*\)/.test(text), `${path.basename(file)} writes an error status directly`);
  }
});
