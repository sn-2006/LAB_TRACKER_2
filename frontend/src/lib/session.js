// Session / role helpers for the dashboards (pure; unit-tested in frontend/test).

// Reads the claims of our own JWT (no verification: the server verifies every request). Returns {} if malformed.
export function decodeClaims(token) {
  try {
    const part = String(token).split('.')[1];
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json);
  } catch {
    return {};
  }
}

// Stored login: { token, role: 'teacher' | 'lab_assistant', profile }. A Phase 8 teacher login
// (teacher_token / teacher_info) is taken over once so nobody has to sign in again.
export function readStoredLogin(storage) {
  try {
    const token = storage.getItem('auth_token');
    if (token) {
      const claims = decodeClaims(token);
      const profile = JSON.parse(storage.getItem('auth_profile') || 'null') || {};
      if (claims.teacher_id && !profile.teacher_id) profile.teacher_id = claims.teacher_id;
      if (claims.assistant_id && !profile.assistant_id) profile.assistant_id = claims.assistant_id;
      return { token, role: storage.getItem('auth_role') || claims.role || 'teacher', profile };
    }
    const legacy = storage.getItem('teacher_token');
    if (legacy) {
      const claims = decodeClaims(legacy);
      const profile = JSON.parse(storage.getItem('teacher_info') || 'null') || {};
      if (claims.teacher_id && !profile.teacher_id) profile.teacher_id = claims.teacher_id;
      return { token: legacy, role: 'teacher', profile };
    }
  } catch { /* storage unavailable */ }
  return { token: null, role: null, profile: null };
}

export function storeLogin(storage, { token, role, profile }) {
  try {
    const claims = decodeClaims(token);
    const merged = { ...(profile || {}) };
    if (claims.teacher_id && !merged.teacher_id) merged.teacher_id = claims.teacher_id;
    if (claims.assistant_id && !merged.assistant_id) merged.assistant_id = claims.assistant_id;
    storage.setItem('auth_token', token);
    storage.setItem('auth_role', role);
    storage.setItem('auth_profile', JSON.stringify(merged));
    storage.removeItem('teacher_token');
    storage.removeItem('teacher_info');
  } catch { /* storage unavailable */ }
}

export function clearLogin(storage) {
  for (const k of ['auth_token', 'auth_role', 'auth_profile', 'teacher_token', 'teacher_info']) {
    try { storage.removeItem(k); } catch { /* ignore */ }
  }
}

// From GET /api/lab-sessions/live: the teacher's own running session and next scheduled one.
export function mySessions(live, teacherId) {
  const tid = teacherId !== undefined && teacherId !== null ? Number(teacherId) : null;
  const mine = (live || []).filter((s) => tid !== null && Number(s.created_by) === tid);
  return { running: mine.find((s) => s.running) || null, next: mine.find((s) => !s.running) || null };
}

// "CSE Lab 1 · OS (Dr. One)"
export function sessionLabel(s) {
  if (!s) return '';
  const lab = s.lab_name || (s.lab_id ? `Laboratory ${s.lab_id}` : 'Laboratory');
  const subject = s.subject_code || s.subject_name;
  const teacher = s.teacher_name || s.created_by_name;
  return `${lab}${subject ? ` · ${subject}` : ''}${teacher ? ` (${teacher})` : ''}`;
}

// Session view filter: 'all' or a lab_session_id; legacy rows (no lab_session_id) appear only in 'all'.
export function sessionsInView(rows, viewId) {
  if (viewId === 'all' || viewId === null || viewId === undefined) return rows;
  return rows.filter((r) => r.lab_session_id === viewId);
}

// Phase 9B statuses: present / partial / absent, late as a separate flag (Phase 8 records may still say 'late').
export function attendanceSummary(records) {
  const counts = { present: 0, partial: 0, absent: 0, late: 0 };
  for (const r of records || []) {
    const status = r.status === 'late' ? 'present' : r.status;
    if (status in counts) counts[status] += 1;
    if (r.late === true || r.status === 'late') counts.late += 1;
  }
  return counts;
}

export function formatPercent(p) {
  if (p === null || p === undefined || Number.isNaN(Number(p))) return '–';
  const n = Number(p);
  return `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, '')} %`;
}

export function formatDuration(minutes) {
  if (minutes === null || minutes === undefined) return '–';
  const m = Number(minutes);
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}
