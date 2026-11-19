'use strict';
// P4-6: teacher login verifies bcrypt hashes only (SEC-02, D3 option A) and treats unknown users,
// unmigrated users and over-long passwords alike (FR-TA-06).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AuthService } = require('../../src/services/auth.service');
const { BcryptPasswordHasher } = require('../../src/security/password-hasher');

const hasher = new BcryptPasswordHasher({ cost: 10 });

function setup(row) {
  const calls = { burn: 0, compare: 0, issued: [] };
  const spyHasher = {
    compare: async (p, h) => { calls.compare++; return hasher.compare(p, h); },
    burn: async () => { calls.burn++; return hasher.burn(); },
  };
  const repo = { findByLoginIdForAuth: async () => (typeof row === 'function' ? row() : row) };
  const tokens = { issueTeacherToken: (t) => { calls.issued.push(t); return 'signed-token'; } };
  return { service: new AuthService({ teacherRepo: repo, tokenService: tokens, passwordHasher: spyHasher }), calls };
}

test('correct password against the stored hash -> token with the teacher claims', async () => {
  const row = { teacher_id: 7, login_id: 'teacher.demo', name: 'Demo', password_hash: await hasher.hash('right-password') };
  const { service, calls } = setup(row);
  const r = await service.loginTeacher('teacher.demo', 'right-password');
  assert.deepEqual(r, { ok: true, token: 'signed-token', teacher: { login_id: 'teacher.demo', name: 'Demo' } });
  assert.deepEqual(calls.issued, [{ teacher_id: 7, login_id: 'teacher.demo', name: 'Demo' }]);
});

test('wrong password -> generic failure, no token', async () => {
  const { service, calls } = setup({ teacher_id: 7, login_id: 'a', name: 'A', password_hash: await hasher.hash('right-password') });
  assert.deepEqual(await service.loginTeacher('a', 'wrong-password'), { ok: false });
  assert.equal(calls.issued.length, 0);
  assert.equal(calls.compare, 1);
});

test('unknown login ID -> same result, same bcrypt work (burn)', async () => {
  const { service, calls } = setup(null);
  assert.deepEqual(await service.loginTeacher('nobody', 'whatever-password'), { ok: false });
  assert.equal(calls.burn, 1);
});

test('teacher without a hash (plaintext not migrated) cannot log in; plaintext is never compared', async () => {
  // Even if a row carried a plaintext column equal to the input, it must not be used.
  const { service, calls } = setup({ teacher_id: 7, login_id: 'a', name: 'A', password_hash: null, password: 'typed-password' });
  assert.deepEqual(await service.loginTeacher('a', 'typed-password'), { ok: false });
  assert.equal(calls.burn, 1);
  assert.equal(calls.compare, 0);
});

test('password over 72 bytes -> failure with equal work, even if its 72-byte prefix is correct', async () => {
  const prefix = 'p'.repeat(72);
  const { service, calls } = setup({ teacher_id: 7, login_id: 'a', name: 'A', password_hash: await hasher.hash(prefix) });
  assert.deepEqual(await service.loginTeacher('a', prefix + 'extra'), { ok: false });
  assert.equal(calls.burn, 1);
  assert.equal(calls.issued.length, 0);
});

test('repository errors propagate (mapped to 500 by the route)', async () => {
  const { service } = setup(() => { throw new Error('db down'); });
  await assert.rejects(service.loginTeacher('a', 'b'), /db down/);
});
