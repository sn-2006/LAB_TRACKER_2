import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { errorMessage } from '../lib/api.js';
import { formatDateTime, formatMinutes } from '../lib/time.js';
import { StatusBadge } from './AttendancePanel.jsx';

const PAGE_SIZE = 20;
const cell = { padding: '0.5rem 0.75rem', borderBottom: '1px solid var(--border-color)', textAlign: 'left', fontSize: '0.875rem' };
const panel = { marginTop: '1.5rem' };

function LabList({ api, teacherId, onSelect, selectedId }) {
  const [page, setPage] = useState(1);
  const [labs, setLabs] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    api.get(`/api/labs?page=${page}&size=${PAGE_SIZE}`).then((r) => {
      if (!live) return;
      if (r.ok) { setLabs(r.data); setError(''); } else setError(errorMessage(r, 'Could not load lab sessions'));
    });
    return () => { live = false; };
  }, [api, page]);
  const tid = teacherId !== undefined && teacherId !== null ? Number(teacherId) : null;
  const filtered = tid !== null ? labs.filter((l) => Number(l.created_by) === tid) : labs;
  return (
    <div className="glass-panel" style={panel}>
      <h2 style={{ marginTop: 0 }}>Lab sessions</h2>
      {error && <div className="login-error">{error}</div>}
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={cell}>#</th><th style={cell}>Start</th><th style={cell}>End</th><th style={cell}>State</th><th style={cell}>Students</th><th style={cell}>Attendance (P/L/Pa/A)</th><th style={cell}>Teacher</th></tr></thead>
        <tbody>
          {filtered.map((l) => (
            <tr key={l.lab_session_id} onClick={() => onSelect(l.lab_session_id)}
              style={{ cursor: 'pointer', background: l.lab_session_id === selectedId ? 'rgba(236, 72, 153, 0.08)' : 'transparent' }}>
              <td style={cell}>{l.lab_session_id}</td><td style={cell}>{formatDateTime(l.start_time)}</td>
              <td style={cell}>{formatDateTime(l.ended_at || l.end_time)}</td><td style={cell}>{l.state}</td>
              <td style={cell}>{l.participants}</td>
              <td style={cell}>{l.attendance_finalized_at ? `${l.present_count}/${l.late_count}/${l.partial_count}/${l.absent_count}` : '–'}</td>
              <td style={cell}>{l.created_by_name || '–'}</td>
            </tr>
          ))}
          {filtered.length === 0 && <tr><td style={cell} colSpan={7}>No lab sessions on this page.</td></tr>}
        </tbody>
      </table>
      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
        <button className="btn btn-secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <button className="btn btn-secondary" disabled={labs.length < PAGE_SIZE} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

function LabDetail({ api, labId, onOpenActivity }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setDetail(null);
    api.get(`/api/labs/${labId}`).then((r) => {
      if (!live) return;
      if (r.ok) { setDetail(r.data); setError(''); } else setError(errorMessage(r, 'Could not load the lab session'));
    });
    return () => { live = false; };
  }, [api, labId]);
  if (error) return <div className="glass-panel" style={panel}><div className="login-error">{error}</div></div>;
  if (!detail) return null;
  const records = (detail.attendance && detail.attendance.records) || [];
  const pidByUsn = new Map((detail.participants || []).map((p) => [p.usn, p.participation_id]));
  return (
    <div className="glass-panel" style={panel}>
      <h2 style={{ marginTop: 0 }}>Lab #{labId} attendance {detail.attendance && detail.attendance.final ? '(final)' : '(provisional)'}</h2>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={cell}>USN</th><th style={cell}>Name</th><th style={cell}>Status</th><th style={cell}>Connected</th><th style={cell}>First joined</th><th style={cell}>Connections</th><th style={cell}></th></tr></thead>
        <tbody>
          {records.map((r) => (
            <tr key={r.usn}>
              <td style={cell}>{r.usn}</td><td style={cell}>{r.name}</td><td style={cell}><StatusBadge status={r.status} /></td>
              <td style={cell}>{formatMinutes(r.connected_seconds)}</td><td style={cell}>{formatDateTime(r.first_joined_at)}</td>
              <td style={cell}>{r.connection_count}</td>
              <td style={cell}>{pidByUsn.has(r.usn) && (
                <button className="btn btn-secondary" onClick={() => onOpenActivity({ usn: r.usn, name: r.name, participation_id: pidByUsn.get(r.usn), lab_session_id: labId })}>Activity</button>
              )}</td>
            </tr>
          ))}
          {records.length === 0 && <tr><td style={cell} colSpan={7}>No attendance records for this lab.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function StudentSearch({ api, onOpenActivity }) {
  const [q, setQ] = useState('');
  const [students, setStudents] = useState([]);
  const [usn, setUsn] = useState(null);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      api.get(`/api/students?q=${encodeURIComponent(q)}`).then((r) => {
        if (!live) return;
        if (r.ok) { setStudents(r.data); setError(''); } else setError(errorMessage(r, 'Search failed'));
      });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [api, q]);
  useEffect(() => {
    if (!usn) return undefined;
    let live = true;
    api.get(`/api/students/${encodeURIComponent(usn)}/history`).then((r) => {
      if (live) { if (r.ok) setHistory(r.data); else setError(errorMessage(r, 'Could not load history')); }
    });
    return () => { live = false; };
  }, [api, usn]);
  return (
    <div className="glass-panel" style={panel}>
      <h2 style={{ marginTop: 0 }}>Student history</h2>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
        <Search size={18} color="#a855f7" />
        <input type="text" value={q} placeholder="USN, name or login ID" onChange={(e) => setQ(e.target.value)}
          style={{ padding: '0.4rem 0.6rem', borderRadius: '8px', border: '1px solid var(--border-color)', width: '260px' }} />
      </div>
      {error && <div className="login-error">{error}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
        {students.map((s) => (
          <button key={s.usn} className={s.usn === usn ? 'btn btn-primary' : 'btn btn-secondary'} onClick={() => setUsn(s.usn)}>
            {s.usn} · {s.name}
          </button>
        ))}
      </div>
      {usn && (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={cell}>Lab</th><th style={cell}>Start</th><th style={cell}>Joined</th><th style={cell}>Status</th><th style={cell}>Connected</th><th style={cell}></th></tr></thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.participation_id}>
                <td style={cell}>#{h.lab_session_id}</td><td style={cell}>{formatDateTime(h.start_time)}</td>
                <td style={cell}>{formatDateTime(h.first_joined_at)}</td>
                <td style={cell}>{h.status ? <StatusBadge status={h.status} /> : 'not finalised'}</td>
                <td style={cell}>{h.connected_seconds === null || h.connected_seconds === undefined ? '–' : formatMinutes(h.connected_seconds)}</td>
                <td style={cell}><button className="btn btn-secondary" onClick={() => onOpenActivity({ usn, name: (students.find((s) => s.usn === usn) || {}).name || usn, participation_id: h.participation_id, lab_session_id: h.lab_session_id })}>Activity</button></td>
              </tr>
            ))}
            {history.length === 0 && <tr><td style={cell} colSpan={6}>{usn} has not joined any lab through the agent.</td></tr>}
          </tbody>
        </table>
      )}
    </div>
  );
}

// FR-HI-01..04: past labs (with attendance counts), per-lab attendance and per-student history; "Activity"
// opens the recorded timeline of that participation (FR-HI-02/04).
export default function HistoryView({ api, teacherId = null, onOpenActivity }) {
  const [labId, setLabId] = useState(null);
  return (
    <>
      <LabList api={api} teacherId={teacherId} onSelect={setLabId} selectedId={labId} />
      {labId && <LabDetail api={api} labId={labId} onOpenActivity={onOpenActivity} />}
      <StudentSearch api={api} onOpenActivity={onOpenActivity} />
    </>
  );
}
