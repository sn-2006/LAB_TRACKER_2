'use strict';
// Filesystem monitoring (design classes: FileSystemMonitor, FileStateStore; seq-05; FR-FM-01..09).
// - Scope: exactly one workspace directory. Symbolic links are not followed (they could point outside it).
// - Scan = source of truth: every scanIntervalMs, plus a debounced scan after any fs.watch hint.
//   Per file: lstat (size, mtime); SHA-256 only when size or mtime changed; diff against persisted state.
// - Excluded: .git/, node_modules/, the agent data directory; files over hashMaxBytes get metadata only.
// - First scan of a participation: existing files are reported as `baseline`, not `created` (FR-FM-04).
//   The state is persisted, so a restart does not report unchanged files again (FR-FM-05).
// - METADATA ONLY: path, size, SHA-256, binary flag. File contents are never read into an event or sent
//   (Phase 7 privacy rule); content is read only to compute the hash and to detect binary files.
// - Impairments (watch unavailable, file limit, unreadable workspace) produce `monitor.gap` events (FR-FM-07/08).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { EXCLUDED_DIR_NAMES } = require('./constants');

class FileStateStore {
  #file;
  #entries = new Map();
  #loaded = false;

  constructor({ file }) { this.#file = file; }

  // Returns true when a previous state existed (restart within the same participation).
  load() {
    if (!fs.existsSync(this.#file)) return false;
    try {
      const data = JSON.parse(fs.readFileSync(this.#file, 'utf8'));
      this.#entries = new Map(Object.entries(data.files || {}));
      this.#loaded = true;
      return true;
    } catch {
      this.#entries = new Map();
      return false; // unreadable state => treated as first scan (baseline)
    }
  }

  save() {
    const tmp = `${this.#file}.tmp`;
    fs.mkdirSync(path.dirname(this.#file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, files: Object.fromEntries(this.#entries) }), { mode: 0o600 });
    fs.renameSync(tmp, this.#file);
  }

  get loaded() { return this.#loaded; }
  get(rel) { return this.#entries.get(rel); }
  set(rel, entry) { this.#entries.set(rel, entry); }
  remove(rel) { this.#entries.delete(rel); }
  keys() { return [...this.#entries.keys()]; }
}

function hashFile(file, sniffBytes) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    let binary = false;
    let seen = 0;
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => {
      if (!binary && seen < sniffBytes) binary = chunk.subarray(0, sniffBytes - seen).includes(0);
      seen += chunk.length;
      hash.update(chunk);
    });
    stream.on('error', reject);
    stream.on('end', () => resolve({ sha256: hash.digest('hex'), binary }));
  });
}

class FileSystemMonitor {
  #ws;
  #excluded;
  #store;
  #emit;
  #scanMs;
  #debounceMs;
  #maxFiles;
  #hashMax;
  #sniff;
  #watch;
  #timer = null;
  #debounce = null;
  #watcher = null;
  #scanning = null;
  #rescan = false;
  #limitReported = false;
  #stopped = false;

  // emit(kind, payload): kind 'file' with a change, or 'gap' with { reason, from, to }
  constructor({ workspace, excludePaths = [], stateStore, emit, scanIntervalMs = 5000, debounceMs = 500,
    maxFiles = 10000, hashMaxBytes = 5 * 1024 * 1024, sniffBytes = 8192, watch = fs.watch }) {
    this.#ws = path.resolve(workspace);
    this.#excluded = excludePaths.map((p) => path.resolve(p));
    this.#store = stateStore;
    this.#emit = emit;
    this.#scanMs = scanIntervalMs;
    this.#debounceMs = debounceMs;
    this.#maxFiles = maxFiles;
    this.#hashMax = hashMaxBytes;
    this.#sniff = sniffBytes;
    this.#watch = watch;
  }

  async start() {
    const restarted = this.#store.load();
    await this.scanNow({ baseline: !restarted });
    this.#timer = setInterval(() => { this.scanNow().catch(() => {}); }, this.#scanMs);
    if (typeof this.#timer.unref === 'function') this.#timer.unref();
    try {
      this.#watcher = this.#watch(this.#ws, { recursive: true }, () => this.#hint());
      this.#watcher.on('error', () => this.#watchUnavailable());
    } catch {
      this.#watchUnavailable();
    }
    return { restarted };
  }

  #watchUnavailable() {
    if (this.#watcher) { try { this.#watcher.close(); } catch { /* ignore */ } }
    this.#watcher = null;
    const at = new Date().toISOString();
    this.#emit('gap', { reason: 'watch_unavailable', from: at, to: at }); // scan-only mode continues
  }

  #hint() {
    if (this.#stopped) return;
    clearTimeout(this.#debounce);
    this.#debounce = setTimeout(() => { this.scanNow().catch(() => {}); }, this.#debounceMs);
    if (typeof this.#debounce.unref === 'function') this.#debounce.unref();
  }

  #isExcluded(full, name) {
    if (EXCLUDED_DIR_NAMES.includes(name)) return true;
    return this.#excluded.some((ex) => full === ex || full.startsWith(ex + path.sep));
  }

  // Walks the workspace; returns Map(rel -> { full, size, mtimeMs }) and whether the file limit was hit.
  #walk() {
    const files = new Map();
    let limitHit = false;
    const stack = [this.#ws];
    while (stack.length > 0) {
      const dir = stack.pop();
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isSymbolicLink()) continue; // never follow links out of the workspace
        if (e.isDirectory()) { if (!this.#isExcluded(full, e.name)) stack.push(full); continue; }
        if (!e.isFile()) continue;
        if (files.size >= this.#maxFiles) { limitHit = true; continue; }
        let st;
        try { st = fs.lstatSync(full); } catch { continue; }
        files.set(path.relative(this.#ws, full).split(path.sep).join('/'), { full, size: st.size, mtimeMs: st.mtimeMs });
      }
    }
    return { files, limitHit };
  }

  // Runs one scan (serialised; a request during a scan triggers one more scan afterwards).
  async scanNow({ baseline = false } = {}) {
    if (this.#scanning) { this.#rescan = true; return this.#scanning; }
    this.#scanning = this.#scan(baseline).finally(() => { this.#scanning = null; });
    const changes = await this.#scanning;
    if (this.#rescan && !this.#stopped) { this.#rescan = false; return [...changes, ...(await this.scanNow())]; }
    return changes;
  }

  async #scan(baseline) {
    if (!fs.existsSync(this.#ws)) {
      const at = new Date().toISOString();
      this.#emit('gap', { reason: 'workspace_missing', from: at, to: at });
      return [];
    }
    const { files, limitHit } = this.#walk();
    if (limitHit && !this.#limitReported) {
      this.#limitReported = true;
      const at = new Date().toISOString();
      this.#emit('gap', { reason: 'file_limit_exceeded', from: at, to: at });
    }
    const changes = [];
    for (const [rel, cur] of files) {
      const prev = this.#store.get(rel);
      if (prev && prev.size === cur.size && prev.mtimeMs === cur.mtimeMs) continue;
      let sha256 = null;
      let binary = false;
      const hashSkipped = cur.size > this.#hashMax;
      if (!hashSkipped) {
        try { ({ sha256, binary } = await hashFile(cur.full, this.#sniff)); } catch { continue; } // vanished / locked: next scan
      }
      const entry = { size: cur.size, mtimeMs: cur.mtimeMs, sha256, binary };
      this.#store.set(rel, entry);
      if (prev && prev.sha256 && sha256 && prev.sha256 === sha256 && prev.size === cur.size) continue; // touched only
      const type = prev ? 'modified' : (baseline ? 'baseline' : 'created');
      changes.push({ type, path: rel, size: cur.size, sha256, binary, hashSkipped });
    }
    for (const rel of this.#store.keys()) {
      if (files.has(rel)) continue;
      if (limitHit) continue; // unknown whether it still exists
      changes.push({ type: 'deleted', path: rel, sha256: this.#store.get(rel).sha256 || null });
      this.#store.remove(rel);
    }
    for (const change of changes) this.#emit('file', change);
    this.#store.save();
    return changes;
  }

  // Stops timers and the watcher, then runs a final scan (design: STOPPING "final scan").
  async stop({ finalScan = true } = {}) {
    if (this.#timer) clearInterval(this.#timer);
    clearTimeout(this.#debounce);
    if (this.#watcher) { try { this.#watcher.close(); } catch { /* ignore */ } }
    this.#timer = null;
    this.#watcher = null;
    if (finalScan) await this.scanNow();
    this.#stopped = true;
    if (this.#scanning) await this.#scanning;
  }
}

module.exports = { FileSystemMonitor, FileStateStore };
