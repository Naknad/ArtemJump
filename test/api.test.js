'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer, UNLOCK_AT } = require('../server');

async function startServer(t, seed) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artemjump-api-'));
  const dataFile = path.join(dir, 'scores.json');
  if (seed) fs.writeFileSync(dataFile, JSON.stringify(seed));
  const server = createServer({ dataFile });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, dataFile };
}

function post(base, path, obj, headers) {
  return fetch(base + path, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
    body: typeof obj === 'string' ? obj : JSON.stringify(obj),
  });
}

async function play(base, score) {
  const session = await (await post(base, '/api/session', {})).json();
  return fetch(base + '/api/score', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: session.token, score }),
  });
}

test('GET /api/me создаёт игрока и отдаёт порог разблокировки', async (t) => {
  const { base } = await startServer(t);
  const res = await fetch(base + '/api/me');
  assert.strictEqual(res.status, 200);
  const me = await res.json();
  assert.strictEqual(me.best, 0);
  assert.strictEqual(me.total, 0);
  assert.strictEqual(me.vasyaUnlocked, false);
  assert.strictEqual(me.unlockAt, UNLOCK_AT);
});

test('полный цикл: сессия → счёт → общий счёт и рекорд в физической таблице', async (t) => {
  const { base, dataFile } = await startServer(t);
  let res = await play(base, 50);
  assert.strictEqual(res.status, 200);
  let me = await res.json();
  assert.strictEqual(me.total, 50);
  assert.strictEqual(me.best, 50);
  assert.strictEqual(me.record, true);

  res = await play(base, 30);
  me = await res.json();
  assert.strictEqual(me.total, 80);
  assert.strictEqual(me.best, 50);
  assert.strictEqual(me.record, false);

  const onDisk = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  assert.strictEqual(onDisk.players['127.0.0.1'].total, 80);

  const board = await (await fetch(base + '/api/leaderboard')).json();
  assert.strictEqual(board.leaders.length, 1);
  assert.strictEqual(board.leaders[0].best, 50);
  assert.strictEqual(board.you, '127.0.0.1');
});

test('replay, подделка и неправдоподобный счёт отклоняются', async (t) => {
  const { base } = await startServer(t);
  const session = await (await post(base, '/api/session', {})).json();
  const body = { token: session.token, score: 10 };
  const first = await post(base, '/api/score', body);
  assert.strictEqual(first.status, 200);
  const replay = await post(base, '/api/score', body);
  assert.strictEqual(replay.status, 403);

  const forged = await post(base, '/api/score', { token: '1.0000000000000000.AAAA', score: 10 });
  assert.strictEqual(forged.status, 403);

  const s2 = await (await post(base, '/api/session', {})).json();
  const huge = await post(base, '/api/score', { token: s2.token, score: 5000 });
  assert.strictEqual(huge.status, 400);
  assert.strictEqual((await huge.json()).error, 'implausible');
});

test('флуд сессиями ограничивается 429', async (t) => {
  const { base } = await startServer(t);
  const statuses = [];
  for (let i = 0; i < 6; i++) {
    statuses.push((await post(base, '/api/session', {})).status);
  }
  assert.deepStrictEqual(statuses, [200, 200, 200, 200, 200, 429]);
});

test('имя валидируется и попадает в лидерборд', async (t) => {
  const { base } = await startServer(t);
  assert.strictEqual((await post(base, '/api/name', { name: 'Вася 2' })).status, 200);
  assert.strictEqual((await post(base, '/api/name', { name: '<script>' })).status, 400);
  assert.strictEqual((await post(base, '/api/name', { name: 'а'.repeat(21) })).status, 400);
  await play(base, 10);
  const board = await (await fetch(base + '/api/leaderboard')).json();
  assert.strictEqual(board.leaders[0].name, 'Вася 2');
});

test('Вася открывается при общем счёте >= 2000', async (t) => {
  const seed = {
    version: 1,
    players: {
      '127.0.0.1': { name: null, best: 100, total: 1990, games: 5, firstSeen: 0, lastSeen: 0 },
    },
  };
  const { base } = await startServer(t, seed);
  const me = await (await play(base, 50)).json();
  assert.strictEqual(me.total, 2040);
  assert.strictEqual(me.vasyaUnlocked, true);
});

test('Golden Артём открывается при рекорде >= 5000 и не закрывается', async (t) => {
  const seed = {
    version: 1,
    players: {
      '127.0.0.1': { name: null, best: 5000, total: 5000, games: 1, firstSeen: 0, lastSeen: 0 },
    },
  };
  const { base } = await startServer(t, seed);
  let me = await (await fetch(base + '/api/me')).json();
  assert.strictEqual(me.goldenUnlocked, true);
  assert.strictEqual(me.goldenAt, 5000);
  // слабая игра после рекорда не закрывает персонажа
  me = await (await play(base, 10)).json();
  assert.strictEqual(me.best, 5000);
  assert.strictEqual(me.goldenUnlocked, true);
  const img = await fetch(base + '/resources/Golden_Artem.png');
  assert.strictEqual(img.status, 200);
  assert.strictEqual(img.headers.get('content-type'), 'image/png');
});

test('Golden Артём закрыт, пока рекорд ниже порога', async (t) => {
  const seed = {
    version: 1,
    players: {
      '127.0.0.1': { name: null, best: 4999, total: 10000, games: 5, firstSeen: 0, lastSeen: 0 },
    },
  };
  const { base } = await startServer(t, seed);
  const me = await (await fetch(base + '/api/me')).json();
  assert.strictEqual(me.goldenUnlocked, false);
  assert.strictEqual(me.vasyaUnlocked, true); // общий счёт большой, а рекорд маленький
});

test('статика из resources, методы и мусор', async (t) => {
  const { base } = await startServer(t);
  const img = await fetch(base + '/resources/Vasya.png');
  assert.strictEqual(img.status, 200);
  assert.strictEqual(img.headers.get('content-type'), 'image/png');
  assert.strictEqual((await fetch(base + '/Artem.png')).status, 404);
  assert.strictEqual((await fetch(base + '/', { method: 'POST' })).status, 405);
  assert.strictEqual((await fetch(base + '/api/score')).status, 405);
  assert.strictEqual((await fetch(base + '/api/nope')).status, 404);
  assert.strictEqual((await post(base, '/api/score', '{не json')).status, 400);
  assert.strictEqual((await post(base, '/api/score', {}, { 'Content-Type': 'text/plain' })).status, 415);
});

test('слишком большое тело запроса отбивается', async (t) => {
  const { base } = await startServer(t);
  const session = await (await post(base, '/api/session', {})).json();
  const big = JSON.stringify({ token: session.token, score: 0, pad: 'x'.repeat(2048) });
  // Сервер отвечает 413 и рвёт соединение; клиент может увидеть и reset.
  try {
    const res = await post(base, '/api/score', big);
    assert.strictEqual(res.status, 413);
  } catch (e) {
    assert.match(String(e.cause || e), /ECONNRESET|fetch failed|terminated/);
  }
});