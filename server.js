'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { normalizeAddress, isLocalAddress, isLoopback, lanAddresses } = require('./lib/lan');
const { createRateLimiter } = require('./lib/ratelimit');
const { createStore, NAME_MAX } = require('./lib/store');
const { createSessions } = require('./lib/sessions');
const { createSettings, DEFAULTS } = require('./lib/settings');
const { SKINS, skinAccess } = require('./lib/skins');

const PORT = Number(process.env.PORT) || 3000;
const UNLOCK_AT = DEFAULTS.unlockAt; // порог по умолчанию; текущее значение живёт в settings
const MAX_BODY = 1024; // байт; больше — 413, соединение рвётся
const NAME_RE = /^[\p{L}\p{N} _.\-]{1,20}$/u;

const FILES = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/style.css': { file: 'style.css', type: 'text/css; charset=utf-8' },
  '/game.js': { file: 'game.js', type: 'text/javascript; charset=utf-8' },
  '/admin': { file: 'admin.html', type: 'text/html; charset=utf-8' },
  '/admin.html': { file: 'admin.html', type: 'text/html; charset=utf-8' },
  '/resources/Artem.png': { file: 'resources/Artem.png', type: 'image/png' },
  '/resources/Vasya.png': { file: 'resources/Vasya.png', type: 'image/png' },
  '/resources/Golden_Artem.png': { file: 'resources/Golden_Artem.png', type: 'image/png' },
  '/resources/Epic_Vasya.png': { file: 'resources/Epic_Vasya.png', type: 'image/png' },
  '/resources/Arthas.png': { file: 'resources/Arthas.png', type: 'image/png' },
  '/resources/background.jpg': { file: 'resources/background.jpg', type: 'image/jpeg' },
};

function sendJson(res, status, obj, extraHeaders) {
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  }, extraHeaders));
  res.end(JSON.stringify(obj));
}

function playerStats(ip, p, unlockAt, goldenAt, loopback) {
  const access = skinAccess(ip, p, unlockAt, goldenAt, loopback);
  const stats = {
    ip,
    name: p.name,
    best: p.best,
    total: p.total,
    games: p.games,
    vasyaUnlocked: access.vasya,
    unlockAt,
    goldenUnlocked: access.golden,
    goldenAt,
    arthasUnlocked: access.arthas,
  };
  if (access.epic) stats.epicUnlocked = true;
  return stats;
}

