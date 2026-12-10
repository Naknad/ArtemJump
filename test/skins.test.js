'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../server');
const { SKINS, ARTHAS_DEFAULT_IP, sanitizeSkins, skinAccess } = require('../lib/skins');

async function startServer(t, seed) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artemjump-skins-'));
  const dataFile = path.join(dir, 'scores.json');
  if (seed) fs.writeFileSync(dataFile, JSON.stringify(seed));
  const server = createServer({ dataFile, settingsFile: path.join(dir, 'settings.json') });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { base: `http://127.0.0.1:${server.address().port}`, dataFile };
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

test('правила по умолчанию: пороги, loopback и IP Артаса', () => {
  const p = { best: 0, total: 0, skins: {} };
  const stranger = skinAccess('10.0.0.1', p, 2000, 5000, false);
  assert.deepStrictEqual(stranger, { vasya: false, golden: false, epic: false, arthas: false });
  assert.strictEqual(skinAccess(ARTHAS_DEFAULT_IP, p, 2000, 5000, false).arthas, true);
  assert.strictEqual(skinAccess('10.0.0.1', p, 2000, 5000, true).epic, true);
  const rich = { best: 5000, total: 2000, skins: {} };
  const earned = skinAccess('10.0.0.1', rich, 2000, 5000, false);
  assert.strictEqual(earned.vasya, true);
  assert.strictEqual(earned.golden, true);
});

test('переопределения игрока сильнее правил по умолчанию в обе стороны', () => {
  const p = { best: 99999, total: 99999, skins: { vasya: false, golden: false, epic: true, arthas: true } };
  assert.deepStrictEqual(skinAccess('10.0.0.1', p, 2000, 5000, false), {
    vasya: false, golden: false, epic: true, arthas: true,
  });
  const owner = { best: 0, total: 0, skins: { epic: false, arthas: false } };
  const denied = skinAccess(ARTHAS_DEFAULT_IP, owner, 2000, 5000, true);
  assert.strictEqual(denied.epic, false);
  assert.strictEqual(denied.arthas, false);
});

test('sanitizeSkins оставляет только известные булевы ключи', () => {
  assert.deepStrictEqual(sanitizeSkins({ vasya: true, epic: 'yes', nope: true, arthas: false }), { vasya: true, arthas: false });
  assert.deepStrictEqual(sanitizeSkins(null), {});
  assert.deepStrictEqual(sanitizeSkins([true]), {});
});

test('админские чекбоксы скинов меняют /api/me и живут в таблице', async (t) => {
  const seed = {
    version: 1,
    players: {
      '127.0.0.1': { name: null, best: 9000, total: 9000, games: 3, firstSeen: 0, lastSeen: 0 },
    },
  };
  const { base, dataFile } = await startServer(t, seed);
  let me = await (await fetch(base + '/api/me')).json();
  assert.strictEqual(me.vasyaUnlocked, true);
  assert.strictEqual(me.goldenUnlocked, true);
  assert.strictEqual(me.epicUnlocked, true);
  assert.strictEqual(me.arthasUnlocked, false);

  const r = await post(base, '/api/admin/player', {
    ip: '127.0.0.1',
    skins: { vasya: false, epic: false, arthas: true },
  });
  assert.strictEqual(r.status, 200);
  me = await (await fetch(base + '/api/me')).json();
  assert.strictEqual(me.vasyaUnlocked, false);
  assert.strictEqual(me.goldenUnlocked, true);
  assert.ok(!('epicUnlocked' in me));
  assert.strictEqual(me.arthasUnlocked, true);

  const onDisk = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  assert.deepStrictEqual(onDisk.players['127.0.0.1'].skins, { vasya: false, epic: false, arthas: true });

  const state = await (await fetch(base + '/api/admin/state')).json();
  assert.deepStrictEqual(state.players[0].access, { vasya: false, golden: true, epic: false, arthas: true });

  me = await (await play(base, 10)).json();
  assert.strictEqual(me.vasyaUnlocked, false);
  assert.strictEqual(me.arthasUnlocked, true);
  assert.ok(!('epicUnlocked' in me));
});

test('частичный патч скинов не затирает остальные переопределения', async (t) => {
  const { base } = await startServer(t);
  await play(base, 10);
  await post(base, '/api/admin/player', { ip: '127.0.0.1', skins: { arthas: true } });
  await post(base, '/api/admin/player', { ip: '127.0.0.1', skins: { epic: false } });
  const me = await (await fetch(base + '/api/me')).json();
  assert.strictEqual(me.arthasUnlocked, true);
  assert.ok(!('epicUnlocked' in me));
});

test('невалидные скины отклоняются, неизвестный игрок — 404', async (t) => {
  const { base } = await startServer(t);
  await play(base, 10);
  assert.strictEqual((await post(base, '/api/admin/player', { ip: '127.0.0.1', skins: { vasya: 'yes' } })).status, 400);
  assert.strictEqual((await post(base, '/api/admin/player', { ip: '127.0.0.1', skins: { nope: true } })).status, 400);
  assert.strictEqual((await post(base, '/api/admin/player', { ip: '127.0.0.1', skins: [] })).status, 400);
  assert.strictEqual((await post(base, '/api/admin/player', { ip: '127.0.0.1', skins: null })).status, 400);
  assert.strictEqual((await post(base, '/api/admin/player', { ip: '10.0.0.9', skins: { arthas: true } })).status, 404);
  const me = await (await fetch(base + '/api/me')).json();
  assert.strictEqual(me.arthasUnlocked, false);
});

test('все спрайты отдаются любому клиенту локальной сети', async (t) => {
  const { base } = await startServer(t);
  for (const file of ['Artem.png', 'Vasya.png', 'Golden_Artem.png', 'Epic_Vasya.png', 'Arthas.png']) {
    const res = await fetch(base + '/resources/' + file);
    assert.strictEqual(res.status, 200, file);
    assert.strictEqual(res.headers.get('content-type'), 'image/png');
  }
});

test('список скинов в модуле совпадает с переопределениями в таблице', async (t) => {
  const { base, dataFile } = await startServer(t);
  await play(base, 10);
  const skins = Object.fromEntries(SKINS.map((k) => [k, true]));
  assert.strictEqual((await post(base, '/api/admin/player', { ip: '127.0.0.1', skins })).status, 200);
  const onDisk = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  assert.deepStrictEqual(onDisk.players['127.0.0.1'].skins, skins);
});