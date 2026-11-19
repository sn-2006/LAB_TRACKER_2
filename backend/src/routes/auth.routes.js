'use strict';
// Teacher authentication routes (design: AuthRoutes). HTTP mapping only; logic in AuthService.
// Messages unchanged from the former server.js; P4-2 adds codes via the central error handler.
const { AppError } = require('../http/app-error');

function registerAuthRoutes(app, { authService, requireAuth }) {
  /**
   * POST /api/login
   * Authenticate teacher and return JWT
   */
  app.post('/api/login', async (req, res, next) => {
    const { login_id, password } = req.body;
    if (!login_id || !password) return next(new AppError(400, 'VALIDATION', 'login_id and password required'));

    try {
      const result = await authService.loginTeacher(login_id, password);
      if (!result.ok) {
        return next(new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials'));
      }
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
