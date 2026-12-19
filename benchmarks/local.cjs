// Run from the repository root through scripts/with-kubo.sh. No secrets in output.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { summary } = require('./stats.cjs');
const root = path.resolve(__dirname, '..');
process.chdir(root);
assert.ok(process.env.PG_TEST_ADMIN && process.env.IPFS_PATH);
for (const name of ['DATABASE_URL', 'TEST_DATABASE_URL', 'RENDER', 'FIXTURE_CHAIN_ID',
  'RPC_URL', 'CONTRACT_ADDRESS', 'ENABLE_MOCK_BLOCKCHAIN', 'LEGACY_MASTER_ENCRYPTION_KEY']) delete process.env[name];
Object.assign(process.env, { NODE_ENV: 'test', ISOLATED_TEST: '1', IPFS_PROVIDER: 'kubo',
  CHAIN_ID: '31337', HARDHAT_NETWORK: 'hardhat', DB_PATH: ':memory:',
  MASTER_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
  KUBO_API_URL: 'http://127.0.0.1:5001', KUBO_GATEWAY_URL: 'http://127.0.0.1:8080' });
const aes = require('../backend/src/services/crypto/aesService');
const rsa = require('../backend/src/services/crypto/keyExchangeService');
const storage = require('../backend/src/services/ipfs/ipfsService');
const database = require('../backend/src/database/db');
const { fixture } = require('../backend/src/tests/postgresFixture');
const { createServer } = require('../backend/src/server');
const { createUser } = require('../backend/src/services/userService');
const { createRecord } = require('../backend/src/services/recordService');
const { sessionFor } = require('../backend/src/tests/sessionFixture');
const system = file => fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : 'unknown';
const environment = {
  capturedUTC: new Date().toISOString(), baseline: '8824238', node: process.version,
  platform: [os.platform(), os.release(), os.arch()].join(' '), cpu: os.cpus()[0].model,
  cpuMax: system('/sys/fs/cgroup/cpu.max'), memoryMax: system('/sys/fs/cgroup/memory.max'),
  kubo: execFileSync('ipfs', ['version'], { encoding: 'utf8' }).trim(),
  hardhat: require('../blockchain/node_modules/hardhat/package.json').version, solidity: '0.8.24',
};
const results = {};
const warmup = 3, count = 25;
let measured = false;
async function time(label, task) {
  const start = performance.now();
  const result = await task();
  const elapsed = performance.now() - start;
  if (measured) (results[label] ??= []).push(elapsed);
  return result;
}
async function repeat(task) {
  for (let i = -warmup; i < count; i++) {
    measured = i >= 0;
    await task(i + warmup);
  }
}

async function primitives() {
  const inputs = [1, 64, 1024, 5120].map(kb => randomBytes(kb * 1024));
  await repeat(async round => {
    for (let j = 0; j < inputs.length; j++) {
      const plain = inputs[(round + j) % inputs.length];
      const kb = plain.length / 1024;
      const key = aes.generateFileKey();
      const payload = await time('encrypt ' + kb, () => aes.encryptBuffer(plain, key));
      const decoded = await time('decrypt ' + kb, () => aes.decryptBuffer(payload, key));
      assert.ok(decoded.equals(plain));
    }
  });
  const { publicKey, privateKey } = rsa.generateKeyPair();
  await repeat(async () => {
    const key = aes.generateFileKey();
    const wrapped = await time('wrap', () => rsa.wrapAesKey(key, publicKey));
    const recovered = await time('unwrap', () => rsa.unwrapAesKey(wrapped, privateKey));
    assert.ok(key.equals(recovered));
  });
  let cid;
  await repeat(async () => {
    const input = randomBytes(65536);
    const { encryptedPayload, wrappedFileKey } = aes.encryptMedicalFile(input);
    const file = await time('Kubo upload', () => storage.uploadEncryptedFile(encryptedPayload));
    assert.equal(file.mode, 'kubo');
    cid = file.cid;
    const bytes = await time('Kubo retrieval', () => storage.retrieveEncryptedFile(cid, 'kubo'));
    assert.ok(aes.decryptMedicalFile(bytes, wrappedFileKey).equals(input));
  });
  return cid;
}

