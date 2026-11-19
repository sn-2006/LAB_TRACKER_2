'use strict';
// Records a CANDIDATE golden master (golden/legacy-api.candidate.json) from the current code.
// The approved golden file is NOT modified (decision D10). Next steps:
//   npm run golden:diff                      review the per-case differences
//   npm run golden:promote -- --approved     only after the differences have been approved
const { spawnSync } = require('child_process');
const path = require('path');
const file = path.join(__dirname, '..', 'test', 'characterisation', 'legacy-api.golden.test.js');
const r = spawnSync(process.execPath, ['--test', file], { stdio: 'inherit', env: { ...process.env, UPDATE_GOLDEN: '1' } });
process.exit(r.status === null ? 1 : r.status);
