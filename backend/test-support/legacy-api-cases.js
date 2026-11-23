'use strict';
// Characterisation cases for the CURRENT backend API (fictional data only).
// `script` = results the fake pg pool returns, in query order. `auth`: 'valid' | 'invalid' | undefined.
const PAST = new Date('2020-01-01T10:00:00.000Z');
const PAST_END = new Date('2020-01-01T11:00:00.000Z');
const FUTURE = new Date('2099-01-01T10:00:00.000Z');
const FUTURE_END = new Date('2099-01-01T10:30:00.000Z');
const LOGIN_TIME = new Date('2026-01-05T09:15:00.000Z');

// P4-6: the repository reads only the bcrypt hash. This is a hash (cost 10) of the fictional test
// password 'right-password' used by the 'login success' case; it protects nothing real.
const teacherRow = { teacher_id: 1, login_id: 'teacher.demo', name: 'Demo Teacher', password_hash: '$2b$10$TvPyFNKVzxygViqJbEq0p..L9cq19kHwej90v2JUgC7BzK84QRUmy' };
const activeLab = { lab_session_id: 5, lab_id: 1, start_time: PAST, end_time: PAST_END, is_active: true };
const scheduledLab = { lab_session_id: 6, lab_id: 1, start_time: FUTURE, end_time: FUTURE_END, is_active: true };
const studentFound = { rows: [{ usn: '1XX24CS901' }], rowCount: 1 };
// Phase 8 lifecycle scripts: advisory lock, overlap check, insert / end / cancel.
const lockOk = { rows: [{ pg_advisory_xact_lock: '' }], rowCount: 1 };
const noOverlap = { rows: [], rowCount: 0 };
const endedLab = { ...activeLab, end_time: PAST_END, ended_at: PAST_END, is_active: false };
const cancelledLab = { ...scheduledLab, cancelled_at: PAST_END, is_active: false };
// Phase 9A: start-lab looks up the laboratory and the subject first.
const labFound = { rows: [{ lab_id: 1, lab_name: 'CSE Lab 1', department: 'CSE', location: 'Block A', in_service: true }] };
const subjectFound = { rows: [{ subject_id: 2, subject_code: 'OS', subject_name: 'Operating Systems', is_active: true }] };
const LS = { lab_id: 1, subject_id: 2 };
const legacyOccurrence = { rows: [{ lab_session_id: 5, created_by: null, start_time: PAST, end_time: PAST_END, attendance_finalized_at: null }] };

