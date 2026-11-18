'use strict';
// Database liveness query used by GET /api/health. Phase 3: SQL moved verbatim.
class HealthRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  async now() {
    const time = await this.#pool.query('SELECT NOW()');
    return time.rows[0].now;
  }
}

module.exports = { HealthRepository };
