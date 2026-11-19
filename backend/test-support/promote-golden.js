'use strict';
// Replaces an approved golden master with its reviewed candidate (decision D10).
//   node test-support/promote-golden.js --approved [--set default|legacy-enabled]
// Refuses to run without --approved; run it only after the differences have been approved.
const fs = require('fs');
const { setFromArgs } = require('./golden-files');

const set = setFromArgs();
if (!process.argv.includes('--approved')) {
  console.error('Refusing: pass --approved only after the candidate differences have been reviewed and approved.');
  process.exit(1);
}
if (!fs.existsSync(set.candidate)) {
  console.error(`No candidate found for set "${set.name}": run \`npm run test:update-golden\` first.`);
  process.exit(1);
}
JSON.parse(fs.readFileSync(set.candidate, 'utf8')); // must be valid JSON
fs.copyFileSync(set.candidate, set.golden);
fs.rmSync(set.candidate);
console.log(`Golden master "${set.name}" replaced by the approved candidate.`);
