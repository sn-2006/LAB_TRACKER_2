'use strict';
// P4-6: bcrypt hasher, password policy (D5, D11) and 72-byte handling.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  BcryptPasswordHasher, checkPasswordPolicy, PasswordPolicyError, isBcryptHash, MAX_PASSWORD_BYTES,
} = require('../../src/security/password-hasher');

const hasher = new BcryptPasswordHasher({ cost: 10 });

test('hash and compare; hashes are salted and carry the cost factor', async () => {
  const a = await hasher.hash('correct horse battery');
  const b = await hasher.hash('correct horse battery');
  assert.notEqual(a, b);
  assert.ok(isBcryptHash(a));
  assert.match(a, /^\$2[aby]\$10\$/);
  assert.equal(await hasher.compare('correct horse battery', a), true);
  assert.equal(await hasher.compare('correct horse batterY', a), false);
});

test('cost below 10 or above 15 is refused (D5)', () => {
  assert.throws(() => new BcryptPasswordHasher({ cost: 9 }), RangeError);
  assert.throws(() => new BcryptPasswordHasher({ cost: 16 }), RangeError);
  assert.equal(new BcryptPasswordHasher({ cost: 12 }).cost, 12);
});

test('passwords over 72 bytes never verify (bcrypt would ignore the tail)', async () => {
  const base = 'a'.repeat(MAX_PASSWORD_BYTES);
  const hash = await hasher.hash(base);
  assert.equal(await hasher.compare(base, hash), true);
  assert.equal(await hasher.compare(base + 'tail', hash), false);
  await assert.rejects(hasher.hash(base + 'x'), PasswordPolicyError);
});

test('compare returns false (no exception) for unusable input', async () => {
  const hash = await hasher.hash('valid-password-1');
  for (const [plain, h] of [['', hash], [null, hash], [{}, hash], ['valid-password-1', 'plaintext'], ['valid-password-1', null]]) {
    assert.equal(await hasher.compare(plain, h), false);
  }
});

test('burn() costs real bcrypt work and returns false', async () => {
  const t0 = process.hrtime.bigint();
  assert.equal(await hasher.burn(), false);
  await hasher.burn();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(ms > 20, `burn too fast (${ms} ms)`);
});

test('policy: at least 10 characters, at most 72 bytes, no surrounding whitespace (D11)', () => {
  checkPasswordPolicy('ten-chars!');
  checkPasswordPolicy('ü'.repeat(36)); // 72 bytes
  for (const bad of ['short', '123456789', 'ü'.repeat(37), ' leading-space', 'trailing-space ', 42, null]) {
    assert.throws(() => checkPasswordPolicy(bad), PasswordPolicyError, String(bad));
  }
  try { checkPasswordPolicy('secretvalue'.slice(0, 5)); } catch (e) { assert.ok(!e.message.includes('secre')); }
});
