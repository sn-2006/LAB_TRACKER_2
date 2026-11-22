import React from 'react';
import { Activity, Clock, Search } from 'lucide-react';
import { connectionLabel } from '../lib/monitoring.js';
import { formatClock } from '../lib/time.js';

const TONES = {
  ok: { background: 'rgba(216, 180, 254, 0.2)', color: '#9333ea', border: '1px solid rgba(216, 180, 254, 0.4)', dot: '#a855f7' },
  warn: { background: 'rgba(254, 215, 170, 0.35)', color: '#b45309', border: '1px solid rgba(217, 119, 6, 0.4)', dot: '#d97706' },
};

function StudentCard({ student, onOpen }) {
  const label = connectionLabel(student.connection_state);
  const tone = TONES[label.tone];
  return (
    <div className="student-card" onClick={() => onOpen(student)}
      style={{
        background: 'linear-gradient(135deg, rgba(255, 255, 255, 0.9), rgba(251, 207, 232, 0.2))',
        borderLeft: `4px solid ${label.tone === 'warn' ? '#d97706' : '#db2777'}`,
        borderTop: '1px solid rgba(236, 72, 153, 0.15)', borderRight: '1px solid rgba(236, 72, 153, 0.15)',
        borderBottom: '1px solid rgba(236, 72, 153, 0.15)', boxShadow: '0 4px 15px rgba(236, 72, 153, 0.05)',
      }}>
      <div className="student-header">
        <div className="student-info">
          <h3 style={{ color: '#3b0764' }}>{student.name}</h3>
          <span style={{ color: '#a855f7' }}>{student.usn}</span>
        </div>
        <div className="status-indicator" style={{ background: tone.background, color: tone.color, border: tone.border }}>
          <div className="loader-pulse" style={{ backgroundColor: tone.dot }}></div>
          {label.text}
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem', marginTop: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#a855f7' }}>
          <Clock size={14} color="#db2777" />
          {new Date(student.login_time).toLocaleTimeString()}
        </div>
        <div style={{ color: '#d8b4fe' }}>ID: {student.session_id}</div>
      </div>
    </div>
  );
}

// Joined this lab, no open connection (FR-TM-02 "disconnected"); the student must start the agent again.
function DisconnectedCard({ student }) {
  return (
    <div className="student-card" style={{ opacity: 0.6, cursor: 'default', borderLeft: '4px solid #9ca3af', background: 'rgba(255,255,255,0.7)' }}>
      <div className="student-header">
        <div className="student-info">
          <h3 style={{ color: '#3b0764' }}>{student.name}</h3>
          <span style={{ color: '#a855f7' }}>{student.usn}</span>
        </div>
        <div className="status-indicator" style={{ background: 'rgba(156,163,175,0.2)', color: '#4b5563', border: '1px solid rgba(156,163,175,0.5)' }}>Disconnected</div>
      </div>
      <div style={{ fontSize: '0.875rem', marginTop: '0.5rem', color: '#6b7280' }}>Last seen {formatClock(student.last_seen_at)}</div>
    </div>
  );
}

// FR-TM-01/02: connected workstations with connection state; TD-20: working USN/name search.
export default function StudentGrid({ sessions, disconnected = [], totalCount, loading, query, onQuery, onOpen }) {
  return (
    <div style={{
      background: 'linear-gradient(135deg, #fff4f8, #fcf7ff)', borderRadius: '32px', padding: '2.5rem',
      boxShadow: '0 6px 24px rgba(236, 72, 153, 0.08), 0 16px 40px rgba(168, 85, 247, 0.08), inset 0 2px 10px rgba(255,255,255,0.8)',
      border: '1px solid rgba(236, 72, 153, 0.12)', marginTop: '1.5rem', position: 'relative', overflow: 'hidden',
    }}>
      <div style={{ position: 'absolute', top: '-100px', right: '-100px', width: '300px', height: '300px', background: 'radial-gradient(circle, rgba(251, 207, 232, 0.5) 0%, transparent 70%)', filter: 'blur(40px)', zIndex: 0 }} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '2rem', position: 'relative', zIndex: 1, flexWrap: 'wrap', gap: '1rem' }}>
        <h2 style={{ margin: 0, color: '#6b21a8' }}>Connected Workstations</h2>
        <div className="search-container" style={{
          background: 'rgba(255, 247, 251, 0.9)', padding: '0.6rem 1.25rem', display: 'flex', gap: '0.75rem', borderRadius: '16px',
          border: '1px solid rgba(236, 72, 153, 0.2)', boxShadow: '0 2px 10px rgba(236, 72, 153, 0.05), inset 0 2px 4px rgba(255,255,255,1)', alignItems: 'center',
        }}>
          <Search size={18} color="#a855f7" />
          <input type="text" placeholder="Search USN or name..." value={query} onChange={(e) => onQuery(e.target.value)}
            style={{ background: 'transparent', border: 'none', color: '#4c1d95', outline: 'none', fontSize: '0.95rem', width: '200px' }} />
        </div>
      </div>
      <div style={{
        background: 'rgba(255, 255, 255, 0.4)', borderRadius: '24px', padding: sessions.length + disconnected.length === 0 ? '4rem 2rem' : '2rem',
        border: '1px dashed rgba(236, 72, 153, 0.2)', boxShadow: 'inset 0 4px 15px rgba(236, 72, 153, 0.02)', position: 'relative', zIndex: 1,
      }}>
        {sessions.length === 0 && disconnected.length === 0 && !loading ? (
          <div style={{ textAlign: 'center', color: '#9333ea' }}>
            <div style={{
              background: 'linear-gradient(135deg, #fbcfe8, #e9d5ff)', width: '80px', height: '80px', borderRadius: '50%',
              display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem auto', boxShadow: '0 8px 24px rgba(236, 72, 153, 0.2)',
            }}>
              <Activity size={36} color="#a855f7" />
            </div>
            <h3 style={{ color: '#6b21a8' }}>{totalCount > 0 ? 'No workstation matches the search' : 'No Active Workstations'}</h3>
            <p style={{ marginTop: '0.5rem', color: '#a855f7' }}>
              {totalCount > 0 ? 'Clear the search box to see every student.' : 'Students appear here once they start the lab agent.'}
            </p>
          </div>
        ) : (
          <div className="student-grid" style={{ marginTop: 0 }}>
            {sessions.map((s) => <StudentCard key={s.session_id} student={s} onOpen={onOpen} />)}
            {disconnected.map((s) => <DisconnectedCard key={`d-${s.usn}`} student={s} />)}
          </div>
        )}
      </div>
    </div>
  );
}
