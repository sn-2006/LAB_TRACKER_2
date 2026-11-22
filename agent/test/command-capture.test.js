'use strict';
// Command capture: adapters' record parsing, CommandMonitor (dedupe, redaction, cwd privacy, truncation),
// and the REAL Bash and PowerShell hooks (skipped when the shell is not available on this machine).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { BashShellAdapter, PowerShellAdapter, ShellAdapterFactory, findBash } = require('../src/shell');
const { CommandMonitor } = require('../src/command-monitor');
const { Redactor } = require('../src/redact');
const { relativeInside, toNativePath } = require('../src/paths');

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const bashLine = (cmd, { ms = 1795287609513, ec = 0, id = 1, cwd = '/home/s/ws' } = {}) => [ms, ec, id, b64(cwd), b64(cmd)].join('\t');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'labagent-cmd-'));
const bashAvailable = spawnSync(findBash(), ['--version'], { encoding: 'utf8' }).status === 0;
const psExe = process.platform === 'win32' ? 'powershell.exe' : 'pwsh';
const psAvailable = spawnSync(psExe, ['-NoProfile', '-Command', '1'], { encoding: 'utf8' }).status === 0;

test('adapter factory: PowerShell on Windows, Bash elsewhere, preference wins', () => {
  assert.equal(ShellAdapterFactory.createFor({ platform: 'win32' }).getShellType(), 'powershell');
  assert.equal(ShellAdapterFactory.createFor({ platform: 'linux' }).getShellType(), 'bash');
  assert.equal(ShellAdapterFactory.createFor({ platform: 'win32', preference: 'bash' }).getShellType(), 'bash');
  const spec = new BashShellAdapter({ executable: 'bash' }).buildLaunchSpec('/ws', 'C:\\data\\spool');
  assert.deepEqual([spec.args[0], spec.args[2], spec.env.LAB_CMD_SPOOL, spec.cwd], ['--rcfile', '-i', 'C:/data/spool', '/ws']);
  assert.ok(!Object.keys(spec.env).some((k) => /TOKEN|PASSWORD/i.test(k) && k.startsWith('LAB_')));
  const ps = new PowerShellAdapter().buildLaunchSpec('C:\\ws', 'C:\\s');
  assert.deepEqual(ps.args.slice(0, 5), ['-NoLogo', '-NoExit', '-ExecutionPolicy', 'Bypass', '-File']);
});

test('Bash records parse exactly (quotes, $, unicode, newlines); malformed lines are ignored', () => {
  const a = new BashShellAdapter({ executable: 'bash' });
  const text = `echo "it's $HOME" 'x\\y' été ✓\nsecond`;
  const r = a.parseRecord(bashLine(text, { ec: 127, id: 42 }));
  assert.deepEqual([r.command, r.exitCode, r.historyId, r.cwd, r.shell], [text, 127, 42, '/home/s/ws', 'bash']);
  assert.equal(r.time.getTime(), 1795287609513);
  for (const bad of ['', 'x\ty', bashLine('x').replace(/^\d+/, 'abc'), [1795287609513, 0, 1, b64('/'), ''].join('\t')]) assert.equal(a.parseRecord(bad), null);
});

test('PowerShell records parse; exit status is best effort', () => {
  const a = new PowerShellAdapter();
  const rec = (o) => JSON.stringify({ t: '2026-11-22T10:00:00.000Z', ok: true, ec: null, id: 3, cwd: 'C:\\ws', cmd: 'Get-ChildItem', ...o });
  assert.deepEqual([a.parseRecord(rec()).exitCode, a.parseRecord(rec({ ok: false })).exitCode, a.parseRecord(rec({ ok: false, ec: 2 })).exitCode], [0, 1, 2]);
  assert.equal(a.parseRecord(rec({ ok: true, ec: 5 })).exitCode, 0, 'stale LASTEXITCODE ignored on success');
  assert.equal(a.parseRecord('\uFEFF' + rec()).command, 'Get-ChildItem');
  for (const bad of ['{', '{}', rec({ cmd: '' }), rec({ id: 'x' })]) assert.equal(a.parseRecord(bad), null);
});

test('paths: Git Bash forms become native; cwd relative to the workspace or null outside', () => {
  assert.equal(toNativePath('/c/Users/a/ws', 'win32'), 'C:\\Users\\a\\ws');
  assert.equal(toNativePath('/cygdrive/d/x', 'win32'), 'D:\\x');
  assert.equal(toNativePath('/c/x', 'linux'), '/c/x');
  assert.equal(relativeInside('C:\\Users\\a\\ws', '/c/Users/a/ws/src/lib', 'win32'), 'src/lib');
  assert.equal(relativeInside('C:\\Users\\a\\WS', 'c:\\users\\a\\ws', 'win32'), '.');
  assert.equal(relativeInside('/home/s/ws', '/home/s/ws/a', 'linux'), 'a');
  assert.equal(relativeInside('/home/s/ws', '/home/s', 'linux'), null);
  assert.equal(relativeInside('/home/s/ws', '/home/s/ws2', 'linux'), null);
});

