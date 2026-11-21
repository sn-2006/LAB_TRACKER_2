'use strict';
// Agent defaults (SRS 02-functional-requirements §2.13, monitoring-agent-design). Times in milliseconds.
const AGENT_VERSION = require('../package.json').version;

const DEFAULT_TIMING = Object.freeze({
  heartbeatMs: 10_000,          // HEARTBEAT_INTERVAL_SECONDS (FR-PC-05)
  fileScanMs: 5_000,            // FILE_SCAN_INTERVAL_SECONDS (FR-FM-01)
  watchDebounceMs: 500,         // debounced scan after an fs.watch hint (seq-05)
  commandPollMs: 500,           // command spool polling
  deliveryIdleMs: 1_000,        // delivery loop wake-up when idle
  retryMinMs: 1_000,            // RETRY_MIN_SECONDS (FR-ED-03)
  retryMaxMs: 60_000,           // RETRY_MAX_SECONDS
  shutdownFlushMs: 10_000,      // SHUTDOWN_FLUSH_SECONDS (FR-SA-09)
  shellTerminationGraceMs: 15_000, // SHELL_TERMINATION_GRACE_SECONDS (FR-PC-11)
  requestTimeoutMs: 10_000,     // per HTTP request
});

const LIMITS = Object.freeze({
  batchMaxCount: 100,           // EVENT_BATCH_MAX_COUNT (server default)
  batchMaxBytes: 256 * 1024,    // half the server's 512 KB, leaves room for JSON framing
  commandMaxChars: 16_384,      // server limit; longer lines are truncated and flagged
  fileMaxCount: 10_000,         // FILE_MAX_COUNT (FR-FM-07)
  fileHashMaxBytes: 5 * 1024 * 1024, // FILE_HASH_MAX_BYTES (FR-FM-07)
  binarySniffBytes: 8 * 1024,   // NUL byte in the first 8 KB => binary
  loginAttempts: 3,             // stm-agent-lifecycle: bad credentials x3 => exit
});

// Directory names never monitored (FR-FM-06). The agent data directory is excluded by absolute path.
const EXCLUDED_DIR_NAMES = Object.freeze(['.git', 'node_modules']);

// cwd recorded when a command runs outside the workspace (OD-18 default: marker only, privacy).
const OUTSIDE_WORKSPACE = '<outside workspace>';

const EXIT = Object.freeze({
  OK: 0,
  CONFIG: 1,
  BACKEND_UNREACHABLE: 2,
  NO_ACTIVE_LAB: 3,
  LOGIN_FAILED: 4,
  REVOKED: 5,
  INTERNAL: 10,
});

module.exports = { AGENT_VERSION, DEFAULT_TIMING, LIMITS, EXCLUDED_DIR_NAMES, OUTSIDE_WORKSPACE, EXIT };
