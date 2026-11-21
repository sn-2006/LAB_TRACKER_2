'use strict';
// Validation of agent event envelopes (FR-ED-01/06, API spec §7.2, monitoring-agent-design §3).
// Per-event result: { ok: true, event } (normalised) or { ok: false, eventId, reason } where reason is one of
//   MALFORMED · UNKNOWN_TYPE · PATH_OUTSIDE_WORKSPACE · PAYLOAD_TOO_LARGE
// (OUT_OF_WINDOW is decided by the ingestion service, which knows the session window).
// Phase 7 privacy rule: file events carry metadata only. A `content` field is refused (MALFORMED), so file
// contents can never be stored even by a modified agent.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;
const SHA256 = /^[0-9a-f]{64}$/;
const INT32 = 2147483647;

const COMMAND_TYPES = new Set(['command.executed']);
const AGENT_TYPES = new Set(['agent.started', 'agent.stopped', 'monitor.gap']);
const FILE_TYPES = new Set(['file.baseline', 'file.created', 'file.modified', 'file.deleted']);
const EVENT_TYPES = Object.freeze([...COMMAND_TYPES, ...AGENT_TYPES, ...FILE_TYPES]);

const LIMITS = Object.freeze({
  envelopeBytes: 32 * 1024,
  command: 16384,
  cwd: 4096,
  path: 4096,
  shortText: 64,
});

class Invalid extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}

const fail = (reason = 'MALFORMED') => { throw new Invalid(reason); };
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const optional = (v) => v === undefined || v === null;

function text(v, max, { required = false } = {}) {
  if (optional(v)) { if (required) fail(); return null; }
  if (typeof v !== 'string') fail();
  if (v.length > max) fail('PAYLOAD_TOO_LARGE');
  if (required && v.length === 0) fail();
  if (v.includes('\u0000')) fail();
  return v;
}

function int(v, { min, max, required = false }) {
  if (optional(v)) { if (required) fail(); return null; }
  if (!Number.isSafeInteger(v) || v < min || v > max) fail();
  return v;
}

function bool(v) {
  if (optional(v)) return false;
  if (typeof v !== 'boolean') fail();
  return v;
}

function isoTime(v, { required = false } = {}) {
  if (optional(v)) { if (required) fail(); return null; }
  if (typeof v !== 'string' || !ISO.test(v) || Number.isNaN(Date.parse(v))) fail();
  return new Date(v);
}

function sha(v) {
  if (optional(v)) return null;
  if (typeof v !== 'string' || !SHA256.test(v)) fail();
  return v;
}

// Workspace-relative POSIX path: no absolute paths, drive letters, backslashes, empty, "." or ".." segments.
function relativePath(v) {
  if (typeof v !== 'string' || v.length === 0) fail();
  if (v.length > LIMITS.path) fail('PAYLOAD_TOO_LARGE');
  if (v.includes('\u0000')) fail();
  if (v.startsWith('/') || v.includes('\\') || /^[A-Za-z]:/.test(v)) fail('PATH_OUTSIDE_WORKSPACE');
  if (v.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) fail('PATH_OUTSIDE_WORKSPACE');
  return v;
}

function commandData(d) {
  return {
    command: text(d.command, LIMITS.command, { required: true }),
    cwd: text(d.cwd, LIMITS.cwd),
    exitCode: int(d.exit_code, { min: -INT32 - 1, max: INT32 }),
    shell: (() => { const s = text(d.shell, LIMITS.shortText, { required: true }); if (!['bash', 'powershell'].includes(s)) fail(); return s; })(),
    historyId: int(d.history_id, { min: 1, max: INT32 }),
    redacted: bool(d.redacted),
    commandTruncated: bool(d.command_truncated),
  };
}

function fileData(type, d) {
  if (d.content !== undefined) fail(); // metadata only (Phase 7 privacy rule)
  const path = relativePath(d.path);
  if (type === 'file.deleted') {
    return { path, size: null, sha256: sha(d.last_sha256), binary: false, hashSkipped: false };
  }
  return {
    path,
    size: int(d.size, { min: 0, max: Number.MAX_SAFE_INTEGER, required: true }),
    sha256: sha(d.sha256),
    binary: bool(d.binary),
    hashSkipped: bool(d.hash_skipped),
  };
}

function agentData(type, d) {
  const out = { reason: text(d.reason, LIMITS.shortText) };
  if (type === 'monitor.gap') {
    out.from = isoTime(d.from);
    out.to = isoTime(d.to);
  } else {
    out.platform = text(d.platform, LIMITS.shortText);
    out.agentVersion = text(d.agent_version, LIMITS.shortText);
  }
  return out;
}

// Returns a validation result for one envelope.
function validateEnvelope(envelope) {
  const eventId = isObject(envelope) && typeof envelope.event_id === 'string' && envelope.event_id.length <= 64
    ? envelope.event_id : null;
  try {
    if (!isObject(envelope)) fail();
    if (Buffer.byteLength(JSON.stringify(envelope), 'utf8') > LIMITS.envelopeBytes) fail('PAYLOAD_TOO_LARGE');
    if (!eventId || !UUID.test(eventId)) fail();
    if (typeof envelope.type !== 'string') fail();
    if (!EVENT_TYPES.includes(envelope.type)) fail('UNKNOWN_TYPE');
    const seq = int(envelope.seq, { min: 0, max: Number.MAX_SAFE_INTEGER, required: true });
    const occurredAt = isoTime(envelope.occurred_at, { required: true });
    isoTime(envelope.agent_clock_raw);
    if (!isObject(envelope.data)) fail();
    const type = envelope.type;
    let data;
    if (COMMAND_TYPES.has(type)) data = commandData(envelope.data);
    else if (FILE_TYPES.has(type)) data = fileData(type, envelope.data);
    else data = agentData(type, envelope.data);
    const kind = COMMAND_TYPES.has(type) ? 'command' : FILE_TYPES.has(type) ? 'file' : 'agent';
    return { ok: true, event: { eventId: eventId.toLowerCase(), type, kind, seq, occurredAt, data } };
  } catch (error) {
    if (!(error instanceof Invalid)) throw error;
    return { ok: false, eventId, reason: error.reason };
  }
}

module.exports = { validateEnvelope, EVENT_TYPES, LIMITS };
