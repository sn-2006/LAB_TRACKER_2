import React, { useEffect, useState } from 'react';
import { Clock, Power } from 'lucide-react';
import { scheduleDefaults, scheduledStartIso, formatClock } from '../lib/time.js';
import { sessionLabel } from '../lib/session.js';

const labelStyle = { color: 'var(--text-secondary)', fontSize: '0.8rem' };
const inputStyle = { padding: '0.25rem 0.4rem', borderRadius: '4px', border: '1px solid var(--border-color)', fontSize: '0.85rem' };
const fieldStyle = { display: 'flex', alignItems: 'center', gap: '0.4rem' };

// Start now / schedule (with laboratory and subject, Phase 9A) / end / cancel the teacher's OWN session.
// Server errors (overlap, laboratory not in service, ...) are shown by the caller (FR-TM-07).
export default function LabControls({ labs, subjects, mine, myNext, countdown, busy, onStart, onEnd }) {
  const [sched, setSched] = useState(() => scheduleDefaults());
  const [duration, setDuration] = useState(60);
  const [labId, setLabId] = useState('');
  const [subjectId, setSubjectId] = useState('');

  // Pick the first available entries once the lists arrive (and when a selection disappears).
  useEffect(() => { if (labs.length && !labs.some((l) => String(l.lab_id) === labId)) setLabId(String(labs[0].lab_id)); }, [labs, labId]);
  useEffect(() => { if (subjects.length && !subjects.some((s) => String(s.subject_id) === subjectId)) setSubjectId(String(subjects[0].subject_id)); }, [subjects, subjectId]);

  const start = (immediate) => {
    if (!labId || !subjectId) return onStart(null, 'Choose a laboratory and a subject to start the session');
    const body = { duration: Number(duration), lab_id: Number(labId), subject_id: Number(subjectId) };
    if (!immediate) {
      const iso = scheduledStartIso(sched.date, sched.time);
      if (!iso) return onStart(null, 'Choose a valid date and time');
      body.scheduled_start = iso;
    }
    return onStart(body);
  };

  if (mine || myNext) {
    const target = mine || myNext;
    return (
      <>
        <span style={{ color: mine ? 'var(--text-secondary)' : '#d97706', fontSize: '0.875rem' }}>
          {mine ? `Running: ${sessionLabel(target)}` : <>⏳ {sessionLabel(target)} starts in <span style={{ fontFamily: 'monospace' }}>{countdown || '--:--:--'}</span> ({formatClock(target.start_time)})</>}
        </span>
        <button onClick={() => onEnd(target, Boolean(mine))} className="btn btn-danger" disabled={busy}>
          <Power size={18} /> {mine ? 'End Session' : 'Cancel Schedule'}
        </button>
      </>
    );
  }

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div style={fieldStyle}>
          <label style={labelStyle}>Laboratory</label>
          <select value={labId} onChange={(e) => setLabId(e.target.value)} style={inputStyle}>
            {labs.length === 0 && <option value="">none</option>}
            {labs.map((l) => <option key={l.lab_id} value={l.lab_id}>{l.lab_name}</option>)}
          </select>
        </div>
        <div style={fieldStyle}>
          <label style={labelStyle}>Subject</label>
          <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} style={inputStyle}>
            {subjects.length === 0 && <option value="">none</option>}
            {subjects.map((s) => <option key={s.subject_id} value={s.subject_id}>{s.subject_code} – {s.subject_name}</option>)}
          </select>
        </div>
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
          <input type="number" min="1" value={duration} onChange={(e) => setDuration(e.target.value)} style={{ ...inputStyle, width: '60px', padding: '0.25rem' }} />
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
