'use strict';
// Golden master for the legacy student endpoints when explicitly enabled (P4-4, FR-LG-02).
// Runs a separate backend copy with LEGACY_STUDENT_API=true on 127.0.0.1 (the only allowed host, D8).
const { defineGoldenTest } = require('../../test-support/golden-runner');
const cases = require('../../test-support/legacy-enabled-cases');

defineGoldenTest({
  set: 'legacy-enabled',
  cases,
  env: { LEGACY_STUDENT_API: 'true' },
  title: 'legacy endpoints (flag on) match the golden master',
});