test('CommandMonitor: tails the spool, drops repeated history ids, redacts, hides outside paths, truncates', () => {
  const dir = tmp();
  try {
    const spool = path.join(dir, 'spool');
    const ws = path.join(dir, 'ws');
    const out = [];
    const m = new CommandMonitor({ adapter: new BashShellAdapter({ executable: 'bash' }), redactor: new Redactor(), spoolPath: spool, workspace: ws,
      emit: (record, redaction, opts) => out.push({ record, redaction, opts }), pollMs: 60000 });
    m.start();
    fs.appendFileSync(spool, `${bashLine('ls', { id: 1, cwd: ws })}\n${bashLine('ls', { id: 1, cwd: ws })}\n`);
    fs.appendFileSync(spool, `${bashLine('mysql -psecret db', { id: 2, cwd: path.join(ws, 'src') })}\n`);
    fs.appendFileSync(spool, `${bashLine('cat notes', { id: 3, cwd: os.homedir() })}\nnot a record\n`);
    fs.appendFileSync(spool, bashLine('x'.repeat(20000), { id: 4, cwd: ws })); // no newline yet: partial
    assert.equal(m.drain(), 3);
    assert.deepEqual(out.map((o) => o.record.cwd), ['.', 'src', '<outside workspace>']);
    assert.deepEqual([out[1].redaction.text, out[1].redaction.redacted], ['mysql -p*** db', true]);
    assert.equal(m.badLines, 1);
    fs.appendFileSync(spool, '\n');
    assert.equal(m.stop(), 1, 'final drain picks up the completed line');
    assert.deepEqual([out[3].record.command.length, out[3].opts.truncated], [16384, true]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('REAL Bash hook: one record per command, exact text and exit codes, no empty-Enter or history-file duplicates', { skip: !bashAvailable && 'bash not available' }, () => {
  const dir = tmp();
  try {
    const home = path.join(dir, 'home');
    fs.mkdirSync(home);
    fs.writeFileSync(path.join(home, '.bash_history'), 'old_command_from_previous_session\n');
    const spool = path.join(dir, 'spool');
    const spec = new BashShellAdapter().buildLaunchSpec(dir, spool);
    const input = 'echo hi\n\n\nls "a b" \'$x\'\nfalse\necho "été ✓"\nread -s SECRET\nmy-typed-secret\necho done\n';
    const r = spawnSync(spec.command, spec.args, { cwd: dir, input, encoding: 'utf8', env: { ...spec.env, HOME: home, HISTFILE: path.join(home, '.bash_history') } });
    assert.equal(r.error, undefined);
    const a = new BashShellAdapter();
    const recs = fs.readFileSync(spool, 'utf8').trim().split('\n').map((l) => a.parseRecord(l));
    assert.deepEqual(recs.map((x) => x.command), ['echo hi', 'ls "a b" \'$x\'', 'false', 'echo "été ✓"', 'read -s SECRET', 'echo done']);
    assert.deepEqual(recs.map((x) => x.exitCode).slice(0, 3), [0, 2, 1]);
    assert.ok(!fs.readFileSync(spool, 'utf8').includes(b64('my-typed-secret')), 'input typed at a prompt is not captured');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('REAL PowerShell hook: JSON record per new history entry, UTF-8, exact text, no duplicate on repeated prompt', { skip: !psAvailable && 'PowerShell not available' }, () => {
  const dir = tmp();
  try {
    const spool = path.join(dir, 'spool');
    const hook = path.join(__dirname, '..', 'src', 'shell', 'powershell-hook.ps1');
    const script = path.join(dir, 'drive.ps1');
    // BOM: Windows PowerShell 5.1 reads BOM-less .ps1 files as ANSI (affects this driver only, not typed input).
    fs.writeFileSync(script, '﻿' + [
      `. '${hook}'`,
      '$now = Get-Date',
      `Add-History -InputObject ([pscustomobject]@{ CommandLine = 'Get-ChildItem "a b" $x'; ExecutionStatus = 'Completed'; StartExecutionTime = $now; EndExecutionTime = $now })`,
      '$null = prompt', '$null = prompt',
      `Add-History -InputObject ([pscustomobject]@{ CommandLine = 'Write-Output "été ✓"'; ExecutionStatus = 'Completed'; StartExecutionTime = $now; EndExecutionTime = $now })`,
      '$null = prompt',
    ].join('\r\n'), 'utf8');
    const r = spawnSync(psExe, ['-NoProfile', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-File', script], { encoding: 'utf8', env: { ...process.env, LAB_CMD_SPOOL: spool } });
    assert.equal(r.status, 0, r.stderr);
    const a = new PowerShellAdapter();
    const recs = fs.readFileSync(spool, 'utf8').trim().split('\n').map((l) => a.parseRecord(l));
    assert.deepEqual(recs.map((x) => x.command), ['Get-ChildItem "a b" $x', 'Write-Output "été ✓"']);
    assert.ok(recs.every((x) => x.shell === 'powershell' && x.exitCode === 0));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
