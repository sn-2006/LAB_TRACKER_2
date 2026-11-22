'use strict';
// Stub of the Lab Tracker agent API for lifecycle tests (127.0.0.1 only). Behaviour is switched per test:
//   s.lab = { active, ending, ended }   s.failStatus / s.failEvents = HTTP status to return instead
//   s.revoke = close_reason             s.password = accepted password
// Records every request (without logging the Authorization header) and every received event id.
const http = require('http');
const { once } = require('events');

async function startStubBackend() {
  const s = {
    password: 'fictional-pw', labActive: true, state: 'active', failStatus: null, failEvents: null, revoke: null,
    labEnd: new Date(Date.now() + 3600_000), requests: [], received: new Map(), logouts: 0, connection: 100,
  };
  const token = () => `h.${Buffer.from(JSON.stringify({ role: 'student', usn: '1XX24CS001', connection_id: s.connection })).toString('base64url')}.sig`;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      s.requests.push({ method: req.method, url: req.url, body, auth: Boolean(req.headers.authorization) });
      const send = (status, json) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(json === undefined ? '' : JSON.stringify(json)); };
      const revoked = () => send(401, { error: 'revoked', code: 'REVOKED', close_reason: s.revoke });
      if (req.url === '/api/health') return send(200, { status: 'ok' });
      if (req.url === '/api/agent/login') {
        if (!body || body.password !== s.password) return send(401, { code: 'INVALID_CREDENTIALS' });
        if (!s.labActive) return send(403, { code: 'NO_ACTIVE_LAB', next_lab: { lab_session_id: 9, start_time: '2026-12-01T09:00:00.000Z', end_time: '2026-12-01T11:00:00.000Z' } });
        s.revoke = null;
        s.connection += 1;
        return send(200, { token: token(), expires_at: new Date(s.labEnd.getTime() + 300_000).toISOString(), participation_id: 7, connection_id: s.connection,
          resumed: s.connection > 101, lab: { lab_session_id: 3, start_time: new Date(Date.now() - 600_000).toISOString(), end_time: s.labEnd.toISOString() }, server_time: new Date().toISOString() });
      }
      if (s.revoke) return revoked();
      if (req.url === '/api/agent/status') {
        if (s.failStatus) return send(s.failStatus, { code: 'DOWN' });
        return send(200, { state: s.state, lab_end_time: s.labEnd.toISOString(), server_time: new Date().toISOString() });
      }
      if (req.url === '/api/agent/events') {
        if (s.failEvents) return send(s.failEvents, { code: 'DOWN' });
        const accepted = [];
        const duplicate = [];
        for (const e of body.events) {
          if (s.received.has(e.event_id)) duplicate.push(e.event_id);
          else { s.received.set(e.event_id, e); accepted.push(e.event_id); }
        }
        return send(200, { accepted, duplicate, rejected: [] });
      }
      if (req.url === '/api/agent/logout') { s.logouts++; res.writeHead(204); return res.end(); }
      return send(404, {});
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  s.url = `http://127.0.0.1:${server.address().port}`;
  s.events = () => [...s.received.values()];
  s.close = () => new Promise((r) => { server.closeAllConnections(); server.close(r); });
  return s;
}

module.exports = { startStubBackend };
