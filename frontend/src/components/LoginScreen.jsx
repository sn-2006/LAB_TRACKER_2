import React, { useState } from 'react';
import { Activity } from 'lucide-react';
import { errorMessage } from '../lib/api.js';

// FR-TA-01: teacher login. Never logs or stores the password.
export default function LoginScreen({ api, onLoggedIn }) {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    const result = await api.post('/api/login', { login_id: loginId, password });
    setBusy(false);
    if (result.ok) {
      setPassword('');
      onLoggedIn(result.data.token, result.data.teacher);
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
          <p>Teacher Authentication</p>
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
            {busy ? 'Authenticating...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
