import React, { useEffect, useState } from 'react';
import { errorMessage } from '../lib/api.js';

const cell = { padding: '0.45rem 0.6rem', borderBottom: '1px solid var(--border-color)', textAlign: 'left', fontSize: '0.875rem', verticalAlign: 'top' };
const input = { padding: '0.35rem 0.5rem', borderRadius: '8px', border: '1px solid var(--border-color)', fontSize: '0.875rem' };
const panel = { marginTop: '1.5rem' };
const row = { display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.75rem' };

function Notice({ text, ok }) {
  if (!text) return null;
  return <div className={ok ? undefined : 'login-error'} style={ok ? { color: '#047857', marginBottom: '0.5rem' } : { marginBottom: '0.5rem' }}>{text}</div>;
}

// Laboratories: name, department, in service (Phase 9A). Location removed per requirements.
function Laboratories({ api }) {
  const [labs, setLabs] = useState([]);
  const [form, setForm] = useState({ lab_name: '', department: '' });
  const [msg, setMsg] = useState({ text: '', ok: true });
  const load = async () => {
    const r = await api.get('/api/laboratories');
    if (r.ok) setLabs(r.data);
    else setMsg({ text: errorMessage(r, 'Failed to load laboratories'), ok: false });
  };
  useEffect(() => { load(); }, []);

  const create = async (e) => {
    e.preventDefault();
    const payload = {
      lab_name: form.lab_name.trim(),
      department: form.department.trim() || undefined,
    };
    const r = await api.post('/api/laboratories', payload);
    if (r.ok) {
      setMsg({ text: `Laboratory "${r.data.lab_name}" created.`, ok: true });
      setForm({ lab_name: '', department: '' });
      load();
    } else {
      setMsg({ text: errorMessage(r, 'Could not create the laboratory'), ok: false });
    }
  };

  const toggle = async (lab) => {
    const r = await api.patch(`/api/laboratories/${lab.lab_id}`, { in_service: !lab.in_service });
    if (r.ok) {
      setMsg({ text: '', ok: true });
    } else {
      setMsg({ text: errorMessage(r, 'Could not update the laboratory'), ok: false });
    }
    load();
  };

  const edit = async (lab, field) => {
    const value = window.prompt(`New ${field.replace('_', ' ')} for ${lab.lab_name}`, lab[field] || '');
    if (value === null) return;
    const trimmed = value.trim();
    const r = await api.patch(`/api/laboratories/${lab.lab_id}`, {
      [field]: trimmed === '' && field !== 'lab_name' ? null : trimmed,
    });
    if (r.ok) {
      setMsg({ text: `Updated ${lab.lab_name}.`, ok: true });
    } else {
      setMsg({ text: errorMessage(r, 'Could not update the laboratory'), ok: false });
    }
    load();
  };

  return (
    <div className="glass-panel" style={panel}>
      <h2 style={{ marginTop: 0 }}>Laboratories</h2>
      <Notice {...msg} />
      <form onSubmit={create} style={row}>
        <input
          style={input}
          placeholder="Name, e.g. CSE Lab 4"
          value={form.lab_name}
          onChange={(e) => setForm({ ...form, lab_name: e.target.value })}
          required
          maxLength={100}
        />
        <input
          style={input}
          placeholder="Department (optional)"
          value={form.department}
          onChange={(e) => setForm({ ...form, department: e.target.value })}
          maxLength={100}
        />
        <button className="btn btn-primary" type="submit">Add laboratory</button>
      </form>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={cell}>ID</th>
              <th style={cell}>Laboratory</th>
              <th style={cell}>Department</th>
              <th style={cell}>Assigned Assistant</th>
              <th style={cell}>Status</th>
            </tr>
          </thead>
          <tbody>
            {labs.map((l) => (
              <tr key={l.lab_id}>
                <td style={cell}>#{l.lab_id}</td>
                <td style={cell}><button className="btn-icon" onClick={() => edit(l, 'lab_name')} title="Click to rename">{l.lab_name}</button></td>
                <td style={cell}><button className="btn-icon" onClick={() => edit(l, 'department')} title="Click to edit">{l.department || '–'}</button></td>
                <td style={cell}>
                  {l.assistant_name ? `${l.assistant_name} (${l.assistant_login_id})` : <span style={{ color: 'var(--text-secondary)' }}>None (managed by admin)</span>}
                </td>
                <td style={cell}><button className="btn btn-secondary" onClick={() => toggle(l)}>{l.in_service ? 'In service' : 'Out of service'}</button></td>
              </tr>
            ))}
            {labs.length === 0 && (
              <tr><td style={cell} colSpan={5}>No laboratories defined yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Subjects and their expected cohort (enrolment). Empty enrolment = every active student is expected.
function Subjects({ api }) {
  const [subjects, setSubjects] = useState([]);
  const [form, setForm] = useState({ subject_code: '', subject_name: '' });
  const [msg, setMsg] = useState({ text: '', ok: true });
  const [editing, setEditing] = useState(null);
  const [usnText, setUsnText] = useState('');
  const load = async () => {
    const r = await api.get('/api/subjects');
    if (r.ok) setSubjects(r.data);
    else setMsg({ text: errorMessage(r, 'Failed to load subjects'), ok: false });
  };
  useEffect(() => { load(); }, []);

  const create = async (e) => {
    e.preventDefault();
    const payload = {
      subject_code: form.subject_code.trim(),
      subject_name: form.subject_name.trim(),
    };
    const r = await api.post('/api/subjects', payload);
    if (r.ok) {
      setMsg({ text: `Subject ${r.data.subject_code} created.`, ok: true });
      setForm({ subject_code: '', subject_name: '' });
      load();
    } else {
      setMsg({ text: errorMessage(r, 'Could not create the subject'), ok: false });
    }
  };

  const toggle = async (s) => {
    const r = await api.patch(`/api/subjects/${s.subject_id}`, { is_active: !s.is_active });
    if (!r.ok) setMsg({ text: errorMessage(r, 'Could not update the subject'), ok: false });
    load();
  };

  const openEnrolment = async (s) => {
    const r = await api.get(`/api/subjects/${s.subject_id}/students`);
    setEditing(s);
    setUsnText(r.ok ? r.data.map((x) => x.usn).join('\n') : '');
  };

  const saveEnrolment = async () => {
    const usns = usnText.split(/[\s,;]+/).map((u) => u.trim()).filter(Boolean);
    const r = await api.put(`/api/subjects/${editing.subject_id}/students`, { usns });
    if (r.ok) {
      setMsg({ text: `${editing.subject_code}: ${r.data.length} student(s) enrolled.`, ok: true });
      setEditing(null);
      load();
      return;
    }
    const unknown = r.data && r.data.unknown ? `: ${r.data.unknown.join(', ')}` : '';
    setMsg({ text: `${errorMessage(r, 'Could not save the enrolment')}${unknown}`, ok: false });
  };

  return (
    <div className="glass-panel" style={panel}>
      <h2 style={{ marginTop: 0 }}>Subjects</h2>
      <Notice {...msg} />
      <form onSubmit={create} style={row}>
        <input
          style={{ ...input, width: '110px' }}
          placeholder="Code, e.g. DBMS"
          value={form.subject_code}
          onChange={(e) => setForm({ ...form, subject_code: e.target.value })}
          required
          maxLength={20}
        />
        <input
          style={input}
          placeholder="Name, e.g. Database Systems"
          value={form.subject_name}
          onChange={(e) => setForm({ ...form, subject_name: e.target.value })}
          required
          maxLength={100}
        />
        <button className="btn btn-primary" type="submit">Add subject</button>
      </form>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={cell}>Code</th>
              <th style={cell}>Name</th>
              <th style={cell}>Expected students</th>
              <th style={cell}>Status</th>
            </tr>
          </thead>
          <tbody>
            {subjects.map((s) => (
              <tr key={s.subject_id}>
                <td style={cell}><strong>{s.subject_code}</strong></td>
                <td style={cell}>{s.subject_name}</td>
                <td style={cell}>
                  <button className="btn btn-secondary" onClick={() => openEnrolment(s)}>
                    {s.enrolled > 0 ? `${s.enrolled} enrolled` : 'all active students'}
                  </button>
                </td>
                <td style={cell}>
                  <button className="btn btn-secondary" onClick={() => toggle(s)}>
                    {s.is_active ? 'Active' : 'Inactive'}
                  </button>
                </td>
              </tr>
            ))}
            {subjects.length === 0 && (
              <tr><td style={cell} colSpan={4}>No subjects defined yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {editing && (
        <div style={{ marginTop: '1rem', background: 'rgba(0,0,0,0.02)', padding: '1rem', borderRadius: '8px' }}>
          <h3 style={{ marginTop: 0 }}>Enrolment · {editing.subject_code}</h3>
          <p style={{ fontSize: '0.85rem' }}>One USN per line (or separated by commas). Leave empty to expect every active student.</p>
          <textarea
            value={usnText}
            onChange={(e) => setUsnText(e.target.value)}
            rows={8}
            style={{ ...input, width: '100%', maxWidth: '420px', fontFamily: 'monospace' }}
          />
          <div style={{ ...row, marginTop: '0.5rem' }}>
            <button className="btn btn-primary" onClick={saveEnrolment}>Save enrolment</button>
            <button className="btn btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ManageView({ api }) {
  return (
    <>
      <Laboratories api={api} />
      <Subjects api={api} />
    </>
  );
}
