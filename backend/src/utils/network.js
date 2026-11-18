'use strict';
// LAN address listing for the startup banner (moved verbatim from server.js).
const { networkInterfaces } = require('os');

function listLanIPv4Addresses() {
  const nets = networkInterfaces();
  const lanIPs = [];
  for (const iface of Object.values(nets)) {
    for (const addr of iface) {
      if (addr.family === 'IPv4' && !addr.internal) lanIPs.push(addr.address);
    }
  }
  return lanIPs;
}

module.exports = { listLanIPv4Addresses };
