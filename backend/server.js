// Lab Tracker backend — entry point.
// Wiring only: configuration -> database pool -> Express app -> listen.
// Structure: docs/design/diagrams/cls-backend-design.puml; refactoring log: docs/implementation/.
const { loadConfig } = require('./src/config');
const { createDatabase } = require('./src/db/database');
const { createApp } = require('./src/app');
const { listLanIPv4Addresses } = require('./src/utils/network');

const config = loadConfig();
const pool = createDatabase();
const app = createApp({ pool, config });
const port = config.port;

app.listen(port, '0.0.0.0', () => {
  const lanIPs = listLanIPv4Addresses();
  console.log(`Lab Tracker Backend API listening on port ${port}`);
  console.log(`Local:   http://localhost:${port}`);
  if (lanIPs.length > 0) {
    lanIPs.forEach(ip => console.log(`Network: http://${ip}:${port}  ← use this in student scripts`));
  }
});
