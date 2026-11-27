import React, { useEffect, useState } from 'react';
import { Activity, Clock, Power, Users } from 'lucide-react';
import { errorMessage } from '../lib/api.js';
import { disconnectedStudents, filterSessions } from '../lib/monitoring.js';
import { formatHms } from '../lib/time.js';
import { mySessions, sessionLabel, sessionsInView } from '../lib/session.js';
import { usePolling } from '../hooks/usePolling.js';
import LabControls from './LabControls.jsx';
import StudentGrid from './StudentGrid.jsx';
import StudentModal from './StudentModal.jsx';
import AttendancePanel from './AttendancePanel.jsx';
import HistoryView from './HistoryView.jsx';

const POLL_MS = 5000;

// Seconds-ticking display of a span relative to `iso` (elapsed when sign = 1, remaining when sign = -1).
export function useTicker(iso, sign) {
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

export const tabStyle = (active) => ({
  background: active ? 'var(--accent-color)' : 'rgba(0,0,0,0.04)', color: active ? '#fff' : 'var(--text-secondary)',
  border: '1px solid var(--border-color)', borderRadius: '999px', padding: '0.35rem 1rem', cursor: 'pointer', fontWeight: 600,
});

export default function TeacherDashboard({ api, profile, teacherId, onLogout }) {
  const [tab, setTab] = useState('monitor');
  const [sessions, setSessions] = useState([]);
  const [live, setLive] = useState([]);
  const [labs, setLabs] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewId, setViewId] = useState(null);           // null = automatic (own running session, else all)
  const [lastSessionId, setLastSessionId] = useState(null);
  const [attendance, setAttendance] = useState({ records: [], final: null, labSessionId: null });
  const [picked, setPicked] = useState(null);
  const [query, setQuery] = useState('');
  const [actionError, setActionError] = useState('');
  const [connectionError, setConnectionError] = useState('');
  const [busy, setBusy] = useState(false);

  const { running: mine, next: myNext } = mySessions(live, teacherId);
  const runningAll = live.filter((s) => s.running);
  const effectiveView = viewId !== null && (viewId === 'all' || runningAll.some((s) => s.lab_session_id === viewId))
    ? viewId : (mine ? mine.lab_session_id : 'all');
  const attendanceId = effectiveView !== 'all' ? effectiveView : lastSessionId;

  const loadCatalogue = async () => {
    const [l, s] = await Promise.all([api.get('/api/laboratories?active=true'), api.get('/api/subjects?active=true')]);
    if (l.ok) setLabs(l.data);
    if (s.ok) setSubjects(s.data);
  };
  useEffect(() => { loadCatalogue(); }, [tab]); // reload after managing laboratories/subjects

  const refresh = async () => {
    const [s, lv] = await Promise.all([api.get('/api/active-sessions'), api.get('/api/lab-sessions/live')]);
    if (s.ok) setSessions(s.data);
    if (lv.ok) setLive(lv.data);
    let a;
    if (attendanceId) {
      a = await api.get(`/api/labs/${attendanceId}/attendance`);
      if (a.ok) setAttendance({ records: a.data.records.map((r) => ({ ...r, lab_session_id: attendanceId })), final: a.data.final, labSessionId: attendanceId });
    } else {
      a = await api.get('/api/attendance');
      if (a.ok) setAttendance({ records: a.data, final: null, labSessionId: null });
    }
    const failed = [s, lv, a].find((r) => r && !r.ok && r.status !== 401);
    setConnectionError(failed ? errorMessage(failed, 'The backend did not answer') : '');
    setLoading(false);
  };
  usePolling(refresh, POLL_MS, true, [attendanceId]);
  useEffect(() => { if (effectiveView !== 'all') setLastSessionId(effectiveView); }, [effectiveView]);

  const elapsed = useTicker(mine ? mine.start_time : null, 1);
  const countdown = useTicker(!mine && myNext ? myNext.start_time : null, -1);

  const startLab = async (body, localError) => {
    if (!body) { setActionError(localError); return; }
    setBusy(true);
    const r = await api.post('/api/start-lab', body);
    setBusy(false);
    if (!r.ok) { setActionError(errorMessage(r, 'Could not start the lab session')); return; }
    setActionError('');
    if (r.data.status === 'active') { setViewId(r.data.session.lab_session_id); setLastSessionId(r.data.session.lab_session_id); }
    await refresh();
  };

  const endLab = async (target, running) => {
    if (!window.confirm(`${running ? 'End' : 'Cancel'} ${sessionLabel(target)}?`)) return;
    setBusy(true);
    const r = await api.post('/api/end-lab', { lab_session_id: target.lab_session_id });
    setBusy(false);
    if (!r.ok) { setActionError(errorMessage(r, 'Could not end the lab session')); return; }
    setActionError('');
    if (running) setLastSessionId(target.lab_session_id);
    await refresh();
  };

  const inView = sessionsInView(sessions, effectiveView);
  const visible = filterSessions(inView, query);
  const gone = effectiveView === 'all' ? [] : filterSessions(disconnectedStudents(attendance.records, sessions, effectiveView), query);
  const selected = picked ? (sessions.find((s) => picked.session_id !== undefined && s.session_id === picked.session_id) || picked) : null;
  const accent = mine ? 'var(--pastel-blue-dark)' : myNext ? '#d97706' : 'var(--pastel-blue-dark)';
  const viewed = runningAll.find((s) => s.lab_session_id === attendance.labSessionId) || live.find((s) => s.lab_session_id === attendance.labSessionId);

  return (
    <div className="app-container">
      <header className="header">
        <div className="title">
          <Activity size={32} color="var(--accent-color)" />
          <span>Lab Monitor Pro</span>
        </div>
        <div className="actions" style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <LabControls labs={labs} subjects={subjects} mine={mine} myNext={myNext} countdown={countdown} busy={busy} onStart={startLab} onEnd={endLab} />
          <div style={{ width: '1px', height: '24px', background: 'var(--border-color)', margin: '0 0.5rem' }}></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)' }}>
            <span>{profile?.name || 'Teacher'}</span>
            <button onClick={onLogout} className="btn-icon" title="Logout" style={{ padding: '0.25rem', background: 'rgba(0,0,0,0.05)', borderRadius: '4px' }}>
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

      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem', flexWrap: 'wrap' }}>
        <button style={tabStyle(tab === 'monitor')} onClick={() => setTab('monitor')}>Live monitor</button>
        <button style={tabStyle(tab === 'history')} onClick={() => setTab('history')}>History</button>
      </div>

      {tab === 'history' && <HistoryView api={api} teacherId={teacherId} onOpenActivity={setPicked} />}
      {tab === 'monitor' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '1rem', flexWrap: 'wrap' }}>
            <label style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Viewing</label>
            <select value={String(effectiveView)} onChange={(e) => setViewId(e.target.value === 'all' ? 'all' : Number(e.target.value))}
              style={{ padding: '0.3rem 0.5rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
              <option value="all">All laboratories ({runningAll.length} running)</option>
              {runningAll.map((s) => <option key={s.lab_session_id} value={s.lab_session_id}>{sessionLabel(s)}{s.created_by === teacherId ? ' – mine' : ''}</option>)}
            </select>
          </div>
          <div className="stats-grid">
            <div className="glass-panel" style={{ borderTop: '4px solid var(--pastel-lavender-dark)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '0.5rem' }}>
                <Users size={24} color="var(--pastel-lavender-dark)" />
                <h3 style={{ color: 'var(--pastel-lavender-dark)' }}>Active Students</h3>
              </div>
              <p style={{ fontSize: '2rem', color: 'var(--text-primary)', fontWeight: '700' }}>{inView.length}</p>
            </div>
            <div className="glass-panel" style={{ borderTop: '4px solid var(--pastel-blue-dark)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '0.5rem' }}>
                <Clock size={24} color={accent} />
                <h3 style={{ color: accent }}>{mine ? 'Your Session: Time Elapsed' : myNext ? 'Your Session Starts In' : 'No Session of Yours'}</h3>
              </div>
              <p style={{ fontSize: '2rem', color: mine ? 'var(--text-primary)' : myNext ? accent : 'var(--text-secondary)', fontWeight: '700' }}>
                {mine ? (elapsed || '--:--:--') : myNext ? (countdown || '--:--:--') : '--:--:--'}
              </p>
            </div>
          </div>
          <StudentGrid sessions={visible} disconnected={gone} totalCount={inView.length + gone.length} loading={loading} query={query} onQuery={setQuery}
            onOpen={setPicked} />
          <AttendancePanel records={attendance.records} final={attendance.final}
            title={viewed ? `Attendance · ${sessionLabel(viewed)}` : attendance.labSessionId ? `Attendance · session #${attendance.labSessionId}` : 'Session Attendance'} />
        </>
      )}

      <StudentModal api={api} student={selected} onClose={() => setPicked(null)} />
    </div>
  );
}
