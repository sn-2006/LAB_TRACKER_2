import React, { useMemo, useRef, useState } from 'react';
import { createApi } from './lib/api.js';
import { readStoredLogin, storeLogin, clearLogin, decodeClaims } from './lib/session.js';
import LoginScreen from './components/LoginScreen.jsx';
import TeacherDashboard from './components/TeacherDashboard.jsx';
import AssistantDashboard from './components/AssistantDashboard.jsx';

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3001';
const POLL_MS = 5000;

export default function App() {
  const [session, setSession] = useState(() => readStoredLogin(localStorage));
  const tokenRef = useRef(session.token);
  tokenRef.current = session.token;

  const logout = () => {
    clearLogin(localStorage);
    setSession({ token: null, role: null, profile: null });
  };
  const logoutRef = useRef(logout);
  logoutRef.current = logout;

  const api = useMemo(() => createApi({
    baseUrl: BACKEND_URL,
    getToken: () => tokenRef.current,
    onUnauthorized: () => logoutRef.current(),
  }), []);

  const handleLoggedIn = (token, role, profile) => {
    storeLogin(localStorage, { token, role, profile });
    // Ensure decoded claims (teacher_id / assistant_id) are present in the immediate state
    const stored = readStoredLogin(localStorage);
    setSession({ token, role, profile: stored.profile || profile });
  };

  if (!session.token) {
    return <LoginScreen api={api} onLoggedIn={handleLoggedIn} />;
  }

  if (session.role === 'lab_assistant') {
    return (
      <div className="app-container">
        <AssistantDashboard api={api} profile={session.profile} onLogout={logout} />
      </div>
    );
  }

  // Teacher dashboard (default)
  const claims = session.token ? decodeClaims(session.token) : {};
  const teacherId = session.profile?.teacher_id || session.profile?.id || claims.teacher_id;
  return (
    <TeacherDashboard
      key={`teacher-${teacherId}`}
      api={api}
      profile={session.profile}
      teacherId={teacherId}
      onLogout={logout}
    />
  );
}
