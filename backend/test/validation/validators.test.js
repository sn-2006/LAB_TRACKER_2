'use strict';
// P4-3: request-input validators (SEC-10).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const v = require('../../src/validation/validators');
const { AppError } = require('../../src/http/app-error');

function rejects(fn) {
  assert.throws(fn, (e) => e instanceof AppError && e.status === 400 && e.code === 'VALIDATION');
}

test('positiveInteger accepts JSON integers and digit strings', () => {
  assert.equal(v.positiveInteger(1, 'x'), 1);
  assert.equal(v.positiveInteger('60', 'x'), 60);
  assert.equal(v.positiveInteger(2147483647, 'x'), 2147483647);
});

test('positiveInteger rejects everything else', () => {
  const bad = [0, -1, 1.5, '0', '-1', '1.5', '1e3', '01', ' 1', '1 ', '+1', '0x10', '1;rm', '../x', '1/..',
    2147483648, '2147483648', Infinity, NaN, null, undefined, true, [], [1], {}, { a: 1 }, ''];
  for (const value of bad) rejects(() => v.positiveInteger(value, 'x'));
  rejects(() => v.positiveInteger(1441, 'duration', { max: 1440 }));
});

test('error messages never echo the input', () => {
  try { v.positiveInteger('payload-value-123', 'lab_id'); } catch (e) { assert.ok(!e.message.includes('payload-value-123')); }
  try { v.isoDateTime('payload-value-456', 'when'); } catch (e) { assert.ok(!e.message.includes('payload-value-456')); }
});

test('string enforces type and length', () => {
  assert.equal(v.string('abc', 'x'), 'abc');
  for (const bad of ['', 'a'.repeat(5), 1, null, {}, ['a']]) rejects(() => v.string(bad, 'x', { maxLength: 4 }));
  assert.equal(v.optionalString(undefined, 'x'), null);
  assert.equal(v.optionalString('', 'x'), null);
});

test('isoDateTime requires ISO-8601 with an explicit offset', () => {
  assert.equal(v.isoDateTime('2099-01-01T10:00:00.000Z', 'x').toISOString(), '2099-01-01T10:00:00.000Z');
  assert.equal(v.isoDateTime('2099-01-01T15:30+05:30', 'x').toISOString(), '2099-01-01T10:00:00.000Z');
  for (const bad of ['not-a-date', '2099-01-01', '2099-01-01T10:00:00', '2099-13-01T10:00:00Z', '2099-01-01 10:00:00Z',
    "2099-01-01T10:00:00Z'; DROP TABLE x;--", 1700000000000, null, {}]) {
    rejects(() => v.isoDateTime(bad, 'x'));
  }
  assert.equal(v.optionalIsoDateTime(null, 'x'), null);
  assert.equal(v.optionalIsoDateTime('', 'x'), null);
});
