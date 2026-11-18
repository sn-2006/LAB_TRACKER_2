import React, { useState, useEffect } from 'react';
import {
  Activity, Users, Clock, Terminal,
  FileCode2, Power, X, Search
} from 'lucide-react';



export default function App() {
  const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3001';
  
  const [token, setToken] = useState(localStorage.getItem('teacher_token') || null);
  const [teacher, setTeacher] = useState(JSON.parse(localStorage.getItem('teacher_info')) || null);
  
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [labActive, setLabActive] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [duration, setDuration] = useState(60);
  const [currentLab, setCurrentLab] = useState(null);
  const [nextLab, setNextLab] = useState(null);
  const [attendance, setAttendance] = useState([]);
  const [elapsed, setElapsed] = useState('--:--:--');
  const [countdown, setCountdown] = useState(null);
  // Schedule form state — defaults to today + now rounded to next 5 min
  const defaultDate = () => new Date().toISOString().slice(0, 10);
  const defaultTime = () => {
    const d = new Date();
    d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
    return d.toTimeString().slice(0, 5);
  };
  const [schedDate, setSchedDate] = useState(defaultDate);
  const [schedTime, setSchedTime] = useState(defaultTime);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login_id: loginId, password })
      });
      const data = await res.json();
      if (res.ok) {
        setToken(data.token);
        setTeacher(data.teacher);
        localStorage.setItem('teacher_token', data.token);
        localStorage.setItem('teacher_info', JSON.stringify(data.teacher));
      } else {
        setLoginError(data.error || 'Login failed');
      }
    } catch (err) {
      setLoginError('Network error');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    setToken(null);
    setTeacher(null);
    localStorage.removeItem('teacher_token');
    localStorage.removeItem('teacher_info');
  };

  // Fetch sessions
  useEffect(() => {
    if (!token) return;
    const fetchSessions = async () => {
      try {
        const res = await fetch(`${BACKEND_URL}/api/active-sessions`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.status === 401) return handleLogout();
        if (!res.ok) throw new Error("API Connect failed");
        const data = await res.json();
        setSessions(data);
      } catch (err) {
        console.error("Connection error:", err.message);
        setSessions([]);
      } finally {
        setLoading(false);
      }
    };

    fetchSessions();
    const intv = setInterval(fetchSessions, 5000);
    return () => clearInterval(intv);
  }, [token]);

  // Fetch current lab (poll every 5s)
  useEffect(() => {
    if (!token) return;
    const fetchCurrentLab = async () => {
      try {
        const res = await fetch(`${BACKEND_URL}/api/current-lab`);
        if (res.ok) {
          const data = await res.json();
          setCurrentLab(data);
          setLabActive(data !== null && data.is_active === true);
        }
      } catch (err) {
        console.error('Failed to fetch current lab');
      }
    };
    fetchCurrentLab();
    const intv = setInterval(fetchCurrentLab, 5000);
    return () => clearInterval(intv);
  }, [token]);

  // Fetch next scheduled (upcoming) lab
  useEffect(() => {
    if (!token) return;
    const fetchNextLab = async () => {
      try {
        const res = await fetch(`${BACKEND_URL}/api/next-lab`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.status === 401) return handleLogout();
        if (res.ok) setNextLab(await res.json());
      } catch (err) {}
    };
    fetchNextLab();
    const intv = setInterval(fetchNextLab, 5000);
    return () => clearInterval(intv);
  }, [token]);

  // Live elapsed timer — ticks every second based on DB start_time
  useEffect(() => {
    if (!currentLab?.start_time) { setElapsed('--:--:--'); return; }
    const tick = () => {
      const start = new Date(currentLab.start_time).getTime();
      const now = Date.now();
      const diff = Math.max(0, Math.floor((now - start) / 1000));
      const h = String(Math.floor(diff / 3600)).padStart(2, '0');
      const m = String(Math.floor((diff % 3600) / 60)).padStart(2, '0');
      const s = String(diff % 60).padStart(2, '0');
      setElapsed(`${h}:${m}:${s}`);
    };
    tick();
    const intv = setInterval(tick, 1000);
    return () => clearInterval(intv);
  }, [currentLab?.start_time]);

  // Countdown timer — counts down to next scheduled session start
  useEffect(() => {
    if (!nextLab?.start_time || labActive) { setCountdown(null); return; }
    const tick = () => {
      const diff = Math.max(0, Math.floor((new Date(nextLab.start_time).getTime() - Date.now()) / 1000));
      if (diff === 0) { setCountdown(null); return; }
      const h = String(Math.floor(diff / 3600)).padStart(2, '0');
      const m = String(Math.floor((diff % 3600) / 60)).padStart(2, '0');
      const s = String(diff % 60).padStart(2, '0');
      setCountdown(`${h}:${m}:${s}`);
    };
    tick();
    const intv = setInterval(tick, 1000);
    return () => clearInterval(intv);
  }, [nextLab?.start_time, labActive]);

  useEffect(() => {
    if (!token) return;
    if (!labActive && !currentLab?.is_active) {
      const fetchAttendance = async () => {
        try {
          const res = await fetch(`${BACKEND_URL}/api/attendance`, {
            headers: { Authorization: `Bearer ${token}` }
          });
          if (res.status === 401) return handleLogout();
          if (res.ok) {
            setAttendance(await res.json());
          }
        } catch (err) {}
      };
      fetchAttendance();
    } else {
      setAttendance([]);
    }
  }, [labActive, currentLab, token]);

  const handleStartLab = async (immediate = false) => {
    try {
      const body = { duration };
      if (!immediate) {
        // Build ISO datetime from date+time pickers
        body.scheduled_start = new Date(`${schedDate}T${schedTime}:00`).toISOString();
      }
      const res = await fetch(`${BACKEND_URL}/api/start-lab`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(body)
      });
      if (res.status === 401) return handleLogout();
      if (res.ok) {
        const data = await res.json();
        if (data.status === 'active') {
          setCurrentLab(data.session);
          setLabActive(true);
          setNextLab(null);
        } else {
          setNextLab(data.session);
        }
      }
    } catch (err) {}
  };

  const handleStopLab = async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/end-lab`, { 
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) return handleLogout();
      if (res.ok) {
        setCurrentLab(null);
        setLabActive(false);
        setNextLab(null);
        setCountdown(null);
      }
    } catch (err) {}
  };

  const parseFileLogs = (rawLogs) => {
    if (!rawLogs) return [];
    
    const lines = rawLogs.split('\n');
    const filesMap = {};
    
    let currentEvent = null;
    let contentBuffer = [];
    let capturingContent = false;
    
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      
      if (line.startsWith('----- CONTENT START -----')) {
        capturingContent = true;
        contentBuffer = [];
        continue;
      }
      
      if (line.startsWith('----- CONTENT END -----')) {
        capturingContent = false;
        if (currentEvent) {
          currentEvent.content = contentBuffer.join('\n').trim();
        }
        continue;
      }
      
      if (capturingContent) {
        contentBuffer.push(line);
        continue;
      }
      
      const match = line.match(/^(CREATED|MODIFIED|DELETED):\s*(.+)$/);
      if (match) {
        const type = match[1].toLowerCase();
        const fullPath = match[2];
        const file = fullPath.split('/').pop();
        
        if (!filesMap[file]) {
          filesMap[file] = { file, events: [] };
        }
        
        currentEvent = { type, content: "" };
        filesMap[file].events.push(currentEvent);
      }
    }
    
    return Object.values(filesMap);
  };

  const openStudentModal = (student) => {
    setSelectedStudent(student);
  };

  const activeModalStudent = sessions.find(s => s.session_id === selectedStudent?.session_id) || selectedStudent;

  const closeStudentModal = () => setSelectedStudent(null);

  const toggleLab = () => setLabActive(!labActive);

  if (!token) {
    return (
      <div className="login-wrapper">
        <div className="login-card">
          <div className="login-header">
            <Activity size={48} color="var(--accent-color)" />
            <h2>Lab Monitor Pro</h2>
            <p>Teacher Authentication</p>
          </div>
          <form onSubmit={handleLogin} className="login-form">
            {loginError && <div className="login-error">{loginError}</div>}
            <div className="form-group">
              <label>Login ID</label>
              <input 
                type="text" 
                value={loginId} 
                onChange={e => setLoginId(e.target.value)} 
                required 
                autoFocus
              />
            </div>
            <div className="form-group">
              <label>Password</label>
              <input 
                type="password" 
                value={password} 
                onChange={e => setPassword(e.target.value)} 
                required 
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={loggingIn} style={{ width: '100%', justifyContent: 'center', marginTop: '1rem', padding: '0.75rem' }}>
              {loggingIn ? 'Authenticating...' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="app-container">
      <header className="header">
        <div className="title">
          <Activity size={32} color="var(--accent-color)" />
          <span>Lab Monitor Pro</span>
        </div>
        <div className="actions" style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
          {!labActive && !nextLab && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <label style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Date</label>
                <input
                  type="date"
                  value={schedDate}
                  onChange={e => setSchedDate(e.target.value)}
                  style={{ padding: '0.25rem 0.4rem', borderRadius: '4px', border: '1px solid var(--border-color)', fontSize: '0.85rem' }}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <label style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Time</label>
                <input
                  type="time"
                  value={schedTime}
                  onChange={e => setSchedTime(e.target.value)}
                  style={{ padding: '0.25rem 0.4rem', borderRadius: '4px', border: '1px solid var(--border-color)', fontSize: '0.85rem' }}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <label style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Duration (min)</label>
                <input
                  type="number"
                  value={duration}
                  onChange={e => setDuration(e.target.value)}
                  style={{ width: '60px', padding: '0.25rem', borderRadius: '4px', border: '1px solid var(--border-color)', fontSize: '0.85rem' }}
                />
              </div>
            </div>
          )}
          {!labActive && nextLab && (
            <span style={{ color: '#d97706', fontSize: '0.875rem', fontFamily: 'monospace' }}>
              ⏳ Starts in {countdown || '--:--:--'} &nbsp;({new Date(nextLab.start_time).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})})
            </span>
          )}
          {!labActive && !nextLab && (
            <button onClick={() => handleStartLab(true)} className="btn btn-secondary" style={{ background: 'rgba(0,0,0,0.05)', border: '1px solid rgba(0,0,0,0.1)' }}>
              <Power size={16} /> Now
            </button>
          )}
          {!labActive && !nextLab && (
            <button onClick={() => handleStartLab(false)} className="btn btn-primary">
              <Clock size={16} /> Schedule
            </button>
          )}
          {(labActive || nextLab) && (
            <button onClick={handleStopLab} className="btn btn-danger">
              <Power size={18} /> {labActive ? 'Stop Session' : 'Cancel Schedule'}
            </button>
          )}
          <div style={{ width: '1px', height: '24px', background: 'var(--border-color)', margin: '0 0.5rem' }}></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)' }}>
            <span>{teacher?.name || 'Teacher'}</span>
            <button onClick={handleLogout} className="btn-icon" style={{ padding: '0.25rem', background: 'rgba(0,0,0,0.05)', borderRadius: '4px' }} title="Logout">
              <Power size={16} />
            </button>
          </div>
        </div>
      </header>

      <div className="stats-grid">
        <div className="glass-panel" style={{ borderTop: '4px solid var(--pastel-lavender-dark)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '0.5rem' }}>
            <Users size={24} color="var(--pastel-lavender-dark)" />
            <h3 style={{ color: 'var(--pastel-lavender-dark)' }}>Active Students</h3>
          </div>
          <p style={{ fontSize: '2rem', color: 'var(--text-primary)', fontWeight: '700' }}>{sessions.length}</p>
        </div>

        <div className="glass-panel" style={{ borderTop: '4px solid var(--pastel-blue-dark)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '0.5rem' }}>
            <Clock size={24} color={labActive ? 'var(--pastel-blue-dark)' : nextLab ? 'var(--pastel-peach)' : 'var(--pastel-blue-dark)'} />
            <h3 style={{ color: labActive ? 'var(--pastel-blue-dark)' : nextLab ? 'var(--pastel-peach)' : 'var(--pastel-blue-dark)' }}>
              {labActive ? 'Session Time Elapsed' : nextLab ? 'Starts In' : 'No Active Session'}
            </h3>
          </div>
          <p style={{ fontSize: '2rem', color: labActive ? 'var(--text-primary)' : nextLab ? 'var(--pastel-peach)' : 'var(--text-secondary)', fontWeight: '700' }}>
            {labActive ? elapsed : nextLab ? (countdown || '--:--:--') : '--:--:--'}
          </p>
        </div>
      </div>

      <div style={{ 
        background: 'linear-gradient(135deg, #fff4f8, #fcf7ff)', 
        borderRadius: '32px', 
        padding: '2.5rem', 
        boxShadow: '0 6px 24px rgba(236, 72, 153, 0.08), 0 16px 40px rgba(168, 85, 247, 0.08), inset 0 2px 10px rgba(255,255,255,0.8)', 
        border: '1px solid rgba(236, 72, 153, 0.12)', 
        marginTop: '1.5rem',
        position: 'relative',
        overflow: 'hidden'
      }}>
        {/* Soft radial glow inside the container */}
        <div style={{ position: 'absolute', top: '-100px', right: '-100px', width: '300px', height: '300px', background: 'radial-gradient(circle, rgba(251, 207, 232, 0.5) 0%, transparent 70%)', filter: 'blur(40px)', zIndex: 0 }} />

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '2rem', position: 'relative', zIndex: 1 }}>
          <h2 style={{ margin: 0, color: '#6b21a8' }}>Connected Workstations</h2>
          <div style={{ 
            background: 'rgba(255, 247, 251, 0.9)', 
            padding: '0.6rem 1.25rem', 
            display: 'flex', 
            gap: '0.75rem', 
            borderRadius: '16px', 
            border: '1px solid rgba(236, 72, 153, 0.2)', 
            boxShadow: '0 2px 10px rgba(236, 72, 153, 0.05), inset 0 2px 4px rgba(255,255,255,1)', 
            alignItems: 'center',
            transition: 'all 0.3s ease'
          }} className="search-container">
            <Search size={18} color="#a855f7" />
            <input
              type="text"
              placeholder="Search USN..."
              style={{ background: 'transparent', border: 'none', color: '#4c1d95', outline: 'none', fontSize: '0.95rem', width: '200px' }}
            />
          </div>
        </div>

        <div style={{ 
          background: 'rgba(255, 255, 255, 0.4)', 
          borderRadius: '24px', 
          padding: sessions.length === 0 ? '4rem 2rem' : '2rem', 
          border: '1px dashed rgba(236, 72, 153, 0.2)',
          boxShadow: 'inset 0 4px 15px rgba(236, 72, 153, 0.02)',
          position: 'relative',
          zIndex: 1
        }}>
          {sessions.length === 0 && !loading ? (
            <div style={{ textAlign: 'center', color: '#9333ea' }}>
              <div style={{ 
                background: 'linear-gradient(135deg, #fbcfe8, #e9d5ff)', 
                width: '80px', height: '80px', 
                borderRadius: '50%', 
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                margin: '0 auto 1.5rem auto',
                boxShadow: '0 8px 24px rgba(236, 72, 153, 0.2)'
              }}>
                <Activity size={36} color="#a855f7" />
              </div>
              <h3 style={{ color: '#6b21a8' }}>No Active Workstations</h3>
              <p style={{ marginTop: '0.5rem', color: '#a855f7' }}>Students will appear here once they connect their shell scripts.</p>
            </div>
          ) : (
            <div className="student-grid" style={{ marginTop: 0 }}>
              {sessions.map(student => (
                <div
                  key={student.session_id}
                  className="student-card"
                  style={{ 
                    background: 'linear-gradient(135deg, rgba(255, 255, 255, 0.9), rgba(251, 207, 232, 0.2))',
                    borderLeft: '4px solid #db2777', 
                    borderTop: '1px solid rgba(236, 72, 153, 0.15)',
                    borderRight: '1px solid rgba(236, 72, 153, 0.15)',
                    borderBottom: '1px solid rgba(236, 72, 153, 0.15)',
                    boxShadow: '0 4px 15px rgba(236, 72, 153, 0.05)'
                  }}
                  onClick={() => openStudentModal(student)}
                >
                  <div className="student-header">
                    <div className="student-info">
                      <h3 style={{ color: '#3b0764' }}>{student.name}</h3>
                      <span style={{ color: '#a855f7' }}>{student.usn}</span>
                    </div>
                    <div className="status-indicator" style={{ background: 'rgba(216, 180, 254, 0.2)', color: '#9333ea', border: '1px solid rgba(216, 180, 254, 0.4)' }}>
                      <div className="loader-pulse" style={{ backgroundColor: '#a855f7' }}></div>
                      Active
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem', marginTop: '0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#a855f7' }}>
                      <Clock size={14} color="#db2777" />
                      {new Date(student.login_time).toLocaleTimeString()}
                    </div>
                    <div style={{ color: '#d8b4fe' }}>
                      ID: {student.session_id}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {!labActive && attendance.length > 0 && (
        <div className="glass-panel" style={{ marginTop: '2rem', borderTop: '4px solid var(--pastel-mint-dark)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1rem' }}>
            <Users size={24} color="var(--pastel-mint-dark)" />
            <h2 style={{ margin: 0 }}>Session Attendance</h2>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '1rem' }}>
            {attendance.map(s => (
              <div key={s.usn} style={{ background: 'rgba(255, 247, 251, 0.8)', border: '1px solid var(--border-color)', padding: '0.75rem', borderRadius: '8px' }}>
                <div style={{ fontWeight: 'bold' }}>{s.name}</div>
                <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>{s.usn}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className={`modal-overlay ${selectedStudent ? 'open' : ''}`}>
        <div className="modal-content">
          <div className="modal-header">
            <div>
              <h2 style={{ marginBottom: '0.25rem' }}>{activeModalStudent?.name}</h2>
              <p style={{ fontSize: '0.875rem', display: 'flex', gap: '1rem' }}>
                <span>USN: {activeModalStudent?.usn}</span>
                <span>Session ID: {activeModalStudent?.session_id}</span>
              </p>
            </div>
            <button className="btn-icon" onClick={closeStudentModal}>
              <X size={24} />
            </button>
          </div>
          <div className="modal-body">
            <div className="modal-section" style={{ borderRight: '1px solid var(--border-color)', paddingRight: '1.5rem' }}>
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--pastel-coral-dark)' }}>
                <Terminal size={18} /> Terminal Activity
              </h3>
              <div className="code-block" style={{ flex: 1, whiteSpace: 'pre-wrap' }}>
                {activeModalStudent?.terminal || "No commands recorded yet."}
              </div>
            </div>
            <div className="modal-section">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--accent-color)' }}>
                <FileCode2 size={18} /> Source Files
              </h3>
              <div className="code-block" style={{ flex: 1, overflowY: 'auto', background: 'var(--bg-color)', color: 'var(--text-primary)', border: '1px solid var(--border-color)' }}>
                {activeModalStudent?.files ? (
                  parseFileLogs(activeModalStudent.files).map((f, idx) => (
                    <div key={idx} style={{ marginBottom: '1.5rem' }}>
                      <div style={{ color: 'var(--pastel-peach)', fontWeight: 'bold', marginBottom: '0.5rem', textShadow: '0 1px 2px rgba(0,0,0,0.1)' }}>
                        📄 {f.file}
                      </div>
                      {f.events.map((ev, eIdx) => (
                        <div key={eIdx} style={{ marginLeft: '1rem', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
                          <div>
                            {ev.type === 'created' && '→ ✏️ created'}
                            {ev.type === 'modified' && '→ ✏️ modified'}
                            {ev.type === 'deleted' && '→ ❌ deleted'}
                          </div>
                          {ev.content && (
                            <div style={{ marginTop: '0.25rem' }}>
                              → content: 
                              <div style={{ background: 'rgba(0,0,0,0.03)', padding: '0.5rem', borderRadius: '8px', marginTop: '0.25rem', whiteSpace: 'pre-wrap', color: 'var(--text-primary)', fontFamily: 'monospace', border: '1px solid rgba(0,0,0,0.05)' }}>
                                {ev.content}
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ))
                ) : (
                  "No files tracked."
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
