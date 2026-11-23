'use strict';
// Token issuing and verification (design class: TokenService). P4-7 (SEC-01, SEC-03, FR-TA-01):
//   - HS256 only: verification pins the algorithm (no "none", no algorithm confusion)
//   - claims: role, sub, iss, aud, exp; the teacher claims teacher_id, login_id, name are kept
//     (GET /api/me returns them, contract unchanged)
//   - lifetime from TEACHER_TOKEN_TTL (default 12 h)
// Role values follow the API specification (docs/design/07-api-specification.md): "teacher" | "student" |
// "lab_assistant" (Phase 9C).
const jwt = require('jsonwebtoken');

const ALGORITHM = 'HS256';
const ISSUER = 'lab-tracker';
const AUDIENCE = 'lab-tracker-api';
const TokenRole = Object.freeze({ TEACHER: 'teacher', STUDENT: 'student', LAB_ASSISTANT: 'lab_assistant' });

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

  // Phase 9C: the laboratory is NOT in the token; it is read from the database on every request.
  issueAssistantToken(assistant) {
    return jwt.sign(
      { assistant_id: assistant.assistant_id, login_id: assistant.login_id, name: assistant.name, role: TokenRole.LAB_ASSISTANT },
      this.#secret,
      {
        algorithm: ALGORITHM,
        expiresIn: this.#teacherTtlSeconds,
        subject: `assistant:${assistant.assistant_id}`,
        issuer: ISSUER,
        audience: AUDIENCE,
      }
    );
  }

  issueStudentToken(studentOrOptions, maybeConnection, maybeSession, maybeGraceSeconds) {
    let student;
    let connectionId;
    let participationId;
    let labSessionId;
    let expiresAtSec;

    if (studentOrOptions && typeof studentOrOptions === 'object' && !studentOrOptions.usn && studentOrOptions.student) {
      const opts = studentOrOptions;
      student = opts.student;
      connectionId = opts.connectionId ?? (opts.connection && (opts.connection.connectionId ?? opts.connection.student_lab_id));
      participationId = opts.participationId ?? (opts.connection && (opts.connection.participationId ?? opts.connection.participation_id)) ?? (opts.participation && opts.participation.participationId);
      labSessionId = opts.labSessionId ?? (opts.session && (opts.session.labSessionId ?? opts.session.lab_session_id));
      const grace = opts.graceSeconds ?? 300;
      if (opts.expiresAt) {
        expiresAtSec = Math.floor(new Date(opts.expiresAt).getTime() / 1000);
      } else if (opts.session) {
        const endTime = opts.session.endTime ?? opts.session.end_time;
        expiresAtSec = Math.floor(new Date(endTime).getTime() / 1000) + grace;
      }
    } else {
      student = studentOrOptions;
      const conn = maybeConnection;
      const sess = maybeSession;
      const grace = maybeGraceSeconds ?? 300;
      connectionId = conn && (conn.connectionId ?? conn.student_lab_id);
      participationId = conn && (conn.participationId ?? conn.participation_id);
      labSessionId = sess && (sess.labSessionId ?? sess.lab_session_id);
      if (sess) {
        const endTime = sess.endTime ?? sess.end_time;
        expiresAtSec = Math.floor(new Date(endTime).getTime() / 1000) + grace;
      }
    }

    if (!student || !student.usn) {
      throw new Error('Student with USN required to issue student token');
    }

    const payload = {
      sub: student.usn,
      role: TokenRole.STUDENT,
      usn: student.usn,
      login_id: student.loginId ?? student.login_id,
      name: student.name,
      connection_id: connectionId,
      participation_id: participationId,
      lab_session_id: labSessionId,
    };

    if (expiresAtSec !== undefined) {
      payload.exp = expiresAtSec;
    }

    const signOptions = {
      algorithm: ALGORITHM,
      issuer: ISSUER,
      audience: AUDIENCE,
    };

    if (payload.exp === undefined) {
      signOptions.expiresIn = 3600;
    }

    return jwt.sign(payload, this.#secret, signOptions);
  }

  // Throws on invalid, expired, wrongly signed or foreign tokens (callers map that to HTTP 401).
  verify(token) {
    return jwt.verify(token, this.#secret, { algorithms: [ALGORITHM], issuer: ISSUER, audience: AUDIENCE });
  }
}

module.exports = { TokenService, TokenRole, ALGORITHM, ISSUER, AUDIENCE };
