'use strict';
// Teacher authentication (design class: AuthService).
class AuthService {
  #teacherRepo;
  #tokenService;

  constructor({ teacherRepo, tokenService }) {
    this.#teacherRepo = teacherRepo;
    this.#tokenService = tokenService;
  }

  // Returns { ok: true, token, teacher } or { ok: false }. Repository and signing errors propagate.
  // KNOWN DEFECT (S2/TD-02): plaintext password comparison; bcrypt in Phase 4.
  async loginTeacher(loginId, password) {
    const teacher = await this.#teacherRepo.findByLoginIdWithPassword(loginId);
    if (!teacher) return { ok: false };
    if (teacher.password !== password) return { ok: false };
    const token = this.#tokenService.issueTeacherToken(teacher);
    return { ok: true, token, teacher: { login_id: teacher.login_id, name: teacher.name } };
  }
}

module.exports = { AuthService };
