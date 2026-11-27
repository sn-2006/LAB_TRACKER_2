import React, { useEffect, useState } from 'react';
import { Activity, CheckCircle, XCircle } from 'lucide-react';
import { errorMessage } from '../lib/api.js';
import { usePolling } from '../hooks/usePolling.js';
import { formatClock } from '../lib/time.js';
import { formatDuration } from '../lib/session.js';
import AttendancePanel from './AttendancePanel.jsx';

const POLL_MS = 5000;

const cell = { padding: '0.45rem 0.6rem', borderBottom: '1px solid var(--border-color)', textAlign: 'left', fontSize: '0.875rem' };
const card = { padding: '1rem', borderRadius: '12px', background: 'var(--card-bg, #ffffff)', border: '1px solid var(--border-color)', marginBottom: '1rem' };
const statBox = { display: 'flex', flexDirection: 'column', padding: '0.75rem 1rem', borderRadius: '8px', background: 'rgba(0,0,0,0.02)', border: '1px solid var(--border-color)' };

const STATE_STYLE = {
  active: { background: 'rgba(16, 185, 129, 0.12)', color: '#047857' },
  stale: { background: 'rgba(245, 158, 11, 0.15)', color: '#b45309' },
  disconnected: { background: 'rgba(239, 68, 68, 0.12)', color: '#b91c1c' },
};

function StateBadge({ state }) {
  const s = STATE_STYLE[state] || STATE_STYLE.disconnected;
  return (
    <span style={{ ...s, padding: '0.15rem 0.5rem', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 600, textTransform: 'capitalize' }}>
      {state}
    </span>
  );
}

