'use strict';
// Agent API routes for student monitoring agent (design class: AgentRoutes).
// Implements FR-SA-03..05, FR-PC-01..13, FR-ED-07, SEC-03, SEC-04, SEC-08.
const { AppError, toAppError } = require('../http/app-error');

const MAX_LOGIN_ID_LENGTH = 128;
const MAX_PASSWORD_LENGTH = 1024;
const LOGGED_LOGIN_ID_LENGTH = 64;

function registerAgentRoutes(app, { participationService, requireStudentAuth, loginRateLimiter, logger, now = () => new Date() }) {
  /**
   * POST /api/agent/login
   * Student authenticates and joins the active lab occurrence.
   * Body: { login_id, password, client: { platform, hostname, shell, agent_version } }
   */
  app.post('/api/agent/login', async (req, res, next) => {
    const { login_id, password, client } = req.body || {};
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

    const clientInfo = typeof client === 'object' && client !== null ? client : {};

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
    try {
      const reason = req.body && typeof req.body.reason === 'string' ? req.body.reason : 'STUDENT_EXIT';
      const currentTime = now();
      await participationService.leave({
        claims: req.user,
        reason,
        now: currentTime,
      });
      logger.info('agent.logout', {
        usn: req.user.usn,
        connection_id: req.user.connection_id,
        reason,
        correlation_id: req.correlationId,
      });
      res.status(204).end();
    } catch (error) {
      next(toAppError(error, 'Logout failed'));
    }
  });
}

module.exports = { registerAgentRoutes };
