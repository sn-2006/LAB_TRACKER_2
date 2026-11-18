'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TimeInterval, DomainError } = require('../../src/domain');

const T = (hhmm) => new Date(`2026-11-20T${hhmm}:00.000Z`);

test('seconds() of a one-hour interval', () => {
  assert.equal(new TimeInterval(T('10:00'), T('11:00')).seconds(), 3600);
});

test('zero-length interval is allowed and has 0 seconds', () => {
  assert.equal(new TimeInterval(T('10:00'), T('10:00')).seconds(), 0);
});

test('end before start is rejected (INVALID_INTERVAL)', () => {
  assert.throws(() => new TimeInterval(T('11:00'), T('10:00')), (e) => e instanceof DomainError && e.code === 'INVALID_INTERVAL');
});

test('invalid time is rejected (INVALID_TIME)', () => {
  assert.throws(() => new TimeInterval('not-a-date', T('10:00')), (e) => e.code === 'INVALID_TIME');
});

test('instances are immutable: returned dates are copies', () => {
  const i = new TimeInterval(T('10:00'), T('11:00'));
  i.start.setUTCHours(0);
  assert.deepEqual(i.start, T('10:00'));
});

test('clipTo: fully inside stays unchanged', () => {
  const c = new TimeInterval(T('10:15'), T('10:45')).clipTo(new TimeInterval(T('10:00'), T('11:00')));
  assert.equal(c.seconds(), 1800);
});

test('clipTo: partly outside is cut to the window', () => {
  const c = new TimeInterval(T('09:30'), T('10:30')).clipTo(new TimeInterval(T('10:00'), T('11:00')));
  assert.deepEqual([c.start, c.end], [T('10:00'), T('10:30')]);
});

test('clipTo: fully outside or only touching returns null', () => {
  const w = new TimeInterval(T('10:00'), T('11:00'));
  assert.equal(new TimeInterval(T('08:00'), T('09:00')).clipTo(w), null);
  assert.equal(new TimeInterval(T('11:00'), T('12:00')).clipTo(w), null);
});

test('overlaps: touching ends do not overlap, crossing intervals do', () => {
  const a = new TimeInterval(T('10:00'), T('11:00'));
  assert.equal(a.overlaps(new TimeInterval(T('11:00'), T('12:00'))), false);
  assert.equal(a.overlaps(new TimeInterval(T('10:59'), T('12:00'))), true);
});

test('unionSeconds: overlapping intervals counted once', () => {
  const s = TimeInterval.unionSeconds([new TimeInterval(T('10:00'), T('10:30')), new TimeInterval(T('10:20'), T('10:40'))]);
  assert.equal(s, 40 * 60);
});

test('unionSeconds: adjacent and disjoint intervals are summed', () => {
  const s = TimeInterval.unionSeconds([
    new TimeInterval(T('10:00'), T('10:10')), new TimeInterval(T('10:10'), T('10:20')), new TimeInterval(T('10:30'), T('10:35')),
  ]);
  assert.equal(s, 25 * 60);
});

test('unionSeconds: empty list and nulls give 0', () => {
  assert.equal(TimeInterval.unionSeconds([]), 0);
  assert.equal(TimeInterval.unionSeconds([null, null]), 0);
});
