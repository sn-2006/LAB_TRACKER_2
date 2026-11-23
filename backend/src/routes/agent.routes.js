'use strict';
// Agent API routes for student monitoring agent (design class: AgentRoutes).
// Implements FR-SA-03..05, FR-PC-01..13, FR-ED-07, SEC-03, SEC-04, SEC-08.
const v = require('../validation/validators');
const { AppError, toAppError } = require('../http/app-error');

const MAX_LOGIN_ID_LENGTH = 128;
const MAX_PASSWORD_LENGTH = 1024;
const LOGGED_LOGIN_ID_LENGTH = 64;

// Optional client description stored with the connection (FR-PC-02). Unknown fields are ignored;
// known fields must be short strings (SEC-10).
const CLIENT_FIELDS = Object.freeze({ platform: 64, hostname: 255, shell: 64, agent_version: 64 });

function parseClientInfo(client) {
  if (client === undefined || client === null) return {};
  if (typeof client !== 'object' || Array.isArray(client)) {
    throw new AppError(400, 'VALIDATION', 'client must be an object');
  }
  const info = {};
  for (const [field, maxLength] of Object.entries(CLIENT_FIELDS)) {
    const value = client[field];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' || value.length > maxLength) {
      throw new AppError(400, 'VALIDATION', `client.${field} must be a string of at most ${maxLength} characters`);
    }
    info[field] = value;
  }
  return info;
}

function registerAgentRoutes(app, {
  participationService, eventIngestionService, requireStudentAuth, loginRateLimiter, logger, now = () => new Date(), eventBatchMaxCount = 100,
}) {
  /**
   * POST /api/agent/events  (Phase 7; seq-02; FR-ED-01..11)
   * Body: { events: [EventEnvelope] }  (<= EVENT_BATCH_MAX_COUNT events, <= EVENT_BATCH_MAX_BYTES; else 413)
   * 200 { accepted: [id], duplicate: [id], rejected: [{ event_id, reason }] }
   */
  app.post('/api/agent/events', requireStudentAuth, async (req, res, next) => {
    const events = req.body ? req.body.events : undefined;
    if (!Array.isArray(events)) return next(new AppError(400, 'VALIDATION', 'events must be an array'));
    if (events.length > eventBatchMaxCount) {
      return next(new AppError(413, 'BATCH_TOO_LARGE', `At most ${eventBatchMaxCount} events per batch`));
    }
    try {
      const result = await eventIngestionService.ingest({ claims: req.user, events, receivedAt: now() });
      logger.info('agent.events', {
        connection_id: req.user.connection_id,
        accepted: result.accepted.length,
        duplicate: result.duplicate.length,
        rejected: result.rejected.length,
        correlation_id: req.correlationId,
      });
      res.json(result);
    } catch (error) {
      next(toAppError(error, 'Event ingestion failed'));
    }
  });

  /**
   * POST /api/agent/login
   * Student authenticates and joins the active lab occurrence.
   * Body: { login_id, password, client: { platform, hostname, shell, agent_version } }
   */
  app.post('/api/agent/login', async (req, res, next) => {
    const { login_id, password, client, lab_id } = req.body || {};
    if (!login_id || !password) {
      return next(new AppError(400, 'VALIDATION', 'login_id and password required'));
    }

    if (
      typeof login_id !== 'string' ||
      typeof password !== 'string' ||
      login_id.length > MAX_LOGIN_ID_LENGTH ||
      password.length > MAX_PASSWORD_LENGTH
    ) {
      return next(new AppError(400, 'VALIDATION', 'login_id and password must be strings of reasonable length'));
    }

    let clientInfo;
    let labId = null;
    try {
      clientInfo = parseClientInfo(client);
      // Phase 9A: optional laboratory choice when several laboratories run at once.
      if (lab_id !== undefined && lab_id !== null) labId = v.positiveInteger(lab_id, 'lab_id');
    } catch (error) {
      return next(error);
    }

    const ip = req.socket.remoteAddress;
    const audit = { login_id: login_id.slice(0, LOGGED_LOGIN_ID_LENGTH), ip, correlation_id: req.correlationId };

    if (loginRateLimiter) {
      const verdict = loginRateLimiter.check(ip, login_id);
      if (!verdict.allowed) {
        logger.warn('agent.login.rate_limited', {
          ...audit,
          scope: verdict.scope,
          retry_after_seconds: verdict.retryAfterSeconds,
        });
        res.setHeader('Retry-After', String(verdict.retryAfterSeconds));
        return next(new AppError(429, 'RATE_LIMITED', 'Too many login attempts. Try again later.'));
      }
      loginRateLimiter.recordAttempt(ip);
    }

    try {
      const currentTime = now();
      const result = await participationService.joinLab({
        loginId: login_id,
        password,
        clientInfo,
        labId,
        now: currentTime,
      });

      if (loginRateLimiter) {
        loginRateLimiter.recordSuccess(login_id);
      }
      logger.info('agent.login.success', {
        ...audit,
        participation_id: result.participation_id,
        connection_id: result.connection_id,
        resumed: result.resumed,
      });

      res.json(result);
    } catch (error) {
      if (error instanceof AppError && error.status === 401 && loginRateLimiter) {
        loginRateLimiter.recordFailure(login_id);
        logger.info('agent.login.failure', { ...audit, reason: 'invalid_credentials' });
      }
      next(toAppError(error, 'Login failed'));
    }
  });

  /**
   * GET /api/agent/status
   * Agent periodic heartbeat (FR-PC-05..11).
   * Verifies active connection binding and touches last_seen_at.
   */
  app.get('/api/agent/status', requireStudentAuth, async (req, res, next) => {
    try {
      const currentTime = now();
      const status = await participationService.heartbeat({
        claims: req.user,
        now: currentTime,
      });
      res.json(status);
    } catch (error) {
      next(toAppError(error, 'Heartbeat failed'));
    }
  });

  /**
   * POST /api/agent/logout
   * Student cleanly exits the lab session (FR-SA-09, FR-PC-13).
   * Body: { reason?: "student_exit" }
   */
  app.post('/api/agent/logout', requireStudentAuth, async (req, res, next) => {
    // The client may only report its own exit; other close reasons are server-side (FR-PC-13).
    const given = req.body ? req.body.reason : undefined;
    if (given !== undefined && given !== null && (typeof given !== 'string' || given.toLowerCase() !== 'student_exit')) {
      return next(new AppError(400, 'VALIDATION', 'reason must be "student_exit"'));
    }
    try {
      const currentTime = now();
      await participationService.leave({
        claims: req.user,
        now: currentTime,
      });
      logger.info('agent.logout', {
        usn: req.user.usn,
        connection_id: req.user.connection_id,
        reason: 'STUDENT_EXIT',
        correlation_id: req.correlationId,
      });
      res.status(204).end();
    } catch (error) {
      next(toAppError(error, 'Logout failed'));
    }
  });
}

module.exports = { registerAgentRoutes };
