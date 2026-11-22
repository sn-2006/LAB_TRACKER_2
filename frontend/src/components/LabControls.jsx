import React, { useState } from 'react';
import { Clock, Power } from 'lucide-react';
import { scheduleDefaults, scheduledStartIso, formatClock } from '../lib/time.js';

const labelStyle = { color: 'var(--text-secondary)', fontSize: '0.8rem' };
const inputStyle = { padding: '0.25rem 0.4rem', borderRadius: '4px', border: '1px solid var(--border-color)', fontSize: '0.85rem' };
const fieldStyle = { display: 'flex', alignItems: 'center', gap: '0.4rem' };

// Start now / schedule / end / cancel (FR-LS-01..05). Server errors are shown, not swallowed (FR-TM-07).
export default function LabControls({ labActive, nextLab, countdown, busy, onStart, onEnd }) {
  const [sched, setSched] = useState(() => scheduleDefaults());
  const [duration, setDuration] = useState(60);

  const start = (immediate) => {
    const body = { duration: Number(duration) };
    if (!immediate) {
      const iso = scheduledStartIso(sched.date, sched.time);
      if (!iso) return onStart(null, 'Choose a valid date and time');
      body.scheduled_start = iso;
    }
    return onStart(body);
  };

  if (labActive || nextLab) {
    return (
      <>
        {!labActive && nextLab && (
          <span style={{ color: '#d97706', fontSize: '0.875rem', fontFamily: 'monospace' }}>
            ⏳ Starts in {countdown || '--:--:--'} &nbsp;({formatClock(nextLab.start_time)})
          </span>
        )}
        <button onClick={onEnd} className="btn btn-danger" disabled={busy}>
          <Power size={18} /> {labActive ? 'Stop Session' : 'Cancel Schedule'}
        </button>
      </>
    );
  }

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div style={fieldStyle}>
          <label style={labelStyle}>Date</label>
          <input type="date" value={sched.date} onChange={(e) => setSched({ ...sched, date: e.target.value })} style={inputStyle} />
        </div>
        <div style={fieldStyle}>
          <label style={labelStyle}>Time</label>
          <input type="time" value={sched.time} onChange={(e) => setSched({ ...sched, time: e.target.value })} style={inputStyle} />
        </div>
        <div style={fieldStyle}>
          <label style={labelStyle}>Duration (min)</label>
          <input type="number" min="1" value={duration} onChange={(e) => setDuration(e.target.value)}
            style={{ ...inputStyle, width: '60px', padding: '0.25rem' }} />
        </div>
      </div>
      <button onClick={() => start(true)} disabled={busy} className="btn btn-secondary"
        style={{ background: 'rgba(0,0,0,0.05)', border: '1px solid rgba(0,0,0,0.1)' }}>
        <Power size={16} /> Now
      </button>
      <button onClick={() => start(false)} disabled={busy} className="btn btn-primary">
        <Clock size={16} /> Schedule
      </button>
    </>
  );
}
