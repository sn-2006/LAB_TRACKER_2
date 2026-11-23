'use strict';
// Connection lifecycle (design class: MonitoringAgent <<controller>>; stm-agent-lifecycle.puml).
//   CONFIG_CHECK -> AUTHENTICATING -> MONITORING <-> OFFLINE, MONITORING -> ENDING -> STOPPING -> EXITED
// - No active lab => exit with the next start time (OD-04 default). Bad credentials x3 => exit.
// - Network loss never ends monitoring or the shell (FR-PC-12): capture continues into the local queue;
//   at the last known lab end the agent stops even while offline.
// - "ending" => warning; "ended", lab end reached, or 401 REVOKED => STOPPING.
// - STOPPING: stop monitors (final command drain + final file scan), agent.stopped event, flush the queue
//   for up to shutdownFlushMs (not when revoked: the token is dead), logout when the student ended it,
//   terminate the shell tree after a grace period when the lab ended or the connection was revoked.
// - Ctrl-C belongs to the student's shell (it interrupts their command); the agent stops on shell exit,
//   SIGTERM/SIGHUP or Ctrl-Break.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AGENT_VERSION, DEFAULT_TIMING, LIMITS, EXIT } = require('./constants');
const { USAGE, ConfigError } = require('./config');
const { ApiError } = require('./api-client');
const { Authenticator, NoActiveLabError, LoginFailedError, NotEnrolledError } = require('./auth');
const { Redactor } = require('./redact');
const { EventFactory } = require('./event-factory');
const { EventQueue } = require('./event-queue');
const { DeliveryWorker } = require('./delivery-worker');
const { SessionMonitor } = require('./session-monitor');
const { CommandMonitor } = require('./command-monitor');
const { FileSystemMonitor, FileStateStore } = require('./fs-monitor');
const { ShellAdapterFactory, ShellProcess } = require('./shell');
const { wslDriveMountWarning } = require('./paths');

const REVOKED_MESSAGES = Object.freeze({
  superseded: 'You logged in again elsewhere; this session was closed.',
  heartbeat_timeout: 'The connection was lost for too long and the server closed this session. Start the agent again to continue.',
  lab_ended: 'The lab has ended.',
  student_exit: 'This session was closed.',
});

const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); if (t.unref) t.unref(); });
const safeName = (s) => String(s).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 64);
const hhmm = (d) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

class MonitoringAgent {
  #config; #io; #api; #timing; #now; #signals; #adapter; #shell;
  #state = 'CONFIG_CHECK';
  #session = null;
  #parts = {};
  #stopping = null;
  #finished = null;
  #resolveFinished = null;
  #labTimer = null;
  #warnedEnding = false;
  #signalHandlers = [];

  constructor({ config, io, apiClient, timing = {}, now = Date.now, signals = process, shellAdapter = null, shellProcess = null }) {
    this.#config = config;
    this.#io = io;
    this.#api = apiClient;
    this.#timing = { ...DEFAULT_TIMING, ...timing };
    this.#now = now;
    this.#signals = signals;
    this.#adapter = shellAdapter;
    this.#shell = shellProcess;
    this.#finished = new Promise((r) => { this.#resolveFinished = r; });
  }

