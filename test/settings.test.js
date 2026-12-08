'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSettings, DEFAULTS } = require('../lib/settings');

function tmpFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artemjump-settings-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'settings.json');
}

test('без файла — значения по умолчанию', (t) => {
  const s = createSettings(tmpFile(t));
  assert.deepStrictEqual(s.all(), DEFAULTS);
});

test('правка сохраняется и переживает пересоздание', (t) => {
  const file = tmpFile(t);
  const s = createSettings(file);
  const r = s.update({ unlockAt: 500, gravity: 1500 });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.settings.unlockAt, 500);
  assert.strictEqual(r.settings.gravity, 1500);
  assert.strictEqual(r.settings.jumpV, DEFAULTS.jumpV); // остальные ключи не тронуты
  const again = createSettings(file);
  assert.strictEqual(again.all().unlockAt, 500);
  assert.strictEqual(again.all().gravity, 1500);
});

test('невалидные значения и неизвестные ключи отклоняются целиком', (t) => {
  const s = createSettings(tmpFile(t));
  for (const patch of [
    { jumpV: 100 },          // прыжок должен быть направлен вверх
    { springV: 0 },
    { gravity: 0 },
    { unlockAt: 1.5 },
    { unlockAt: -1 },
    { moveSpeed: 'быстро' },
    { hacking: 1 },
    {},
    null,
  ]) {
    assert.strictEqual(s.update(patch).ok, false, JSON.stringify(patch));
  }
  assert.deepStrictEqual(s.all(), DEFAULTS);
});

test('повреждённый файл откладывается в backup, старт с defaults', (t) => {
  const file = tmpFile(t);
  fs.writeFileSync(file, '{это не json');
  const s = createSettings(file);
  assert.deepStrictEqual(s.all(), DEFAULTS);
  s.update({ moveSpeed: 400 }); // и файл снова работает
  assert.strictEqual(createSettings(file).all().moveSpeed, 400);
  const backups = fs.readdirSync(path.dirname(file)).filter((f) => f.includes('.corrupt-'));
  assert.strictEqual(backups.length, 1);
});
