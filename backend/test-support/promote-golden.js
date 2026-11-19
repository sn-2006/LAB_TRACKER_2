'use strict';
// Replaces the approved golden master with the reviewed candidate (decision D10).
// Refuses to run without --approved; run it only after the differences have been approved.
const fs = require('fs');
const { GOLDEN_FILE, CANDIDATE_FILE } = require('./golden-files');

if (!process.argv.includes('--approved')) {
  console.error('Refusing: pass --approved only after the candidate differences have been reviewed and approved.');
  process.exit(1);
}
if (!fs.existsSync(CANDIDATE_FILE)) {
  console.error('No candidate found: run `npm run test:update-golden` first.');
  process.exit(1);
}
JSON.parse(fs.readFileSync(CANDIDATE_FILE, 'utf8')); // must be valid JSON
fs.copyFileSync(CANDIDATE_FILE, GOLDEN_FILE);
fs.rmSync(CANDIDATE_FILE);
console.log('Golden master replaced by the approved candidate.');
