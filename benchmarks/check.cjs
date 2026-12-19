const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { summary } = require('./stats.cjs');
const { metrics, count } = require('./local.json');
assert.equal(summary([5, 1, 8, 3]).median, 4);
assert.equal(summary(Array.from({ length: 100 }, (_, i) => 100 - i)).p95, 95);
assert.equal(Object.keys(metrics).length, 33);
for (const [name, value] of Object.entries(metrics)) {
  assert.equal(value.n, count * (name.endsWith(' four') ? 4 : 1));
  assert.deepEqual(value, summary(value.samples, name.endsWith(' gas') ? 'gas' : 'ms'));
}
for (const target of ['neon', 'render', 'arbitrum', 'pinata']) {
  const result = spawnSync(process.execPath, [require.resolve('./live.cjs'), target], {
    env: { CI: 'true', CONFIRM_FREE_DISPOSABLE: target }, encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Probe disabled/);
  assert.equal(result.stdout, '');
}
console.log('Verified local metric summaries and CI live-probe lockout.');