module.exports = [
  // --- health ---
  { name: 'health ok', method: 'GET', path: '/api/health', script: [{ rows: [{ now: PAST }] }] },
  { name: 'health db error', method: 'GET', path: '/api/health', script: [{ error: 'connection refused' }] },

  // --- auth ---
  { name: 'login missing fields', method: 'POST', path: '/api/login', body: {} },
  { name: 'login unknown user', method: 'POST', path: '/api/login', body: { login_id: 'nobody', password: 'x' }, script: [{ rows: [], rowCount: 0 }] },
  { name: 'login wrong password', method: 'POST', path: '/api/login', body: { login_id: 'teacher.demo', password: 'wrong' }, script: [{ rows: [teacherRow] }] },
  { name: 'login success', method: 'POST', path: '/api/login', body: { login_id: 'teacher.demo', password: 'right-password' }, script: [{ rows: [teacherRow] }] },
  { name: 'login db error', method: 'POST', path: '/api/login', body: { login_id: 'teacher.demo', password: 'x' }, script: [{ error: 'db down' }] },
  { name: 'login malformed json', method: 'POST', path: '/api/login', rawBody: '{not json' },
  { name: 'me without token', method: 'GET', path: '/api/me' },
  { name: 'me invalid token', method: 'GET', path: '/api/me', auth: 'invalid' },
  { name: 'me valid token', method: 'GET', path: '/api/me', auth: 'valid' },

  // --- monitoring ---
  { name: 'active-sessions without token', method: 'GET', path: '/api/active-sessions' },
  {
    name: 'active-sessions with log files', method: 'GET', path: '/api/active-sessions', auth: 'valid',
    setupFiles: { 'sessions/101_commands.log': '"pwd"\n"ls"\n', 'sessions/101.log': 'CREATED: /w/main.c\n----- CONTENT START -----\nint main(){}\n----- CONTENT END -----\n' },
    script: [{ rows: [
      { usn: '1XX24CS901', name: 'Demo Student One', session_id: 101, login_time: LOGIN_TIME, participation_id: null, lab_session_id: null, last_seen_at: null },
      { usn: '1XX24CS902', name: 'Demo Student Two', session_id: 102, login_time: LOGIN_TIME, participation_id: null, lab_session_id: null, last_seen_at: null },
      // Phase 8: an agent connection (participation) silent since 2026-01-05 -> STALE
      { usn: '1XX24CS903', name: 'Demo Student Three', session_id: 103, login_time: LOGIN_TIME, participation_id: 12, lab_session_id: 5, last_seen_at: LOGIN_TIME },
    ] }],
  },
  { name: 'active-sessions db error', method: 'GET', path: '/api/active-sessions', auth: 'valid', script: [{ error: 'db down' }] },

  // --- dead lab-definition endpoints (OD-07) ---
  { name: 'lab/start missing lab_id', method: 'POST', path: '/api/lab/start', auth: 'valid', body: {} },
  { name: 'lab/start ok', method: 'POST', path: '/api/lab/start', auth: 'valid', body: { lab_id: 1 }, script: [{ rows: [{ lab_id: 1, is_active: true }] }] },
  { name: 'lab/start db error', method: 'POST', path: '/api/lab/start', auth: 'valid', body: { lab_id: 1 }, script: [{ error: 'db down' }] },
  { name: 'lab/stop ok', method: 'POST', path: '/api/lab/stop', auth: 'valid', body: { lab_id: 1 }, script: [{ rows: [{ lab_id: 1, is_active: false }] }] },
  { name: 'time-adjustment missing params', method: 'POST', path: '/api/time-adjustment', auth: 'valid', body: { usn: '1XX24CS901' } },
  { name: 'time-adjustment ok', method: 'POST', path: '/api/time-adjustment', auth: 'valid', body: { usn: '1XX24CS901', lab_id: 1, reason: 'test' }, script: [{ rows: [{ adjustment_id: 1 }] }] },

  // --- lab occurrences ---
  { name: 'start-lab without token', method: 'POST', path: '/api/start-lab', body: { duration: 60 } },
  { name: 'start-lab missing duration', method: 'POST', path: '/api/start-lab', auth: 'valid', body: {} },
  { name: 'start-lab now', method: 'POST', path: '/api/start-lab', auth: 'valid', body: { duration: 60, ...LS }, script: [labFound, subjectFound, lockOk, noOverlap, { rows: [{ ...activeLab, subject_id: 2 }] }] },
  { name: 'start-lab scheduled', method: 'POST', path: '/api/start-lab', auth: 'valid', body: { duration: 30, scheduled_start: '2099-01-01T10:00:00.000Z', ...LS }, script: [labFound, subjectFound, lockOk, noOverlap, { rows: [{ ...scheduledLab, subject_id: 2 }] }] },
  { name: 'start-lab overlap (Phase 8)', method: 'POST', path: '/api/start-lab', auth: 'valid', body: { duration: 30, scheduled_start: '2099-01-01T10:15:00.000Z', ...LS }, script: [labFound, subjectFound, lockOk, { rows: [{ lab_session_id: 6, same_lab: true }], rowCount: 1 }] },
  { name: 'start-lab duration over MAX_LAB_MINUTES (Phase 8)', method: 'POST', path: '/api/start-lab', auth: 'valid', body: { duration: 481, ...LS } },
  { name: 'start-lab start in the past (Phase 8)', method: 'POST', path: '/api/start-lab', auth: 'valid', body: { duration: 30, scheduled_start: '2020-01-01T10:00:00.000Z', ...LS } },
  { name: 'start-lab invalid scheduled_start', method: 'POST', path: '/api/start-lab', auth: 'valid', body: { duration: 30, scheduled_start: 'not-a-date', ...LS } },
  { name: 'start-lab db error', method: 'POST', path: '/api/start-lab', auth: 'valid', body: { duration: 60, ...LS }, script: [{ error: 'db down' }, { error: 'db down' }] },
  { name: 'start-lab without laboratory and subject (Phase 9)', method: 'POST', path: '/api/start-lab', auth: 'valid', body: { duration: 60 } },
  { name: 'start-lab laboratory not found (Phase 9)', method: 'POST', path: '/api/start-lab', auth: 'valid', body: { duration: 60, lab_id: 99, subject_id: 2 }, script: [{ rows: [] }, subjectFound] },
  { name: 'start-lab teacher already busy in another laboratory (Phase 9)', method: 'POST', path: '/api/start-lab', auth: 'valid', body: { duration: 30, ...LS }, script: [labFound, subjectFound, lockOk, { rows: [{ lab_session_id: 7, same_lab: false }], rowCount: 1 }] },
  // Phase 9A: the teacher's own running occurrence (else own next) -> endEarly -> close that lab's connections and participations -> legacy sessions -> attendance (legacy lab: skipped)
  { name: 'end-lab with session', method: 'POST', path: '/api/end-lab', auth: 'valid', script: [{ rows: [activeLab] }, { rows: [endedLab] }, { rows: [], rowCount: 2 }, { rows: [], rowCount: 2 }, { rows: [], rowCount: 1 }, legacyOccurrence] },
  { name: 'end-lab nothing to end', method: 'POST', path: '/api/end-lab', auth: 'valid', script: [{ rows: [] }, { rows: [] }] },
  { name: 'end-lab cancels the scheduled lab (Phase 8)', method: 'POST', path: '/api/end-lab', auth: 'valid', script: [{ rows: [] }, { rows: [scheduledLab] }, { rows: [cancelledLab] }] },
  { name: 'end-lab unknown lab_session_id (Phase 8)', method: 'POST', path: '/api/end-lab', auth: 'valid', body: { lab_session_id: 999 }, script: [{ rows: [] }] },
  { name: 'end-lab db error', method: 'POST', path: '/api/end-lab', auth: 'valid', script: [{ error: 'db down' }] },
  { name: 'current-lab active', method: 'GET', path: '/api/current-lab', script: [{ rows: [activeLab] }] },
  { name: 'current-lab none', method: 'GET', path: '/api/current-lab', script: [{ rows: [] }] },
  { name: 'current-lab db error', method: 'GET', path: '/api/current-lab', script: [{ error: 'db down' }] },
  { name: 'next-lab without token', method: 'GET', path: '/api/next-lab' },
  { name: 'next-lab scheduled', method: 'GET', path: '/api/next-lab', auth: 'valid', script: [{ rows: [scheduledLab] }] },
  { name: 'next-lab none', method: 'GET', path: '/api/next-lab', auth: 'valid', script: [{ rows: [] }] },

  // --- attendance ---
  // Phase 8: latest started occurrence first; created before Phase 8 (created_by NULL) -> legacy list
  { name: 'attendance rows', method: 'GET', path: '/api/attendance', auth: 'valid', script: [legacyOccurrence, { rows: [{ usn: '1XX24CS901', name: 'Demo Student One' }] }] },
  { name: 'attendance db error', method: 'GET', path: '/api/attendance', auth: 'valid', script: [{ error: 'db down' }] },

  // --- legacy student endpoints (still enabled in Phase 3) ---
  { name: 'start-session missing login_id', method: 'POST', path: '/api/start-session', body: {} },
  { name: 'start-session unknown student', method: 'POST', path: '/api/start-session', body: { login_id: 'ghost' }, script: [{ rows: [], rowCount: 0 }] },
  { name: 'start-session no active lab', method: 'POST', path: '/api/start-session', body: { login_id: 'demo_student1' }, script: [studentFound, { rows: [{ count: '0' }] }] },
  { name: 'start-session duplicate', method: 'POST', path: '/api/start-session', body: { login_id: 'demo_student1' }, script: [studentFound, { rows: [{ count: '1' }] }, { rows: [{ student_lab_id: 7 }], rowCount: 1 }] },
  { name: 'start-session success', method: 'POST', path: '/api/start-session', body: { login_id: 'demo_student1' }, script: [studentFound, { rows: [{ count: '1' }] }, { rows: [], rowCount: 0 }, { rows: [{ student_lab_id: 8 }] }, { rows: [], rowCount: 1 }] },
  { name: 'start-session db error', method: 'POST', path: '/api/start-session', body: { login_id: 'demo_student1' }, script: [{ error: 'db down' }] },
  { name: 'end-session missing id', method: 'POST', path: '/api/end-session', body: {} },
  { name: 'end-session ok', method: 'POST', path: '/api/end-session', body: { session_id: 8 }, script: [{ rows: [], rowCount: 1 }] },
  { name: 'end-session db error', method: 'POST', path: '/api/end-session', body: { session_id: 8 }, script: [{ error: 'db down' }] },
  { name: 'log-command missing fields', method: 'POST', path: '/api/log-command', body: { session_id: 8 } },
  { name: 'log-command ok', method: 'POST', path: '/api/log-command', body: { session_id: 8, command: 'gcc main.c -o main' } },
  { name: 'log-command traversal probe (temp copy only, documents TD-03)', method: 'POST', path: '/api/log-command', body: { session_id: '../probe', command: 'x' } },
  { name: 'log-file missing fields', method: 'POST', path: '/api/log-file', body: { content: 'x' } },
  { name: 'log-file ok', method: 'POST', path: '/api/log-file', body: { session_id: 8, content: 'MODIFIED: /w/main.c' } },

  // --- framework behaviour ---
  { name: 'unknown route', method: 'GET', path: '/api/does-not-exist' },
];
