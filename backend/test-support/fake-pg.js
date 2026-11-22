'use strict';
// Drop-in replacement for the `pg` module, used ONLY by characterisation tests.
// No network, no database: every query is recorded and answered from a script.

class FakePool {
  constructor(config) {
    this.config = config;
    this.handlers = {};
    FakePool.instances.push(this);
  }

  on(event, handler) {
    this.handlers[event] = handler;
    return this;
  }

  // Transactions (Phase 8: start-lab overlap check, attendance freeze). The client shares the pool's
  // script and log; BEGIN/COMMIT/ROLLBACK are answered directly (not recorded, no scripted result used).
  async connect() {
    return {
      query: (text, params) => (/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;?\s*$/i.test(String(text))
        ? Promise.resolve({ rows: [], rowCount: 0 })
        : this.query(text, params)),
      release() {},
    };
  }

  async query(text, params) {
    FakePool.log.push({
      text: String(text).replace(/\s+/g, ' ').trim(),
      params: params === undefined ? null : params,
    });
    const next = FakePool.script.shift();
    if (!next) throw new Error('FakePool: no scripted result for this query');
    if (next.error) throw new Error(next.error);
    const rows = next.rows || [];
    return { rows, rowCount: next.rowCount === undefined ? rows.length : next.rowCount };
  }
}

FakePool.instances = [];
FakePool.log = [];
FakePool.script = [];
FakePool.reset = (script = []) => {
  FakePool.log = [];
  FakePool.script = script.slice();
};

module.exports = { Pool: FakePool, FakePool };
