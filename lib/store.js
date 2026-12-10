'use strict';

const fs = require('fs');
const path = require('path');
const { sanitizeSkins } = require('./skins');

const NAME_MAX = 20;

function isCount(v) {
  return Number.isSafeInteger(v) && v >= 0;
}

function sanitizePlayer(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!isCount(raw.best) || !isCount(raw.total) || !isCount(raw.games)) return null;
  const name = typeof raw.name === 'string' && raw.name.length <= NAME_MAX ? raw.name : null;
  return {
    name,
    best: raw.best,
    total: raw.total,
    games: raw.games,
    skins: sanitizeSkins(raw.skins),
    firstSeen: Number.isFinite(raw.firstSeen) ? raw.firstSeen : 0,
    lastSeen: Number.isFinite(raw.lastSeen) ? raw.lastSeen : 0,
  };
}

// Физическая таблица игроков: JSON-файл на диске, ключ — нормализованный IP.
// Запись атомарная (tmp + rename), повреждённый файл не роняет сервер.
function createStore(filePath, { maxPlayers = 1000, now = Date.now } = {}) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const players = new Map();

  function backupCorrupt() {
    try {
      fs.renameSync(filePath, `${filePath}.corrupt-${Date.now()}`);
    } catch (e) { /* файл уже занят/удалён — начинаем с пустой таблицы */ }
  }

  (function load() {
    let raw;
    try {
      raw = fs.readFileSync(filePath, 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') console.warn('store: не удалось прочитать таблицу:', e.message);
      return;
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      console.warn('store: таблица повреждена, начинаем заново');
      backupCorrupt();
      return;
    }
    if (!data || data.version !== 1 || typeof data.players !== 'object' || !data.players) {
      console.warn('store: неизвестный формат таблицы, начинаем заново');
      backupCorrupt();
      return;
    }
    for (const ip of Object.keys(data.players)) {
      const p = sanitizePlayer(data.players[ip]);
      if (p) players.set(ip, p);
    }
  })();

  function persist() {
    // Рост таблицы ограничен: при переполнении убираем самых неактивных.
    if (players.size > maxPlayers) {
      const sorted = [...players.entries()].sort(
        (a, b) => a[1].total - b[1].total || a[1].lastSeen - b[1].lastSeen
      );
      for (const [ip] of sorted.slice(0, players.size - maxPlayers)) players.delete(ip);
    }
    const obj = { version: 1, players: Object.fromEntries(players) };
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(obj));
    fs.renameSync(tmp, filePath);
  }

  function ensure(ip) {
    let p = players.get(ip);
    if (!p) {
      const t = now();
      p = { name: null, best: 0, total: 0, games: 0, skins: {}, firstSeen: t, lastSeen: t };
      players.set(ip, p);
    }
    return p;
  }

  function get(ip) {
    return players.get(ip) || null;
  }

  function touch(ip) {
    const p = ensure(ip);
    p.lastSeen = now();
    persist();
    return p;
  }

  function setName(ip, name) {
    const p = ensure(ip);
    p.name = name;
    p.lastSeen = now();
    persist();
    return p;
  }

  function addScore(ip, score) {
    const p = ensure(ip);
    p.games += 1;
    p.total += score;
    const record = score > p.best;
    if (record) p.best = score;
    p.lastSeen = now();
    persist();
    return { best: p.best, total: p.total, games: p.games, record };
  }

  function leaderboard(limit = 10) {
    return [...players.entries()]
      .filter(([, p]) => p.best > 0)
      .sort((a, b) => b[1].best - a[1].best || b[1].total - a[1].total || a[1].firstSeen - b[1].firstSeen)
      .slice(0, limit)
      .map(([ip, p], i) => ({ rank: i + 1, ip, name: p.name, best: p.best, total: p.total }));
  }

  // Полная таблица для админки, в том же порядке, что и лидерборд.
  function list() {
    return [...players.entries()]
      .sort((a, b) => b[1].best - a[1].best || b[1].total - a[1].total || a[1].firstSeen - b[1].firstSeen)
      .map(([ip, p]) => Object.assign({ ip }, p));
  }

  // Админ-правка существующего игрока; валидация полей — на стороне API.
  function edit(ip, patch) {
    const p = players.get(ip);
    if (!p) return null;
    if ('name' in patch) p.name = patch.name;
    if ('skins' in patch) p.skins = patch.skins;
    for (const key of ['best', 'total', 'games']) {
      if (key in patch) p[key] = patch[key];
    }
    p.lastSeen = now();
    persist();
    return p;
  }

  function remove(ip) {
    const had = players.delete(ip);
    if (had) persist();
    return had;
  }

  return { get, touch, setName, addScore, leaderboard, list, edit, remove, playerCount: () => players.size };
}

module.exports = { createStore, NAME_MAX };