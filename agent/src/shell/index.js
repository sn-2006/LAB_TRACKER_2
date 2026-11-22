'use strict';
// Shell adapters (design: ShellAdapter <<adapter target>>, BashShellAdapter, PowerShellAdapter,
// ShellAdapterFactory <<factory method>>, ShellProcess; pat-adapter.puml, pat-factory-method.puml).
// An adapter knows how to launch its shell with the capture hook and how to parse the hook's records into
// CommandRecord { time, exitCode, historyId, cwd, command, shell }.
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const HOOK_DIR = __dirname;

class ShellAdapter {
  getShellType() { throw new Error('not implemented'); }
  buildLaunchSpec() { throw new Error('not implemented'); }
  parseRecord() { throw new Error('not implemented'); }
}

function shellEnv(spoolPath, base = process.env) {
  // The shell inherits the student's environment plus the spool location. The agent's token and the
  // password are never in the environment.
  return { ...base, LAB_CMD_SPOOL: spoolPath, LAB_AGENT: '1' };
}

class BashShellAdapter extends ShellAdapter {
  #executable;
  #hook;

  constructor({ executable = findBash(), hookScriptPath = path.join(HOOK_DIR, 'bash-hook.sh') } = {}) {
    super();
    this.#executable = executable;
    this.#hook = hookScriptPath;
  }

  getShellType() { return 'bash'; }

  buildLaunchSpec(workspace, spoolPath) {
    const slash = (p) => p.replace(/\\/g, '/'); // Git Bash accepts C:/... paths
    return { command: this.#executable, args: ['--rcfile', slash(this.#hook), '-i'], cwd: workspace, env: shellEnv(slash(spoolPath)) };
  }

  // "<ms>\t<exit>\t<history>\t<b64 cwd>\t<b64 cmd>"
  parseRecord(line) {
    const parts = String(line).replace(/\r$/, '').split('\t');
    if (parts.length !== 5) return null;
    const [ms, ec, id, b64cwd, b64cmd] = parts;
    if (!/^\d{10,16}$/.test(ms) || !/^-?\d{1,10}$/.test(ec) || !/^\d{1,10}$/.test(id)) return null;
    const decode = (s) => Buffer.from(s, 'base64').toString('utf8');
    const command = decode(b64cmd);
    if (!command) return null;
    return { time: new Date(Number(ms)), exitCode: Number(ec), historyId: Number(id), cwd: decode(b64cwd), command, shell: 'bash' };
  }
}

class PowerShellAdapter extends ShellAdapter {
  #executable;
  #hook;

  constructor({ executable = process.platform === 'win32' ? 'powershell.exe' : 'pwsh', hookScriptPath = path.join(HOOK_DIR, 'powershell-hook.ps1') } = {}) {
    super();
    this.#executable = executable;
    this.#hook = hookScriptPath;
  }

  getShellType() { return 'powershell'; }

  buildLaunchSpec(workspace, spoolPath) {
    return {
      command: this.#executable,
      args: ['-NoLogo', '-NoExit', '-ExecutionPolicy', 'Bypass', '-File', this.#hook],
      cwd: workspace,
      env: shellEnv(spoolPath),
    };
  }

  // {"t","ok","ec","id","cwd","cmd"}. Exit status: best effort. A failed cmdlet ($? false) without a native
  // exit code counts as 1; LASTEXITCODE is only trusted when the line failed (it persists between commands).
  parseRecord(line) {
    let r;
    try { r = JSON.parse(String(line).replace(/^\uFEFF/, '')); } catch { return null; }
    if (!r || typeof r.cmd !== 'string' || !r.cmd || !Number.isSafeInteger(r.id)) return null;
    const time = new Date(r.t);
    const exitCode = r.ok === true ? 0 : (Number.isSafeInteger(r.ec) && r.ec !== 0 ? r.ec : 1);
    return { time: Number.isNaN(time.getTime()) ? undefined : time, exitCode, historyId: r.id, cwd: typeof r.cwd === 'string' ? r.cwd : '', command: r.cmd, shell: 'powershell' };
  }
}

function findBash({ platform = process.platform, exists = fs.existsSync, env = process.env } = {}) {
  if (env.LAB_AGENT_BASH) return env.LAB_AGENT_BASH;
  if (platform !== 'win32') return exists('/bin/bash') ? '/bin/bash' : 'bash';
  // Prefer Git Bash: a bare "bash" on Windows may resolve to WSL's launcher.
  for (const p of ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe']) if (exists(p)) return p;
  return 'bash';
}

// Factory Method: chooses the adapter for the platform and the optional preference.
class ShellAdapterFactory {
  static createFor({ platform = process.platform, preference = null } = {}) {
    const type = preference || (platform === 'win32' ? 'powershell' : 'bash');
    if (type === 'powershell') return new PowerShellAdapter();
    if (type === 'bash') return new BashShellAdapter();
    throw new Error(`Unsupported shell: ${type}`);
  }
}

// The student's interactive shell, a child of the agent sharing its terminal (design: ShellProcess).
// Not detached: an interactive shell must stay in the terminal's foreground process group.
class ShellProcess {
  #child = null;
  #exited = null;
  #spawn;

  constructor({ spawnImpl = spawn } = {}) { this.#spawn = spawnImpl; }

  get running() { return this.#child !== null && this.#child.exitCode === null && this.#child.signalCode === null; }
  get pid() { return this.#child ? this.#child.pid : null; }

  spawn(spec) {
    this.#child = this.#spawn(spec.command, spec.args, { cwd: spec.cwd, env: spec.env, stdio: spec.stdio || 'inherit', windowsHide: false });
    this.#exited = new Promise((resolve) => {
      this.#child.once('exit', (code, signal) => resolve({ code, signal }));
      this.#child.once('error', (error) => resolve({ code: null, signal: null, error }));
    });
    return this.#child;
  }

  onExit(listener) { if (this.#exited) this.#exited.then(listener); }
  get exited() { return this.#exited; }

  // Terminates the shell and its children (FR-PC-11): Windows taskkill /T /F; elsewhere SIGHUP (Bash
  // passes it to its jobs), then SIGKILL after killAfterMs.
  async terminateTree({ killAfterMs = 2000 } = {}) {
    if (!this.running) return;
    const pid = this.#child.pid;
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
      try { this.#child.kill('SIGHUP'); } catch { /* already gone */ }
    }
    const timeout = new Promise((r) => { const t = setTimeout(r, killAfterMs); if (t.unref) t.unref(); });
    await Promise.race([this.#exited, timeout]);
    if (this.running) { try { this.#child.kill('SIGKILL'); } catch { /* ignore */ } }
    await Promise.race([this.#exited, new Promise((r) => setTimeout(r, 500))]);
  }
}

module.exports = { ShellAdapter, BashShellAdapter, PowerShellAdapter, ShellAdapterFactory, ShellProcess, findBash, shellEnv };
