const assert = require('node:assert/strict');
function summary(samples, unit = 'ms') {
  assert.ok(samples.length && samples.every(v => Number.isFinite(v) && v >= 0));
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  return { unit, n, median: (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
    p95: sorted[Math.ceil(n * 0.95) - 1], samples };
}
module.exports = { summary };
