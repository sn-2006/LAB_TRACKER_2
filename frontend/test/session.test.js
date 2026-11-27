// Unit tests for Phase 9D session helpers, role-based login, and formatting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeClaims,
  readStoredLogin,
  storeLogin,
  clearLogin,
  mySessions,
  sessionLabel,
  sessionsInView,
  attendanceSummary,
  formatPercent,
  formatDuration,
} from '../src/lib/session.js';

test('decodeClaims decodes standard JWT payload without verification', () => {
  // Payload: {"role":"lab_assistant","sub":"ast_1","lab_id":3}
  const payload = Buffer.from(JSON.stringify({ role: 'lab_assistant', sub: 'ast_1', lab_id: 3 })).toString('base64');
  const token = `eyJhbGciOiJIUzI1NiJ9.${payload}.signature`;
  const claims = decodeClaims(token);
  assert.equal(claims.role, 'lab_assistant');
  assert.equal(claims.sub, 'ast_1');
  assert.equal(claims.lab_id, 3);

  // Malformed token returns empty object
  assert.deepEqual(decodeClaims('not.a.token!'), {});
  assert.deepEqual(decodeClaims(null), {});
});

test('readStoredLogin, storeLogin, and clearLogin manage teacher and assistant sessions', () => {
  const mockStorage = (() => {
    let store = {};
    return {
      getItem: (k) => store[k] || null,
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
      clear: () => { store = {}; },
    };
  })();

  // 1. Empty state
  assert.deepEqual(readStoredLogin(mockStorage), { token: null, role: null, profile: null });

  // 2. Migration from legacy teacher_token / teacher_info
  mockStorage.setItem('teacher_token', 'legacy_jwt_123');
  mockStorage.setItem('teacher_info', JSON.stringify({ teacher_id: 1, name: 'Dr. Smith' }));
  const legacy = readStoredLogin(mockStorage);
  assert.equal(legacy.token, 'legacy_jwt_123');
  assert.equal(legacy.role, 'teacher');
  assert.deepEqual(legacy.profile, { teacher_id: 1, name: 'Dr. Smith' });

  // 3. Storing a new Lab Assistant login removes legacy keys and stores auth_*
  storeLogin(mockStorage, {
    token: 'assistant_jwt_456',
    role: 'lab_assistant',
    profile: { assistant_id: 2, name: 'Assistant Alex', lab_id: 5 },
  });
  assert.equal(mockStorage.getItem('teacher_token'), null);
  assert.equal(mockStorage.getItem('teacher_info'), null);

  const assistant = readStoredLogin(mockStorage);
  assert.equal(assistant.token, 'assistant_jwt_456');
  assert.equal(assistant.role, 'lab_assistant');
  assert.deepEqual(assistant.profile, { assistant_id: 2, name: 'Assistant Alex', lab_id: 5 });

  // 4. clearLogin removes all session keys
  clearLogin(mockStorage);
  assert.deepEqual(readStoredLogin(mockStorage), { token: null, role: null, profile: null });
});

test('mySessions filters sessions created by the teacher', () => {
  const live = [
    { lab_session_id: 10, created_by: 1, running: true, lab_name: 'CSE Lab 1' },
    { lab_session_id: 11, created_by: 2, running: true, lab_name: 'ECE Lab' },
    { lab_session_id: 12, created_by: 1, running: false, lab_name: 'CSE Lab 2' },
  ];
  const { running, next } = mySessions(live, 1);
  assert.equal(running?.lab_session_id, 10);
  assert.equal(next?.lab_session_id, 12);

  const teacher2 = mySessions(live, 2);
  assert.equal(teacher2.running?.lab_session_id, 11);
  assert.equal(teacher2.next, null);
});

test('sessionLabel formats lab, subject, and teacher properly', () => {
  assert.equal(
    sessionLabel({ lab_name: 'CSE Lab 1', subject_code: 'CS301', teacher_name: 'Dr. Turing' }),
    'CSE Lab 1 · CS301 (Dr. Turing)',
  );
  assert.equal(sessionLabel(null), '');
  assert.equal(sessionLabel({ lab_id: 4 }), 'Laboratory 4');
});

test('sessionsInView filters rows by viewId', () => {
  const rows = [{ lab_session_id: 1 }, { lab_session_id: 2 }, { lab_session_id: 1 }];
  assert.deepEqual(sessionsInView(rows, 'all'), rows);
  assert.deepEqual(sessionsInView(rows, null), rows);
  assert.equal(sessionsInView(rows, 1).length, 2);
  assert.equal(sessionsInView(rows, 2).length, 1);
  assert.equal(sessionsInView(rows, 99).length, 0);
});

test('attendanceSummary counts Phase 9B percentage statuses and late flags', () => {
  const records = [
    { status: 'present', late: false },
    { status: 'present', late: true },
    { status: 'late', late: true }, // Phase 8 legacy record
    { status: 'partial', late: false },
    { status: 'absent', late: false },
  ];
  const summary = attendanceSummary(records);
  assert.equal(summary.present, 3); // 2 present + 1 legacy 'late' converted to present
  assert.equal(summary.partial, 1);
  assert.equal(summary.absent, 1);
  assert.equal(summary.late, 2);
});

test('formatPercent and formatDuration formatting', () => {
  assert.equal(formatPercent(85.5), '85.5 %');
  assert.equal(formatPercent(100), '100 %');
  assert.equal(formatPercent(0), '0 %');
  assert.equal(formatPercent(null), '–');
  assert.equal(formatPercent(undefined), '–');

  assert.equal(formatDuration(45), '45 min');
  assert.equal(formatDuration(60), '1 h');
  assert.equal(formatDuration(90), '1 h 30 min');
  assert.equal(formatDuration(null), '–');
});
