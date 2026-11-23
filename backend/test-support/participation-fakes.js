'use strict';
// In-memory test doubles for ParticipationService unit tests (shared by test/unit/participation-*.test.js).
// FakeParticipationRepo mirrors the SQL semantics of ParticipationRepository that the service relies on.
const { Student } = require('../src/domain/user');

class FakeAuthService {
  constructor(student = null) {
    this.student = student;
  }
  async authenticateStudent(loginId, password) {
    if (this.student && this.student.loginId === loginId && password === 'correct_pass') {
      return this.student;
    }
    return null;
  }
}

class FakeLabSessionRepo {
  constructor({ active = null, next = null } = {}) {
    this.active = active;
    this.next = next;
  }
  async findActiveAt() {
    return this.active;
  }
  async findNextAfter() {
    return this.next;
  }
  // Phase 9A: the heartbeat reads the student's own occurrence by id.
  async findById(id) {
    return this.active && this.active.lab_session_id === id ? this.active : null;
  }
}

class FakeParticipationRepo {
  constructor() {
    this.participations = [];
    this.connections = [];
    this.nextPartId = 1;
    this.nextConnId = 100;
  }

  async withTransaction(work) {
    return work(this);
  }

  async closeOpenConnectionsOf(usn, reason, now) {
    let closed = 0;
    for (const c of this.connections) {
      if (c.usn === usn && c.logout_time === null) {
        c.logout_time = now;
        c.close_reason = reason;
        closed++;
      }
    }
    return closed;
  }

  async findOrCreate({ labSessionId, usn, now }) {
    let part = this.participations.find((p) => p.lab_session_id === labSessionId && p.usn === usn);
    if (part) {
      part.last_seen_at = now;
      return { participation: part, resumed: true };
    }
    part = {
      participation_id: this.nextPartId++,
      lab_session_id: labSessionId,
      usn,
      first_joined_at: now,
      last_seen_at: now,
      closed_at: null,
    };
    this.participations.push(part);
    return { participation: part, resumed: false };
  }

  async insertConnection({ participationId, usn, labId, clientInfo, now }) {
    const conn = {
      student_lab_id: this.nextConnId++,
      participation_id: participationId,
      usn,
      lab_id: labId,
      login_time: now,
      last_seen_at: now,
      logout_time: null,
      close_reason: null,
      client_platform: (clientInfo && clientInfo.platform) || null,
      client_host: (clientInfo && clientInfo.hostname) || null,
      agent_version: (clientInfo && clientInfo.agent_version) || null,
    };
    this.connections.push(conn);
    return conn;
  }

  // Mirrors the repository SQL: with notBefore, a connection silent since before the cutoff is closed
  // as HEARTBEAT_TIMEOUT (logout_time = last seen) instead of being touched.
  async touchConnection(connectionId, now, client, { notBefore } = {}) {
    const conn = this.connections.find((c) => c.student_lab_id === connectionId && c.logout_time === null);
    if (!conn) return null;
    if (notBefore !== undefined && new Date(conn.last_seen_at).getTime() < new Date(notBefore).getTime()) {
      conn.logout_time = conn.last_seen_at;
      conn.close_reason = 'HEARTBEAT_TIMEOUT';
      return null;
    }
    conn.last_seen_at = now;
    const part = this.participations.find((p) => p.participation_id === conn.participation_id);
    if (part) part.last_seen_at = now;
    return conn;
  }

  async findConnectionState(connectionId) {
    const c = this.connections.find((x) => x.student_lab_id === connectionId);
    if (!c) return null;
    return { connectionId: c.student_lab_id, closeReason: c.close_reason, isOpen: c.logout_time === null, lastSeenAt: c.last_seen_at };
  }

  async closeConnection(connectionId, reason, at) {
    const conn = this.connections.find((c) => c.student_lab_id === connectionId && c.logout_time === null);
    if (!conn) return null;
    conn.logout_time = at;
    conn.close_reason = reason;
    return conn;
  }

  async closeStaleBefore(cutoff) {
    let closed = 0;
    for (const c of this.connections) {
      if (c.logout_time === null && new Date(c.last_seen_at).getTime() < new Date(cutoff).getTime()) {
        c.logout_time = c.last_seen_at;
        c.close_reason = 'HEARTBEAT_TIMEOUT';
        closed++;
      }
    }
    return closed;
  }
}

class FakeTokenService {
  issueStudentToken(opts) {
    return `fake_token_${opts.student.usn}_conn_${opts.connectionId}`;
  }
}

function makeStudent(usn = '1XX24CS001', loginId = 'alice') {
  return new Student({
    usn,
    loginId,
    name: 'Alice Smith',
    collegeEmail: 'alice@clg.edu',
    passwordHash: '$2a$10$abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLM',
    active: true,
  });
}

module.exports = { FakeAuthService, FakeLabSessionRepo, FakeParticipationRepo, FakeTokenService, makeStudent };
