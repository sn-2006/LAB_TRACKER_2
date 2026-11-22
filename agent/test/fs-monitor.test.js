'use strict';
// Filesystem monitor (FR-FM-01..09) on a temporary workspace: baseline, create/modify/delete, touch,
// rename, binary, hash limit, excludes, symlinks, restart without re-reporting, file limit, metadata only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { FileSystemMonitor, FileStateStore } = require('../src/fs-monitor');

function setup(opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'labagent-fs-'));
  const ws = path.join(root, 'ws');
  const data = path.join(root, 'data');
  fs.mkdirSync(ws);
  const events = [];
  const make = (o = {}) => new FileSystemMonitor({
    workspace: ws, excludePaths: [data], stateStore: new FileStateStore({ file: path.join(data, 'files.json') }),
    emit: (kind, payload) => events.push({ kind, ...payload }), scanIntervalMs: 60000, watch: () => { throw new Error('no watch in tests'); }, ...opts, ...o,
  });
  const w = (rel, content) => { fs.mkdirSync(path.dirname(path.join(ws, rel)), { recursive: true }); fs.writeFileSync(path.join(ws, rel), content); };
  const take = () => events.splice(0).filter((e) => e.kind === 'file').map((e) => `${e.type}:${e.path}`).sort();
  return { root, ws, data, events, make, w, take, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('first start reports existing files as baseline; later changes as created/modified/deleted', async () => {
  const s = setup();
  try {
    s.w('main.c', 'int main(){}');
    s.w('src/util.c', 'x');
    const m = s.make();
    await m.start();
    assert.deepEqual(s.take(), ['baseline:main.c', 'baseline:src/util.c']);
    s.w('new.txt', 'hello');
    fs.writeFileSync(path.join(s.ws, 'main.c'), 'int main(){return 1;}');
    fs.rmSync(path.join(s.ws, 'src/util.c'));
    await m.scanNow();
    assert.deepEqual(s.take(), ['created:new.txt', 'deleted:src/util.c', 'modified:main.c']);
    await m.scanNow();
    assert.deepEqual(s.take(), [], 'no change -> no event');
    await m.stop();
  } finally { s.cleanup(); }
});

test('events carry metadata only: path (POSIX), size, sha256, binary — never content', async () => {
  const s = setup();
  try {
    const m = s.make();
    await m.start();
    s.w('dir/secret notes.txt', 'very private text');
    s.w('img.bin', Buffer.from([0x89, 0x50, 0x00, 0x01]));
    await m.scanNow();
    const files = s.events.filter((e) => e.kind === 'file');
    const txt = files.find((e) => e.path === 'dir/secret notes.txt');
    assert.deepEqual([txt.size, txt.binary, txt.sha256.length], [17, false, 64]);
    assert.equal(files.find((e) => e.path === 'img.bin').binary, true);
    assert.ok(!JSON.stringify(s.events).includes('very private text'), 'content never in an event');
    await m.stop();
  } finally { s.cleanup(); }
});

test('touch without content change and an editor-style atomic save are handled from final states', async () => {
  const s = setup();
  try {
    s.w('a.txt', 'same');
    const m = s.make();
    await m.start();
    s.take();
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(s.ws, 'a.txt'), future, future);
    await m.scanNow();
    assert.deepEqual(s.take(), [], 'mtime-only change is not a modification');
    fs.writeFileSync(path.join(s.ws, 'a.txt.tmp'), 'changed');
    fs.renameSync(path.join(s.ws, 'a.txt.tmp'), path.join(s.ws, 'a.txt'));
    await m.scanNow();
    assert.deepEqual(s.take(), ['modified:a.txt']);
    await m.stop();
  } finally { s.cleanup(); }
});

test('restart with persisted state: no baseline storm, offline changes are reported once', async () => {
  const s = setup();
  try {
    s.w('a.txt', '1');
    s.w('b.txt', '2');
    const m1 = s.make();
    await m1.start();
    await m1.stop();
    s.take();
    s.w('c.txt', '3');                  // changed while the agent was not running
    fs.rmSync(path.join(s.ws, 'b.txt'));
    const m2 = s.make();
    const { restarted } = await m2.start();
    assert.equal(restarted, true);
    assert.deepEqual(s.take(), ['created:c.txt', 'deleted:b.txt']);
    await m2.stop();
  } finally { s.cleanup(); }
});

test('.git, node_modules, the agent data dir and symbolic links are not monitored; dot-files are', async () => {
  const s = setup();
  try {
    s.w('.git/config', 'x');
    s.w('node_modules/m/index.js', 'x');
    s.w('.hidden', 'x');
    const insideData = path.join(s.ws, 'agentdata');
    fs.mkdirSync(insideData);
    fs.writeFileSync(path.join(insideData, 'queue.jsonl'), 'x');
    const outside = path.join(s.root, 'outside.txt');
    fs.writeFileSync(outside, 'outside the workspace');
    let linked = true;
    try { fs.symlinkSync(outside, path.join(s.ws, 'link.txt')); } catch { linked = false; }
    const m = s.make({ excludePaths: [s.data, insideData] });
    await m.start();
    // Exactly one file: a followed link.txt (created when the OS allows symlinks) would appear here too.
    assert.deepEqual(s.take(), ['baseline:.hidden'], linked ? 'symlink not followed' : 'symlinks unavailable here');
    await m.stop();
  } finally { s.cleanup(); }
});

test('files over the hash limit get metadata only; the file limit produces one monitor.gap', async () => {
  const s = setup();
  try {
    s.w('big.dat', Buffer.alloc(2048, 1));
    for (let i = 0; i < 5; i++) s.w(`f${i}.txt`, String(i));
    const m = s.make({ hashMaxBytes: 1024, maxFiles: 3 });
    await m.start();
    const files = s.events.filter((e) => e.kind === 'file');
    assert.equal(files.length, 3);
    const big = files.find((e) => e.path === 'big.dat');
    if (big) assert.deepEqual([big.sha256, big.hashSkipped, big.size], [null, true, 2048]);
    const limitGaps = () => s.events.filter((e) => e.kind === 'gap' && e.reason === 'file_limit_exceeded');
    assert.equal(limitGaps().length, 1);
    await m.scanNow();
    assert.equal(limitGaps().length, 1, 'reported once');
    await m.stop();
  } finally { s.cleanup(); }
});

test('watch unavailable -> monitor.gap and scan-only mode; a working watch triggers a debounced scan', async () => {
  const s = setup();
  try {
    const m1 = s.make();
    await m1.start();
    assert.ok(s.events.some((e) => e.kind === 'gap' && e.reason === 'watch_unavailable'));
    await m1.stop();
    s.events.length = 0;
    const m2 = s.make({ watch: fs.watch, debounceMs: 50 });
    await m2.start();
    s.w('watched.txt', 'x');
    await new Promise((r) => setTimeout(r, 600));
    const supported = !s.events.some((e) => e.kind === 'gap');
    if (supported) assert.ok(s.events.some((e) => e.kind === 'file' && e.path === 'watched.txt'), 'debounced scan after watch hint');
    await m2.stop();
  } finally { s.cleanup(); }
});
