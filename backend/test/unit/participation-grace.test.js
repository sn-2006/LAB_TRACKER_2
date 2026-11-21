'use strict';
// Phase 6 completion: grace-period enforcement on heartbeat (FR-PC-07/08), login race retry (FR-PC-04)
// and server-side close reasons on logout (FR-PC-13).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ParticipationService } = require('../../src/services/participation.service');
const { AppError } = require('../../src/http/app-error');
const { FakeAuthService, FakeLabSessionRepo, FakeParticipationRepo, FakeTokenService, makeStudent } = require('../../test-support/participation-fakes');

test('ParticipationService.heartbeat: within the grace period the same connection resumes; beyond it the connection is closed', async () => {
  const student = makeStudent();
  const labStart = new Date('2026-11-22T10:00:00Z');
  const labSessionRepo = new FakeLabSessionRepo({ active: { lab_session_id: 1, start_time: labStart, end_time: new Date('2026-11-22T12:00:00Z') } });
  const participationRepo = new FakeParticipationRepo();
  const service = new ParticipationService({
    authService: new FakeAuthService(student), labSessionRepo, participationRepo,
    tokenService: new FakeTokenService(), config: { reconnectGraceSeconds: 300, labEndingWarningSeconds: 120 },
  });
  const join = await service.joinLab({ loginId: 'alice', password: 'correct_pass', now: labStart });
  const claims = { connection_id: join.connection_id, lab_session_id: 1 };

  // Wi-Fi off for 299 s (stale, but within grace): heartbeat revives the SAME connection (FR-PC-07).
  const back = await service.heartbeat({ claims, now: new Date(labStart.getTime() + 299000) });
  assert.equal(back.state, 'active');
  assert.equal(participationRepo.connections.length, 1);
  assert.equal(participationRepo.connections[0].logout_time, null);

  // Then silent for 301 s: the next heartbeat is refused and closes the connection at its last-seen time (FR-PC-08).
  const lastSeen = participationRepo.connections[0].last_seen_at;
  await assert.rejects(
    service.heartbeat({ claims, now: new Date(labStart.getTime() + 299000 + 301000) }),
    (e) => e instanceof AppError && e.status === 401 && e.code === 'REVOKED' && e.extraBody.close_reason === 'heartbeat_timeout');
  assert.equal(participationRepo.connections[0].close_reason, 'HEARTBEAT_TIMEOUT');
  assert.equal(participationRepo.connections[0].logout_time, lastSeen);

  // A new login afterwards resumes the participation with a new connection (FR-PC-03/08).
  const rejoin = await service.joinLab({ loginId: 'alice', password: 'correct_pass', now: new Date(labStart.getTime() + 700000) });
  assert.equal(rejoin.resumed, true);
  assert.equal(rejoin.participation_id, join.participation_id);
  assert.notEqual(rejoin.connection_id, join.connection_id);
});

test('ParticipationService.joinLab: a unique-index race (23505) is retried and the newest login wins', async () => {
  const student = makeStudent();
  const now = new Date('2026-11-22T10:05:00Z');
  const labSessionRepo = new FakeLabSessionRepo({ active: { lab_session_id: 1, start_time: new Date('2026-11-22T10:00:00Z'), end_time: new Date('2026-11-22T11:00:00Z') } });
  const participationRepo = new FakeParticipationRepo();
  let failures = 1;
  const original = participationRepo.withTransaction.bind(participationRepo);
  participationRepo.withTransaction = async (work) => {
    if (failures-- > 0) throw Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
    return original(work);
  };
  const service = new ParticipationService({
    authService: new FakeAuthService(student), labSessionRepo, participationRepo, tokenService: new FakeTokenService(), config: {},
  });
  const r = await service.joinLab({ loginId: 'alice', password: 'correct_pass', now });
  assert.ok(r.connection_id);
  assert.equal(participationRepo.connections.filter((c) => c.logout_time === null).length, 1);

  // Other errors and repeated conflicts are not swallowed.
  failures = 5;
  await assert.rejects(service.joinLab({ loginId: 'alice', password: 'correct_pass', now }), (e) => e.code === '23505');
});

test('ParticipationService.leave: always records STUDENT_EXIT (clients cannot claim server-side reasons)', async () => {
  const participationRepo = new FakeParticipationRepo();
  participationRepo.connections.push({ student_lab_id: 7, usn: 'U', logout_time: null, close_reason: null, last_seen_at: new Date() });
  const service = new ParticipationService({ authService: null, labSessionRepo: null, participationRepo, tokenService: null, config: {} });
  await service.leave({ claims: { connection_id: 7 }, reason: 'LAB_ENDED', now: new Date() });
  assert.equal(participationRepo.connections[0].close_reason, 'STUDENT_EXIT');
});
