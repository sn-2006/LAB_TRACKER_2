'use strict';
// Teacher authentication middleware (design: AuthMiddleware; role checks are added in Phase 6).
// Phase 3: behaviour unchanged from the former server.js; verification delegated to TokenService.

function createRequireAuth(tokenService) {
  // Middleware to protect routes
  return (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const token = authHeader.split(' ')[1];
    try {
      const payload = tokenService.verify(token);
      req.user = payload;
      next();
    } catch (error) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
  };
}

module.exports = { createRequireAuth };
