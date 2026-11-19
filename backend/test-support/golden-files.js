'use strict';
// Locations of the approved golden master and of the candidate awaiting review (decision D10).
const path = require('path');

const GOLDEN_DIR = path.join(__dirname, '..', 'test', 'characterisation', 'golden');

module.exports = {
  GOLDEN_FILE: path.join(GOLDEN_DIR, 'legacy-api.json'),
  CANDIDATE_FILE: path.join(GOLDEN_DIR, 'legacy-api.candidate.json'),
};
