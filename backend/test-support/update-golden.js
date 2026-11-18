'use strict';
// Re-records the golden master. Use ONLY on a reviewed baseline when a behaviour change is intended.
const { spawnSync } = require('child_process');
const path = require('path');
const file = path.join(__dirname, '..', 'test', 'characterisation', 'legacy-api.golden.test.js');
const r = spawnSync(process.execPath, ['--test', file], { stdio: 'inherit', env: { ...process.env, UPDATE_GOLDEN: '1' } });
process.exit(r.status === null ? 1 : r.status);
