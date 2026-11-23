'use strict';
// Data access for subjects and subject enrolment (Phase 9A; tables subjects, subject_enrollments).

class SubjectRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  async list({ includeInactive = true } = {}) {
    const result = await this.#pool.query(`
      SELECT s.subject_id, s.subject_code, s.subject_name, s.is_active, (SELECT count(*)::int FROM subject_enrollments e WHERE e.subject_id = s.subject_id) AS enrolled
      FROM subjects s
      WHERE ($1::BOOLEAN OR s.is_active = TRUE)
      ORDER BY upper(s.subject_code);
    `, [includeInactive]);
    return result.rows;
  }

  async findById(subjectId) {
    const result = await this.#pool.query(`SELECT s.subject_id, s.subject_code, s.subject_name, s.is_active FROM subjects s WHERE s.subject_id = $1;`, [subjectId]);
    return result.rows[0] || null;
  }

  async create({ subjectCode, subjectName }) {
    const result = await this.#pool.query(`
      INSERT INTO subjects (subject_code, subject_name) VALUES ($1, $2)
      RETURNING subject_id, subject_code, subject_name, is_active;
    `, [subjectCode, subjectName]);
    return result.rows[0];
  }

  async update(subjectId, { subjectCode, subjectName, isActive }) {
    const result = await this.#pool.query(`
      UPDATE subjects SET
        subject_code = CASE WHEN $2::BOOLEAN THEN $3 ELSE subject_code END,
        subject_name = CASE WHEN $4::BOOLEAN THEN $5 ELSE subject_name END,
        is_active = CASE WHEN $6::BOOLEAN THEN $7::BOOLEAN ELSE is_active END
      WHERE subject_id = $1
      RETURNING subject_id, subject_code, subject_name, is_active;
    `, [subjectId, subjectCode !== undefined, subjectCode ?? null, subjectName !== undefined, subjectName ?? null,
      isActive !== undefined, isActive ?? null]);
    return result.rows[0] || null;
  }

  async listEnrolled(subjectId) {
    const result = await this.#pool.query(`
      SELECT st.usn, st.name, st.login_id
      FROM subject_enrollments e JOIN students st ON st.usn = e.usn
      WHERE e.subject_id = $1
      ORDER BY st.usn;
    `, [subjectId]);
    return result.rows;
  }

  // Replaces the enrolment of a subject in one transaction. Returns the USNs that are not registered
  // students (nothing is changed then).
  async replaceEnrollment(subjectId, usns) {
    const client = await this.#pool.connect();
    try {
      await client.query('BEGIN');
      const known = await client.query('SELECT usn FROM students WHERE usn = ANY($1::TEXT[])', [usns]);
      const knownSet = new Set(known.rows.map((r) => r.usn));
      const unknown = usns.filter((u) => !knownSet.has(u));
      if (unknown.length > 0) {
        await client.query('ROLLBACK');
        return { unknown };
      }
      await client.query('DELETE FROM subject_enrollments WHERE subject_id = $1', [subjectId]);
      if (usns.length > 0) {
        await client.query(`
          INSERT INTO subject_enrollments (subject_id, usn)
          SELECT $1, u FROM unnest($2::TEXT[]) AS u ON CONFLICT DO NOTHING;
        `, [subjectId, usns]);
      }
      await client.query('COMMIT');
      return { unknown: [] };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  // Is the student enrolled in the subject, or does the subject have no enrolment at all (open subject)?
  async isExpected(subjectId, usn, client) {
    const executor = client || this.#pool;
    const result = await executor.query(`
      SELECT EXISTS (SELECT 1 FROM subject_enrollments WHERE subject_id = $1 AND usn = $2)
          OR NOT EXISTS (SELECT 1 FROM subject_enrollments WHERE subject_id = $1) AS expected;
    `, [subjectId, usn]);
    return result.rows[0].expected === true;
  }
}

module.exports = { SubjectRepository };
