'use strict';
// Authentication module (design class: Authenticator; seq-01). Asks for the login ID (OS user name offered
// as default) and the password (hidden), calls POST /api/agent/login and returns an AgentSession.
// The password exists only in this function's scope for the duration of the login request; it is never
// stored, logged or written to disk (FR-SA-03, PRIV-05). The token is kept in memory only.
const { ApiError } = require('./api-client');
const { LIMITS } = require('./constants');

class LoginFailedError extends Error {
  constructor(message) { super(message); this.name = 'LoginFailedError'; }
}

class NoActiveLabError extends Error {
  constructor(nextLab) {
    super('No lab session is currently active');
    this.name = 'NoActiveLabError';
    this.nextLab = nextLab || null;
  }
}

// Reads the claims of our own token (no verification needed: the server verifies it on every request).
function decodeClaims(token) {
  try {
    return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return {};
  }
}

function sessionFromLogin(body, { loginId, sentAt, receivedAt }) {
  const claims = decodeClaims(body.token);
  const serverTime = Date.parse(body.server_time);
  // Clock offset (server - agent), measured at the midpoint of the request (FR-ED-07).
  const clockOffsetMs = Number.isNaN(serverTime) ? 0 : Math.round(serverTime - (sentAt + receivedAt) / 2);
  return {
    token: body.token,
    loginId,
    usn: claims.usn || claims.sub || null,
    participationId: body.participation_id,
    connectionId: body.connection_id,
    labSessionId: body.lab.lab_session_id,
    labStart: new Date(body.lab.start_time),
    labEnd: new Date(body.lab.end_time),
    expiresAt: new Date(body.expires_at),
    resumed: body.resumed === true,
    clockOffsetMs,
  };
}

class Authenticator {
  #apiClient;
  #io;
  #now;

  constructor({ apiClient, io, now = Date.now }) {
    this.#apiClient = apiClient;
    this.#io = io;
    this.#now = now;
  }

  async authenticate({ defaultLoginId, client, attempts = LIMITS.loginAttempts }) {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const typed = await this.#io.prompt(defaultLoginId ? `Login ID [${defaultLoginId}]: ` : 'Login ID: ');
      const loginId = typed || defaultLoginId || '';
      if (!loginId) { this.#io.print('A login ID is required.'); continue; }
      const sentAt = this.#now();
      try {
        const body = await this.#apiClient.login({ loginId, password: await this.#io.promptHidden('Password: '), client });
        const session = sessionFromLogin(body, { loginId, sentAt, receivedAt: this.#now() });
        this.#apiClient.setToken(session.token);
        return session;
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (error.kind === 'no_active_lab') throw new NoActiveLabError(error.body && error.body.next_lab);
        if (error.kind === 'auth') {
          this.#io.print(attempt < attempts ? 'Login failed: wrong login ID or password. Please try again.' : 'Login failed.');
          continue;
        }
        if (error.status === 429) throw new LoginFailedError('Too many login attempts. Wait a few minutes and try again.');
        throw error; // backend unreachable or unexpected: handled by the caller
      }
    }
    throw new LoginFailedError(`Login failed ${attempts} times.`);
  }
}

module.exports = { Authenticator, LoginFailedError, NoActiveLabError, decodeClaims, sessionFromLogin };
