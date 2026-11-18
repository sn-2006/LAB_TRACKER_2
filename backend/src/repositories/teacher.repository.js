'use strict';
// Data access for teachers (domain class Teacher). Phase 3: SQL moved verbatim.
class TeacherRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  // Returns the row including the (plaintext, KNOWN DEFECT S2 — Phase 4) password, or null.
  async findByLoginIdWithPassword(loginId) {
    const result = await this.#pool.query(
      'SELECT teacher_id, login_id, name, password FROM teachers WHERE login_id = $1',
      [loginId]
    );
    return result.rowCount === 0 ? null : result.rows[0];
  }
}

module.exports = { TeacherRepository };
