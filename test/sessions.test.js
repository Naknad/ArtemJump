'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createSessions } = require('../lib/sessions');

function clock() {
  let t = 1000000;
  return { now: () => t, advance: (ms) => { t += ms; } };
}

test('выданный токен принимает правдоподобный счёт один раз', () => {
  const c = clock();
  const s = createSessions({ now: c.now });
  const token = s.issue('10.0.0.1');
  c.advance(10000); // 10 с игры → потолок 65*10+100 = 750
  assert.strictEqual(s.consume(token, '10.0.0.1', 750).ok, true);
  assert.strictEqual(s.consume(token, '10.0.0.1', 0).ok, false); // replay
});

test('нулевой счёт можно сдать сразу', () => {
  const c = clock();
  const s = createSessions({ now: c.now });
  assert.strictEqual(s.consume(s.issue('10.0.0.1'), '10.0.0.1', 0).ok, true);
});

test('счёт выше физического потолка отклоняется', () => {
  const c = clock();
  const s = createSessions({ now: c.now });
  const token = s.issue('10.0.0.1');
  c.advance(10000);
  assert.strictEqual(s.consume(token, '10.0.0.1', 751).reason, 'implausible');
});

test('чужой IP и подделанный токен не проходят', () => {
  const c = clock();
  const s = createSessions({ now: c.now });
  const token = s.issue('10.0.0.1');
  c.advance(1000);
  assert.strictEqual(s.consume(token, '10.0.0.2', 10).ok, false);
  const [iat, nonce] = token.split('.');
  const forged = `${iat}.${nonce}.${'A'.repeat(43)}`;
  assert.strictEqual(s.consume(forged, '10.0.0.1', 10).ok, false);
  assert.strictEqual(s.consume('мусор', '10.0.0.1', 10).ok, false);
});

test('просроченный токен не проходит', () => {
  const c = clock();
  const s = createSessions({ now: c.now, ttlMs: 5000 });
  const token = s.issue('10.0.0.1');
  c.advance(6000);
  assert.strictEqual(s.consume(token, '10.0.0.1', 0).reason, 'expired');
});

test('некорректный счёт отклоняется', () => {
  const c = clock();
  const s = createSessions({ now: c.now });
  const token = s.issue('10.0.0.1');
  for (const bad of [-1, 1.5, NaN, '10', null, undefined, 1000001]) {
    assert.strictEqual(s.consume(token, '10.0.0.1', bad).reason, 'bad-score');
  }
});

test('потолок правдоподобия следует за scoreRate', () => {
  const c = clock();
  const s = createSessions({ now: c.now, scoreRate: () => 200 });
  const token = s.issue('10.0.0.1');
  c.advance(300); // 200*0.3+100 = 160
  assert.strictEqual(s.consume(token, '10.0.0.1', 160).ok, true);
  const token2 = s.issue('10.0.0.1');
  c.advance(300);
  assert.strictEqual(s.consume(token2, '10.0.0.1', 161).reason, 'implausible');
});

test('число активных сессий на IP ограничено', () => {
  const c = clock();
  const s = createSessions({ now: c.now, maxPerIp: 3 });
  assert.ok(s.issue('10.0.0.1'));
  assert.ok(s.issue('10.0.0.1'));
  assert.ok(s.issue('10.0.0.1'));
  assert.strictEqual(s.issue('10.0.0.1'), null);
  assert.ok(s.issue('10.0.0.2')); // другой IP не страдает
});