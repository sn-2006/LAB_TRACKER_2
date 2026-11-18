'use strict';
// Data access for students (domain class Student). Phase 3: SQL moved verbatim.
class StudentRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  async findUsnByLoginId(loginId) {
    const result = await this.#pool.query("SELECT usn FROM students WHERE login_id = $1", [loginId]);
    return result.rowCount === 0 ? null : result.rows[0].usn;
  }
}

module.exports = { StudentRepository };
