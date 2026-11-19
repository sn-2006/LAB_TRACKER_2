'use strict';
// Golden-master characterisation test (Phase 3, D-T1; Phase 4 procedure D10).
// Proves that refactoring does not change API behaviour: status codes, response bodies,
// SQL sent to the database (via a fake pool), file effects and console output must stay identical.
//   npm test                    -> compare with golden/legacy-api.json
//   npm run test:update-golden  -> record CANDIDATES only; approved golden files are never overwritten
//   npm run golden:diff         -> per-case differences golden vs candidate, for review
//   npm run golden:promote -- --approved   -> replace the golden file, only after approval
const { defineGoldenTest } = require('../../test-support/golden-runner');
const cases = require('../../test-support/legacy-api-cases');

defineGoldenTest({ set: 'default', cases, title: 'legacy API behaviour matches the golden master' });
