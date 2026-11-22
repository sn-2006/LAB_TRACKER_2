import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Clock, Power, Users } from 'lucide-react';
import { createApi, errorMessage } from './lib/api.js';
import { disconnectedStudents, filterSessions } from './lib/monitoring.js';
import { formatHms } from './lib/time.js';
import { usePolling } from './hooks/usePolling.js';
import LoginScreen from './components/LoginScreen.jsx';
import LabControls from './components/LabControls.jsx';
import StudentGrid from './components/StudentGrid.jsx';
import StudentModal from './components/StudentModal.jsx';
import AttendancePanel from './components/AttendancePanel.jsx';
import HistoryView from './components/HistoryView.jsx';

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3001';
const POLL_MS = 5000;

function readStored(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

// Seconds-ticking display of a span relative to `iso` (elapsed when sign = 1, remaining when sign = -1).
function useTicker(iso, sign) {
  const [text, setText] = useState(null);
  useEffect(() => {
    if (!iso) { setText(null); return undefined; }
    const tick = () => {
      const diff = sign * (Date.now() - new Date(iso).getTime()) / 1000;
      setText(diff <= 0 && sign < 0 ? null : formatHms(diff));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [iso, sign]);
  return text;
}

const tabStyle = (active) => ({
  background: active ? 'var(--accent-color)' : 'rgba(0,0,0,0.04)', color: active ? '#fff' : 'var(--text-secondary)',
  border: '1px solid var(--border-color)', borderRadius: '999px', padding: '0.35rem 1rem', cursor: 'pointer', fontWeight: 600,
});

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('teacher_token') || null);
  const [teacher, setTeacher] = useState(() => readStored('teacher_info'));
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const logout = () => {
    setToken(null);
    setTeacher(null);
    localStorage.removeItem('teacher_token');
    localStorage.removeItem('teacher_info');
  };
  const logoutRef = useRef(logout);
  logoutRef.current = logout;
  const api = useMemo(() => createApi({
    baseUrl: BACKEND_URL, getToken: () => tokenRef.current, onUnauthorized: () => logoutRef.current(),
  }), []);

  const [tab, setTab] = useState('monitor');
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentLab, setCurrentLab] = useState(null);
  const [nextLab, setNextLab] = useState(null);
  const [attendance, setAttendance] = useState([]);
  const [picked, setPicked] = useState(null);
  const [query, setQuery] = useState('');
  const [actionError, setActionError] = useState('');
  const [connectionError, setConnectionError] = useState('');
  const [busy, setBusy] = useState(false);

  const labActive = Boolean(currentLab && currentLab.is_active === true);

  const refresh = async () => {
    const [s, c, n, a] = await Promise.all([
      api.get('/api/active-sessions'), api.get('/api/current-lab'), api.get('/api/next-lab'), api.get('/api/attendance'),
    ]);
    if (s.ok) setSessions(s.data);
    if (c.ok) setCurrentLab(c.data);
    if (n.ok) setNextLab(n.data);
    if (a.ok) setAttendance(a.data);
    const failed = [s, c, n, a].find((r) => !r.ok && r.status !== 401);
    setConnectionError(failed ? errorMessage(failed, 'The backend did not answer') : '');
    setLoading(false);
  };
  usePolling(refresh, POLL_MS, Boolean(token));

  const elapsed = useTicker(labActive ? currentLab.start_time : null, 1);
  const countdown = useTicker(!labActive && nextLab ? nextLab.start_time : null, -1);

  const startLab = async (body, localError) => {
    if (!body) { setActionError(localError); return; }
    setBusy(true);
    const r = await api.post('/api/start-lab', body);
    setBusy(false);
    if (!r.ok) { setActionError(errorMessage(r, 'Could not start the lab session')); return; }
    setActionError('');
    if (r.data.status === 'active') { setCurrentLab({ ...r.data.session, is_active: true }); setNextLab(null); } else setNextLab(r.data.session);
    refresh();
  };

  const endLab = async () => {
    const target = labActive ? currentLab : nextLab;
    const verb = labActive ? 'End the running lab session' : 'Cancel the scheduled lab session';
    if (!window.confirm(`${verb}?`)) return;
    setBusy(true);
    const r = await api.post('/api/end-lab', target && target.lab_session_id ? { lab_session_id: target.lab_session_id } : {});
    setBusy(false);
    if (!r.ok) { setActionError(errorMessage(r, 'Could not end the lab session')); return; }
    setActionError('');
    setCurrentLab(null);
    setNextLab(null);
    refresh();
  };

  if (!token) {
    return (
      <LoginScreen api={api} onLoggedIn={(t, info) => {
        localStorage.setItem('teacher_token', t);
        localStorage.setItem('teacher_info', JSON.stringify(info));
        setTeacher(info);
        setToken(t);
      }} />
    );
  }

  const visible = filterSessions(sessions, query);
  const gone = filterSessions(disconnectedStudents(attendance, sessions, labActive ? currentLab.lab_session_id : null), query);
  // Keeps the last known row when the student disconnects while the modal is open.
  const selected = picked ? (sessions.find((s) => picked.session_id !== undefined && s.session_id === picked.session_id) || picked) : null;
  const accent = labActive ? 'var(--pastel-blue-dark)' : nextLab ? '#d97706' : 'var(--pastel-blue-dark)';

  return (
    <div className="app-container">
      <header className="header">
        <div className="title">
          <Activity size={32} color="var(--accent-color)" />
          <span>Lab Monitor Pro</span>
        </div>
        <div className="actions" style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <LabControls labActive={labActive} nextLab={nextLab} countdown={countdown} busy={busy} onStart={startLab} onEnd={endLab} />
          <div style={{ width: '1px', height: '24px', background: 'var(--border-color)', margin: '0 0.5rem' }}></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)' }}>
            <span>{teacher?.name || 'Teacher'}</span>
            <button onClick={logout} className="btn-icon" title="Logout" style={{ padding: '0.25rem', background: 'rgba(0,0,0,0.05)', borderRadius: '4px' }}>
              <Power size={16} />
            </button>
          </div>
        </div>
      </header>

      {(actionError || connectionError) && (
        <div className="login-error" role="alert" style={{ marginTop: '1rem', display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
          <span>{actionError || connectionError}</span>
          {actionError && <button className="btn-icon" onClick={() => setActionError('')}>Dismiss</button>}
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
        <button style={tabStyle(tab === 'monitor')} onClick={() => setTab('monitor')}>Live monitor</button>
        <button style={tabStyle(tab === 'history')} onClick={() => setTab('history')}>History</button>
      </div>

      {tab === 'history' ? <HistoryView api={api} onOpenActivity={setPicked} /> : (
        <>
          <div className="stats-grid">
            <div className="glass-panel" style={{ borderTop: '4px solid var(--pastel-lavender-dark)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '0.5rem' }}>
                <Users size={24} color="var(--pastel-lavender-dark)" />
                <h3 style={{ color: 'var(--pastel-lavender-dark)' }}>Active Students</h3>
              </div>
              <p style={{ fontSize: '2rem', color: 'var(--text-primary)', fontWeight: '700' }}>{sessions.length}</p>
            </div>
            <div className="glass-panel" style={{ borderTop: '4px solid var(--pastel-blue-dark)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '0.5rem' }}>
                <Clock size={24} color={accent} />
                <h3 style={{ color: accent }}>{labActive ? 'Session Time Elapsed' : nextLab ? 'Starts In' : 'No Active Session'}</h3>
              </div>
              <p style={{ fontSize: '2rem', color: labActive ? 'var(--text-primary)' : nextLab ? accent : 'var(--text-secondary)', fontWeight: '700' }}>
                {labActive ? (elapsed || '--:--:--') : nextLab ? (countdown || '--:--:--') : '--:--:--'}
              </p>
            </div>
          </div>
          <StudentGrid sessions={visible} disconnected={gone} totalCount={sessions.length + gone.length} loading={loading} query={query} onQuery={setQuery}
            onOpen={setPicked} />
          <AttendancePanel records={attendance} />
        </>
      )}

      <StudentModal api={api} student={selected} onClose={() => setPicked(null)} />
    </div>
  );
}
