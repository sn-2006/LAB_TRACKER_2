'use strict';
// Connection = one agent login within a Participation (table student_lab_sessions).
// State chart: stm-connection.puml. ACTIVE/STALE are derived from lastSeenAt; only CLOSED is stored.
const { ConnectionState, CloseReason, isOneOf } = require('./enums');
const { DomainError } = require('./errors');
const { TimeInterval } = require('./value-objects/time-interval');
const { ClientInfo } = require('./value-objects/client-info');

const toDateOrNull = (v) => (v === null || v === undefined ? null : new Date(v));

class Connection {
  #connectionId;
  #loginTime;
  #logoutTime;
  #lastSeenAt;
  #closeReason;
  #client;

  constructor({ connectionId = null, loginTime, logoutTime = null, lastSeenAt = null, closeReason = null, client = new ClientInfo() }) {
    this.#connectionId = connectionId;
    this.#loginTime = new TimeInterval(loginTime, loginTime).start;
    this.#logoutTime = toDateOrNull(logoutTime);
    this.#lastSeenAt = toDateOrNull(lastSeenAt) || new Date(this.#loginTime.getTime());
    this.#closeReason = closeReason;
    this.#client = client;
  }

  get connectionId() { return this.#connectionId; }
  get loginTime() { return new Date(this.#loginTime.getTime()); }
  get logoutTime() { return toDateOrNull(this.#logoutTime); }
  get lastSeenAt() { return new Date(this.#lastSeenAt.getTime()); }
  get closeReason() { return this.#closeReason; }
  get client() { return this.#client; }

  // STALE when no heartbeat for MORE than staleSeconds (stm-connection: now - lastSeenAt > stale).
  getState(now, staleSeconds = 30) {
    if (this.#logoutTime) return ConnectionState.CLOSED;
    const silentMs = new Date(now).getTime() - this.#lastSeenAt.getTime();
    return silentMs > staleSeconds * 1000 ? ConnectionState.STALE : ConnectionState.ACTIVE;
  }

  isOpen() {
    return this.#logoutTime === null;
  }

  recordHeartbeat(now) {
    if (!this.isOpen()) throw new DomainError('CONNECTION_CLOSED');
    const t = new Date(now);
    if (t > this.#lastSeenAt) this.#lastSeenAt = t;
  }

  close(reason, at) {
    if (!this.isOpen()) throw new DomainError('CONNECTION_CLOSED');
    if (!isOneOf(CloseReason, reason)) throw new DomainError('INVALID_CLOSE_REASON');
    const t = new Date(at);
    if (t < this.#loginTime) throw new DomainError('INVALID_INTERVAL', 'close time before login time');
    this.#logoutTime = t;
    this.#closeReason = reason;
  }

  // [loginTime, logoutTime] when closed; [loginTime, lastSeenAt] when open (FR-AT-01).
  getInterval(now) {
    const end = this.#logoutTime || this.#lastSeenAt;
    const capped = now === undefined ? end : new Date(Math.min(end.getTime(), new Date(now).getTime()));
    return new TimeInterval(this.#loginTime, capped < this.#loginTime ? this.#loginTime : capped);
  }
}

module.exports = { Connection };