// Читает и парсит JSON-тело с жёстким лимитом размера; ошибки отвечает сам.
function readJsonBody(req, res, cb) {
  const ct = req.headers['content-type'] || '';
  if (!/^application\/json\b/i.test(ct)) {
    sendJson(res, 415, { error: 'unsupported-media-type' });
    return;
  }
  let size = 0;
  let finished = false;
  const chunks = [];
  req.on('data', (chunk) => {
    if (finished) return;
    size += chunk.length;
    if (size > MAX_BODY) {
      finished = true;
      sendJson(res, 413, { error: 'body-too-large' });
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('error', () => { finished = true; });
  req.on('end', () => {
    if (finished) return;
    finished = true;
    let obj;
    try {
      obj = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch (e) {
      sendJson(res, 400, { error: 'bad-json' });
      return;
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      sendJson(res, 400, { error: 'bad-json' });
      return;
    }
    cb(obj);
  });
}

function createServer({
  dataFile = path.join(__dirname, 'data', 'scores.json'),
  settingsFile = path.join(__dirname, 'data', 'settings.json'),
} = {}) {
  const store = createStore(dataFile);
  const settings = createSettings(settingsFile);
  // Потолок правдоподобия следует за пружиной: |springV|/20 очк/с + запас
  // (при значениях по умолчанию это ровно 65).
  const sessions = createSessions({
    scoreRate: () => Math.abs(settings.all().springV) / 20 + 2.5,
  });
  const limitRead = createRateLimiter({ rate: 2, burst: 30 });
  const limitSession = createRateLimiter({ rate: 0.2, burst: 5 });
  const limitScore = createRateLimiter({ rate: 0.2, burst: 5 });
  const limitName = createRateLimiter({ rate: 0.1, burst: 3 });

  function handleApi(req, res, pathname, ip) {
    if (pathname === '/api/me' && req.method === 'GET') {
      if (!limitRead.allow(ip)) return sendJson(res, 429, { error: 'rate-limited' });
      const { unlockAt, goldenAt } = settings.all();
      return sendJson(res, 200, playerStats(ip, store.touch(ip), unlockAt, goldenAt, isLoopback(ip)));
    }
    if (pathname === '/api/leaderboard' && req.method === 'GET') {
      if (!limitRead.allow(ip)) return sendJson(res, 429, { error: 'rate-limited' });
      return sendJson(res, 200, { you: ip, unlockAt: settings.all().unlockAt, leaders: store.leaderboard(10) });
    }
    if (pathname === '/api/config' && req.method === 'GET') {
      if (!limitRead.allow(ip)) return sendJson(res, 429, { error: 'rate-limited' });
      const { gravity, jumpV, springV, moveSpeed } = settings.all();
      return sendJson(res, 200, { gravity, jumpV, springV, moveSpeed });
    }
    if (pathname === '/api/session' && req.method === 'POST') {
      if (!limitSession.allow(ip)) return sendJson(res, 429, { error: 'rate-limited' });
      const token = sessions.issue(ip);
      if (!token) return sendJson(res, 429, { error: 'too-many-sessions' });
      return sendJson(res, 200, { token });
    }
    if (pathname === '/api/score' && req.method === 'POST') {
      if (!limitScore.allow(ip)) return sendJson(res, 429, { error: 'rate-limited' });
      return readJsonBody(req, res, (body) => {
        const result = sessions.consume(body.token, ip, body.score);
        if (!result.ok) {
          const status = result.reason === 'bad-score' || result.reason === 'implausible' ? 400 : 403;
          return sendJson(res, status, { error: result.reason });
        }
        const added = store.addScore(ip, body.score);
        const { unlockAt, goldenAt } = settings.all();
        return sendJson(res, 200, Object.assign(playerStats(ip, store.get(ip), unlockAt, goldenAt, isLoopback(ip)), { record: added.record }));
      });
    }
    if (pathname === '/api/name' && req.method === 'POST') {
      if (!limitName.allow(ip)) return sendJson(res, 429, { error: 'rate-limited' });
      return readJsonBody(req, res, (body) => {
        if (typeof body.name !== 'string') return sendJson(res, 400, { error: 'bad-name' });
        const name = body.name.trim();
        if (name.length > NAME_MAX || (name !== '' && !NAME_RE.test(name))) {
          return sendJson(res, 400, { error: 'bad-name' });
        }
        const p = store.setName(ip, name === '' ? null : name);
        return sendJson(res, 200, { name: p.name });
      });
    }
    // --- Админка: доступ только с loopback (гейт в основном обработчике) ---
    if (pathname === '/api/admin/state' && req.method === 'GET') {
      const { unlockAt, goldenAt } = settings.all();
      const players = store.list().map((p) => Object.assign(p, {
        access: skinAccess(p.ip, p, unlockAt, goldenAt, isLoopback(p.ip)),
      }));
      return sendJson(res, 200, { settings: settings.all(), defaults: DEFAULTS, players });
    }
    if (pathname === '/api/admin/settings' && req.method === 'POST') {
      return readJsonBody(req, res, (body) => {
        const r = settings.update(body);
        if (!r.ok) return sendJson(res, 400, { error: 'bad-settings', key: r.key });
        return sendJson(res, 200, { settings: r.settings });
      });
    }
    if (pathname === '/api/admin/player' && req.method === 'POST') {
      return readJsonBody(req, res, (body) => {
        if (typeof body.ip !== 'string' || !store.get(body.ip)) {
          return sendJson(res, 404, { error: 'no-player' });
        }
        const patch = {};
        for (const key of Object.keys(body)) {
          if (key === 'ip') continue;
          if (key === 'name') {
            if (typeof body.name !== 'string') return sendJson(res, 400, { error: 'bad-name' });
            const name = body.name.trim();
            if (name.length > NAME_MAX || (name !== '' && !NAME_RE.test(name))) {
              return sendJson(res, 400, { error: 'bad-name' });
            }
            patch.name = name === '' ? null : name;
          } else if (key === 'best' || key === 'total' || key === 'games') {
            if (!Number.isSafeInteger(body[key]) || body[key] < 0) {
              return sendJson(res, 400, { error: 'bad-count', key });
            }
            patch[key] = body[key];
          } else if (key === 'skins') {
            if (!body.skins || typeof body.skins !== 'object' || Array.isArray(body.skins)) {
              return sendJson(res, 400, { error: 'bad-skins' });
            }
            for (const skin of Object.keys(body.skins)) {
              if (!SKINS.includes(skin) || typeof body.skins[skin] !== 'boolean') {
                return sendJson(res, 400, { error: 'bad-skins', key: skin });
              }
            }
            patch.skins = Object.assign({}, store.get(body.ip).skins, body.skins);
          } else {
            return sendJson(res, 400, { error: 'bad-field', key });
          }
        }
        const p = store.edit(body.ip, patch);
        return sendJson(res, 200, { player: Object.assign({ ip: body.ip }, p) });
      });
    }
    if (pathname === '/api/admin/delete' && req.method === 'POST') {
      return readJsonBody(req, res, (body) => {
        if (typeof body.ip !== 'string' || !store.remove(body.ip)) {
          return sendJson(res, 404, { error: 'no-player' });
        }
        return sendJson(res, 200, { deleted: body.ip });
      });
    }
    const known = [
      '/api/me', '/api/leaderboard', '/api/config', '/api/session', '/api/score', '/api/name',
      '/api/admin/state', '/api/admin/settings', '/api/admin/player', '/api/admin/delete',
    ];
    if (known.includes(pathname)) {
      return sendJson(res, 405, { error: 'method-not-allowed' });
    }
    return sendJson(res, 404, { error: 'not-found' });
  }

  return http.createServer((req, res) => {
    try {
      const ip = normalizeAddress(req.socket.remoteAddress);
      if (!isLocalAddress(ip)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('403 Forbidden: only local network clients are allowed');
        return;
      }
      const pathname = (req.url || '/').split('?')[0];
      // Админка существует только для самого компьютера сервера; остальные видят 404.
      const isAdmin = pathname === '/admin' || pathname === '/admin.html' || pathname.startsWith('/api/admin/');
      if (isAdmin && !isLoopback(ip)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
        return;
      }
      if (pathname.startsWith('/api/')) {
        handleApi(req, res, pathname, ip);
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' });
        res.end();
        return;
      }
      const entry = FILES[pathname];
      if (!entry) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
        return;
      }
      fs.readFile(path.join(__dirname, entry.file), (err, data) => {
        if (err) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('500 Internal Server Error');
          return;
        }
        res.writeHead(200, {
          'Content-Type': entry.type,
          'Content-Length': data.length,
          'Cache-Control': entry.file.endsWith('.png') ? 'public, max-age=3600' : 'no-cache',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(req.method === 'HEAD' ? undefined : data);
      });
    } catch (e) {
      console.error('server:', e);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end('500 Internal Server Error');
    }
  });
}

if (require.main === module) {
  const server = createServer();
  // Автозапуск при входе в систему не должен плодить дубли: порт занят — уже работаем.
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.log(`Порт ${PORT} уже занят — ArtemJump уже запущен, выходим.`);
      process.exit(0);
    }
    throw e;
  });
  server.listen(PORT, () => {
    console.log('ArtemJump запущен (доступен только из локальной сети):');
    console.log(`  http://localhost:${PORT}`);
    for (const addr of lanAddresses()) {
      console.log(`  http://${addr}:${PORT}  <- для устройств в локальной сети`);
    }
  });
}

module.exports = { isLocalAddress, isLoopback, createServer, UNLOCK_AT };