export default function AssistantDashboard({ api, profile, onLogout }) {
  const [tab, setTab] = useState('overview'); // 'overview' | 'sessions' | 'connectivity' | 'health' | 'subjects' | 'manage'
  const [labData, setLabData] = useState(null);
  const [connectivity, setConnectivity] = useState(null);
  const [health, setHealth] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [pickedSession, setPickedSession] = useState(null);
  const [sessionDetail, setSessionDetail] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [labEditName, setLabEditName] = useState('');
  const [labEditInService, setLabEditInService] = useState(true);
  const [savingLab, setSavingLab] = useState(false);
  const [labSaveSuccess, setLabSaveSuccess] = useState(false);

  // Fetch overview & health & connectivity
  const refreshLive = async () => {
    const [lRes, cRes, hRes] = await Promise.all([
      api.get('/api/assistant/laboratory'),
      api.get('/api/assistant/connectivity'),
      api.get('/api/assistant/health'),
    ]);
    if (lRes.ok) {
      setLabData(lRes.data);
      if (lRes.data?.laboratory && !labEditName) {
        setLabEditName(lRes.data.laboratory.lab_name || '');
        setLabEditInService(Boolean(lRes.data.laboratory.in_service));
      }
    }
    if (cRes.ok) setConnectivity(cRes.data);
    if (hRes.ok) setHealth(hRes.data);

    const fail = [lRes, cRes, hRes].find((r) => !r.ok && r.status !== 401);
    if (fail) setErrorMsg(errorMessage(fail, 'Failed to update live laboratory data'));
    else setErrorMsg('');
  };
  usePolling(refreshLive, POLL_MS, true);

  // Tab-specific loading
  useEffect(() => {
    if (tab === 'sessions') {
      api.get('/api/assistant/sessions?size=50').then((r) => {
        if (r.ok) setSessions(r.data.sessions || r.data);
      });
    } else if (tab === 'subjects') {
      api.get('/api/assistant/subjects').then((r) => {
        if (r.ok) setSubjects(r.data);
      });
    }
  }, [tab]);

  // Load detailed session (attendance & participants)
  useEffect(() => {
    if (pickedSession) {
      api.get(`/api/assistant/sessions/${pickedSession.lab_session_id}`).then((r) => {
        if (r.ok) setSessionDetail(r.data);
      });
    } else {
      setSessionDetail(null);
    }
  }, [pickedSession]);

  const lab = labData?.laboratory;
  const current = labData?.current;
  const upcoming = labData?.upcoming || [];

  return (
    <div style={{ padding: '1.5rem', maxWidth: '1200px', margin: '0 auto' }}>
      {/* Top Header */}
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Activity size={28} color="var(--accent-color)" />
            <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Lab Monitor Pro</h1>
            <span style={{ background: '#0284c7', color: '#fff', fontSize: '0.75rem', fontWeight: 600, padding: '0.2rem 0.6rem', borderRadius: '999px' }}>
              Lab Assistant
            </span>
          </div>
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: '0.25rem' }}>
            {profile?.name} ({profile?.login_id}) · Assigned: <strong>{lab?.lab_name || (profile?.lab_id ? `Lab #${profile?.lab_id}` : 'Unassigned')}</strong>
          </div>
        </div>
        <button onClick={onLogout} className="btn btn-secondary">
          Sign out
        </button>
      </header>

      {errorMsg && <div className="login-error" style={{ marginBottom: '1rem' }}>{errorMsg}</div>}

      {/* Navigation tabs */}
      <nav style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
        {[
          { id: 'overview', label: 'Laboratory Overview' },
          { id: 'manage', label: 'Manage Laboratory' },
          { id: 'connectivity', label: `Workstations (${connectivity?.counts?.active || 0} active)` },
          { id: 'sessions', label: 'Session History' },
          { id: 'subjects', label: 'Subjects' },
          { id: 'health', label: 'System Health' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => { setTab(t.id); setPickedSession(null); }}
            style={{
              background: tab === t.id ? 'var(--accent-color)' : 'rgba(0,0,0,0.04)',
              color: tab === t.id ? '#fff' : 'var(--text-secondary)',
              border: '1px solid var(--border-color)',
              borderRadius: '999px',
              padding: '0.35rem 1rem',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* Tab 1: Overview */}
      {tab === 'overview' && (
        <div>
          <div className="glass-panel" style={card}>
            <h2 style={{ marginTop: 0 }}>Laboratory Details</h2>
            {lab ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
                <div style={statBox}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Laboratory Name</span>
                  <span style={{ fontSize: '1.1rem', fontWeight: 600 }}>{lab.lab_name}</span>
                </div>
                <div style={statBox}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Service Status</span>
                  <span style={{ fontSize: '1.1rem', fontWeight: 600, color: lab.in_service ? '#047857' : '#b91c1c' }}>
                    {lab.in_service ? 'In Service' : 'Out of Service'}
                  </span>
                </div>
              </div>
            ) : (
              <div>Loading laboratory details...</div>
            )}
          </div>

          {/* Running Session Card */}
          <div className="glass-panel" style={card}>
            <h2 style={{ marginTop: 0 }}>Current Session</h2>
            {current ? (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                  <div style={{ fontSize: '1.1rem', fontWeight: 600 }}>
                    {current.subject_code} – {current.subject_name || 'Lab Session'}
                  </div>
                  <span style={{ background: '#dcfce7', color: '#166534', padding: '0.2rem 0.6rem', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 600 }}>
                    Running · Teacher: {current.teacher_name || `Teacher #${current.created_by}`}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '1.5rem', color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
                  <span>Started: {formatClock(current.start_time)}</span>
                  <span>Ends: {formatClock(current.end_time)}</span>
                  <span>Active Workstations: {connectivity?.counts?.active || 0}</span>
                </div>
              </div>
            ) : (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>No session is currently running in this laboratory.</p>
            )}
          </div>

          {/* Upcoming Sessions Card */}
          <div className="glass-panel" style={card}>
            <h2 style={{ marginTop: 0 }}>Upcoming Scheduled Sessions</h2>
            {upcoming.length > 0 ? (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={cell}>Subject</th>
                    <th style={cell}>Teacher</th>
                    <th style={cell}>Start Time</th>
                    <th style={cell}>End Time</th>
                  </tr>
                </thead>
                <tbody>
                  {upcoming.map((u) => (
                    <tr key={u.lab_session_id}>
                      <td style={cell}><strong>{u.subject_code}</strong> {u.subject_name ? `(${u.subject_name})` : ''}</td>
                      <td style={cell}>{u.teacher_name || `Teacher #${u.created_by}`}</td>
                      <td style={cell}>{new Date(u.start_time).toLocaleString()}</td>
                      <td style={cell}>{new Date(u.end_time).toLocaleTimeString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>No upcoming sessions scheduled.</p>
            )}
          </div>
        </div>
      )}

      {/* Tab: Manage Laboratory */}
      {tab === 'manage' && (
        <div className="glass-panel" style={card}>
          <h2 style={{ marginTop: 0 }}>Manage Assigned Laboratory</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
            Update the laboratory name and service status for your assigned laboratory.
          </p>
          {labSaveSuccess && (
            <div style={{ background: '#dcfce7', color: '#166534', padding: '0.5rem 1rem', borderRadius: '8px', marginBottom: '1rem', fontSize: '0.875rem' }}>
              Laboratory details updated successfully!
            </div>
          )}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingLab(true);
              setLabSaveSuccess(false);
              const res = await api.patch('/api/assistant/laboratory', {
                lab_name: labEditName,
                in_service: labEditInService,
              });
              setSavingLab(false);
              if (res.ok) {
                setLabSaveSuccess(true);
                refreshLive();
              } else {
                setErrorMsg(errorMessage(res, 'Failed to update laboratory'));
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: '400px' }}
          >
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                Laboratory Name
              </label>
              <input
                type="text"
                value={labEditName}
                onChange={(e) => setLabEditName(e.target.value)}
                required
                style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '0.9rem' }}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <input
                type="checkbox"
                id="inServiceCheckbox"
                checked={labEditInService}
                onChange={(e) => setLabEditInService(e.target.checked)}
              />
              <label htmlFor="inServiceCheckbox" style={{ fontSize: '0.875rem', cursor: 'pointer' }}>
                In Service (available for teachers to conduct sessions)
              </label>
            </div>
            <button
              type="submit"
              disabled={savingLab}
              className="btn btn-primary"
              style={{ width: 'fit-content' }}
            >
              {savingLab ? 'Saving...' : 'Save Laboratory'}
            </button>
          </form>
        </div>
      )}

      {/* Tab 2: Workstation Connectivity */}
      {tab === 'connectivity' && (
        <div className="glass-panel" style={card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0 }}>Workstation Connectivity</h2>
            <div style={{ display: 'flex', gap: '1rem', fontSize: '0.875rem' }}>
              <span style={{ color: '#047857' }}>● <strong>{connectivity?.counts?.active || 0}</strong> Active</span>
              <span style={{ color: '#b45309' }}>● <strong>{connectivity?.counts?.stale || 0}</strong> Stale</span>
              <span style={{ color: '#b91c1c' }}>● <strong>{connectivity?.counts?.disconnected || 0}</strong> Disconnected</span>
            </div>
          </div>

          {connectivity?.workstations && connectivity.workstations.length > 0 ? (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={cell}>USN</th>
                    <th style={cell}>Student Name</th>
                    <th style={cell}>Workstation Host</th>
                    <th style={cell}>Platform</th>
                    <th style={cell}>Agent Version</th>
                    <th style={cell}>Status</th>
                    <th style={cell}>Last Seen</th>
                  </tr>
                </thead>
                <tbody>
                  {connectivity.workstations.map((w, idx) => (
                    <tr key={w.usn || idx}>
                      <td style={cell}><strong>{w.usn}</strong></td>
                      <td style={cell}>{w.name || '–'}</td>
                      <td style={cell}><code style={{ fontSize: '0.8rem' }}>{w.workstation || '–'}</code></td>
                      <td style={cell}>{w.platform || '–'}</td>
                      <td style={cell}>{w.agent_version || '–'}</td>
                      <td style={cell}><StateBadge state={w.state} /></td>
                      <td style={cell}>{w.last_seen_at ? new Date(w.last_seen_at).toLocaleTimeString() : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ color: 'var(--text-secondary)' }}>No workstations currently connected or recorded for this session.</p>
          )}
        </div>
      )}

      {/* Tab 3: Session History & Attendance */}
      {tab === 'sessions' && (
        <div>
          {!pickedSession ? (
            <div className="glass-panel" style={card}>
              <h2 style={{ marginTop: 0 }}>Laboratory Session History</h2>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={cell}>Session #</th>
                      <th style={cell}>Subject</th>
                      <th style={cell}>Teacher</th>
                      <th style={cell}>Date & Time</th>
                      <th style={cell}>Duration</th>
                      <th style={cell}>State</th>
                      <th style={cell}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map((s) => (
                      <tr key={s.lab_session_id}>
                        <td style={cell}>#{s.lab_session_id}</td>
                        <td style={cell}><strong>{s.subject_code}</strong> {s.subject_name ? `(${s.subject_name})` : ''}</td>
                        <td style={cell}>{s.teacher_name || `Teacher #${s.created_by}`}</td>
                        <td style={cell}>{new Date(s.start_time).toLocaleString()}</td>
                        <td style={cell}>{formatDuration(s.duration_minutes)}</td>
                        <td style={cell}>
                          <span style={{
                            padding: '0.15rem 0.5rem', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 600,
                            background: s.is_active ? 'rgba(16, 185, 129, 0.12)' : 'rgba(0,0,0,0.06)',
                            color: s.is_active ? '#047857' : 'var(--text-secondary)',
                          }}>
                            {s.is_active ? 'Running' : (s.cancelled_at ? 'Cancelled' : 'Completed')}
                          </span>
                        </td>
                        <td style={cell}>
                          <button className="btn btn-secondary" style={{ padding: '0.2rem 0.6rem', fontSize: '0.8rem' }} onClick={() => setPickedSession(s)}>
                            View Attendance
                          </button>
                        </td>
                      </tr>
                    ))}
                    {sessions.length === 0 && (
                      <tr><td colSpan={7} style={{ ...cell, textAlign: 'center', color: 'var(--text-secondary)' }}>No past sessions found for this laboratory.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div>
              <div style={{ marginBottom: '1rem' }}>
                <button className="btn btn-secondary" onClick={() => setPickedSession(null)}>
                  ← Back to Session History
                </button>
              </div>

              <div className="glass-panel" style={card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap' }}>
                  <div>
                    <h2 style={{ margin: 0 }}>Session #{pickedSession.lab_session_id} Details</h2>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
                      Subject: <strong>{pickedSession.subject_code}</strong> ({pickedSession.subject_name}) · Teacher: {pickedSession.teacher_name}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', fontSize: '0.875rem' }}>
                    <div>Started: {new Date(pickedSession.start_time).toLocaleString()}</div>
                    <div>Ended: {pickedSession.ended_at ? new Date(pickedSession.ended_at).toLocaleTimeString() : (pickedSession.is_active ? 'In progress' : new Date(pickedSession.end_time).toLocaleTimeString())}</div>
                  </div>
                </div>

                <h3>Attendance Records</h3>
                {sessionDetail?.attendance ? (
                  <AttendancePanel
                    records={sessionDetail.attendance.records || sessionDetail.attendance}
                    final={sessionDetail.attendance.final}
                    title="Session Attendance"
                  />
                ) : (
                  <p>Loading attendance data...</p>
                )}

                <h3 style={{ marginTop: '1.5rem' }}>Participants</h3>
                {sessionDetail?.participants && sessionDetail.participants.length > 0 ? (
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        <th style={cell}>USN</th>
                        <th style={cell}>Student Name</th>
                        <th style={cell}>First Joined</th>
                        <th style={cell}>Last Seen</th>
                        <th style={cell}>Closed At</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sessionDetail.participants.map((p) => (
                        <tr key={p.participation_id}>
                          <td style={cell}><strong>{p.usn}</strong></td>
                          <td style={cell}>{p.name}</td>
                          <td style={cell}>{p.first_joined_at ? new Date(p.first_joined_at).toLocaleTimeString() : '–'}</td>
                          <td style={cell}>{p.last_seen_at ? new Date(p.last_seen_at).toLocaleTimeString() : '–'}</td>
                          <td style={cell}>{p.closed_at ? new Date(p.closed_at).toLocaleTimeString() : 'Active / Open'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p style={{ color: 'var(--text-secondary)' }}>No student participations recorded for this session.</p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Subjects */}
      {tab === 'subjects' && (
        <div className="glass-panel" style={card}>
          <h2 style={{ marginTop: 0 }}>Subjects Conducted in this Laboratory</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
            List of subjects that have conducted lab sessions in {lab?.lab_name || 'this laboratory'}.
          </p>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={cell}>Subject Code</th>
                <th style={cell}>Subject Name</th>
                <th style={cell}>Sessions Conducted</th>
                <th style={cell}>Last Conducted</th>
              </tr>
            </thead>
            <tbody>
              {subjects.map((sub) => (
                <tr key={sub.subject_id || sub.subject_code}>
                  <td style={cell}><strong>{sub.subject_code}</strong></td>
                  <td style={cell}>{sub.subject_name}</td>
                  <td style={cell}>{sub.session_count ?? sub.sessions_conducted ?? '–'}</td>
                  <td style={cell}>{sub.last_conducted ? new Date(sub.last_conducted).toLocaleDateString() : '–'}</td>
                </tr>
              ))}
              {subjects.length === 0 && (
                <tr><td colSpan={4} style={{ ...cell, textAlign: 'center', color: 'var(--text-secondary)' }}>No subjects recorded yet for this laboratory.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 5: System Health */}
      {tab === 'health' && (
        <div>
          <div className="glass-panel" style={card}>
            <h2 style={{ marginTop: 0 }}>System Health & Status</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
              <div style={statBox}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Server Status</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.2rem' }}>
                  <CheckCircle size={18} color="#047857" />
                  <span style={{ fontSize: '1.1rem', fontWeight: 600, color: '#047857' }}>Operational</span>
                </div>
              </div>

              <div style={statBox}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Database Reachability</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.2rem' }}>
                  {health?.database?.status === 'ok' ? (
                    <>
                      <CheckCircle size={18} color="#047857" />
                      <span style={{ fontSize: '1.1rem', fontWeight: 600, color: '#047857' }}>
                        OK {health.database.latency_ms !== null ? `(${health.database.latency_ms} ms)` : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <XCircle size={18} color="#b91c1c" />
                      <span style={{ fontSize: '1.1rem', fontWeight: 600, color: '#b91c1c' }}>Degraded / Error</span>
                    </>
                  )}
                </div>
              </div>

              <div style={statBox}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Active Workstations</span>
                <span style={{ fontSize: '1.1rem', fontWeight: 600 }}>{health?.workstations?.active || 0}</span>
              </div>

              <div style={statBox}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Monitoring Gaps (Last Hour)</span>
                <span style={{ fontSize: '1.1rem', fontWeight: 600, color: (health?.monitoring_gaps_last_hour || 0) > 0 ? '#b45309' : 'inherit' }}>
                  {health?.monitoring_gaps_last_hour || 0}
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: '0.875rem' }}>
              <div>
                <strong>Last Agent Event Received:</strong>{' '}
                {health?.last_event_at ? new Date(health.last_event_at).toLocaleString() : 'None recently'}
              </div>
              <div>
                <strong>Connected Agent Versions:</strong>{' '}
                {health?.agent_versions && health.agent_versions.length > 0 ? health.agent_versions.join(', ') : 'None active'}
              </div>
              <div>
                <strong>Heartbeat Stale Threshold:</strong> {health?.thresholds?.heartbeat_stale_seconds || 30} seconds
              </div>
              <div>
                <strong>Reconnection Grace Window:</strong> {health?.thresholds?.reconnect_grace_seconds || 300} seconds
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
