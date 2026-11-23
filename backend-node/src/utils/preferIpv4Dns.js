/**
 * Common IPv6 black hole on Windows: after DNS returns a Cloudflare IPv6 address (e.g. 2606:4700::...)
 * the connection times out with ETIMEDOUT even though IPv4 to the same host works. Packaged apps hitting outbound traffic are especially prone to this.
 *
 * Call at the earliest stage of the process so getaddrinfo / fetch / http(s) prefer IPv4.
 */
const dns = require('dns');
const net = require('net');

function preferIpv4Dns() {
  try {
    if (typeof dns.setDefaultResultOrder === 'function') {
      dns.setDefaultResultOrder('ipv4first');
    }
  } catch (_) {}
  try {
    // Node 18.13+: shorten the Happy Eyeballs wait so it falls back to IPv4 sooner
    if (typeof net.setDefaultAutoSelectFamily === 'function') {
      net.setDefaultAutoSelectFamily(true);
    }
    if (typeof net.setDefaultAutoSelectFamilyAttemptTimeout === 'function') {
      net.setDefaultAutoSelectFamilyAttemptTimeout(300);
    }
  } catch (_) {}
}

preferIpv4Dns();

module.exports = { preferIpv4Dns };
