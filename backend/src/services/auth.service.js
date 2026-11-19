'use strict';
// Teacher authentication (design class: AuthService).
// P4-6 (SEC-02, FR-TA-02 as amended by D3 option A, FR-TA-06):
//   - passwords are verified ONLY against bcrypt hashes (teachers.password_hash) through the domain
//     object Teacher.verifyPassword(plain, hasher); the server never compares plaintext passwords
//   - a teacher without a hash cannot log in until scripts/hash-teacher-passwords.js has run
//   - unknown login IDs, missing hashes and over-long passwords cost the same bcrypt work as a
//     real check and give the same generic result
const { Teacher } = require('../domain/user');
const { passwordByteLength, MAX_PASSWORD_BYTES } = require('../security/password-hasher');

class AuthService {
  #teacherRepo;
  #tokenService;
  #hasher;

  constructor({ teacherRepo, tokenService, passwordHasher }) {
    this.#teacherRepo = teacherRepo;
    this.#tokenService = tokenService;
    this.#hasher = passwordHasher;
  }

  // Returns { ok: true, token, teacher } or { ok: false }. Repository and signing errors propagate.
  async loginTeacher(loginId, password) {
    const row = await this.#teacherRepo.findByLoginIdForAuth(loginId);
    if (!row || !row.password_hash || passwordByteLength(password) > MAX_PASSWORD_BYTES) {
      await this.#hasher.burn();
      return { ok: false };
    }
    const teacher = new Teacher({
      teacherId: row.teacher_id, loginId: row.login_id, name: row.name, passwordHash: row.password_hash,
    });
    if (!(await teacher.verifyPassword(password, this.#hasher))) return { ok: false };

    const token = this.#tokenService.issueTeacherToken({ teacher_id: row.teacher_id, login_id: row.login_id, name: row.name });
    return { ok: true, token, teacher: { login_id: row.login_id, name: row.name } };
  }
}

module.exports = { AuthService };
