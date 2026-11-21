'use strict';
// Session status / heartbeat (design class: SessionMonitor <<subject>>; FR-PC-05..12).
// Calls GET /api/agent/status every intervalMs and emits:
//   'status'  (state, body)   state = active | ending | ended (server time also updates the clock offset)
//   'offline' (error)         status request failed for a retryable reason (network, timeout, 5xx, 429)
//   'revoked' (error)         401: connection superseded, timed out, lab ended or token expired
// Network loss never ends monitoring by itself (FR-PC-12); the lifecycle decides.
const { EventEmitter } = require('events');
const { ApiError } = require('./api-client');

class SessionMonitor extends EventEmitter {
  #api;
  #intervalMs;
  #now;
  #timer = null;
  #inFlight = false;
  #lastState = null;

  constructor({ apiClient, intervalMs = 10_000, now = Date.now }) {
    super();
    this.#api = apiClient;
    this.#intervalMs = intervalMs;
    this.#now = now;
  }

  get lastState() { return this.#lastState; }

  start() {
    if (this.#timer) return;
    this.#timer = setInterval(() => { this.tick(); }, this.#intervalMs);
    if (typeof this.#timer.unref === 'function') this.#timer.unref();
  }

  stop() {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }

  async tick() {
    if (this.#inFlight) return;
    this.#inFlight = true;
    const sentAt = this.#now();
    try {
      const body = await this.#api.getStatus();
      const receivedAt = this.#now();
      const serverTime = Date.parse(body && body.server_time);
      if (!Number.isNaN(serverTime)) this.emit('clock', Math.round(serverTime - (sentAt + receivedAt) / 2));
      this.#lastState = body.state;
      this.emit('status', body.state, body);
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'auth') {
        this.#lastState = 'revoked';
        this.emit('revoked', error);
      } else {
        this.#lastState = 'offline';
        this.emit('offline', error);
      }
    } finally {
      this.#inFlight = false;
    }
  }
}

module.exports = { SessionMonitor };
