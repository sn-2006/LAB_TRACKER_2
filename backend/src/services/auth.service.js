'use strict';
// Teacher authentication (design class: AuthService).
// P4-6 (SEC-02, FR-TA-02 as amended by D3 option A, FR-TA-06):
//   - passwords are verified ONLY against bcrypt hashes (teachers.password_hash) through the domain
//     object Teacher.verifyPassword(plain, hasher); the server never compares plaintext passwords
//   - a teacher without a hash cannot log in until scripts/hash-teacher-passwords.js has run
//   - unknown login IDs, missing hashes and over-long passwords cost the same bcrypt work as a
//     real check and give the same generic result
const { Teacher, Student } = require('../domain/user');
const { passwordByteLength, MAX_PASSWORD_BYTES } = require('../security/password-hasher');

class AuthService {
  #teacherRepo;
  #studentRepo;
  #assistantRepo;
  #tokenService;
  #hasher;

  constructor({ teacherRepo, studentRepo, assistantRepo = null, tokenService, passwordHasher }) {
    this.#teacherRepo = teacherRepo;
    this.#studentRepo = studentRepo;
    this.#assistantRepo = assistantRepo;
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

  // Phase 9C: Lab Assistant login (same rules as teachers: bcrypt only, generic failure, equal cost).
  // Returns { ok: true, token, assistant: { login_id, name, lab_id } } or { ok: false }.
  async loginAssistant(loginId, password) {
    const row = this.#assistantRepo ? await this.#assistantRepo.findByLoginIdForAuth(loginId) : null;
    if (!row || !row.password_hash || !row.is_active || passwordByteLength(password) > MAX_PASSWORD_BYTES) {
      await this.#hasher.burn();
      return { ok: false };
    }
    if (!(await this.#hasher.compare(password, row.password_hash))) return { ok: false };
    const token = this.#tokenService.issueAssistantToken(row);
    return { ok: true, token, assistant: { login_id: row.login_id, name: row.name, lab_id: row.lab_id } };
  }

  // Returns Student domain instance or null. Uses timing-safe burn when missing/inactive/too long.
  async authenticateStudent(loginId, password) {
    if (!this.#studentRepo) return null;
    const row = await this.#studentRepo.findByLoginIdForAuth(loginId);
    if (!row || !row.password_hash || !row.is_active || passwordByteLength(password) > MAX_PASSWORD_BYTES) {
      await this.#hasher.burn();
      return null;
    }
    const student = new Student({
      usn: row.usn,
      loginId: row.login_id,
      name: row.name,
      collegeEmail: row.clg_email,
      passwordHash: row.password_hash,
      active: row.is_active,
    });
    const verified = await student.verifyPassword(password, this.#hasher);
    if (!verified) return null;
    return student;
  }
}

module.exports = { AuthService };
