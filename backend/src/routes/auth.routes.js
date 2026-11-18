'use strict';
// Teacher authentication routes (design: AuthRoutes).
// Phase 3: handlers moved verbatim from the former server.js (golden-master verified).
const jwt = require('jsonwebtoken');

function registerAuthRoutes(app, { pool, jwtSecret: JWT_SECRET, requireAuth }) {

  /**
   * POST /api/login
   * Authenticate teacher and return JWT
   */
  app.post('/api/login', async (req, res) => {
    const { login_id, password } = req.body;
    if (!login_id || !password) return res.status(400).json({ error: 'login_id and password required' });

    try {
      const result = await pool.query(
        'SELECT teacher_id, login_id, name, password FROM teachers WHERE login_id = $1',
        [login_id]
      );

      if (result.rowCount === 0) {
        return res.status(401).json({
          error: 'Invalid credentials'
        });
      }

      const teacher = result.rows[0];

      if (teacher.password !== password) {
        return res.status(401).json({
          error: 'Invalid credentials'
        });
      }
      const token = jwt.sign(
        { teacher_id: teacher.teacher_id, login_id: teacher.login_id, name: teacher.name },
        JWT_SECRET,
        { expiresIn: '12h' }
      );
      res.json({ token, teacher: { login_id: teacher.login_id, name: teacher.name } });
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
