import React from 'react';
import { Users } from 'lucide-react';
import { attendanceCounts } from '../lib/monitoring.js';
import { formatMinutes, formatClock } from '../lib/time.js';

export const STATUS_STYLE = {
  present: { background: 'rgba(16, 185, 129, 0.12)', color: '#047857' },
  late: { background: 'rgba(217, 119, 6, 0.14)', color: '#b45309' },
  partial: { background: 'rgba(168, 85, 247, 0.14)', color: '#7e22ce' },
  absent: { background: 'rgba(239, 68, 68, 0.12)', color: '#b91c1c' },
};

export function StatusBadge({ status }) {
  if (!status) return null;
  const s = STATUS_STYLE[status] || STATUS_STYLE.absent;
  return <span style={{ ...s, padding: '0.1rem 0.5rem', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 600, textTransform: 'capitalize' }}>{status}</span>;
}

// FR-AT-04..06: attendance of the latest started lab with policy statuses (provisional until finalised).
// Labs created before Phase 8 return the legacy list without statuses and are shown as before.
export default function AttendancePanel({ records }) {
  if (!records || records.length === 0) return null;
  const policyBased = records.some((r) => r.status);
  const final = records.some((r) => r.final);
  const counts = attendanceCounts(records);
  return (
    <div className="glass-panel" style={{ marginTop: '2rem', borderTop: '4px solid var(--pastel-mint-dark)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
        <Users size={24} color="var(--pastel-mint-dark)" />
        <h2 style={{ margin: 0 }}>Session Attendance</h2>
        {policyBased && (
          <span style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
            {final ? 'Final' : 'Provisional'} · {counts.present} present · {counts.late} late · {counts.partial} partial · {counts.absent} absent
          </span>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '1rem' }}>
        {records.map((s) => (
          <div key={s.usn} style={{ background: 'rgba(255, 247, 251, 0.8)', border: '1px solid var(--border-color)', padding: '0.75rem', borderRadius: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
              <div style={{ fontWeight: 'bold' }}>{s.name}</div>
              <StatusBadge status={s.status} />
            </div>
            <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>{s.usn}</div>
            {policyBased && s.status !== 'absent' && (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                {formatMinutes(s.connected_seconds)} connected · joined {formatClock(s.first_joined_at)}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
