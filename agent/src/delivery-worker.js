'use strict';
// Event delivery (design class: DeliveryWorker; seq-02; FR-ED-03/09/10/11).
// Loop: take the oldest batch from the durable queue -> POST /api/agent/events ->
//   accepted + duplicate  => acknowledged (removed from the queue)
//   rejected              => moved to rejected.jsonl, never retried
//   retryable failure     => exponential backoff from retryMinMs to retryMaxMs with jitter (429 Retry-After)
//   401 (revoked/expired) => stop and emit 'revoked'; events stay queued for delivery after the next login
//   fatal on the batch    => halve the batch; a single event the server refuses is moved to rejected.jsonl
// Events emitted: 'delivered' ({ accepted, duplicate, rejected }), 'retry' ({ delayMs, error }), 'revoked' (error).
const { EventEmitter } = require('events');
const { ApiError } = require('./api-client');

class DeliveryWorker extends EventEmitter {
  #queue;
  #api;
  #maxCount;
  #maxBytes;
  #minDelay;
  #maxDelay;
  #idleMs;
  #random;
  #attempt = 0;
  #running = false;
  #loop = null;
  #wake = null;
  #timer = null;
  #batchLimit;

  constructor({ queue, apiClient, maxCount = 100, maxBytes = 256 * 1024, retryMinMs = 1000, retryMaxMs = 60000, idleMs = 1000, random = Math.random }) {
    super();
    this.#queue = queue;
    this.#api = apiClient;
    this.#maxCount = maxCount;
    this.#batchLimit = maxCount;
    this.#maxBytes = maxBytes;
    this.#minDelay = retryMinMs;
    this.#maxDelay = retryMaxMs;
    this.#idleMs = idleMs;
    this.#random = random;
  }

  get running() { return this.#running; }

  // Exponential backoff with "equal jitter": half fixed, half random (FR-ED-03).
  nextDelay(error) {
    const base = Math.min(this.#maxDelay, this.#minDelay * 2 ** this.#attempt);
    this.#attempt++;
    const delay = Math.round(base / 2 + this.#random() * (base / 2));
    return error && error.retryAfterMs ? Math.min(this.#maxDelay, Math.max(delay, error.retryAfterMs)) : delay;
  }

  // One delivery attempt. Returns 'idle' | 'sent' | ApiError (for the loop to act on).
  async deliverOnce() {
    const batch = this.#queue.nextBatch(this.#batchLimit, this.#maxBytes);
    if (batch.length === 0) return 'idle';
    let result;
    try {
      result = await this.#api.postEvents(batch);
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'fatal') {
        if (batch.length > 1) { this.#batchLimit = Math.max(1, Math.floor(batch.length / 2)); return 'sent'; }
        this.#queue.reject([{ event_id: batch[0].event_id, reason: `BATCH_REFUSED_${error.status}` }]);
        this.emit('delivered', { accepted: 0, duplicate: 0, rejected: 1 });
        return 'sent';
      }
      return error;
    }
    const accepted = Array.isArray(result && result.accepted) ? result.accepted : [];
    const duplicate = Array.isArray(result && result.duplicate) ? result.duplicate : [];
    const rejected = Array.isArray(result && result.rejected) ? result.rejected : [];
    this.#queue.acknowledge([...accepted, ...duplicate]);
    this.#queue.reject(rejected);
    this.#attempt = 0;
    this.#batchLimit = this.#maxCount;
    this.emit('delivered', { accepted: accepted.length, duplicate: duplicate.length, rejected: rejected.length });
    return 'sent';
  }

  #sleep(ms) {
    return new Promise((resolve) => {
      this.#wake = resolve;
      this.#timer = setTimeout(resolve, ms);
      if (typeof this.#timer.unref === 'function') this.#timer.unref();
    }).finally(() => { clearTimeout(this.#timer); this.#wake = null; });
  }

  // Wakes the loop when new events were queued.
  notify() { if (this.#wake) this.#wake(); }

  start() {
    if (this.#running) return;
    this.#running = true;
    this.#loop = (async () => {
      while (this.#running) {
        const outcome = await this.deliverOnce().catch((error) => error);
        if (!this.#running) break;
        if (outcome === 'sent') continue;
        if (outcome === 'idle') { await this.#sleep(this.#idleMs); continue; }
        if (outcome instanceof ApiError && outcome.kind === 'auth') {
          this.#running = false;
          this.emit('revoked', outcome);
          break;
        }
        const delayMs = this.nextDelay(outcome);
        this.emit('retry', { delayMs, error: outcome });
        await this.#sleep(delayMs);
      }
    })();
  }

  async stop() {
    this.#running = false;
    this.notify();
    if (this.#loop) await this.#loop;
    this.#loop = null;
  }

  // Delivers until the queue is empty, a non-retryable error occurs, or timeoutMs passes (FR-SA-09).
  // Call after stop(). Returns true when everything was delivered.
  async flush(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (!this.#queue.isEmpty && Date.now() < deadline) {
      const outcome = await this.deliverOnce().catch((error) => error);
      if (outcome === 'sent' || outcome === 'idle') continue;
      if (outcome instanceof ApiError && outcome.kind === 'retryable') {
        const delay = Math.min(this.nextDelay(outcome), Math.max(0, deadline - Date.now()));
        if (delay > 0) await this.#sleep(delay);
        continue;
      }
      return false;
    }
    return this.#queue.isEmpty;
  }
}

module.exports = { DeliveryWorker };
