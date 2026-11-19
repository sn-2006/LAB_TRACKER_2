'use strict';
// Data access for student connections (table student_lab_sessions; domain class Connection).
// Phase 3: SQL moved character-for-character from the former server.js.
class StudentSessionRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  async listOpenWithStudent() {
    const result = await this.#pool.query(`
      SELECT DISTINCT ON (s.usn)
        s.usn,
        s.name,
        sls.student_lab_id AS session_id,
        sls.login_time
      FROM student_lab_sessions sls
      JOIN students s ON s.usn = sls.usn
      WHERE sls.logout_time IS NULL
      ORDER BY s.usn, sls.login_time DESC;
    `);
    return result.rows;
  }

  async hasOpenSession(usn) {
    const result = await this.#pool.query("SELECT student_lab_id FROM student_lab_sessions WHERE usn = $1 AND logout_time IS NULL", [usn]);
    return result.rowCount > 0;
  }

  // KNOWN DEFECT (B1): lab_id fixed to 1 — Phase 6.
  async insertSession(usn) {
    const result = await this.#pool.query(`
      INSERT INTO student_lab_sessions (usn, lab_id, login_time)
      VALUES ($1, 1, NOW())
      RETURNING student_lab_id;
    `, [usn]);
    return result.rows[0].student_lab_id;
  }

  async setLogFilePath(sessionId, logPath) {
    await this.#pool.query("UPDATE student_lab_sessions SET session_log_file_path = $1 WHERE student_lab_id = $2", [logPath, sessionId]);
  }

  // P4-4: used by the legacy endpoints to check that a session exists and is still open.
  // Returns null (no such session) or { open: boolean }.
  async findSessionState(sessionId) {
    const result = await this.#pool.query(
      'SELECT student_lab_id, logout_time FROM student_lab_sessions WHERE student_lab_id = $1',
      [sessionId]
    );
    if (result.rowCount === 0) return null;
    return { open: result.rows[0].logout_time === null };
  }

  async closeSession(sessionId) {
    await this.#pool.query("UPDATE student_lab_sessions SET logout_time = NOW() WHERE student_lab_id = $1", [sessionId]);
  }

  // KNOWN DEFECT (B5/TD-13): closes ALL open sessions, not only those of the ended lab — Phase 6.
  async closeAllOpen() {
    await this.#pool.query(`
      UPDATE student_lab_sessions
      SET logout_time = NOW()
      WHERE logout_time IS NULL;
    `);
  }
}

module.exports = { StudentSessionRepository };
