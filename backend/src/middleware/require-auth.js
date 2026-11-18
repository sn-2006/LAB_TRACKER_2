'use strict';
// Teacher authentication middleware (design: AuthMiddleware.requireRole, Phase 6 adds roles).
// Phase 3: moved verbatim from server.js; behaviour unchanged.
const jwt = require('jsonwebtoken');

function createRequireAuth(jwtSecret) {
  // Middleware to protect routes
  return (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const token = authHeader.split(' ')[1];
    try {
      const payload = jwt.verify(token, jwtSecret);
      req.user = payload;
      next();
    } catch (error) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
  };
}

module.exports = { createRequireAuth };
