'use strict';
// Token issuing and verification (design class: TokenService).
// Phase 3: same jsonwebtoken calls, claims and 12h expiry as the former server.js.
const jwt = require('jsonwebtoken');

class TokenService {
  #secret;

  constructor({ secret }) {
    this.#secret = secret;
  }

  issueTeacherToken(teacher) {
    return jwt.sign(
      { teacher_id: teacher.teacher_id, login_id: teacher.login_id, name: teacher.name },
      this.#secret,
      { expiresIn: '12h' }
    );
  }

  // Throws on invalid or expired tokens (callers map that to HTTP 401).
  verify(token) {
    return jwt.verify(token, this.#secret);
  }
}

module.exports = { TokenService };
