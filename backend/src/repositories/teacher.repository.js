'use strict';
// Data access for teachers (domain class Teacher).
// P4-6: only the bcrypt hash is read for authentication; the legacy plaintext column
// teachers.password is never read by the application (it is migrated by the admin tool, 0002/0003).
class TeacherRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  // Returns { teacher_id, login_id, name, password_hash } or null. password_hash may be NULL for a
  // teacher whose password has not been migrated yet (login then fails).
  async findByLoginIdForAuth(loginId) {
    const result = await this.#pool.query(
      'SELECT teacher_id, login_id, name, password_hash FROM teachers WHERE login_id = $1',
      [loginId]
    );
    return result.rowCount === 0 ? null : result.rows[0];
  }
}

module.exports = { TeacherRepository };
