'use strict';
// Token issuing and verification (design class: TokenService). P4-7 (SEC-01, SEC-03, FR-TA-01):
//   - HS256 only: verification pins the algorithm (no "none", no algorithm confusion)
//   - claims: role, sub, iss, aud, exp; the teacher claims teacher_id, login_id, name are kept
//     (GET /api/me returns them, contract unchanged)
//   - lifetime from TEACHER_TOKEN_TTL (default 12 h)
// Role values follow the API specification (docs/design/07-api-specification.md): "teacher" | "student".
const jwt = require('jsonwebtoken');

const ALGORITHM = 'HS256';
const ISSUER = 'lab-tracker';
const AUDIENCE = 'lab-tracker-api';
const TokenRole = Object.freeze({ TEACHER: 'teacher', STUDENT: 'student' });

class TokenService {
  #secret;
  #teacherTtlSeconds;

  constructor({ secret, teacherTtlSeconds = 12 * 3600 }) {
    this.#secret = secret;
    this.#teacherTtlSeconds = teacherTtlSeconds;
  }

  issueTeacherToken(teacher) {
    return jwt.sign(
      { teacher_id: teacher.teacher_id, login_id: teacher.login_id, name: teacher.name, role: TokenRole.TEACHER },
      this.#secret,
      {
        algorithm: ALGORITHM,
        expiresIn: this.#teacherTtlSeconds,
        subject: String(teacher.teacher_id),
        issuer: ISSUER,
        audience: AUDIENCE,
      }
    );
  }

  // Throws on invalid, expired, wrongly signed or foreign tokens (callers map that to HTTP 401).
  verify(token) {
    return jwt.verify(token, this.#secret, { algorithms: [ALGORITHM], issuer: ISSUER, audience: AUDIENCE });
  }
}

module.exports = { TokenService, TokenRole, ALGORITHM, ISSUER, AUDIENCE };
