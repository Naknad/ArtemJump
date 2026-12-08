'use strict';

const crypto = require('crypto');

// Физический потолок набора очков: суперпрыжок даёт 1250^2/(2*2000) = 390.6 px
// = 39.06 м за 0.625 с подъёма ≈ 62.5 очк/с. Берём 65 + запас на задержки.
const MAX_SCORE_PER_SEC = 65;
const SCORE_GRACE = 100;
const MAX_SCORE = 1000000;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_ACTIVE_PER_IP = 8;

// Одноразовые HMAC-токены игровых сессий: защита от подделки счёта,
// повторной отправки (replay) и отправки задним числом.
function createSessions({
  secret = crypto.randomBytes(32),
  ttlMs = SESSION_TTL_MS,
  maxPerIp = MAX_ACTIVE_PER_IP,
  now = Date.now,
  scoreRate = () => MAX_SCORE_PER_SEC, // очк/с; сервер задаёт по текущей силе пружины
} = {}) {
  const active = new Map(); // nonce -> { ip, iat }
  let lastSweep = now();

  function sign(ip, iat, nonce) {
    return crypto.createHmac('sha256', secret).update(`${ip}|${iat}|${nonce}`).digest('base64url');
  }

  function sweep(t) {
    for (const [nonce, s] of active) {
      if (t - s.iat > ttlMs) active.delete(nonce);
    }
  }

  function issue(ip) {
    const t = now();
    if (t - lastSweep > 60000) {
      sweep(t);
      lastSweep = t;
    }
    let count = 0;
    for (const s of active.values()) {
      if (s.ip === ip && ++count >= maxPerIp) return null;
    }
    const nonce = crypto.randomBytes(8).toString('hex');
    active.set(nonce, { ip, iat: t });
    return `${t}.${nonce}.${sign(ip, t, nonce)}`;
  }

  function consume(token, ip, score) {
    if (!Number.isSafeInteger(score) || score < 0 || score > MAX_SCORE) {
      return { ok: false, reason: 'bad-score' };
    }
    if (typeof token !== 'string') return { ok: false, reason: 'bad-token' };
    const parts = token.split('.');
    if (parts.length !== 3) return { ok: false, reason: 'bad-token' };
    const [iatRaw, nonce, sig] = parts;
    const iat = Number(iatRaw);
    if (!Number.isSafeInteger(iat) || !/^[0-9a-f]{16}$/.test(nonce)) {
      return { ok: false, reason: 'bad-token' };
    }
    const expected = Buffer.from(sign(ip, iat, nonce), 'base64url');
    const got = Buffer.from(sig, 'base64url');
    if (got.length !== expected.length || !crypto.timingSafeEqual(got, expected)) {
      return { ok: false, reason: 'bad-token' };
    }
    const s = active.get(nonce);
    if (!s) return { ok: false, reason: 'bad-token' }; // не выдан или уже использован
    if (s.ip !== ip || s.iat !== iat) return { ok: false, reason: 'ip-mismatch' };
    const t = now();
    if (t - s.iat > ttlMs) {
      active.delete(nonce);
      return { ok: false, reason: 'expired' };
    }
    const elapsedMs = Math.max(0, t - s.iat);
    if (score > scoreRate() * (elapsedMs / 1000) + SCORE_GRACE) {
      return { ok: false, reason: 'implausible' };
    }
    active.delete(nonce);
    return { ok: true, elapsedMs };
  }

  return { issue, consume, activeCount: () => active.size };
}

module.exports = { createSessions, MAX_SCORE_PER_SEC, SCORE_GRACE, MAX_SCORE };