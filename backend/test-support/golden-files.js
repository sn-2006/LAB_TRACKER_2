'use strict';
// Locations of the approved golden masters and of the candidates awaiting review (decision D10).
//   default         normal configuration (legacy student endpoints disabled)
//   legacy-enabled  LEGACY_STUDENT_API=true on a loopback-only server (P4-4)
const path = require('path');

const GOLDEN_DIR = path.join(__dirname, '..', 'test', 'characterisation', 'golden');

const SETS = Object.freeze({
  default: Object.freeze({
    golden: path.join(GOLDEN_DIR, 'legacy-api.json'),
    candidate: path.join(GOLDEN_DIR, 'legacy-api.candidate.json'),
  }),
  'legacy-enabled': Object.freeze({
    golden: path.join(GOLDEN_DIR, 'legacy-api-enabled.json'),
    candidate: path.join(GOLDEN_DIR, 'legacy-api-enabled.candidate.json'),
  }),
});

function setFromArgs(argv = process.argv) {
  const i = argv.indexOf('--set');
  const name = i === -1 ? 'default' : argv[i + 1];
  if (!SETS[name]) {
    console.error(`Unknown golden set "${name}". Known: ${Object.keys(SETS).join(', ')}`);
    process.exit(1);
  }
  return { name, ...SETS[name] };
}

module.exports = {
  SETS,
  setFromArgs,
  // Backwards-compatible names for the default set.
  GOLDEN_FILE: SETS.default.golden,
  CANDIDATE_FILE: SETS.default.candidate,
};
