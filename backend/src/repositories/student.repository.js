'use strict';
// Data access for students (domain class Student).
const { Student } = require('../domain/user');

class StudentRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  async findUsnByLoginId(loginId) {
    const result = await this.#pool.query('SELECT usn FROM students WHERE login_id = $1', [loginId]);
    return result.rowCount === 0 ? null : result.rows[0].usn;
  }

  // Returns raw row { usn, name, login_id, clg_email, password_hash, is_active } or null for auth.
  async findByLoginIdForAuth(loginId) {
    const result = await this.#pool.query(
      'SELECT usn, name, login_id, clg_email, password_hash, is_active FROM students WHERE login_id = $1',
      [loginId]
    );
    return result.rowCount === 0 ? null : result.rows[0];
  }

  async findByLoginId(loginId) {
    const row = await this.findByLoginIdForAuth(loginId);
    if (!row) return null;
    return new Student({
      usn: row.usn,
      name: row.name,
      loginId: row.login_id,
      collegeEmail: row.clg_email,
      passwordHash: row.password_hash,
      active: row.is_active,
    });
  }

  async findByUsn(usn) {
    const result = await this.#pool.query(
      'SELECT usn, name, login_id, clg_email, is_active FROM students WHERE usn = $1',
      [usn]
    );
    return result.rowCount === 0 ? null : result.rows[0];
  }

  async search(query = '') {
    const term = `%${String(query).trim()}%`;
    const result = await this.#pool.query(
      'SELECT usn, name, login_id FROM students WHERE usn ILIKE $1 OR name ILIKE $1 OR login_id ILIKE $1 ORDER BY usn ASC LIMIT 50',
      [term]
    );
    return result.rows;
  }

  async findRoster() {
    const result = await this.#pool.query(
      'SELECT usn, name, login_id, clg_email, is_active FROM students ORDER BY usn ASC'
    );
    return result.rows;
  }
}

module.exports = { StudentRepository };
