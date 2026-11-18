'use strict';
// Participation = one student's attendance in one LabSession; composed of 1..* Connections.
// Deviation V4: connectedSeconds(window, countStale, graceSeconds, now) — the stale extension needs the
// grace period and "now" (act-attendance-computation.puml), not staleSeconds as first drawn in the UML.
const { CloseReason } = require('./enums');
const { DomainError } = require('./errors');
const { Connection } = require('./connection');
const { TimeInterval } = require('./value-objects/time-interval');

class Participation {
  #participationId;
  #firstJoinedAt;
  #lastSeenAt;
  #closedAt;
  #connections;

  constructor({ participationId = null, firstJoinedAt, lastSeenAt = null, closedAt = null, connections = [] }) {
    this.#participationId = participationId;
    this.#firstJoinedAt = new TimeInterval(firstJoinedAt, firstJoinedAt).start;
    this.#lastSeenAt = lastSeenAt ? new Date(lastSeenAt) : new Date(this.#firstJoinedAt.getTime());
    this.#closedAt = closedAt ? new Date(closedAt) : null;
    this.#connections = [...connections];
  }

  get participationId() { return this.#participationId; }
  get firstJoinedAt() { return new Date(this.#firstJoinedAt.getTime()); }
  get lastSeenAt() { return new Date(this.#lastSeenAt.getTime()); }
  get closedAt() { return this.#closedAt ? new Date(this.#closedAt.getTime()) : null; }
  get connections() { return [...this.#connections]; }
  get connectionCount() { return this.#connections.length; }

  isOpen() {
    return this.#closedAt === null;
  }

  getOpenConnection() {
    return this.#connections.find((c) => c.isOpen()) || null;
  }

  // (Re)join: a still-open connection is superseded (FR-PC-04); the participation is reused (FR-PC-03).
  openConnection(client, now) {
    if (!this.isOpen()) throw new DomainError('PARTICIPATION_CLOSED');
    const previous = this.getOpenConnection();
    if (previous) previous.close(CloseReason.SUPERSEDED, now);
    const connection = new Connection({ loginTime: now, client });
    this.#connections.push(connection);
    this.#touch(now);
    return connection;
  }

  recordHeartbeat(now) {
    const open = this.getOpenConnection();
    if (!open) throw new DomainError('NO_OPEN_CONNECTION');
    open.recordHeartbeat(now);
    this.#touch(now);
  }

  // Seconds connected inside `window` (union of connection intervals, overlaps counted once).
  // countStale = false: open connections end at lastSeenAt, timed-out ones at their logout (= lastSeenAt).
  // countStale = true : the silent tail up to graceSeconds is also counted (bounded by `now`).
  connectedSeconds(window, countStale = false, graceSeconds = 0, now = window.end) {
    const nowMs = new Date(now).getTime();
    const intervals = this.#connections.map((c) => {
      let end;
      if (c.isOpen()) {
        end = c.lastSeenAt.getTime();
        if (countStale) end = Math.min(nowMs, end + graceSeconds * 1000);
      } else {
        end = c.logoutTime.getTime();
        if (countStale && c.closeReason === CloseReason.HEARTBEAT_TIMEOUT) end = Math.min(nowMs, end + graceSeconds * 1000);
      }
      const start = c.loginTime.getTime();
      return new TimeInterval(new Date(start), new Date(Math.max(start, end))).clipTo(window);
    });
    return Math.floor(TimeInterval.unionSeconds(intervals));
  }

  // Closes the participation at the end of its lab; an open connection is closed with `reason`.
  close(now, reason = CloseReason.LAB_ENDED) {
    if (!this.isOpen()) return;
    const open = this.getOpenConnection();
    if (open) open.close(reason, now);
    this.#closedAt = new Date(now);
  }

  #touch(now) {
    const t = new Date(now);
    if (t > this.#lastSeenAt) this.#lastSeenAt = t;
  }
}

module.exports = { Participation };
