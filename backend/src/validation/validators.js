'use strict';
// Request-input validators (SEC-10). Small and dependency-free. Each returns the parsed value or
// throws AppError(400, 'VALIDATION', <message>). Messages describe the expected form; they never
// echo the submitted value.
const { AppError } = require('../http/app-error');

const PG_INT_MAX = 2147483647; // SERIAL / INTEGER upper bound
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

function invalid(message) {
  return new AppError(400, 'VALIDATION', message);
}

function isAbsent(value) {
  return value === undefined || value === null || value === '';
}

// Non-empty string up to maxLength characters.
function string(value, field, { maxLength = 256 } = {}) {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    throw invalid(`${field} must be a non-empty string of at most ${maxLength} characters`);
  }
  return value;
}

function optionalString(value, field, options) {
  return isAbsent(value) ? null : string(value, field, options);
}

// Positive integer given as a JSON number or a string of digits (HTML number inputs send strings).
// Rejects 0, negatives, fractions, exponents, leading zeros, signs, whitespace and values above max.
function positiveInteger(value, field, { max = PG_INT_MAX } = {}) {
  let n = null;
  if (typeof value === 'number' && Number.isInteger(value)) n = value;
  else if (typeof value === 'string' && /^[1-9]\d{0,9}$/.test(value)) n = Number(value);
  if (n === null || n < 1 || n > max) throw invalid(`${field} must be a whole number between 1 and ${max}`);
  return n;
}

// ISO-8601 date-time with seconds optional and an explicit offset (as produced by toISOString()).
function isoDateTime(value, field) {
  if (typeof value !== 'string' || !ISO_DATE_TIME.test(value) || Number.isNaN(Date.parse(value))) {
    throw invalid(`${field} must be an ISO-8601 date-time with time zone, e.g. 2026-01-31T09:00:00.000Z`);
  }
  return new Date(value);
}

function optionalIsoDateTime(value, field) {
  return isAbsent(value) ? null : isoDateTime(value, field);
}

module.exports = {
  string,
  optionalString,
  positiveInteger,
  isoDateTime,
  optionalIsoDateTime,
  isAbsent,
  PG_INT_MAX,
};
