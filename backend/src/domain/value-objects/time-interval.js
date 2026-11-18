'use strict';
// «datatype» TimeInterval: immutable [start, end] with start <= end.
const { DomainError } = require('../errors');

function toDate(value, field) {
  const d = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(d.getTime())) throw new DomainError('INVALID_TIME', `${field} is not a valid time`);
  return d;
}

class TimeInterval {
  #start;
  #end;

  constructor(start, end) {
    this.#start = toDate(start, 'start');
    this.#end = toDate(end, 'end');
    if (this.#end < this.#start) throw new DomainError('INVALID_INTERVAL', 'end is before start');
    Object.freeze(this);
  }

  get start() { return new Date(this.#start.getTime()); }
  get end() { return new Date(this.#end.getTime()); }

  seconds() {
    return (this.#end.getTime() - this.#start.getTime()) / 1000;
  }

  contains(time) {
    const t = toDate(time, 'time').getTime();
    return t >= this.#start.getTime() && t <= this.#end.getTime();
  }

  // True when the intervals share a positive-length span (touching ends do not overlap).
  overlaps(other) {
    return this.#start < other.end && other.start < this.#end;
  }

  // Part of this interval inside `window`, or null when they share no positive-length span.
  clipTo(window) {
    const start = Math.max(this.#start.getTime(), window.start.getTime());
    const end = Math.min(this.#end.getTime(), window.end.getTime());
    return end > start ? new TimeInterval(new Date(start), new Date(end)) : null;
  }

  // Total seconds covered by the union of the intervals (overlaps counted once).
  static unionSeconds(intervals) {
    const sorted = intervals.filter(Boolean).map((i) => [i.start.getTime(), i.end.getTime()]).sort((a, b) => a[0] - b[0]);
    let total = 0;
    let current = null;
    for (const [s, e] of sorted) {
      if (!current || s > current[1]) {
        if (current) total += current[1] - current[0];
        current = [s, e];
      } else if (e > current[1]) {
        current[1] = e;
      }
    }
    if (current) total += current[1] - current[0];
    return total / 1000;
  }
}

module.exports = { TimeInterval };
