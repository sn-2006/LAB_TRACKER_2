'use strict';
// Path helpers shared by the monitors (monitoring-agent-design §10: Git Bash path forms, POSIX output).
const path = require('path');

// Git Bash / Cygwin / WSL-style "/c/Users/x" or "/cygdrive/c/Users/x" -> "C:\Users\x" on Windows.
function toNativePath(p, platform = process.platform) {
  if (platform !== 'win32' || typeof p !== 'string') return p;
  const m = /^\/(?:cygdrive\/|mnt\/)?([a-zA-Z])(\/.*)?$/.exec(p);
  if (m) return `${m[1].toUpperCase()}:${(m[2] || '/').replace(/\//g, '\\')}`;
  return p;
}

// Workspace-relative POSIX path of `target`, '.' for the workspace itself, or null when outside it.
function relativeInside(workspace, target, platform = process.platform) {
  const impl = platform === 'win32' ? path.win32 : path.posix;
  const ws = impl.resolve(toNativePath(workspace, platform));
  const t = impl.resolve(toNativePath(target, platform));
  const rel = impl.relative(platform === 'win32' ? ws.toLowerCase() : ws, platform === 'win32' ? t.toLowerCase() : t);
  if (rel.startsWith('..') || impl.isAbsolute(rel)) return null;
  if (rel === '') return '.';
  // Use the original casing of the target for the relative part.
  return impl.relative(ws, t).split(impl.sep).join('/');
}

// CP-10: inside WSL, a workspace on a Windows drive (/mnt/<drive>/...) only sees Windows-side edits through the
// periodic scan (no inotify events across the 9P mount). Returns the warning text, or null.
function wslDriveMountWarning(workspace, { platform = process.platform, env = process.env, procVersion } = {}) {
  if (platform !== 'linux' || typeof workspace !== 'string') return null;
  let isWsl = Boolean(env.WSL_DISTRO_NAME || env.WSL_INTEROP);
  if (!isWsl) {
    let text = procVersion;
    if (text === undefined) { try { text = require('fs').readFileSync('/proc/version', 'utf8'); } catch { text = ''; } }
    isWsl = /microsoft/i.test(text);
  }
  if (!isWsl || !/^\/mnt\/[a-zA-Z](\/|$)/.test(path.posix.resolve(workspace))) return null;
  return 'Note: this workspace is on a Windows drive inside WSL. Changes made from Windows programs are detected only by the '
    + 'periodic scan (every few seconds). For faster detection, use a folder in the Linux file system (e.g. ~/lab).';
}

module.exports = { toNativePath, relativeInside, wslDriveMountWarning };
