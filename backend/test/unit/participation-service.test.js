'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ParticipationService } = require('../../src/services/participation.service');
const { Student } = require('../../src/domain/user');
const { AppError } = require('../../src/http/app-error');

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

  async touchConnection(connectionId, now) {
    const conn = this.connections.find((c) => c.student_lab_id === connectionId && c.logout_time === null);
    if (!conn) return null;
    conn.last_seen_at = now;
    const part = this.participations.find((p) => p.participation_id === conn.participation_id);
    if (part) part.last_seen_at = now;
    return conn;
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

test('ParticipationService.joinLab: succeeds when active lab and credentials match', async () => {
  const student = makeStudent();
  const authService = new FakeAuthService(student);
  const now = new Date('2026-11-22T10:00:00Z');
  const activeLab = {
    lab_session_id: 1,
    lab_id: 1,
    start_time: new Date('2026-11-22T09:30:00Z'),
    end_time: new Date('2026-11-22T11:30:00Z'),
    is_active: true,
  };
  const labSessionRepo = new FakeLabSessionRepo({ active: activeLab });
  const participationRepo = new FakeParticipationRepo();
  const tokenService = new FakeTokenService();

  const service = new ParticipationService({
    authService,
    labSessionRepo,
    participationRepo,
    tokenService,
    config: { reconnectGraceSeconds: 300 },
    clock: () => now,
  });

  const res = await service.joinLab({
    loginId: 'alice',
    password: 'correct_pass',
    clientInfo: { platform: 'linux', hostname: 'lab-01', shell: 'bash', agent_version: '1.0.0' },
    now,
  });

  assert.equal(res.resumed, false);
  assert.equal(res.participation_id, 1);
  assert.equal(res.connection_id, 100);
  assert.equal(res.lab.lab_session_id, 1);
  assert.match(res.token, /fake_token_1XX24CS001/);
  assert.equal(res.expires_at, new Date('2026-11-22T11:35:00Z').toISOString());
});

test('ParticipationService.joinLab: reconnection reuses participation and supersedes previous connection', async () => {
  const student = makeStudent();
  const authService = new FakeAuthService(student);
  const t1 = new Date('2026-11-22T10:00:00Z');
  const activeLab = {
    lab_session_id: 1,
    lab_id: 1,
    start_time: new Date('2026-11-22T09:30:00Z'),
    end_time: new Date('2026-11-22T11:30:00Z'),
    is_active: true,
  };
  const labSessionRepo = new FakeLabSessionRepo({ active: activeLab });
  const participationRepo = new FakeParticipationRepo();
  const tokenService = new FakeTokenService();

  const service = new ParticipationService({
    authService,
    labSessionRepo,
    participationRepo,
    tokenService,
    config: { reconnectGraceSeconds: 300 },
  });

  // First join
  const res1 = await service.joinLab({
    loginId: 'alice',
    password: 'correct_pass',
    clientInfo: { hostname: 'laptop-1' },
    now: t1,
  });
  assert.equal(res1.resumed, false);
  assert.equal(res1.connection_id, 100);

  // Second join (reconnection on Wi-Fi recovery or new process)
  const t2 = new Date('2026-11-22T10:05:00Z');
  const res2 = await service.joinLab({
    loginId: 'alice',
    password: 'correct_pass',
    clientInfo: { hostname: 'laptop-1' },
    now: t2,
  });

  assert.equal(res2.resumed, true);
  assert.equal(res2.participation_id, res1.participation_id, 'must reuse same participation');
  assert.equal(res2.connection_id, 101, 'must issue new connection');

  // Verify first connection was superseded
  const firstConn = participationRepo.connections.find((c) => c.student_lab_id === 100);
  assert.equal(firstConn.close_reason, 'SUPERSEDED');
  assert.equal(firstConn.logout_time, t2);
});

test('ParticipationService.joinLab: rejects invalid credentials with 401 INVALID_CREDENTIALS', async () => {
  const student = makeStudent();
  const authService = new FakeAuthService(student);
  const activeLab = { lab_session_id: 1, start_time: new Date(), end_time: new Date(Date.now() + 3600000) };
  const service = new ParticipationService({
    authService,
    labSessionRepo: new FakeLabSessionRepo({ active: activeLab }),
    participationRepo: new FakeParticipationRepo(),
    tokenService: new FakeTokenService(),
  });

  await assert.rejects(
    () => service.joinLab({ loginId: 'alice', password: 'wrong_password' }),
    (err) => err instanceof AppError && err.status === 401 && err.code === 'INVALID_CREDENTIALS'
  );
});

test('ParticipationService.joinLab: rejects when no active lab with 403 NO_ACTIVE_LAB and next lab info', async () => {
  const student = makeStudent();
  const authService = new FakeAuthService(student);
  const nextLab = {
    lab_session_id: 2,
    start_time: new Date('2026-11-22T14:00:00Z'),
    end_time: new Date('2026-11-22T16:00:00Z'),
  };
  const service = new ParticipationService({
    authService,
    labSessionRepo: new FakeLabSessionRepo({ active: null, next: nextLab }),
    participationRepo: new FakeParticipationRepo(),
    tokenService: new FakeTokenService(),
  });

  await assert.rejects(
    () => service.joinLab({ loginId: 'alice', password: 'correct_pass' }),
    (err) => {
      assert.ok(err instanceof AppError);
      assert.equal(err.status, 403);
      assert.equal(err.code, 'NO_ACTIVE_LAB');
      assert.equal(err.extraBody.next_lab.lab_session_id, 2);
      return true;
    }
  );
});

test('ParticipationService.heartbeat: touches last_seen_at and derives active, ending, ended states', async () => {
  const student = makeStudent();
  const authService = new FakeAuthService(student);
  const labStart = new Date('2026-11-22T10:00:00Z');
  const labEnd = new Date('2026-11-22T11:00:00Z');
  const activeLab = { lab_session_id: 1, start_time: labStart, end_time: labEnd };
  const labSessionRepo = new FakeLabSessionRepo({ active: activeLab });
  const participationRepo = new FakeParticipationRepo();
  const service = new ParticipationService({
    authService,
    labSessionRepo,
    participationRepo,
    tokenService: new FakeTokenService(),
    config: { reconnectGraceSeconds: 300, labEndingWarningSeconds: 120 },
  });

  const joinRes = await service.joinLab({ loginId: 'alice', password: 'correct_pass', now: labStart });
  const claims = {
    connection_id: joinRes.connection_id,
    participation_id: joinRes.participation_id,
    lab_session_id: 1,
    sub: '1XX24CS001',
    role: 'student',
  };

  // Middle of session -> 'active'
  const midTime = new Date('2026-11-22T10:30:00Z');
  const st1 = await service.heartbeat({ claims, now: midTime });
  assert.equal(st1.state, 'active');

  // Within 120s before end (10:58:30) -> 'ending'
  const warnTime = new Date('2026-11-22T10:58:30Z');
  const st2 = await service.heartbeat({ claims, now: warnTime });
  assert.equal(st2.state, 'ending');

  // After session ends -> 'ended'
  labSessionRepo.active = null;
  const afterTime = new Date('2026-11-22T11:01:00Z');
  const st3 = await service.heartbeat({ claims, now: afterTime });
  assert.equal(st3.state, 'ended');
});

test('ParticipationService.heartbeat: throws 401 REVOKED when connection is closed or superseded', async () => {
  const student = makeStudent();
  const authService = new FakeAuthService(student);
  const activeLab = {
    lab_session_id: 1,
    start_time: new Date('2026-11-22T10:00:00Z'),
    end_time: new Date('2026-11-22T11:00:00Z'),
  };
  const participationRepo = new FakeParticipationRepo();
  const service = new ParticipationService({
    authService,
    labSessionRepo: new FakeLabSessionRepo({ active: activeLab }),
    participationRepo,
    tokenService: new FakeTokenService(),
  });

  const joinRes = await service.joinLab({
    loginId: 'alice',
    password: 'correct_pass',
    now: new Date('2026-11-22T10:00:00Z'),
  });

  // Close connection explicitly (e.g. student logout or timeout)
  await service.leave({
    claims: { connection_id: joinRes.connection_id },
    reason: 'STUDENT_EXIT',
    now: new Date('2026-11-22T10:15:00Z'),
  });

  // Subsequent heartbeat on closed connection must be rejected with 401 REVOKED
  await assert.rejects(
    () => service.heartbeat({
      claims: {
        connection_id: joinRes.connection_id,
        participation_id: joinRes.participation_id,
        lab_session_id: 1,
      },
      now: new Date('2026-11-22T10:16:00Z'),
    }),
    (err) => err instanceof AppError && err.status === 401 && err.code === 'REVOKED'
  );
});

test('ParticipationService.expireStale: closes connections silent beyond grace period', async () => {
  const student = makeStudent();
  const authService = new FakeAuthService(student);
  const activeLab = { lab_session_id: 1, start_time: new Date('2026-11-22T10:00:00Z'), end_time: new Date('2026-11-22T12:00:00Z') };
  const participationRepo = new FakeParticipationRepo();
  const service = new ParticipationService({
    authService,
    labSessionRepo: new FakeLabSessionRepo({ active: activeLab }),
    participationRepo,
    tokenService: new FakeTokenService(),
    config: { reconnectGraceSeconds: 300 },
  });

  // Student joined at 10:00
  const joinRes = await service.joinLab({
    loginId: 'alice',
    password: 'correct_pass',
    now: new Date('2026-11-22T10:00:00Z'),
  });

  // At 10:04 (4 minutes = 240s < 300s grace) -> not yet expired
  const closed1 = await service.expireStale({ now: new Date('2026-11-22T10:04:00Z') });
  assert.equal(closed1, 0);

  // At 10:06 (6 minutes = 360s > 300s grace) -> expired
  const closed2 = await service.expireStale({ now: new Date('2026-11-22T10:06:00Z') });
  assert.equal(closed2, 1);

  const conn = participationRepo.connections.find((c) => c.student_lab_id === joinRes.connection_id);
  assert.equal(conn.close_reason, 'HEARTBEAT_TIMEOUT');
  assert.equal(new Date(conn.logout_time).toISOString(), new Date('2026-11-22T10:00:00Z').toISOString());
});
