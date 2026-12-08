'use strict';

const os = require('os');

function normalizeAddress(addr) {
  if (!addr) return '';
  let a = addr.toLowerCase();
  if (a.startsWith('::ffff:')) a = a.slice(7);
  return a;
}

// Пускаем только loopback, приватные сети (RFC 1918), link-local и IPv6 ULA.
function isLocalAddress(addr) {
  const a = normalizeAddress(addr);
  if (!a) return false;
  if (a === '::1') return true;
  if (/^fe[89ab]/.test(a)) return true; // fe80::/10
  if (/^f[cd]/.test(a)) return true; // fc00::/7
  const m = a.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const octets = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (octets.some((o) => o > 255)) return false;
  const [o1, o2] = octets;
  if (o1 === 127 || o1 === 10) return true;
  if (o1 === 172 && o2 >= 16 && o2 <= 31) return true;
  if (o1 === 192 && o2 === 168) return true;
  if (o1 === 169 && o2 === 254) return true;
  return false;
}

// Только сам компьютер сервера: админка не должна быть видна остальным в LAN.
function isLoopback(addr) {
  const a = normalizeAddress(addr);
  return a === '::1' || /^127\./.test(a);
}

function lanAddresses() {
  const result = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal && isLocalAddress(iface.address)) {
        result.push(iface.address);
      }
    }
  }
  return result;
}

module.exports = { normalizeAddress, isLocalAddress, isLoopback, lanAddresses };