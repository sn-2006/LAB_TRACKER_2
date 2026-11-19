'use strict';
// Teacher authentication routes (design: AuthRoutes). HTTP mapping only; logic in AuthService.
// Messages unchanged from the former server.js; P4-2 adds codes via the central error handler.
// P4-8: login rate limiting (SEC-08, D6) and security event logging (SEC-13). Logged: login ID
// (truncated), client IP, outcome. Never the password or the token.
const { AppError } = require('../http/app-error');

const MAX_LOGIN_ID_LENGTH = 128;
const MAX_PASSWORD_LENGTH = 1024;
const LOGGED_LOGIN_ID_LENGTH = 64;

function registerAuthRoutes(app, { authService, requireAuth, loginRateLimiter, logger }) {
  /**
   * POST /api/login
   * Authenticate teacher and return JWT
   */
  app.post('/api/login', async (req, res, next) => {
    const { login_id, password } = req.body;
    if (!login_id || !password) return next(new AppError(400, 'VALIDATION', 'login_id and password required'));
    // P4-3 (SEC-10): only strings of bounded length reach the service and the database.
    if (typeof login_id !== 'string' || typeof password !== 'string' ||
        login_id.length > MAX_LOGIN_ID_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      return next(new AppError(400, 'VALIDATION', 'login_id and password must be strings of reasonable length'));
    }

    const ip = req.socket.remoteAddress;
    const audit = { login_id: login_id.slice(0, LOGGED_LOGIN_ID_LENGTH), ip, correlation_id: req.correlationId };
    const verdict = loginRateLimiter.check(ip, login_id);
    if (!verdict.allowed) {
      logger.warn('auth.login.rate_limited', { ...audit, scope: verdict.scope, retry_after_seconds: verdict.retryAfterSeconds });
      res.setHeader('Retry-After', String(verdict.retryAfterSeconds));
      return next(new AppError(429, 'RATE_LIMITED', 'Too many login attempts. Try again later.'));
    }
    loginRateLimiter.recordAttempt(ip);

    try {
      const result = await authService.loginTeacher(login_id, password);
      if (!result.ok) {
        loginRateLimiter.recordFailure(login_id);
        logger.info('auth.login.failure', { ...audit, reason: 'invalid_credentials' });
        return next(new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials'));
      }
      loginRateLimiter.recordSuccess(login_id);
      logger.info('auth.login.success', audit);
      res.json({ token: result.token, teacher: result.teacher });
    } catch (error) {
      next(new AppError(500, 'INTERNAL_ERROR', 'Database error', { cause: error }));
    }
  });

  /**
   * GET /api/me
   * Validate token and return user details
   */
  app.get('/api/me', requireAuth, (req, res) => {
    res.json({ teacher: req.user });
  });
}

module.exports = { registerAuthRoutes };