async function workload(dialect) {
  const db = database.getDb();
  assert.equal(db.dialect, dialect);
  environment[dialect] = db.prepare(dialect === 'sqlite' ?
    'SELECT sqlite_version() AS version' : 'SELECT version() AS version').get().version;
  const patients = ['Alpha', 'Beta'].map(name => createUser({ name, role: 'PATIENT' }));
  for (const patient of patients) {
    for (let i = 0; i < 10; i++) createRecord({ patientId: patient.id, originalFilename: 'test.txt',
      mimeType: 'text/plain', sizeBytes: 128, ipfsMode: 'mock', cid: 'mock-' + randomBytes(32).toString('hex'),
      wrappedFileKey: aes.wrapFileKey(aes.generateFileKey()) });
  }
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const endpoint = 'http://127.0.0.1:' + server.address().port + '/api/records';
    const clients = patients.map(sessionFor);
    async function read(i, label) {
      const [status, data] = await time(dialect + ' ' + label, async () => {
        const response = await clients[i](endpoint, { signal: AbortSignal.timeout(10000) });
        return [response.status, await response.json()];
      });
      assert.equal(status, 200);
      assert.equal(data.records.length, 10);
      assert.ok(data.records.every(r => r.patientId === patients[i].id && !('wrappedFileKey' in r)));
    }
    await repeat(async () => {
      const rows = await time(dialect + ' query', () =>
        db.prepare('SELECT * FROM records WHERE patient_id = ? ORDER BY uploaded_at DESC').all(patients[0].id));
      assert.equal(rows.length, 10);
      assert.ok(rows.every(r => r.patient_id === patients[0].id));
      await read(0, 'serial');
      await Promise.all([0, 1, 0, 1].map(i => read(i, 'four')));
    });
    const denied = await clients[0](endpoint + '?patientId=' + patients[1].id);
    assert.equal(denied.status, 403);
    await denied.text();
  } finally {
    server.close();
    database.closeDb();
  }
}

async function chain(cid) {
  process.chdir(path.join(root, 'blockchain'));
  const { ethers, network } = require('../blockchain/node_modules/hardhat');
  assert.equal(network.name, 'hardhat');
  assert.equal((await ethers.provider.getNetwork()).chainId, 31337n);
  const [a, b, x, y, hospital] = await ethers.getSigners();
  async function send(name, signer, action) {
    const receipt = await time(name, async () => (await action()).wait(1));
    assert.equal(receipt.status, 1);
    assert.equal(receipt.from, signer.address);
    if (measured) (results[name + ' gas'] ??= []).push(Number(receipt.gasUsed));
  }
  await repeat(async () => {
    const contract = await ethers.deployContract('HealthcareRecords');
    await contract.waitForDeployment();
    const patient = contract.connect(a);
    await send('Patient', a, () => patient.registerPatient());
    await send('Doctor', x, () => contract.connect(x).registerDoctor());
    await send('Hospital', hospital, () => contract.connect(hospital).registerHospital());
    await send('Record', a, () => patient.addRecord(cid));
    assert.equal((await contract.getRecord(1)).patient, a.address);
    await (await contract.connect(b).registerPatient()).wait();
    await (await contract.connect(y).registerDoctor()).wait();
    await (await contract.connect(b).grantAccess(y.address)).wait();
    await send('Grant', a, () => patient.grantAccess(x.address));
    const allowed = (p, d) => contract.hasAccess(p.address, d.address);
    assert.equal(await time('Allowed', () => allowed(a, x)), true);
    assert.equal(await time('Denied', () => allowed(a, y)), false);
    assert.equal(await allowed(b, x), false);
    await send('Revoke', a, () => patient.revokeAccess(x.address));
    assert.equal(await time('Revoked', () => allowed(a, x)), false);
    assert.equal(await allowed(b, y), true);
  });
  process.chdir(root);
}

async function main() {
  const cid = await primitives();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'health-bench-'));
  try {
    process.env.DB_PATH = path.join(temp, 'test.sqlite');
    await workload('sqlite');
    await fixture(async url => {
      process.env.TEST_DATABASE_URL = url;
      await workload('postgres');
      delete process.env.TEST_DATABASE_URL;
    });
    await chain(cid);
    const metrics = {};
    for (const [label, samples] of Object.entries(results)) {
      assert.equal(samples.length, count * (label.endsWith(' four') ? 4 : 1));
      metrics[label] = summary(samples, label.endsWith(' gas') ? 'gas' : 'ms');
    }
    fs.writeFileSync(path.join(__dirname, 'local.json'),
      JSON.stringify({ environment, warmup, count, metrics }, null, 2) + '\n');
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error.message, error.stack.split('\n')[1]); process.exitCode = 1; });
