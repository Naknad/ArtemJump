'use strict';

const fs = require('fs');
const path = require('path');

// Значения по умолчанию; текущие живут в data/settings.json и переживают перезапуск.
const DEFAULTS = {
  unlockAt: 2000,   // общий счёт, открывающий Васю
  goldenAt: 5000,   // рекорд за один ран, открывающий Golden Артёма (навсегда)
  gravity: 2000,
  jumpV: -780,      // отрицательная = вверх
  springV: -1250,
  moveSpeed: 320,
};

const RULES = {
  unlockAt: (v) => Number.isSafeInteger(v) && v >= 0 && v <= 1000000,
  goldenAt: (v) => Number.isSafeInteger(v) && v >= 0 && v <= 1000000,
  gravity: (v) => Number.isFinite(v) && v >= 100 && v <= 20000,
  jumpV: (v) => Number.isFinite(v) && v <= -50 && v >= -5000,
  springV: (v) => Number.isFinite(v) && v <= -50 && v >= -8000,
  moveSpeed: (v) => Number.isFinite(v) && v >= 10 && v <= 3000,
};

function createSettings(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let current = Object.assign({}, DEFAULTS);

  function backupCorrupt() {
    try {
      fs.renameSync(filePath, `${filePath}.corrupt-${Date.now()}`);
    } catch (e) { /* файл уже занят/удалён — начинаем с defaults */ }
  }

  (function load() {
    let raw;
    try {
      raw = fs.readFileSync(filePath, 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') console.warn('settings: не удалось прочитать файл:', e.message);
      return;
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      console.warn('settings: файл повреждён, начинаем с defaults');
      backupCorrupt();
      return;
    }
    if (!data || data.version !== 1 || typeof data.settings !== 'object' || !data.settings) {
      console.warn('settings: неизвестный формат файла, начинаем с defaults');
      backupCorrupt();
      return;
    }
    for (const key of Object.keys(DEFAULTS)) {
      const v = data.settings[key];
      if (RULES[key](v)) current[key] = v;
    }
  })();

  function persist() {
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, settings: current }));
    fs.renameSync(tmp, filePath);
  }

  function all() {
    return Object.assign({}, current);
  }

  // Принимает только известные ключи с валидными значениями; всё или ничего.
  function update(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, key: null };
    const keys = Object.keys(patch);
    if (!keys.length) return { ok: false, key: null };
    for (const key of keys) {
      if (!RULES[key] || !RULES[key](patch[key])) return { ok: false, key };
    }
    for (const key of keys) current[key] = patch[key];
    persist();
    return { ok: true, settings: all() };
  }

  return { all, update };
}

module.exports = { createSettings, DEFAULTS };
