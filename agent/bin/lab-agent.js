#!/usr/bin/env node
'use strict';
// Lab Tracker student monitoring agent: CLI entry point. See agent/README.md.
const { AgentConfig, ConfigError, USAGE } = require('../src/config');
const { ApiClient } = require('../src/api-client');
const { TerminalIO } = require('../src/terminal-io');
const { MonitoringAgent } = require('../src/lifecycle');
const { EXIT } = require('../src/constants');

async function main() {
  const io = new TerminalIO();
  let config;
  try {
    config = AgentConfig.fromEnvAndArgs({ argv: process.argv.slice(2) });
  } catch (error) {
    if (error instanceof ConfigError) { io.print(error.message); io.print(USAGE); return EXIT.CONFIG; }
    throw error;
  }
  const agent = new MonitoringAgent({ config, io, apiClient: new ApiClient({ baseUrl: config.backendUrl }) });
  return agent.run();
}

main().then(
  (code) => process.exit(code),
  (error) => { console.error(`lab-agent: unexpected error: ${error.message}`); process.exit(EXIT.INTERNAL); },
);
