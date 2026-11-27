// Unit tests of the dashboard's pure helpers (node:test, no extra dependencies). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatHms, formatMinutes, nextFiveMinuteSlot, localDateInput, scheduleDefaults, scheduledStartIso,
} from '../src/lib/time.js';
import {
  mergeEvents, splitTimeline, connectionLabel, filterSessions, attendanceCounts, formatBytes, parseFileLogs,
} from '../src/lib/monitoring.js';
import { createApi, errorMessage } from '../src/lib/api.js';

test('formatHms and formatMinutes', () => {
  assert.equal(formatHms(0), '00:00:00');
  assert.equal(formatHms(3725), '01:02:05');
  assert.equal(formatHms(-5), '00:00:00');
  assert.equal(formatMinutes(42 * 60 + 59), '42 min');
  assert.equal(formatMinutes(65 * 60), '1 h 05 min');
  assert.equal(formatMinutes(null), '0 min');
});

test('TD-19: schedule defaults use the LOCAL date and the next 5-minute slot', () => {
  // 23:58 local time: the next slot is 00:00 on the following local day (the old code used the UTC date).
  const lateEvening = new Date(2026, 10, 22, 23, 58, 30);
  const slot = nextFiveMinuteSlot(lateEvening);
  assert.equal(slot.getDate(), 23);
  assert.equal(slot.getHours(), 0);
  assert.equal(slot.getMinutes(), 0);
  assert.deepEqual(scheduleDefaults(lateEvening), { date: '2026-11-23', time: '00:00' });
  // On an exact slot boundary the default is the NEXT slot (never "now", which the server rejects as past).
  assert.deepEqual(scheduleDefaults(new Date(2026, 0, 5, 9, 10, 0)), { date: '2026-01-05', time: '09:15' });
  assert.equal(localDateInput(new Date(2026, 0, 5, 0, 30)), '2026-01-05');
});

test('scheduledStartIso converts local inputs to an instant and rejects bad input', () => {
  const iso = scheduledStartIso('2026-11-23', '09:30');
  assert.equal(new Date(iso).getTime(), new Date(2026, 10, 23, 9, 30).getTime());
  assert.equal(scheduledStartIso('', ''), null);
  assert.equal(scheduledStartIso('2026-13-45', '99:99'), null);
});

const ev = (id, at, type, data = {}, seq = 0) => ({ event_id: id, occurred_at: at, type, data, seq });

test('mergeEvents de-duplicates by event_id and keeps capture order', () => {
  const a = [ev('1', '2026-11-22T10:00:00.000Z', 'command.executed'), ev('3', '2026-11-22T10:02:00.000Z', 'command.executed')];
  const b = [ev('2', '2026-11-22T10:01:00.000Z', 'command.executed'), ev('3', '2026-11-22T10:02:00.000Z', 'command.executed')];
  assert.deepEqual(mergeEvents(a, b).map((e) => e.event_id), ['1', '2', '3']);
  const sameTime = [ev('x', '2026-11-22T10:00:00.000Z', 'a', {}, 2), ev('y', '2026-11-22T10:00:00.000Z', 'a', {}, 1)];
  assert.deepEqual(mergeEvents([], sameTime).map((e) => e.event_id), ['y', 'x']);
});

test('splitTimeline groups files by FULL path and separates gaps', () => {
  const events = [
    ev('1', 't1', 'command.executed', { command: 'ls' }),
    ev('2', 't2', 'file.created', { path: 'a/main.c' }),
    ev('3', 't3', 'file.created', { path: 'b/main.c' }),
    ev('4', 't4', 'file.modified', { path: 'a/main.c' }),
    ev('5', 't5', 'monitor.gap', { reason: 'file_limit_exceeded' }),
  ];
  const { commands, files, notes } = splitTimeline(events);
  assert.equal(commands.length, 1);
  assert.deepEqual(files.map((f) => [f.path, f.events.length, f.last.type]), [['a/main.c', 2, 'file.modified'], ['b/main.c', 1, 'file.created']]);
  assert.deepEqual(notes.map((n) => n.type), ['monitor.gap']);
});

test('connectionLabel, filterSessions (TD-20), attendanceCounts, formatBytes', () => {
  assert.equal(connectionLabel('STALE').tone, 'warn');
  assert.equal(connectionLabel('ACTIVE').text, 'Active');
  assert.equal(connectionLabel(null).text, 'Active (legacy)');
  const rows = [{ usn: '1XX24CS001', name: 'Asha Rao' }, { usn: '1XX24CS002', name: 'Bilal Khan' }];
  assert.equal(filterSessions(rows, '').length, 2);
  assert.deepEqual(filterSessions(rows, 'cs002').map((r) => r.usn), ['1XX24CS002']);
  assert.deepEqual(filterSessions(rows, '  asha ').map((r) => r.usn), ['1XX24CS001']);
  assert.equal(filterSessions(rows, 'nobody').length, 0);
  assert.deepEqual(attendanceCounts([{ status: 'present' }, { status: 'late' }, { status: 'absent' }, { status: 'absent' }, {}]),
    { present: 1, late: 1, partial: 0, absent: 2 });
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(null), '');
});

