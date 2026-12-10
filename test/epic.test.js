'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../server');
const { lanAddresses } = require('../lib/lan');

async function startServer(t, host, seed) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artemjump-epic-'));
  const dataFile = path.join(dir, 'scores.json');
  if (seed) fs.writeFileSync(dataFile, JSON.stringify(seed));
  const server = createServer({ dataFile, settingsFile: path.join(dir, 'settings.json') });
  await new Promise((resolve) => server.listen(0, host, resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return `http://${host}:${server.address().port}`;
}

test('Epic Вася открыт владельцу: флаг в /api/me и спрайт отдаются', async (t) => {
  const base = await startServer(t, '127.0.0.1');
  const me = await (await fetch(base + '/api/me')).json();
  assert.strictEqual(me.epicUnlocked, true);
  const img = await fetch(base + '/resources/Epic_Vasya.png');
  assert.strictEqual(img.status, 200);
  assert.strictEqual(img.headers.get('content-type'), 'image/png');
});

test('Epic Вася не открыт LAN-игроку: поля нет, но спрайты отдаются всем', async (t) => {
  const lan = lanAddresses()[0];
  if (!lan) return t.skip('нет LAN-адреса на этой машине');
  const seed = {
    version: 1,
    players: {
      [lan]: { name: null, best: 100000, total: 100000, games: 99, firstSeen: 0, lastSeen: 0 },
    },
  };
  const base = await startServer(t, lan, seed);
  const me = await (await fetch(base + '/api/me')).json();
  assert.ok(!('epicUnlocked' in me));
  assert.strictEqual(me.vasyaUnlocked, true);
  assert.strictEqual(me.goldenUnlocked, true);
  assert.strictEqual(me.arthasUnlocked, lan === '192.168.25.59');
  assert.strictEqual((await fetch(base + '/resources/Epic_Vasya.png')).status, 200);
  assert.strictEqual((await fetch(base + '/resources/Arthas.png')).status, 200);
  assert.strictEqual((await fetch(base + '/admin')).status, 404);
});
