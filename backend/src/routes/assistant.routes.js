'use strict';
// Lab Assistant API (Phase 9C). HTTP mapping only; laboratory isolation is enforced by LabAssistantService
// with the laboratory of req.assistant (read from the database by requireAssistant on every request).
//   POST /api/assistant/login                      { login_id, password } -> { token, assistant }
//   GET  /api/assistant/me                         current account and laboratory id
//   GET  /api/assistant/laboratory                 laboratory details, running and upcoming sessions
//   GET  /api/assistant/sessions?page&size         session history of the laboratory
//   GET  /api/assistant/sessions/:id               one session: participants and attendance (404 outside the lab)
//   GET  /api/assistant/subjects                   subjects conducted in the laboratory
//   GET  /api/assistant/connectivity               workstation / agent connectivity of the running session
//   GET  /api/assistant/health                     laboratory system health
const { AppError, toAppError } = require('../http/app-error');
const v = require('../validation/validators');

const MAX_LOGIN_ID_LENGTH = 128;
const MAX_PASSWORD_LENGTH = 1024;

function registerAssistantRoutes(app, { authService, labAssistantService, requireAssistant, loginRateLimiter, logger }) {
  app.post('/api/assistant/login', async (req, res, next) => {
    const { login_id, password } = req.body || {};
    if (typeof login_id !== 'string' || typeof password !== 'string' || !login_id || !password
        || login_id.length > MAX_LOGIN_ID_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      return next(new AppError(400, 'VALIDATION', 'login_id and password required'));
    }
    const ip = req.socket.remoteAddress;
    const audit = { login_id: login_id.slice(0, 64), ip, role: 'lab_assistant', correlation_id: req.correlationId };
    const verdict = loginRateLimiter.check(ip, login_id);
    if (!verdict.allowed) {
      logger.warn('auth.login.rate_limited', { ...audit, scope: verdict.scope, retry_after_seconds: verdict.retryAfterSeconds });
      res.setHeader('Retry-After', String(verdict.retryAfterSeconds));
      return next(new AppError(429, 'RATE_LIMITED', 'Too many login attempts. Try again later.'));
    }
    loginRateLimiter.recordAttempt(ip);
    try {
      const result = await authService.loginAssistant(login_id, password);
      if (!result.ok) {
        loginRateLimiter.recordFailure(login_id);
        logger.info('auth.login.failure', { ...audit, reason: 'invalid_credentials' });
        return next(new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials'));
      }
      loginRateLimiter.recordSuccess(login_id);
      logger.info('auth.login.success', audit);
      res.json({ token: result.token, assistant: result.assistant });
    } catch (error) {
      next(new AppError(500, 'INTERNAL_ERROR', 'Database error', { cause: error }));
    }
  });

  app.get('/api/assistant/me', requireAssistant, (req, res) => {
    const { assistant_id, login_id, name, lab_id } = req.assistant;
    res.json({ assistant: { assistant_id, login_id, name, lab_id, role: 'lab_assistant' } });
  });

  const handle = (path, message, fn) => app.get(path, requireAssistant, async (req, res, next) => {
    try { res.json(await fn(req)); } catch (error) { next(toAppError(error, message)); }
  });

  handle('/api/assistant/laboratory', 'Failed to load laboratory', (req) => labAssistantService.getLaboratory(req.assistant));
  app.patch('/api/assistant/laboratory', requireAssistant, async (req, res, next) => {
    try {
      const { lab_name, in_service } = req.body || {};
      const updated = await labAssistantService.updateLaboratory(req.assistant, {
        labName: typeof lab_name === 'string' ? lab_name : undefined,
        inService: typeof in_service === 'boolean' ? in_service : undefined,
      });
      res.json({ laboratory: updated });
    } catch (error) {
      next(toAppError(error, 'Failed to update laboratory'));
    }
  });
  handle('/api/assistant/sessions', 'Failed to list lab sessions', (req) => {
    const size = v.isAbsent(req.query.size) ? 20 : v.positiveInteger(req.query.size, 'size', { max: 100 });
    const page = v.isAbsent(req.query.page) ? 1 : v.positiveInteger(req.query.page, 'page', { max: 100000 });
    return labAssistantService.listSessions(req.assistant, { limit: size, offset: (page - 1) * size });
  });
  handle('/api/assistant/sessions/:id', 'Failed to load lab session',
    (req) => labAssistantService.getSession(req.assistant, v.positiveInteger(req.params.id, 'lab session id')));
  handle('/api/assistant/subjects', 'Failed to list subjects', (req) => labAssistantService.listSubjects(req.assistant));
  handle('/api/assistant/connectivity', 'Failed to load connectivity', (req) => labAssistantService.getConnectivity(req.assistant));
  handle('/api/assistant/health', 'Failed to load health', (req) => labAssistantService.getHealth(req.assistant));
}

module.exports = { registerAssistantRoutes };
