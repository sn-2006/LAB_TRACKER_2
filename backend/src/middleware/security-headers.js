'use strict';
// Security response headers for a JSON-only API (SEC-06 group, audit S8). In-house instead of
// `helmet` (no new dependency): the API serves no HTML, scripts or frames, so a small fixed set suffices.

const HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cache-Control': 'no-store',
});

function securityHeaders(req, res, next) {
  for (const [name, value] of Object.entries(HEADERS)) res.setHeader(name, value);
  next();
}

module.exports = { securityHeaders, SECURITY_HEADERS: HEADERS };
