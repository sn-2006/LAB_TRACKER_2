'use strict';
// P4-4: no user-supplied value can reach a filesystem path (SEC-06, TD-03/S3).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SessionLogFiles, InvalidSessionIdError, parseSessionId } = require('../../src/utils/session-log-files');

const BAD = ['../x', '..\\x', '1/..', '1\\..', '../../etc/passwd', '-1', '0', '00', '01', '1.5', '1e3', '+1', ' 1', '1 ',
  '1;rm -rf /', '%2e%2e%2f', '1\u0000', '１', '2147483648', '99999999999', '', 1.5, -1, 0, 2147483648, NaN, Infinity,
  null, undefined, true, [], ['1'], {}, { toString: () => '../x' }];

test('parseSessionId accepts only positive integers up to INTEGER max', () => {
  assert.equal(parseSessionId(8), 8);
  assert.equal(parseSessionId('8'), 8);
  assert.equal(parseSessionId(2147483647), 2147483647);
  for (const value of BAD) assert.throws(() => parseSessionId(value), InvalidSessionIdError, String(value));
});

test('log paths for valid IDs are direct children of the sessions directory', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labtracker-paths-'));
  try {
    const files = new SessionLogFiles({ sessionsDir: dir });
    assert.equal(files.commandLogPath(8), path.join(dir, '8_commands.log'));
    assert.equal(files.eventLogPath('8'), path.join(dir, '8.log'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('every invalid ID is rejected before any file is touched; nothing is created anywhere', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'labtracker-traversal-'));
  const dir = path.join(root, 'sessions');
  fs.mkdirSync(dir);
  try {
    const files = new SessionLogFiles({ sessionsDir: dir });
    for (const value of BAD) {
      assert.throws(() => files.commandLogPath(value), InvalidSessionIdError);
      assert.throws(() => files.eventLogPath(value), InvalidSessionIdError);
    }
    assert.deepEqual(fs.readdirSync(root), ['sessions']);
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('read/append refuse paths outside the sessions directory (defence in depth)', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'labtracker-traversal-'));
  const dir = path.join(root, 'sessions');
  fs.mkdirSync(dir);
  try {
    const files = new SessionLogFiles({ sessionsDir: dir });
    for (const p of [path.join(root, 'x.log'), path.join(dir, 'sub', 'x.log'), dir, path.join(dir, '..', 'x.log')]) {
      assert.throws(() => files.appendLine(p, 'x'), InvalidSessionIdError);
      assert.throws(() => files.readIfExists(p), InvalidSessionIdError);
    }
    assert.deepEqual(fs.readdirSync(root), ['sessions']);
    files.appendLine(files.commandLogPath(8), 'ls');
    assert.equal(files.readIfExists(files.commandLogPath(8)), 'ls\n');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('async read/append (used by request handlers) refuse the same paths', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'labtracker-traversal-'));
  const dir = path.join(root, 'sessions');
  fs.mkdirSync(dir);
  try {
    const files = new SessionLogFiles({ sessionsDir: dir });
    for (const p of [path.join(root, 'x.log'), path.join(dir, 'sub', 'x.log'), dir, path.join(dir, '..', 'x.log')]) {
      await assert.rejects(files.appendLineAsync(p, 'x'), InvalidSessionIdError);
      await assert.rejects(files.readIfExistsAsync(p), InvalidSessionIdError);
    }
    assert.deepEqual(fs.readdirSync(root), ['sessions']);
    assert.equal(await files.readIfExistsAsync(files.commandLogPath(9)), '');
    await files.appendLineAsync(files.commandLogPath(9), 'ls');
    await files.appendLineAsync(files.commandLogPath(9), 'pwd');
    assert.equal(await files.readIfExistsAsync(files.commandLogPath(9)), 'ls\npwd\n');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
