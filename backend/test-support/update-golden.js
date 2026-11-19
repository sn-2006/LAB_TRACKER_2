'use strict';
// Records CANDIDATE golden masters for every set (golden/*.candidate.json) from the current code.
// The approved golden files are NOT modified (decision D10). Next steps:
//   npm run golden:diff [-- --set <name>]                    review the per-case differences
//   npm run golden:promote -- --approved [--set <name>]      only after the differences are approved
const { spawnSync } = require('child_process');
const path = require('path');
const dir = path.join(__dirname, '..', 'test', 'characterisation');
const files = ['legacy-api.golden.test.js', 'legacy-api-enabled.golden.test.js'].map((f) => path.join(dir, f));
const r = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit', env: { ...process.env, UPDATE_GOLDEN: '1' } });
process.exit(r.status === null ? 1 : r.status);
