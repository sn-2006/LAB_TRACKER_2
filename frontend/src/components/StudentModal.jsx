import React, { useEffect, useRef, useState } from 'react';
import { FileCode2, Terminal, X, AlertTriangle } from 'lucide-react';
import { usePolling } from '../hooks/usePolling.js';
import { FILE_EVENT_LABEL, formatBytes, mergeEvents, parseFileLogs, splitTimeline } from '../lib/monitoring.js';
import { formatClock } from '../lib/time.js';

const TIMELINE_POLL_MS = 3000;
const noteStyle = { margin: '0 0 0.5rem 0', padding: '0.4rem 0.6rem', borderRadius: '8px', background: 'rgba(254, 215, 170, 0.35)', color: '#92400e', fontSize: '0.8rem' };

function noteText(e) {
  if (e.type === 'monitor.gap') return `Monitoring gap (${(e.data && e.data.reason) || 'unknown'})`;
  if (e.type === 'agent.started') return 'Agent started';
  if (e.type === 'agent.stopped') return `Agent stopped${e.data && e.data.reason ? ` (${e.data.reason})` : ''}`;
  return e.type;
}

// FR-TM-03..06: incremental agent timeline (commands, files by path, gaps), polled with the server cursor.
function AgentTimeline({ api, participationId }) {
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const cursor = useRef(null);
  const inFlight = useRef(false);

  useEffect(() => { setEvents([]); setError(''); cursor.current = null; }, [participationId]);

  usePolling(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      // Drain every page that is ready (max 200 per request).
      for (let page = 0; page < 20; page += 1) {
        const q = cursor.current ? `?after=${encodeURIComponent(cursor.current)}` : '';
        const result = await api.get(`/api/participations/${participationId}/events${q}`);
        if (!result.ok) { setError((result.data && result.data.error) || 'Timeline unavailable'); return; }
        setError('');
        const { events: batch, next_cursor: next } = result.data;
        cursor.current = next;
        if (batch.length) setEvents((prev) => mergeEvents(prev, batch));
        if (batch.length < 200) return;
      }
    } finally {
      inFlight.current = false;
    }
  }, TIMELINE_POLL_MS, Boolean(participationId), [participationId]);

  const { commands, files, notes } = splitTimeline(events);
  return (
    <div className="modal-body">
      <div className="modal-section" style={{ borderRight: '1px solid var(--border-color)', paddingRight: '1.5rem' }}>
        <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--pastel-coral-dark)' }}>
          <Terminal size={18} /> Terminal Activity
        </h3>
        {error && <div style={noteStyle}>{error}</div>}
        {notes.map((n) => (
          <div key={n.event_id} style={noteStyle}><AlertTriangle size={12} /> {formatClock(n.occurred_at)} {noteText(n)}</div>
        ))}
        <div className="code-block" style={{ flex: 1, whiteSpace: 'pre-wrap', overflowY: 'auto' }}>
          {commands.length === 0 ? 'No commands recorded yet.' : commands.map((c) => (
            <div key={c.event_id} style={{ marginBottom: '0.35rem' }}>
              <span style={{ opacity: 0.6 }}>[{formatClock(c.occurred_at)}] {c.data.cwd ? `${c.data.cwd} ` : ''}$ </span>
              {c.data.command}
              {c.data.redacted && <span style={{ color: '#d97706' }}> [redacted]</span>}
              {c.data.command_truncated && <span style={{ color: '#d97706' }}> [truncated]</span>}
              {c.data.exit_code !== null && c.data.exit_code !== undefined && c.data.exit_code !== 0 &&
                <span style={{ color: 'var(--danger-color)' }}> (exit {c.data.exit_code})</span>}
            </div>
          ))}
        </div>
      </div>
      <div className="modal-section">
        <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--accent-color)' }}>
          <FileCode2 size={18} /> Workspace Files
        </h3>
        <div className="code-block" style={{ flex: 1, overflowY: 'auto', background: 'var(--bg-color)', color: 'var(--text-primary)', border: '1px solid var(--border-color)' }}>
          {files.length === 0 ? 'No file activity recorded.' : files.map((f) => (
            <div key={f.path} style={{ marginBottom: '1rem' }}>
              <div style={{ color: '#b45309', fontWeight: 'bold', marginBottom: '0.25rem', textDecoration: f.last.type === 'file.deleted' ? 'line-through' : 'none' }}>
                📄 {f.path}
              </div>
              {f.events.map((e) => (
                <div key={e.event_id} style={{ marginLeft: '1rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                  → {formatClock(e.occurred_at)} {FILE_EVENT_LABEL[e.type] || e.type}
                  {e.data.size !== null && e.data.size !== undefined && e.type !== 'file.deleted' ? ` · ${formatBytes(e.data.size)}` : ''}
                  {e.data.binary ? ' · binary' : ''}
                  {e.data.sha256 ? <span style={{ opacity: 0.6 }}> · {e.data.sha256.slice(0, 12)}</span> : null}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// FR-TM-09: sessions of the old start_lab.sh flow keep their flat-file view (read-only).
function LegacyLogs({ student }) {
  const files = parseFileLogs(student.files);
  return (
    <div className="modal-body">
      <div className="modal-section" style={{ borderRight: '1px solid var(--border-color)', paddingRight: '1.5rem' }}>
        <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--pastel-coral-dark)' }}>
          <Terminal size={18} /> Terminal Activity (legacy)
        </h3>
        <div className="code-block" style={{ flex: 1, whiteSpace: 'pre-wrap' }}>{student.terminal || 'No commands recorded yet.'}</div>
      </div>
      <div className="modal-section">
        <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--accent-color)' }}>
          <FileCode2 size={18} /> Source Files (legacy)
        </h3>
        <div className="code-block" style={{ flex: 1, overflowY: 'auto', background: 'var(--bg-color)', color: 'var(--text-primary)', border: '1px solid var(--border-color)' }}>
          {files.length === 0 ? 'No files tracked.' : files.map((f) => (
            <div key={f.file} style={{ marginBottom: '1.5rem' }}>
              <div style={{ color: '#b45309', fontWeight: 'bold', marginBottom: '0.5rem' }}>📄 {f.file}</div>
              {f.events.map((ev, i) => (
                <div key={i} style={{ marginLeft: '1rem', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
                  <div>→ {ev.type}</div>
                  {ev.content && (
                    <div style={{ background: 'rgba(0,0,0,0.03)', padding: '0.5rem', borderRadius: '8px', marginTop: '0.25rem', whiteSpace: 'pre-wrap', color: 'var(--text-primary)', fontFamily: 'monospace', border: '1px solid rgba(0,0,0,0.05)' }}>
                      {ev.content}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function StudentModal({ api, student, onClose }) {
  return (
    <div className={`modal-overlay ${student ? 'open' : ''}`}>
      <div className="modal-content">
        <div className="modal-header">
          <div>
            <h2 style={{ marginBottom: '0.25rem' }}>{student?.name}</h2>
            <p style={{ fontSize: '0.875rem', display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
              <span>USN: {student?.usn}</span>
              {student?.session_id !== undefined && <span>Session ID: {student.session_id}</span>}
              {student?.session_id === undefined && student?.lab_session_id && <span>Lab #{student.lab_session_id} (recorded activity)</span>}
              {student?.connection_state === 'STALE' && <span style={{ color: '#b45309' }}>Connection lost — showing data received so far</span>}
            </p>
          </div>
          <button className="btn-icon" onClick={onClose}><X size={24} /></button>
        </div>
        {student && (student.participation_id
          ? <AgentTimeline api={api} participationId={student.participation_id} />
          : <LegacyLogs student={student} />)}
      </div>
    </div>
  );
}
