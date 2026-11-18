'use strict';
// Teacher authentication routes (design: AuthRoutes). HTTP mapping only; logic in AuthService.
// Status codes and messages unchanged from the former server.js (golden-master verified).

function registerAuthRoutes(app, { authService, requireAuth }) {
  /**
   * POST /api/login
   * Authenticate teacher and return JWT
   */
  app.post('/api/login', async (req, res) => {
    const { login_id, password } = req.body;
    if (!login_id || !password) return res.status(400).json({ error: 'login_id and password required' });

    try {
      const result = await authService.loginTeacher(login_id, password);
      if (!result.ok) {
        return res.status(401).json({
          error: 'Invalid credentials'
        });
      }
      res.json({ token: result.token, teacher: result.teacher });
    } catch (error) {
      res.status(500).json({ error: 'Database error' });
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
