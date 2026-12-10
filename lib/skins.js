'use strict';

const SKINS = ['vasya', 'golden', 'epic', 'arthas'];
const ARTHAS_DEFAULT_IP = '192.168.25.59';

function sanitizeSkins(raw) {
  const out = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const key of SKINS) {
      if (typeof raw[key] === 'boolean') out[key] = raw[key];
    }
  }
  return out;
}

function skinAccess(ip, p, unlockAt, goldenAt, loopback) {
  const defaults = {
    vasya: p.total >= unlockAt,
    golden: p.best >= goldenAt,
    epic: loopback,
    arthas: ip === ARTHAS_DEFAULT_IP,
  };
  const overrides = p.skins || {};
  const out = {};
  for (const key of SKINS) {
    out[key] = typeof overrides[key] === 'boolean' ? overrides[key] : defaults[key];
  }
  return out;
}

module.exports = { SKINS, ARTHAS_DEFAULT_IP, sanitizeSkins, skinAccess };