'use strict';
// Password hashing (SEC-02, FR-TA-02, D5, D11). Uses `bcryptjs`, already a dependency since Phase 0.
//   - cost factor configurable, minimum 10 (D5)
//   - bcrypt only uses the first 72 bytes of a password and bcryptjs truncates silently, so
//     passwords longer than 72 UTF-8 bytes are refused (policy) and never verified (login)
//   - the plaintext password and the hash are never logged or returned by this module
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const MIN_COST = 10;
const MIN_PASSWORD_LENGTH = 10;   // characters (D11)
const MAX_PASSWORD_BYTES = 72;    // bcrypt input limit (D11)
const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

class PasswordPolicyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PasswordPolicyError';
  }
}

function passwordByteLength(plain) {
  return Buffer.byteLength(plain, 'utf8');
}

// Rules for NEW passwords (admin tool). Messages never contain the password.
function checkPasswordPolicy(plain) {
  if (typeof plain !== 'string') throw new PasswordPolicyError('Password must be text');
  if ([...plain].length < MIN_PASSWORD_LENGTH) throw new PasswordPolicyError(`Password must have at least ${MIN_PASSWORD_LENGTH} characters`);
  if (passwordByteLength(plain) > MAX_PASSWORD_BYTES) throw new PasswordPolicyError(`Password must not exceed ${MAX_PASSWORD_BYTES} bytes (bcrypt limit)`);
  if (plain.trim() !== plain) throw new PasswordPolicyError('Password must not start or end with whitespace');
}

function isBcryptHash(value) {
  return typeof value === 'string' && BCRYPT_HASH.test(value);
}

class BcryptPasswordHasher {
  #cost;
  #dummyHash = null;

  constructor({ cost = MIN_COST } = {}) {
    if (!Number.isInteger(cost) || cost < MIN_COST || cost > 15) throw new RangeError(`bcrypt cost must be ${MIN_COST}-15`);
    this.#cost = cost;
  }

  get cost() { return this.#cost; }

  async hash(plain) {
    if (typeof plain !== 'string' || plain.length === 0 || passwordByteLength(plain) > MAX_PASSWORD_BYTES) {
      throw new PasswordPolicyError(`Password must be 1-${MAX_PASSWORD_BYTES} bytes`);
    }
    return bcrypt.hash(plain, this.#cost);
  }

  // false (never an exception) for unusable input: empty, over 72 bytes, or not a bcrypt hash.
  async compare(plain, hash) {
    if (typeof plain !== 'string' || plain.length === 0 || passwordByteLength(plain) > MAX_PASSWORD_BYTES) return false;
    if (!isBcryptHash(hash)) return false;
    return bcrypt.compare(plain, hash);
  }

  // Spends the same work as a real verification when there is nothing to verify (unknown login ID,
  // no hash yet, over-long input), so response time does not reveal which case applied (FR-TA-06).
  async burn() {
    if (this.#dummyHash === null) {
      this.#dummyHash = bcrypt.hash(crypto.randomBytes(18).toString('base64'), this.#cost);
    }
    await bcrypt.compare('not-the-password', await this.#dummyHash);
    return false;
  }
}

module.exports = {
  BcryptPasswordHasher, PasswordPolicyError, checkPasswordPolicy, isBcryptHash, passwordByteLength,
  MIN_COST, MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES,
};
