// Deliberately excluded from CI. Use a separate, free disposable project.
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { summary } = require('./stats.cjs');
const provider = process.argv[2];
const env = process.env;
const observations = {};
async function measure(name, task, count = 5) {
  const samples = [];
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    await task();
    samples.push(performance.now() - start);
  }
  observations[name] = summary(samples);
}

async function json(url, options = {}) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(25000) });
  assert.equal(response.status, 200);
  return response.json();
}

async function run() {
  if (env.CI || env.GITHUB_ACTIONS || env.CONFIRM_FREE_DISPOSABLE !== provider || !provider) {
    throw new Error('Disabled');
  }
  if (provider === 'render') {
    assert.match(env.BENCH_RENDER_ORIGIN, /^https:\/\/[a-z0-9-]+\.onrender\.com$/);
    await measure('GET roles', async () => {
      const body = await json(env.BENCH_RENDER_ORIGIN + '/api/roles');
      assert.ok(body.roles.includes('PATIENT'));
    });
  } else if (provider === 'arbitrum') {
    const rpc = async method => {
      const body = await json('https://sepolia-rollup.arbitrum.io/rpc', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', method, params: [], id: 1 }),
      });
      assert.match(body.result, /^0x[0-9a-f]+$/i);
      return Number(body.result);
    };
    assert.equal(await rpc('eth_chainId'), 421614);
    await measure('Sepolia block height read', async () => assert.ok(await rpc('eth_blockNumber') > 0));
  } else if (provider === 'neon') {
    const { Client } = require('../backend/node_modules/pg');
    const { connectionConfig } = require('../backend/src/database/postgres');
    const config = connectionConfig(env.BENCH_NEON_URL);
    assert.ok(config.host.endsWith('.neon.tech') && config.ssl.rejectUnauthorized);
    const client = new Client(config);
    client.on('error', () => { process.exitCode = 1; });
    try {
      await measure('TLS connection', () => client.connect(), 1);
      await measure('SELECT 1', async () => assert.equal((await client.query('SELECT 1 AS n')).rows[0].n, 1));
    } finally { await client.end(); }
  } else if (provider === 'pinata') {
    assert.equal(env.CONFIRM_ONE_PUBLIC_PIN, 'yes');
    env.MASTER_ENCRYPTION_KEY = randomBytes(32).toString('hex');
    env.IPFS_PROVIDER = 'pinata';
    const storage = require('../backend/src/services/ipfs/ipfsService');
    const aes = require('../backend/src/services/crypto/aesService');
    const plain = randomBytes(65536);
    const { encryptedPayload, wrappedFileKey } = aes.encryptMedicalFile(plain);
    const id = randomUUID();
    console.error('Review this disposable encrypted object in the provider dashboard:', id + '.json');
    let cid;
    await measure('Upload and verify', async () => {
      ({ cid } = await storage.uploadEncryptedFile(encryptedPayload, undefined, { id, stored() {} }));
    }, 1);
    await measure('Retrieve and validate', async () => {
      const bytes = await storage.retrieveEncryptedFile(cid, 'pinata');
      assert.ok(aes.decryptMedicalFile(bytes, wrappedFileKey).equals(plain));
    });
  } else throw new Error('Unknown provider');
  console.log(JSON.stringify({ provider, scope: 'live probe', observations }, null, 2));
}
run().catch(() => {
  console.error('Probe disabled or unsuccessful. Check opt-in, free quota, configuration and connectivity.');
  process.exitCode = 1;
});
