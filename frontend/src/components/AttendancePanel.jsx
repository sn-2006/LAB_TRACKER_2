import React from 'react';
import { Users } from 'lucide-react';
import { formatMinutes, formatClock } from '../lib/time.js';
import { attendanceSummary, formatPercent } from '../lib/session.js';

export const STATUS_STYLE = {
  present: { background: 'rgba(16, 185, 129, 0.12)', color: '#047857' },
  late: { background: 'rgba(217, 119, 6, 0.14)', color: '#b45309' },
  partial: { background: 'rgba(168, 85, 247, 0.14)', color: '#7e22ce' },
  absent: { background: 'rgba(239, 68, 68, 0.12)', color: '#b91c1c' },
};

const pill = { padding: '0.1rem 0.5rem', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 600, textTransform: 'capitalize' };

export function StatusBadge({ status }) {
  if (!status) return null;
  return <span style={{ ...(STATUS_STYLE[status] || STATUS_STYLE.absent), ...pill }}>{status}</span>;
}

// Phase 9B: late is an indicator next to the status, not a status of its own.
export function LateBadge({ late }) {
  if (!late) return null;
  return <span style={{ ...STATUS_STYLE.late, ...pill }} title="Joined after the late threshold">late</span>;
}

// Attendance of one session: present / partial / absent with attendance % of the actual duration and a late
// indicator (provisional while the session runs, final afterwards). Pre-Phase 8 labs keep their plain list.
export default function AttendancePanel({ records, title = 'Session Attendance', final = null }) {
  if (!records || records.length === 0) return null;
  const policyBased = records.some((r) => r.status);
  const isFinal = final === null ? records.some((r) => r.final) : final;
  const c = attendanceSummary(records);
  return (
    <div className="glass-panel" style={{ marginTop: '2rem', borderTop: '4px solid var(--pastel-mint-dark)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
        <Users size={24} color="var(--pastel-mint-dark)" />
        <h2 style={{ margin: 0 }}>{title}</h2>
        {policyBased && (
          <span style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
            {isFinal ? 'Final' : 'Provisional'} · {c.present} present · {c.partial} partial · {c.absent} absent · {c.late} late
          </span>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '1rem' }}>
        {records.map((s) => (
          <div key={s.usn} style={{ background: 'rgba(255, 247, 251, 0.8)', border: '1px solid var(--border-color)', padding: '0.75rem', borderRadius: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'center' }}>
              <div style={{ fontWeight: 'bold' }}>{s.name}</div>
              <span style={{ display: 'flex', gap: '0.25rem' }}><StatusBadge status={s.status} /><LateBadge late={s.late} /></span>
            </div>
            <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>{s.usn}</div>
            {policyBased && s.connection_count > 0 && (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                {formatPercent(s.attendance_percent)} · {formatMinutes(s.connected_seconds)} connected · joined {formatClock(s.first_joined_at)}
              </div>
            )}
            {policyBased && !s.connection_count && <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>Never joined</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
