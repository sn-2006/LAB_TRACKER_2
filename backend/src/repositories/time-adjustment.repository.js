'use strict';
// Data access for time adjustments. Serves only the dead endpoint /api/time-adjustment (OD-07):
// rows are written but never read anywhere.
class TimeAdjustmentRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  async insert({ usn, lab_id, new_start_time, new_end_time, reason }) {
    const result = await this.#pool.query(`
      INSERT INTO time_adjustments (usn, lab_id, new_start_time, new_end_time, reason) 
      VALUES ($1, $2, $3, $4, $5) RETURNING *;
    `, [usn, lab_id, new_start_time, new_end_time, reason]);
    return result.rows[0];
  }
}

module.exports = { TimeAdjustmentRepository };
