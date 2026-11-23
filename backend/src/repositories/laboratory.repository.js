'use strict';
// Data access for laboratories (Phase 9A). Table lab_sessions (baseline name; it is the laboratory
// definition: lab_id, lab_name, department, location, in_service). Occurrences reference it via lab_id.
// in_service (not the legacy is_active, which the OD-07 endpoints still toggle) marks a laboratory selectable.

class LaboratoryRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  // includeInactive=false: only laboratories in service (selectable for new sessions).
  async list({ includeInactive = true } = {}) {
    const result = await this.#pool.query(`
      SELECT l.lab_id, l.lab_name, l.department, l.location, l.in_service,
             a.assistant_id, a.name AS assistant_name, a.login_id AS assistant_login_id
      FROM lab_sessions l
      LEFT JOIN lab_assistants a ON a.lab_id = l.lab_id AND a.is_active = TRUE
      WHERE ($1::BOOLEAN OR l.in_service = TRUE)
      ORDER BY lower(l.lab_name), l.lab_id;
    `, [includeInactive]);
    return result.rows;
  }

  async findById(labId) {
    const result = await this.#pool.query(`
      SELECT l.lab_id, l.lab_name, l.department, l.location, l.in_service,
             a.assistant_id, a.name AS assistant_name, a.login_id AS assistant_login_id
      FROM lab_sessions l
      LEFT JOIN lab_assistants a ON a.lab_id = l.lab_id AND a.is_active = TRUE
      WHERE l.lab_id = $1;
    `, [labId]);
    return result.rows[0] || null;
  }

  async create({ labName, department = null, location = null }) {
    const result = await this.#pool.query(`
      INSERT INTO lab_sessions (lab_name, department, location, is_active, in_service)
      VALUES ($1, $2, $3, TRUE, TRUE)
      RETURNING lab_id, lab_name, department, location, in_service;
    `, [labName, department, location]);
    return result.rows[0];
  }

  // Partial update: only the given fields change. Returns the row or null.
  async update(labId, { labName, department, location, inService }) {
    const result = await this.#pool.query(`
      UPDATE lab_sessions SET
        lab_name = CASE WHEN $2::BOOLEAN THEN $3 ELSE lab_name END,
        department = CASE WHEN $4::BOOLEAN THEN $5 ELSE department END,
        location = CASE WHEN $6::BOOLEAN THEN $7 ELSE location END,
        in_service = CASE WHEN $8::BOOLEAN THEN $9::BOOLEAN ELSE in_service END
      WHERE lab_id = $1
      RETURNING lab_id, lab_name, department, location, in_service;
    `, [labId, labName !== undefined, labName ?? null, department !== undefined, department ?? null,
      location !== undefined, location ?? null, inService !== undefined, inService ?? null]);
    return result.rows[0] || null;
  }
}

module.exports = { LaboratoryRepository };
