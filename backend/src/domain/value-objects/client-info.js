'use strict';
// «datatype» ClientInfo: description of the agent installation behind a Connection.

class ClientInfo {
  constructor({ platform = null, hostname = null, shell = null, agentVersion = null } = {}) {
    this.platform = platform;
    this.hostname = hostname;
    this.shell = shell;
    this.agentVersion = agentVersion;
    Object.freeze(this);
  }
}

module.exports = { ClientInfo };
