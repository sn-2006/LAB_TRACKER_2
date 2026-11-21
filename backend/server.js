// Lab Tracker backend — entry point.
// Wiring only: configuration -> database pool -> Express app -> listen -> graceful shutdown.
// Structure: docs/design/diagrams/cls-backend-design.puml; refactoring log: docs/implementation/.
const { loadConfig } = require('./src/config');
const { createDatabase } = require('./src/db/database');
const { createApp } = require('./src/app');
const { listLanIPv4Addresses } = require('./src/utils/network');
const { createShutdown } = require('./src/utils/shutdown');

const config = loadConfig();
const pool = createDatabase({ database: config.database.database });
const app = createApp({ pool, config });
const { port, host } = config;

const server = app.listen(port, host, () => {
  console.log(`Lab Tracker Backend API listening on port ${port}`);
  console.log(`Local:   http://localhost:${port}`);
  if (host === '0.0.0.0' || host === '::') {
    const lanIPs = listLanIPv4Addresses();
    lanIPs.forEach(ip => console.log(`Network: http://${ip}:${port}  ← use this in student scripts`));
  }
});

// Phase 6 (seq-06): expiry of stale connections and ended labs; EXPIRY_INTERVAL_SECONDS=0 disables it.
const { expiryService } = app.locals;
expiryService.start(config.expiryIntervalSeconds);

const shutdown = createShutdown({ server, pool, beforePoolEnd: () => expiryService.stop() });
process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
