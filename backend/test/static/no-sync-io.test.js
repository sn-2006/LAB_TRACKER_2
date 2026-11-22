'use strict';
// NFR-PERF-08 static check (Phase 8.6): request-handling code never calls synchronous filesystem or
// child-process APIs. Covered: routes, services, repositories, http middleware, app.js. The SessionLogFiles
// helper keeps documented sync variants for tests/tools; handlers must use the *Async methods.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', '..', 'src');
const DIRS = ['routes', 'services', 'repositories', 'http'];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []);
}

test('no *Sync calls and no sync SessionLogFiles methods in request-handling code', () => {
  const files = [...DIRS.flatMap((d) => walk(path.join(SRC, d))), path.join(SRC, 'app.js')];
  assert.ok(files.length > 20, 'scanned files');
  const offenders = [];
  for (const file of files) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '');
      if (/\b\w+Sync\s*\(/.test(code) || /\.(readIfExists|appendLine)\s*\(/.test(code)) offenders.push(`${path.relative(SRC, file)}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, []);
});
