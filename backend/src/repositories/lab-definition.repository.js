'use strict';
// Data access for lab definitions (table lab_sessions; domain class Lab).
// Serves only the dead endpoints /api/lab/start and /api/lab/stop (OD-07): is_active is never read.
class LabDefinitionRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  async markActive(labId) {
    const result = await this.#pool.query(`
      UPDATE lab_sessions SET is_active = TRUE WHERE lab_id = $1 RETURNING *;
    `, [labId]);
    return result.rows[0];
  }

  async markInactive(labId) {
    const result = await this.#pool.query(`
      UPDATE lab_sessions SET is_active = FALSE WHERE lab_id = $1 RETURNING *;
    `, [labId]);
    return result.rows[0];
  }
}

module.exports = { LabDefinitionRepository };