  get state() { return this.#state; }
  #transition(to) { this.#state = to; }

  async run() {
    if (this.#config.help) { this.#io.print(USAGE); return EXIT.OK; }
    if (this.#config.version) { this.#io.print(AGENT_VERSION); return EXIT.OK; }

    // CONFIG_CHECK: backend reachable?
    try {
      await this.#api.health();
    } catch (error) {
      if (!(error instanceof ApiError) || error.kind === 'retryable') {
        this.#io.print(`Cannot reach the teacher laptop at ${this.#api.baseUrl}. Check the address, the Wi-Fi and the firewall.`);
        return EXIT.BACKEND_UNREACHABLE;
      }
      // 503 health (database down) is retryable too; anything else: continue and let login decide.
    }

    // AUTHENTICATING
    this.#transition('AUTHENTICATING');
    this.#adapter = this.#adapter || ShellAdapterFactory.createFor({ platform: this.#config.platform, preference: this.#config.shellPreference });
    const client = { platform: os.platform(), hostname: os.hostname().slice(0, 255), shell: this.#adapter.getShellType(), agent_version: AGENT_VERSION };
    try {
      this.#session = await new Authenticator({ apiClient: this.#api, io: this.#io, now: this.#now })
        .authenticate({ defaultLoginId: this.#config.defaultLoginId, client, labId: this.#config.labId ?? null });
    } catch (error) {
      return this.#loginFailure(error);
    }

    let workspace;
    try {
      workspace = this.#config.resolveWorkspace(this.#session.loginId);
      fs.mkdirSync(workspace, { recursive: true });
    } catch (error) {
      this.#io.print(error instanceof ConfigError ? error.message : `Cannot use the workspace: ${error.message}`);
      await this.#api.logout().catch(() => {});
      return EXIT.CONFIG;
    }

    this.#printNotice(workspace);
    await this.#startMonitoring(workspace);
    return this.#finished;
  }

  #loginFailure(error) {
    if (error instanceof NoActiveLabError) {
      const next = error.nextLab;
      this.#io.print(next ? `No lab session is active. The next one starts at ${new Date(next.start_time).toLocaleString()}.` : 'No lab session is active right now.');
      return EXIT.NO_ACTIVE_LAB;
    }
    if (error instanceof LoginFailedError) { this.#io.print(error.message); return EXIT.LOGIN_FAILED; }
    if (error instanceof NotEnrolledError) {
      this.#io.print(`${error.message}. Ask your teacher to enrol you in the subject of this lab session.`);
      return EXIT.NO_ACTIVE_LAB;
    }
    if (error instanceof ApiError && error.kind === 'retryable') { this.#io.print('The teacher laptop is not reachable. Try again.'); return EXIT.BACKEND_UNREACHABLE; }
    this.#io.print(`Login failed: ${error.message}`);
    return EXIT.LOGIN_FAILED;
  }

  // FR-SA-06 / PRIV-06: the student is told what is monitored before monitoring starts.
  #printNotice(workspace) {
    const s = this.#session;
    this.#io.print('');
    this.#io.print('================ Lab monitoring is ON ================');
    this.#io.print(`Lab session until ${hhmm(s.labEnd)}${s.resumed ? ' (resumed)' : ''}.`);
    this.#io.print('Recorded: the command lines you type in THIS terminal (with time, folder, exit status),');
    this.#io.print(`and which files change in ${workspace} (name, size, fingerprint - not their contents).`);
    this.#io.print('Not recorded: command output, passwords typed at prompts, other windows or programs.');
    this.#io.print('Secrets written inside command lines are masked where recognised (best effort).');
    this.#io.print('Type "exit" to leave the lab session.');
    this.#io.print('======================================================');
    const wsl = wslDriveMountWarning(workspace);
    if (wsl) this.#io.print(wsl);
    this.#io.print('');
  }

  #enqueue(envelope) {
    if (!envelope) return;
    this.#parts.queue.enqueue([envelope]);
    this.#parts.worker.notify();
  }

  async #startMonitoring(workspace) {
    const s = this.#session;
    const t = this.#timing;
    const dir = path.join(this.#config.dataDir, 'sessions', `${s.labSessionId}-${safeName(s.usn || s.loginId)}`);
    const queue = new EventQueue({ dir: path.join(dir, 'queue') });
    const { recovered, corruptLines } = queue.open();
    if (recovered > 0) this.#io.print(`${recovered} event(s) from an earlier run will be sent now.`);

    const factory = new EventFactory({
      connectionId: s.connectionId, clockOffsetMs: s.clockOffsetMs, now: this.#now,
      windowStart: this.#now() + s.clockOffsetMs - 5000, windowEnd: s.labEnd,
    });
    const worker = new DeliveryWorker({ queue, apiClient: this.#api, maxCount: LIMITS.batchMaxCount, maxBytes: LIMITS.batchMaxBytes,
      retryMinMs: t.retryMinMs, retryMaxMs: t.retryMaxMs, idleMs: t.deliveryIdleMs });
    this.#parts = { queue, factory, worker };
    worker.on('revoked', (err) => this.stop('revoked', err));
    worker.start();

    this.#enqueue(factory.createAgentEvent('agent.started', { reason: s.resumed ? 'resume' : 'login', platform: os.platform(), agent_version: AGENT_VERSION }));
    if (corruptLines > 0) this.#enqueue(factory.createAgentEvent('monitor.gap', { reason: 'spool_unreadable' }));

    const fsMonitor = new FileSystemMonitor({
      workspace, excludePaths: [this.#config.dataDir], stateStore: new FileStateStore({ file: path.join(dir, 'files.json') }),
      scanIntervalMs: t.fileScanMs, debounceMs: t.watchDebounceMs, maxFiles: LIMITS.fileMaxCount, hashMaxBytes: LIMITS.fileHashMaxBytes,
      emit: (kind, payload) => this.#enqueue(kind === 'file' ? factory.createFileEvent(payload) : factory.createAgentEvent('monitor.gap', payload)),
    });
    this.#parts.fsMonitor = fsMonitor;
    await fsMonitor.start();

    const spool = path.join(dir, `commands-${s.connectionId}.spool`);
    const commandMonitor = new CommandMonitor({
      adapter: this.#adapter, redactor: new Redactor(), spoolPath: spool, workspace, pollMs: t.commandPollMs,
      emit: (record, redaction, opts) => this.#enqueue(factory.createCommandEvent(record, redaction, opts)),
    });
    this.#parts.commandMonitor = commandMonitor;
    commandMonitor.start();

    const sessionMonitor = new SessionMonitor({ apiClient: this.#api, intervalMs: t.heartbeatMs, now: this.#now });
    this.#parts.sessionMonitor = sessionMonitor;
    sessionMonitor.on('clock', (ms) => factory.setClockOffset(ms));
    sessionMonitor.on('status', (state, body) => this.#onStatus(state, body));
    sessionMonitor.on('offline', () => this.#onOffline());
    sessionMonitor.on('revoked', (err) => this.stop('revoked', err));
    sessionMonitor.start();

    // Stop at the last known lab end even without a connection (FR-PC-12, stm OFFLINE -> STOPPING).
    const untilEnd = s.labEnd.getTime() - (this.#now() + s.clockOffsetMs);
    this.#labTimer = setTimeout(() => this.stop('lab_ended'), Math.max(0, Math.min(untilEnd, 2 ** 31 - 1)));
    if (this.#labTimer.unref) this.#labTimer.unref();

    this.#transition('MONITORING');
    this.#shell = this.#shell || new ShellProcess();
    this.#shell.spawn(this.#adapter.buildLaunchSpec(workspace, spool));
    this.#shell.exited.then(() => this.stop('student_exit'));
    this.#installSignals();
  }

  #installSignals() {
    const on = (sig, fn) => { try { this.#signals.on(sig, fn); this.#signalHandlers.push([sig, fn]); } catch { /* unsupported */ } };
    on('SIGINT', () => {});                         // Ctrl-C is for the student's command in the shell
    on('SIGTERM', () => this.stop('interrupted'));
    on('SIGHUP', () => this.stop('interrupted'));
    if (this.#config.platform === 'win32') on('SIGBREAK', () => this.stop('interrupted'));
  }

  #onStatus(state, body) {
    if (this.#stopping) return;
    if (this.#state === 'OFFLINE') { this.#transition(this.#warnedEnding ? 'ENDING' : 'MONITORING'); this.#io.print('[lab-agent] Connection to the teacher laptop restored.'); }
    if (state === 'ending' && !this.#warnedEnding) {
      this.#warnedEnding = true;
      this.#transition('ENDING');
      this.#io.print(`[lab-agent] The lab ends at ${hhmm(body && body.lab_end_time ? body.lab_end_time : this.#session.labEnd)}. Save your work.`);
    }
    if (state === 'ended') this.stop('lab_ended');
  }

  #onOffline() {
    if (this.#stopping || this.#state === 'OFFLINE') return;
    this.#transition('OFFLINE');
    this.#io.print('[lab-agent] Connection to the teacher laptop lost. Monitoring continues and is sent later.');
  }

  // Idempotent. reason: student_exit | lab_ended | revoked | interrupted
  stop(reason, error = null) {
    if (this.#stopping) return this.#stopping;
    this.#stopping = this.#doStop(reason, error)
      .catch((e) => { this.#io.print(`[lab-agent] Error while stopping: ${e.message}`); return EXIT.INTERNAL; })
      .then((code) => { this.#transition('EXITED'); this.#resolveFinished(code); return code; });
    return this.#stopping;
  }

  async #doStop(reason, error) {
    this.#transition('STOPPING');
    const p = this.#parts;
    if (p.sessionMonitor) p.sessionMonitor.stop();
    clearTimeout(this.#labTimer);
    const closeReason = error && error.body && error.body.close_reason;
    if (reason === 'revoked') this.#io.print(`[lab-agent] ${REVOKED_MESSAGES[closeReason] || 'This session is no longer valid.'}`);
    if (reason === 'lab_ended') this.#io.print('[lab-agent] The lab has ended.');

    if (p.commandMonitor) p.commandMonitor.stop();
    if (p.fsMonitor) await p.fsMonitor.stop({ finalScan: true });
    if (p.factory) this.#enqueue(p.factory.createAgentEvent('agent.stopped', { reason, platform: os.platform(), agent_version: AGENT_VERSION }));
    if (p.worker) await p.worker.stop();

    let delivered = reason === 'revoked' ? false : true;
    if (p.worker && reason !== 'revoked') delivered = await p.worker.flush(this.#timing.shutdownFlushMs);
    if (p.queue && !p.queue.isEmpty) this.#io.print(`[lab-agent] ${p.queue.pendingCount} event(s) kept on this computer; they are sent at the next login.`);
    if (['student_exit', 'interrupted'].includes(reason)) await this.#api.logout().catch(() => {});

    if (this.#shell && this.#shell.running) {
      if (reason === 'lab_ended' || reason === 'revoked') {
        const grace = this.#timing.shellTerminationGraceMs;
        this.#io.print(`[lab-agent] This terminal closes in ${Math.round(grace / 1000)} s.`);
        await Promise.race([this.#shell.exited, sleep(grace)]);
      }
      await this.#shell.terminateTree();
    }
    for (const [sig, fn] of this.#signalHandlers) { try { this.#signals.removeListener(sig, fn); } catch { /* ignore */ } }
    this.#api.clearToken();
    this.#io.print(`[lab-agent] Monitoring stopped${delivered ? '' : ' (some events are still pending)'}.`);
    // A connection closed by the server because the lab ended is a normal end.
    return reason === 'revoked' && closeReason !== 'lab_ended' ? EXIT.REVOKED : EXIT.OK;
  }
}

module.exports = { MonitoringAgent, REVOKED_MESSAGES };
