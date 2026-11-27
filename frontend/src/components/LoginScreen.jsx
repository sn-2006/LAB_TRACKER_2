import React, { useState } from 'react';
import { Activity } from 'lucide-react';
import { errorMessage } from '../lib/api.js';

// Login for Teachers (/api/login) and Lab Assistants (/api/assistant/login).
export default function LoginScreen({ api, onLoggedIn }) {
  const [role, setRole] = useState('teacher'); // 'teacher' | 'lab_assistant'
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    const endpoint = role === 'lab_assistant' ? '/api/assistant/login' : '/api/login';
    const result = await api.post(endpoint, { login_id: loginId, password });
    setBusy(false);
    if (result.ok) {
      setPassword('');
      const profile = role === 'lab_assistant' ? result.data.assistant : result.data.teacher;
      onLoggedIn(result.data.token, role, profile);
    } else {
      setError(errorMessage(result, 'Login failed'));
    }
  };

  return (
    <div className="login-wrapper">
      <div className="login-card">
        <div className="login-header">
          <Activity size={48} color="var(--accent-color)" />
          <h2>Lab Monitor Pro</h2>
          <p>{role === 'lab_assistant' ? 'Lab Assistant Authentication' : 'Teacher Authentication'}</p>
        </div>

        {/* Role toggle tab */}
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', background: 'rgba(0,0,0,0.04)', padding: '0.25rem', borderRadius: '8px' }}>
          <button
            type="button"
            onClick={() => { setRole('teacher'); setError(''); }}
            style={{
              flex: 1,
              padding: '0.4rem',
              borderRadius: '6px',
              border: 'none',
              background: role === 'teacher' ? '#ffffff' : 'transparent',
              color: role === 'teacher' ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontWeight: 600,
              fontSize: '0.85rem',
              cursor: 'pointer',
              boxShadow: role === 'teacher' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
            }}
          >
            Teacher
          </button>
          <button
            type="button"
            onClick={() => { setRole('lab_assistant'); setError(''); }}
            style={{
              flex: 1,
              padding: '0.4rem',
              borderRadius: '6px',
              border: 'none',
              background: role === 'lab_assistant' ? '#ffffff' : 'transparent',
              color: role === 'lab_assistant' ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontWeight: 600,
              fontSize: '0.85rem',
              cursor: 'pointer',
              boxShadow: role === 'lab_assistant' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
            }}
          >
            Lab Assistant
          </button>
        </div>

        <form onSubmit={submit} className="login-form">
          {error && <div className="login-error">{error}</div>}
          <div className="form-group">
            <label>Login ID</label>
            <input type="text" value={loginId} onChange={(e) => setLoginId(e.target.value)} required autoFocus />
          </div>
          <div className="form-group">
            <label>Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy}
            style={{ width: '100%', justifyContent: 'center', marginTop: '1rem', padding: '0.75rem' }}>
            {busy ? 'Authenticating...' : `Sign In as ${role === 'lab_assistant' ? 'Assistant' : 'Teacher'}`}
          </button>
        </form>
      </div>
    </div>
  );
}
