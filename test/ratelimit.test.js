'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createRateLimiter } = require('../lib/ratelimit');

test('burst и refill token bucket', () => {
  let t = 0;
  const rl = createRateLimiter({ rate: 1, burst: 3, now: () => t });
  assert.strictEqual(rl.allow('ip'), true);
  assert.strictEqual(rl.allow('ip'), true);
  assert.strictEqual(rl.allow('ip'), true);
  assert.strictEqual(rl.allow('ip'), false); // ведро пусто
  t += 500;
  assert.strictEqual(rl.allow('ip'), false); // прошло 0.5 токена
  t += 500;
  assert.strictEqual(rl.allow('ip'), true); // +1 токен
  assert.strictEqual(rl.allow('ip'), false);
});

test('ключи независимы', () => {
  let t = 0;
  const rl = createRateLimiter({ rate: 1, burst: 1, now: () => t });
  assert.strictEqual(rl.allow('a'), true);
  assert.strictEqual(rl.allow('a'), false);
  assert.strictEqual(rl.allow('b'), true);
});

test('ведро не переполняется выше burst', () => {
  let t = 0;
  const rl = createRateLimiter({ rate: 10, burst: 2, now: () => t });
  assert.strictEqual(rl.allow('ip'), true);
  t += 60000; // долгий простой
  assert.strictEqual(rl.allow('ip'), true);
  assert.strictEqual(rl.allow('ip'), true);
  assert.strictEqual(rl.allow('ip'), false);
});