'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer, UNLOCK_AT } = require('../server');

async function startServer(t, seed) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artemjump-admin-'));
  const dataFile = path.join(dir, 'scores.json');
  const settingsFile = path.join(dir, 'settings.json');
  if (seed) fs.writeFileSync(dataFile, JSON.stringify(seed));
  const server = createServer({ dataFile, settingsFile });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, dataFile, settingsFile };
}

function post(base, path, obj) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(obj),
  });
}

async function play(base, score) {
  const session = await (await post(base, '/api/session', {})).json();
  return post(base, '/api/score', { token: session.token, score });
}

test('GET /admin отдаёт страницу админки', async (t) => {
  const { base } = await startServer(t);
  const res = await fetch(base + '/admin');
  assert.strictEqual(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(await res.text(), /админка/);
});

test('состояние: настройки, defaults и полная таблица игроков', async (t) => {
  const { base } = await startServer(t);
  await play(base, 40);
  const state = await (await fetch(base + '/api/admin/state')).json();
  assert.strictEqual(state.settings.unlockAt, UNLOCK_AT);
  assert.strictEqual(state.defaults.unlockAt, UNLOCK_AT);
  assert.strictEqual(state.players.length, 1);
  assert.strictEqual(state.players[0].ip, '127.0.0.1');
  assert.strictEqual(state.players[0].best, 40);
});

test('правка настроек применяется к /api/config, /api/me и лидерборду', async (t) => {
  const { base, settingsFile } = await startServer(t);
  const r = await post(base, '/api/admin/settings', { unlockAt: 50, gravity: 1500, springV: -2000 });
  assert.strictEqual(r.status, 200);
  const cfg = await (await fetch(base + '/api/config')).json();
  assert.deepStrictEqual(cfg, { gravity: 1500, jumpV: -780, springV: -2000, moveSpeed: 320 });
  const me = await (await fetch(base + '/api/me')).json();
  assert.strictEqual(me.unlockAt, 50);
  const board = await (await fetch(base + '/api/leaderboard')).json();
  assert.strictEqual(board.unlockAt, 50);
  const onDisk = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  assert.strictEqual(onDisk.settings.unlockAt, 50);
});

test('Вася открывается по новому порогу', async (t) => {
  const { base } = await startServer(t);
  await post(base, '/api/admin/settings', { unlockAt: 30 });
  const me = await (await play(base, 40)).json();
  assert.strictEqual(me.vasyaUnlocked, true);
});

test('порог Golden Артёма меняется из админки', async (t) => {
  const seed = {
    version: 1,
    players: {
      '127.0.0.1': { name: null, best: 40, total: 40, games: 1, firstSeen: 0, lastSeen: 0 },
    },
  };
  const { base } = await startServer(t, seed);
  await post(base, '/api/admin/settings', { goldenAt: 50 });
  const me = await (await play(base, 60)).json();
  assert.strictEqual(me.best, 60);
  assert.strictEqual(me.goldenUnlocked, true);
  assert.strictEqual(me.goldenAt, 50);
});

test('невалидные настройки отклоняются и ничего не меняют', async (t) => {
  const { base } = await startServer(t);
  assert.strictEqual((await post(base, '/api/admin/settings', { jumpV: 780 })).status, 400);
  assert.strictEqual((await post(base, '/api/admin/settings', { gravity: 'x' })).status, 400);
  assert.strictEqual((await post(base, '/api/admin/settings', { nope: 1 })).status, 400);
  const cfg = await (await fetch(base + '/api/config')).json();
  assert.strictEqual(cfg.gravity, 2000);
});

test('потолок правдоподобия счёта следует за настройкой пружины', async (t) => {
  const { base } = await startServer(t);
  await post(base, '/api/admin/settings', { springV: -4000 });
  const session = await (await post(base, '/api/session', {})).json();
  await new Promise((r) => setTimeout(r, 1100));
  // 200 очков за ~1.1 с: при пружине по умолчанию — implausible, при -4000 — честно.
  const res = await post(base, '/api/score', { token: session.token, score: 200 });
  assert.strictEqual(res.status, 200);
});

test('админ правит игрока: имя, рекорд, общий счёт, игры', async (t) => {
  const { base, dataFile } = await startServer(t);
  await play(base, 10);
  const r = await post(base, '/api/admin/player', { ip: '127.0.0.1', name: 'Босс', best: 900, total: 5000, games: 42 });
  assert.strictEqual(r.status, 200);
  const me = await (await fetch(base + '/api/me')).json();
  assert.strictEqual(me.name, 'Босс');
  assert.strictEqual(me.best, 900);
  assert.strictEqual(me.total, 5000);
  assert.strictEqual(me.games, 42);
  assert.strictEqual(me.vasyaUnlocked, true);
  const onDisk = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  assert.strictEqual(onDisk.players['127.0.0.1'].best, 900);
});

test('админ-правка валидируется, неизвестный игрок — 404', async (t) => {
  const { base } = await startServer(t);
  await play(base, 10);
  assert.strictEqual((await post(base, '/api/admin/player', { ip: '127.0.0.1', best: -5 })).status, 400);
  assert.strictEqual((await post(base, '/api/admin/player', { ip: '127.0.0.1', games: 1.5 })).status, 400);
  assert.strictEqual((await post(base, '/api/admin/player', { ip: '127.0.0.1', name: '<script>' })).status, 400);
  assert.strictEqual((await post(base, '/api/admin/player', { ip: '127.0.0.1', hacker: 1 })).status, 400);
  assert.strictEqual((await post(base, '/api/admin/player', { ip: '10.0.0.9', best: 1 })).status, 404);
});

test('имя можно сбросить пустой строкой', async (t) => {
  const { base } = await startServer(t);
  await post(base, '/api/name', { name: 'Вася' });
  const r = await post(base, '/api/admin/player', { ip: '127.0.0.1', name: '' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await r.json()).player.name, null);
});

test('админ удаляет игрока', async (t) => {
  const { base } = await startServer(t);
  await play(base, 10);
  assert.strictEqual((await post(base, '/api/admin/delete', { ip: '127.0.0.1' })).status, 200);
  const state = await (await fetch(base + '/api/admin/state')).json();
  assert.strictEqual(state.players.length, 0);
  assert.strictEqual((await post(base, '/api/admin/delete', { ip: '127.0.0.1' })).status, 404);
});

test('методы админ-API ограничены', async (t) => {
  const { base } = await startServer(t);
  assert.strictEqual((await fetch(base + '/api/admin/settings')).status, 405);
  assert.strictEqual((await post(base, '/api/admin/state', {})).status, 405);
});
