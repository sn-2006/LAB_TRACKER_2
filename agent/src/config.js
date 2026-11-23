'use strict';
// Agent configuration (design class: AgentConfig). Sources, in priority order:
//   command-line flags  >  environment (LAB_BACKEND_URL)  >  <repo>/.env (LAB_BACKEND_URL only)  >  defaults
// The repository .env is only read for LAB_BACKEND_URL; no other value from it is used or printed.
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SHELLS = ['bash', 'powershell'];
const SAFE_LOGIN_ID = /^[A-Za-z0-9._-]{1,64}$/;

class ConfigError extends Error {
  constructor(message) { super(message); this.name = 'ConfigError'; }
}

function parseArgs(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new ConfigError(`Unexpected argument: ${a}`);
    const eq = a.indexOf('=');
    if (eq !== -1) { flags[a.slice(2, eq)] = a.slice(eq + 1); continue; }
    const name = a.slice(2);
    if (['help', 'version'].includes(name)) { flags[name] = true; continue; }
    if (i + 1 >= argv.length) throw new ConfigError(`--${name} needs a value`);
    flags[name] = argv[++i];
  }
  return flags;
}

// Reads one key from a dotenv-style file without interpreting anything else.
function readDotenvValue(file, key) {
  if (!fs.existsSync(file)) return undefined;
  // TD-47: tolerates a BOM, `export KEY=...`, spaces around `=`, quotes and an inline ` # comment`.
  const re = new RegExp(`^(?:export\\s+)?${key}\\s*=\\s*(.*)$`);
  for (const raw of fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
    const m = re.exec(raw.trim());
    if (!m) continue;
    let v = m[1].trim();
    const quote = v[0];
    if ((quote === '"' || quote === "'") && v.indexOf(quote, 1) > 0) v = v.slice(1, v.indexOf(quote, 1));
    else v = v.replace(/\s+#.*$/, '').trim();
    return v;
  }
  return undefined;
}

function defaultDataDir({ platform, env, homedir }) {
  if (platform === 'win32') {
    const base = env.LOCALAPPDATA || path.join(homedir, 'AppData', 'Local');
    return path.join(base, 'LabAgent');
  }
  return path.join(homedir, '.lab-agent');
}

function validateBackendUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new ConfigError('Backend URL is not a valid URL (use --backend http://<teacher-ip>:3001)'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new ConfigError('Backend URL must start with http:// or https://');
  if (url.username || url.password) throw new ConfigError('Backend URL must not contain credentials');
  return url.origin;
}

// The workspace may not be a filesystem/drive root or the user's home directory itself (FR-SA-08).
function assertWorkspaceAllowed(workspace, { homedir, dataDir }) {
  const ws = path.resolve(workspace);
  const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (same(ws, path.parse(ws).root)) throw new ConfigError('The workspace must not be a filesystem or drive root');
  if (same(ws, path.resolve(homedir))) throw new ConfigError('The workspace must not be your home directory itself');
  const rel = path.relative(path.resolve(dataDir), ws);
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) throw new ConfigError('The workspace must not be inside the agent data directory');
  return ws;
}

class AgentConfig {
  constructor(fields) { Object.assign(this, fields); Object.freeze(this); }

  static fromEnvAndArgs({ argv = [], env = process.env, cwd = process.cwd(), platform = process.platform, homedir = os.homedir(),
    username = safeUsername() } = {}) {
    const flags = parseArgs(argv);
    const known = ['backend', 'workspace', 'data-dir', 'shell', 'login-id', 'lab', 'help', 'version'];
    for (const k of Object.keys(flags)) if (!known.includes(k)) throw new ConfigError(`Unknown option --${k}`);

    const backendRaw = flags.backend || env.LAB_BACKEND_URL || readDotenvValue(path.join(REPO_ROOT, '.env'), 'LAB_BACKEND_URL') || 'http://localhost:3001';
    const shell = flags.shell || null;
    if (shell !== null && !SHELLS.includes(shell)) throw new ConfigError('--shell must be bash or powershell');
    const loginId = flags['login-id'] || username || null;
    let labId = null;
    if (flags.lab !== undefined) {
      if (!/^[1-9]d{0,8}$/.test(String(flags.lab))) throw new ConfigError('--lab must be a laboratory number, e.g. --lab 2');
      labId = Number(flags.lab);
    }

    return new AgentConfig({
      help: flags.help === true,
      version: flags.version === true,
      backendUrl: validateBackendUrl(backendRaw),
      defaultLoginId: loginId,
      labId,
      workspaceOverride: flags.workspace ? path.resolve(cwd, flags.workspace) : null,
      workspaceBase: path.join(cwd, 'lab_users'),
      dataDir: path.resolve(cwd, flags['data-dir'] || defaultDataDir({ platform, env, homedir })),
      shellPreference: shell,
      platform,
      homedir,
    });
  }

  // Default workspace: <cwd>/lab_users/<login_id>/ (existing convention). Login IDs that are unsafe as a
  // directory name require --workspace.
  resolveWorkspace(loginId) {
    let ws = this.workspaceOverride;
    if (!ws) {
      if (!SAFE_LOGIN_ID.test(loginId)) throw new ConfigError('This login ID cannot be used as a folder name: pass --workspace <dir>');
      ws = path.join(this.workspaceBase, loginId);
    }
    return assertWorkspaceAllowed(ws, { homedir: this.homedir, dataDir: this.dataDir });
  }
}

function safeUsername() {
  try { return os.userInfo().username; } catch { return null; }
}

const USAGE = `Usage: lab-agent [options]

  --backend <url>      Teacher laptop backend, e.g. http://192.168.1.20:3001
                       (default: LAB_BACKEND_URL, then the repository .env, then http://localhost:3001)
  --login-id <id>      Default login ID offered at the prompt (default: your OS user name)
  --lab <number>       Laboratory to join when several laboratories run at the same time
                       (default: chosen from your subject enrolment, otherwise you are asked)
  --workspace <dir>    Folder whose files are monitored (default: ./lab_users/<login-id>)
  --shell <name>       bash or powershell (default: PowerShell on Windows, Bash elsewhere)
  --data-dir <dir>     Local queue and state (default: ~/.lab-agent or %LOCALAPPDATA%\\LabAgent)
  --help, --version
`;

module.exports = { AgentConfig, ConfigError, assertWorkspaceAllowed, parseArgs, readDotenvValue, validateBackendUrl, USAGE };
