'use strict';
// Phase 6: ExpiryService (seq-06-expiry.puml) with a fake repository and fixed clock.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ExpiryService } = require('../../src/services/expiry.service');

function fakeRepo({ stale = 0, ended = [], failStale = false } = {}) {
  const calls = { cutoffs: [], closedSessions: [], transactions: 0 };
  return {
    calls,
    async closeStaleBefore(cutoff) {
      calls.cutoffs.push(cutoff);
      if (failStale) throw new Error('db down');
      return stale;
    },
    async findEndedSessionsWithOpenWork() { return ended; },
    async withTransaction(work) { calls.transactions++; return work('tx'); },
    async closeAllForSession(id, reason, at, tx) { calls.closedSessions.push({ id, reason, at, tx }); return 2; },
  };
}

function logger() {
  const entries = [];
  const make = (level) => (event, fields) => entries.push({ level, event, ...fields });
  return { entries, info: make('info'), warn: make('warn'), error: make('error') };
}

test('runOnce: closes stale connections with cutoff = now - grace, then closes ended labs at their end time', async () => {
  const end = new Date('2026-11-22T11:00:00Z');
  const repo = fakeRepo({ stale: 3, ended: [{ lab_session_id: 7, end_time: end }, { lab_session_id: 8, end_time: end }] });
  const log = logger();
  const svc = new ExpiryService({ participationRepo: repo, config: { reconnectGraceSeconds: 300 }, logger: log });
  const report = await svc.runOnce(new Date('2026-11-22T11:10:00Z'));
  assert.deepEqual(report, { closedStale: 3, closedByLabEnd: 4, endedSessions: 2, finalized: 0 });
  assert.equal(repo.calls.cutoffs[0].toISOString(), '2026-11-22T11:05:00.000Z');
  assert.deepEqual(repo.calls.closedSessions.map((c) => [c.id, c.reason, c.at, c.tx]), [[7, 'LAB_ENDED', end, 'tx'], [8, 'LAB_ENDED', end, 'tx']]);
  assert.equal(repo.calls.transactions, 2, 'one transaction per lab');
  assert.equal(log.entries.filter((e) => e.event === 'expiry.run').length, 1);
});

test('runOnce: quiet when there is nothing to do', async () => {
  const log = logger();
  const svc = new ExpiryService({ participationRepo: fakeRepo(), config: {}, logger: log });
  assert.deepEqual(await svc.runOnce(new Date()), { closedStale: 0, closedByLabEnd: 0, endedSessions: 0, finalized: 0 });
  assert.equal(log.entries.length, 0);
});

test('runOnce: freezes the attendance of ended labs after closing them (Phase 8, seq-06 finalise)', async () => {
  const order = [];
  const repo = fakeRepo({ ended: [{ lab_session_id: 7, end_time: new Date() }] });
  const closeAll = repo.closeAllForSession;
  repo.closeAllForSession = async (...a) => { order.push('close'); return closeAll(...a); };
  const attendanceService = { finalizeEnded: async (now) => { order.push('finalize'); assert.ok(now instanceof Date); return 2; } };
  const log = logger();
  const report = await new ExpiryService({ participationRepo: repo, attendanceService, config: {}, logger: log }).runOnce(new Date());
  assert.equal(report.finalized, 2);
  assert.deepEqual(order, ['close', 'finalize']);
  assert.equal(log.entries[0].finalized, 2);
});

test('start: runs immediately, then on the interval; a failing run is logged and does not stop the timer', async () => {
  const repo = fakeRepo({ failStale: true });
  const log = logger();
  const svc = new ExpiryService({ participationRepo: repo, config: {}, logger: log });
  assert.equal(svc.start(0), false, '0 disables the timer');
  assert.equal(svc.start(1), true);
  assert.equal(svc.start(1), false, 'cannot start twice');
  await new Promise((r) => setTimeout(r, 1150));
  await svc.stop();
  assert.ok(repo.calls.cutoffs.length >= 2, `runs: ${repo.calls.cutoffs.length}`);
  assert.ok(log.entries.filter((e) => e.event === 'expiry.failed').length >= 2);
  assert.ok(!JSON.stringify(log.entries).includes('at '), 'no stack traces in the log');
  assert.equal(svc.isRunning, false);
});

test('runs never overlap: a slow run makes the next tick skip', async () => {
  let active = 0;
  let maxActive = 0;
  let runs = 0;
  const repo = fakeRepo();
  repo.closeStaleBefore = async () => {
    runs++; active++; maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 1300));
    active--;
    return 0;
  };
  const svc = new ExpiryService({ participationRepo: repo, config: {}, logger: logger() });
  svc.start(1);
  await new Promise((r) => setTimeout(r, 1200));
  await svc.stop();
  assert.equal(maxActive, 1);
  assert.equal(runs, 1);
});
