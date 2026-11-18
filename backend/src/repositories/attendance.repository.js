'use strict';
// Data access for attendance. Phase 3: legacy query moved verbatim.
class AttendanceRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  // «transitional» KNOWN DEFECT (B7/TD-16): "present at end of the latest occurrence" heuristic,
  // replaced by AttendanceService + AttendancePolicy in Phase 9.
  async findPresentAtEndOfLatestSession() {
    const result = await this.#pool.query(`
      SELECT DISTINCT s.usn, st.name 
      FROM student_lab_sessions s 
      JOIN students st ON s.usn = st.usn 
      JOIN active_lab_sessions l ON l.lab_session_id = (
        SELECT lab_session_id FROM active_lab_sessions ORDER BY lab_session_id DESC LIMIT 1
      ) 
      WHERE s.login_time <= l.end_time AND (s.logout_time >= l.end_time OR s.logout_time IS NULL);
    `);
    return result.rows;
  }
}

module.exports = { AttendanceRepository };
