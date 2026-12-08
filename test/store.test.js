'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStore } = require('../lib/store');

function tmpFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artemjump-store-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'scores.json');
}

test('счёт копится: рекорд, общий счёт, игры', (t) => {
  const file = tmpFile(t);
  const store = createStore(file);
  let r = store.addScore('10.0.0.1', 100);
  assert.deepStrictEqual(r, { best: 100, total: 100, games: 1, record: true });
  r = store.addScore('10.0.0.1', 50);
  assert.deepStrictEqual(r, { best: 100, total: 150, games: 2, record: false });
  r = store.addScore('10.0.0.1', 200);
  assert.deepStrictEqual(r, { best: 200, total: 350, games: 3, record: true });
});

test('таблица физически переживает пересоздание', (t) => {
  const file = tmpFile(t);
  createStore(file).addScore('10.0.0.1', 300);
  const again = createStore(file);
  assert.strictEqual(again.get('10.0.0.1').total, 300);
  const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(onDisk.version, 1);
  assert.strictEqual(onDisk.players['10.0.0.1'].best, 300);
});

test('повреждённый файл не роняет сервер, а откладывается в backup', (t) => {
  const file = tmpFile(t);
  fs.writeFileSync(file, '{это не json');
  const store = createStore(file);
  assert.strictEqual(store.playerCount(), 0);
  store.addScore('10.0.0.1', 10); // и таблица снова работает
  const backups = fs.readdirSync(path.dirname(file)).filter((f) => f.includes('.corrupt-'));
  assert.strictEqual(backups.length, 1);
});

test('лидерборд: сортировка по рекорду, лимит, без нулевых', (t) => {
  const store = createStore(tmpFile(t));
  store.addScore('a', 100);
  store.addScore('b', 300);
  store.addScore('c', 200);
  store.touch('zero');
  const top = store.leaderboard(2);
  assert.strictEqual(top.length, 2);
  assert.strictEqual(top[0].ip, 'b');
  assert.strictEqual(top[0].rank, 1);
  assert.strictEqual(top[1].ip, 'c');
});

test('имя хранится вместе с IP', (t) => {
  const file = tmpFile(t);
  const store = createStore(file);
  store.setName('10.0.0.1', 'Вася');
  assert.strictEqual(createStore(file).get('10.0.0.1').name, 'Вася');
});

test('рост таблицы ограничен maxPlayers', (t) => {
  const store = createStore(tmpFile(t), { maxPlayers: 2 });
  store.addScore('low', 10);
  store.addScore('mid', 20);
  store.addScore('high', 30);
  assert.strictEqual(store.playerCount(), 2);
  assert.strictEqual(store.get('low'), null);
  assert.strictEqual(store.get('high').total, 30);
});