test('TD-21: legacy parseFileLogs keys by full path, captures content', () => {
  const raw = [
    'CREATED: /home/s/lab/a/main.c', '----- CONTENT START -----', 'int main(){}', '----- CONTENT END -----',
    'CREATED: /home/s/lab/b/main.c', 'MODIFIED: /home/s/lab/a/main.c', 'DELETED: /home/s/lab/b/main.c',
  ].join('\n');
  const files = parseFileLogs(raw);
  assert.deepEqual(files.map((f) => f.file), ['/home/s/lab/a/main.c', '/home/s/lab/b/main.c']);
  assert.deepEqual(files[0].events.map((e) => e.type), ['created', 'modified']);
  assert.equal(files[0].events[0].content, 'int main(){}');
  assert.deepEqual(files[1].events.map((e) => e.type), ['created', 'deleted']);
  assert.deepEqual(parseFileLogs(''), []);
});

test('createApi sends the bearer token, parses JSON and reports 401 / network errors', async () => {
  const calls = [];
  let unauthorized = 0;
  const responses = [
    { ok: true, status: 200, json: async () => ({ hello: 1 }) },
    { ok: false, status: 401, json: async () => ({ error: 'Unauthorized' }) },
    { ok: false, status: 409, json: async () => ({ error: 'Overlaps another lab', code: 'OVERLAP' }) },
  ];
  const api = createApi({
    baseUrl: 'http://h:1', getToken: () => 'tok', onUnauthorized: () => { unauthorized += 1; },
    fetchImpl: async (url, init) => { calls.push([url, init]); return responses.shift(); },
  });
  assert.deepEqual(await api.get('/api/x'), { ok: true, status: 200, data: { hello: 1 } });
  assert.equal(calls[0][0], 'http://h:1/api/x');
  assert.equal(calls[0][1].headers.Authorization, 'Bearer tok');
  assert.equal(calls[0][1].body, undefined);
  await api.get('/api/y');
  assert.equal(unauthorized, 1);
  const conflict = await api.post('/api/start-lab', { duration: 60 });
  assert.equal(calls[2][1].body, '{"duration":60}');
  assert.equal(calls[2][1].headers['Content-Type'], 'application/json');
  assert.equal(errorMessage(conflict, 'fallback'), 'Overlaps another lab');

  // Verify patch and put HTTP methods
  responses.push({ ok: true, status: 200, json: async () => ({ patched: true }) });
  responses.push({ ok: true, status: 200, json: async () => ({ put: true }) });
  const patchRes = await api.patch('/api/laboratories/1', { in_service: true });
  assert.equal(calls[3][1].method, 'PATCH');
  assert.equal(calls[3][1].body, '{"in_service":true}');
  assert.deepEqual(patchRes.data, { patched: true });

  const putRes = await api.put('/api/subjects/1/students', { usns: ['1XX24CS001'] });
  assert.equal(calls[4][1].method, 'PUT');
  assert.equal(calls[4][1].body, '{"usns":["1XX24CS001"]}');
  assert.deepEqual(putRes.data, { put: true });

  const offline = createApi({ baseUrl: '', getToken: () => null, fetchImpl: async () => { throw new Error('down'); } });
  const r = await offline.get('/api/x');
  assert.equal(r.status, 0);
  assert.match(errorMessage(r, 'x'), /not reachable/);
  assert.equal(errorMessage({ data: null }, 'fallback'), 'fallback');
});

test('FR-TM-02: disconnected = joined the current lab, no open connection now', async () => {
  const { disconnectedStudents } = await import('../src/lib/monitoring.js');
  const records = [
    { usn: 'A', name: 'A', lab_session_id: 7, connection_count: 1, last_seen_at: 't' }, // connected
    { usn: 'B', name: 'B', lab_session_id: 7, connection_count: 2, last_seen_at: 't2' }, // disconnected
    { usn: 'C', name: 'C', lab_session_id: 7, connection_count: 0 }, // never joined
    { usn: 'D', name: 'D', lab_session_id: 6, connection_count: 1 }, // other lab
  ];
  assert.deepEqual(disconnectedStudents(records, [{ usn: 'A' }], 7), [{ usn: 'B', name: 'B', last_seen_at: 't2' }]);
  assert.deepEqual(disconnectedStudents(records, [], null), []);
  assert.deepEqual(disconnectedStudents([{ usn: 'L', name: 'Legacy' }], [], 7), [], 'legacy list has no lab id');
});
