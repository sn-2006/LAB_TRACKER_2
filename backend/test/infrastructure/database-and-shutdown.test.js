'use strict';
// P4-1: database pool settings (TD-38), idle-client error handling (TD-37) and graceful shutdown.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { createDatabase } = require('../../src/db/database');
const { createShutdown } = require('../../src/utils/shutdown');

class RecordingPool extends EventEmitter {
  constructor(options) { super(); this.options = options; }
}

test('createDatabase passes the configured database name to the pool', () => {
  const pool = createDatabase({ database: 'lab_tracker_test', PoolClass: RecordingPool, logError: () => {} });
  assert.deepEqual(pool.options, { database: 'lab_tracker_test' });
  assert.deepEqual(createDatabase({ PoolClass: RecordingPool }).options, { database: 'lab_tracker' });
});

test('an idle-client error is logged and does not terminate the process (TD-37)', (t) => {
  const exit = t.mock.method(process, 'exit', () => {});
  const logged = [];
  const pool = createDatabase({ PoolClass: RecordingPool, logError: (m) => logged.push(m) });
  const err = Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' });
  pool.emit('error', err);
  assert.equal(exit.mock.callCount(), 0);
  assert.deepEqual(logged, ['Unexpected error on idle database client: terminating connection due to administrator command (57P01)']);
});

function fakeServer() {
  return {
    closed: false,
    idleClosed: false,
    closeIdleConnections() { this.idleClosed = true; },
    close(cb) { this.closed = true; this.cb = cb; },
  };
}

test('shutdown closes the server, then the pool, then exits 0 (once only)', async () => {
  const server = fakeServer();
  let ended = 0;
  const pool = { end: async () => { ended++; } };
  const exits = [];
  const shutdown = createShutdown({ server, pool, log: () => {}, exit: (c) => exits.push(c) });
  shutdown('SIGINT');
  shutdown('SIGTERM');
  assert.ok(server.closed && server.idleClosed);
  assert.equal(ended, 0, 'pool must not close before the server');
  await server.cb();
  assert.equal(ended, 1);
  assert.deepEqual(exits, [0]);
});

test('shutdown exits 1 if closing the pool fails', async () => {
  const server = fakeServer();
  const exits = [];
  const shutdown = createShutdown({ server, pool: { end: async () => { throw new Error('x'); } }, log: () => {}, exit: (c) => exits.push(c) });
  shutdown('SIGTERM');
  await server.cb();
  assert.deepEqual(exits, [1]);
});

test('shutdown forces exit 1 after the timeout', async () => {
  const server = fakeServer(); // never calls back
  const exits = [];
  const shutdown = createShutdown({ server, pool: { end: async () => {} }, log: () => {}, exit: (c) => exits.push(c), timeoutMs: 20 });
  shutdown('SIGINT');
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(exits, [1]);
});
