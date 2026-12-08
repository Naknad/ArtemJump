'use strict';

// Token bucket на ключ (IP): burst — ёмкость ведра, rate — токенов в секунду.
// Защищает API от флуда и брутфорса; статика не лимитируется.
function createRateLimiter({ rate, burst, now = Date.now }) {
  const buckets = new Map();
  let lastSweep = now();

  function sweep(t) {
    for (const [key, b] of buckets) {
      if (t - b.last > 60000) buckets.delete(key);
    }
  }

  function allow(key) {
    const t = now();
    if (t - lastSweep > 60000) {
      sweep(t);
      lastSweep = t;
    }
    let b = buckets.get(key);
    if (!b) {
      b = { tokens: burst, last: t };
      buckets.set(key, b);
    }
    b.tokens = Math.min(burst, b.tokens + ((t - b.last) / 1000) * rate);
    b.last = t;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }

  return { allow, size: () => buckets.size };
}

module.exports = { createRateLimiter };