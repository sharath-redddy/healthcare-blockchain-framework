// Real local EVM + separate HTTP backend process. Synthetic fixtures only.
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { ContractFactory, JsonRpcProvider, Wallet, parseEther, toBeHex } = require('ethers');
const artifact = require('../artifacts/contracts/HealthcareRecords.sol/HealthcareRecords.json');

const directory = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'local-health-'));
const dbPath = path.join(directory, 'test.sqlite');
const finality = process.argv.includes('--finality');
const chainId = finality ? 421614 : 31337;
let proxy;
const simulated = process.argv.includes('--simulate-pinata');
const fault = value => fs.writeFileSync(path.join(directory, 'fault'), value);
if (simulated) {
  console.log('SIMULATED Pinata API. No live Pinata calls.');
  fault('');
}
const kubo = process.env.INTEGRATION_KUBO === 'true';
const key = randomBytes(32).toString('hex');
const root = path.resolve(__dirname, '..');
const backend = path.resolve(root, '../backend');
let node, server, rpc, api, db;
let passed = 0;
function pass(label) { console.log('PASS', ++passed, label); }

async function port() {
  const listener = net.createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const value = listener.address().port;
  listener.close();
  return value;
}
async function ready(check) {
  for (let attempt = 0; attempt < 120; attempt++) {
    try { if (await check()) return; } catch { /* startup */ }
    await delay(250);
  }
  throw new Error('Local service did not become ready');
}
async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  const done = once(child, 'exit');
  child.kill();
  await done;
}
async function request(actor, route, body, status = 200) {
  const form = body instanceof FormData;
  const res = await fetch(api + '/api/' + route, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(actor ? { Cookie: actor.cookie } : {}), ...(!form && body ? { 'Content-Type': 'application/json' } : {}) },
    body: form ? body : JSON.stringify(body),
  });
  assert.equal(res.status, status, route + ' HTTP ' + res.status + ' expected ' + status);
  if (res.headers.has('content-disposition')) return res.text();
  const data = await res.json();
  if (route === 'auth/login') data.cookie = res.headers.get('set-cookie').split(';')[0];
  return data;
}

async function run() {
  assert.ok(!(simulated && kubo));
  const rpcPort = await port();
  const url = 'http://127.0.0.1:' + rpcPort;
  // Do not echo the development node's built-in test keys.
  node = spawn(process.execPath, [require.resolve('hardhat/internal/cli/cli'), 'node',
    '--hostname', '127.0.0.1', '--port', String(rpcPort)], {
    cwd: root, stdio: 'ignore', env: { ...process.env, PRIVATE_KEY: '', RPC_URL: '', ISOLATED_TEST: '1', FIXTURE_CHAIN_ID: String(chainId) },
  });
  await ready(async () => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }) }))
    .json().then(v => Number(v.result) === chainId));
  rpc = new JsonRpcProvider(url, chainId, { cacheTimeout: -1, pollingInterval: 100 });
  const deployer = await rpc.getSigner(0);
  const factory = new ContractFactory(artifact.abi, artifact.bytecode, deployer);
  const contract = await factory.deploy();
  await contract.waitForDeployment();
  const other = await factory.deploy();
  await other.waitForDeployment();
  if (finality) proxy = await require('./finalityRpc').fixture(url);
  console.log('Local Hardhat, chain', chainId, finality ? 'SIMULATED finality' : '', contract.target);
  const apiPort = await port();
  api = 'http://127.0.0.1:' + apiPort;
  async function start(overrides = {}) {
    await stop(server);
    const preload = simulated ? ['--import', './src/tests/pinataSimulator.mjs'] : [];
    server = spawn(process.execPath, [...preload, 'src/index.js'], {
      cwd: backend, stdio: 'ignore',
      env: { ...process.env, NODE_ENV: 'development', ISOLATED_TEST: '1', DB_PATH: dbPath, PORT: String(apiPort),
        RPC_URL: proxy?.url || url, CONTRACT_ADDRESS: contract.target, CHAIN_ID: String(chainId), PRIVATE_KEY: '',
        DEPLOYMENT_TX_HASH: contract.deploymentTransaction().hash,
        MASTER_ENCRYPTION_KEY: key, LEGACY_MASTER_ENCRYPTION_KEY: '', IPFS_PROVIDER: simulated ? 'pinata' : kubo ? 'kubo' : 'mock',
        PINATA_JWT: randomBytes(24).toString('hex'), PINATA_GATEWAY_URL: 'https://fixture.mypinata.cloud',
        SIMULATION_DIRECTORY: directory, PINATA_FREE_PLAN_CONFIRMED: simulated ? 'true' : 'false',
        KUBO_API_URL: 'http://127.0.0.1:5001', KUBO_GATEWAY_URL: 'http://127.0.0.1:8080',
        ENABLE_MOCK_BLOCKCHAIN: 'false', ...overrides },
    });
    await ready(async () => (await fetch(api + '/api/roles')).ok);
  }
  await start();
  if (process.env.TEST_DATABASE_URL) {
    process.env.NODE_ENV = 'test';
    db = require('../../backend/src/database/db').getDb();
    assert.equal(db.dialect, 'postgres');
  } else db = new DatabaseSync(dbPath, { readOnly: true });
  async function register(name, role) {
    const wallet = Wallet.createRandom().connect(rpc);
    await rpc.send('hardhat_setBalance', [wallet.address, toBeHex(parseEther('10'))]);
    const method = role === 'PATIENT' ? 'registerPatient' : 'registerDoctor';
    await (await contract.connect(wallet)[method]()).wait();
    const account = { name, role, email: name + '@example.invalid', password: 'Xy7!' + randomBytes(16).toString('hex') };
    if (finality && name === 'patientA') {
      // Exercise an old registration after intermediate state has been pruned.
      await rpc.send('hardhat_mine', ['0x1000']);
      proxy.prunedBefore = await rpc.getBlockNumber();
    }
    await request(null, 'auth/register', account, 201);
    const { user, cookie } = await request(null, 'auth/login', account);
    const actor = { ...user, cookie, wallet };
    const data = { walletAddress: wallet.address };
    const challenge = await request(actor, 'auth/challenge', data);
    await request(actor, 'auth/verify', { ...data, signature: await wallet.signMessage(challenge.message) });
    await request(actor, 'users/' + user.id + '/wallet', data);
    console.log(name, wallet.address);
    return actor;
  }
  const a = await register('patientA', 'PATIENT'), b = await register('patientB', 'PATIENT');
  const x = await register('doctorA', 'DOCTOR'), y = await register('doctorB', 'DOCTOR');
  pass('four independent accounts, role registrations and signed wallet links');
  async function tryRelink(status, patientRole) {
    const candidate = Wallet.createRandom().connect(rpc);
    await rpc.send('hardhat_setBalance', [candidate.address, toBeHex(parseEther('1'))]);
    await (await contract.connect(candidate)[patientRole ? 'registerPatient' : 'registerDoctor']()).wait();
    const data = { walletAddress: candidate.address };
    const challenge = await request(a, 'auth/challenge', data);
    await request(a, 'auth/verify', { ...data, signature: await candidate.signMessage(challenge.message) });
    await request(a, 'users/' + a.id + '/wallet', data, status);
  }
  await tryRelink(409, false);
  const opPath = op => 'chain/operations/' + op.id;
  const confirm = (actor, op, hash, status) => request(actor, opPath(op), { txHash: hash }, status);
  async function upload(actor) {
    const form = new FormData();
    form.append('file', new Blob(['synthetic ' + actor.name], { type: 'text/plain' }), 'fixture.txt');
    const result = await request(actor, 'records/upload', form, 202);
    assert.equal(result.record, undefined);
    assert.equal(result.operation.method, 'addRecord');
    assert.doesNotMatch(JSON.stringify(result), /wrappedFileKey|synthetic/);
    assert.equal((await request(actor, 'records')).records.length, 0);
    return result.operation;
  }
  async function send(actor, op) {
    const tx = await contract.connect(actor.wallet)[op.method](op.target);
    const receipt = await tx.wait();
    assert.equal(receipt.status, 1);
    assert.equal(receipt.from, actor.wallet.address);
    assert.equal(receipt.to, contract.target);
    const event = contract.interface.parseLog(receipt.logs[0]);
    assert.equal(event.args.patient, actor.wallet.address);
    assert.equal(event.args.provider?.toLowerCase() || event.args.cid, op.target);
    console.log(event.name, actor.name, 'block', receipt.blockNumber, tx.hash);
    return tx.hash;
  }
  const opA = await upload(a), opB = await upload(b);
  const txA = await send(a, opA);
  await confirm(b, opA, txA, 404);
  await confirm(x, opA, txA, 403);
  await confirm(b, opB, txA, 409);
  await request(a, opPath(opA), { txHash: txA, receipt: { status: 1 } }, 400);
  await confirm(a, opA, '0x' + '4'.repeat(64), 409);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM records').get().n, 0);
  pass('foreign sessions, foreign signers, supplied receipts and fabricated hashes denied');
  if (finality) {
    assert.equal((await request(a, 'chain')).mode, 'arbitrumSepolia');
    proxy.height = (await rpc.getBlockNumber()) - 1;
    await confirm(a, opA, txA, 202);
    assert.equal((await request(a, 'records')).records.length, 0);
    proxy.outage = true;
    await confirm(a, opA, txA, 503);
    proxy.outage = false;
    proxy.wrongNetwork = true;
    await confirm(a, opA, txA, 503);
    proxy.wrongNetwork = false;
    assert.equal(db.prepare('SELECT COUNT(*) n FROM records').get().n, 0);
    proxy.height = null;
    pass('mined upload stays private during finality lag, RPC outage and wrong-network responses');
  }
  const resultA = await confirm(a, opA, txA);
  assert.equal(resultA.explorerUrl, null);
  const recA = resultA.record;
  await confirm(a, opA, txA, 409);
  const txB = await send(b, opB);
  await start(); // mined but never posted the hash
  await ready(async () => (await request(b, 'records')).records.length === 1);
  const recB = (await request(b, 'records')).records[0];
  assert.equal(recB.txHash, txB);
  for (const [actor, record] of [[a, recA], [b, recB]]) {
    const onChain = await contract.getRecord(record.onChainRecordId);
    assert.equal(onChain.patient, actor.wallet.address);
    assert.equal(onChain.cid, record.cid);
    assert.equal(record.cid.startsWith('mock-'), !kubo && !simulated);
    if (simulated) {
      assert.equal(record.ipfsMode, 'pinata');
      const bytes = fs.readFileSync(path.join(directory, record.cid));
      assert.ok(!bytes.includes('synthetic') && !bytes.includes('fixture.txt'));
      assert.equal(db.prepare('SELECT confirmed FROM storage_uploads WHERE cid=?').get(record.cid).confirmed, 1);
    }
    if (kubo) {
      const raw = await fetch('http://127.0.0.1:5001/api/v0/cat?arg=' + encodeURIComponent(record.cid), { method: 'POST' });
      assert.ok(raw.ok);
      const bytes = Buffer.from(await raw.arrayBuffer());
      assert.ok(bytes.length > 0 && !bytes.includes('synthetic ' + actor.name));
    }
    assert.equal(await request(actor, 'records/' + record.id + '/retrieve'), 'synthetic ' + actor.name);
    assert.equal(db.prepare('SELECT count(*) n FROM audit_events WHERE action=? AND tx_hash=?')
      .get('RECORD_REGISTERED', record.txHash).n, 1);
    console.log('Record', String(onChain.id), 'owner', onChain.patient);
  }
  await tryRelink(400, true);
  pass('role mismatch and reassignment of a record owner denied');
  assert.equal(await contract.recordCount(), 2n);
  pass('two encrypted uploads, verified owners, duplicate rejection, restart recovery and decryption');
  const prepare = async (who, doc, action = 'grant', status = 202) =>
    (await request(who, 'access/' + action + '-by-doctor-id', { doctorId: doc.doctorId }, status)).operation;
  if (finality) {
    await start({ CONTRACT_ADDRESS: other.target });
    assert.equal((await request(a, 'chain')).mode, 'unavailable');
    await prepare(a, x, 'grant', 503);
    await start();
    pass('same bytecode at wrong deployment address rejected');
  }
  const cancelled = await prepare(a, x);
  await request(a, opPath(cancelled), { cancel: true });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM access_permissions').get().n, 0);
  pass('rejected signing request creates no permission');
  const grant = await prepare(a, x);
  await prepare(a, x, 'grant', 409);
  await (await other.connect(a.wallet).registerPatient()).wait();
  await (await other.connect(x.wallet).registerDoctor()).wait();
  const foreign = await other.connect(a.wallet).grantAccess(x.wallet.address);
  await foreign.wait();
  await confirm(a, grant, foreign.hash, 409);
  const wrong = await contract.connect(a.wallet).revokeAccess(x.wallet.address);
  await wrong.wait();
  await confirm(a, grant, wrong.hash, 409);
  await start({ CHAIN_ID: '1' });
  await confirm(a, grant, wrong.hash, 409);
  await start();
  assert.equal(db.prepare('SELECT COUNT(*) n FROM access_permissions').get().n, 0);
  pass('wrong deployment, method, chain and concurrent operations blocked');
  await rpc.send('evm_setAutomine', [false]);
  const reverted = await contract.connect(a.wallet).grantAccess(x.wallet.address, { gasLimit: 30000 });
  await confirm(a, grant, reverted.hash, 202);
  await rpc.send('evm_mine', []);
  await rpc.send('evm_setAutomine', [true]);
  assert.equal((await rpc.getTransactionReceipt(reverted.hash)).status, 0);
  await confirm(a, grant, reverted.hash, 409);
  assert.equal(db.prepare('SELECT status FROM chain_operations WHERE id=?').get(grant.id).status, 'reverted');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM access_permissions').get().n, 0);
  pass('pending and reverted transactions cannot publish a permission');
  const ax = await prepare(a, x), by = await prepare(b, y);
  if (finality) {
    proxy.height = await rpc.getBlockNumber();
    const snapshot = await rpc.send('evm_snapshot', []);
    const orphan = await send(a, ax);
    await confirm(a, ax, orphan, 202);
    await request(x, 'records/' + recA.id + '/retrieve', undefined, 403);
    assert.equal(await rpc.send('evm_revert', [snapshot]), true);
    await confirm(a, ax, orphan, 202);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM access_permissions').get().n, 0);
    await request(x, 'records/' + recA.id + '/retrieve', undefined, 403);
    await rpc.send('evm_mine', []);
    proxy.height = null;
    pass('orphaned grant survives as pending and never authorizes a doctor');
  }
  const hx = await send(a, ax), hy = await send(b, by);
  await confirm(a, ax, hy, 409);
  assert.equal((await confirm(a, ax, hx)).accessGranted, true);
  await confirm(a, ax, hx, 409);
  assert.equal((await confirm(b, by, hy)).accessGranted, true);
  const read = (who, rec, status) => request(who, 'records/' + rec.id + '/retrieve', undefined, status);
  async function matrix(revoked) {
    for (const [patient, doctor, record, allowed] of [[a,x,recA,!revoked],[a,y,recA,false],[b,x,recB,false],[b,y,recB,true]]) {
      assert.equal(await contract.hasAccess(patient.wallet.address, doctor.wallet.address), allowed);
      const data = await read(doctor, record, allowed ? 200 : 403);
      if (allowed) assert.equal(data, 'synthetic ' + patient.name);
    }
    for (const [doctor, ids] of [[x, revoked ? [] : [recA.id]], [y, [recB.id]]]) {
      assert.deepEqual((await request(doctor, 'provider/accessible-records')).records.map(r => r.id), ids);
    }
  }
  await matrix(false);
  pass('independent grants enforce both on-chain and decrypted HTTP access matrices');
  const revoke = await prepare(a, x, 'revoke');
  const wrongDoctor = await contract.connect(a.wallet).revokeAccess(y.wallet.address);
  await wrongDoctor.wait();
  await confirm(a, revoke, wrongDoctor.hash, 409);
  await matrix(false);
  if (finality) proxy.height = await rpc.getBlockNumber();
  const hr = await send(a, revoke);
  if (finality) {
    await confirm(a, revoke, hr, 202);
    await read(x, recA, 403);
    await read(y, recB, 200);
    proxy.height = null;
    pass('unfinalized revoke blocks reads immediately without affecting patient B');
  }
  assert.equal((await confirm(a, revoke, hr)).accessGranted, false);
  await matrix(true);
  const fresh = await prepare(a, x);
  await confirm(a, fresh, hx, 409);
  await request(a, opPath(fresh), { cancel: true });
  await matrix(true);
  pass('wrong provider rejected');
  pass('revocation isolated to A, old grant cannot be replayed, B unaffected');
  const interrupted = await prepare(a, x);
  await rpc.send('evm_setAutomine', [false]);
  const abandoned = await contract.connect(a.wallet).grantAccess(x.wallet.address);
  await confirm(a, interrupted, abandoned.hash, 202);
  await rpc.send('hardhat_dropTransaction', [abandoned.hash]);
  await confirm(a, interrupted, abandoned.hash, 202);
  await rpc.send('evm_setAutomine', [true]);
  await (await a.wallet.sendTransaction({ to: a.wallet.address, nonce: abandoned.nonce })).wait();
  await start();
  await ready(() => db.prepare('SELECT status FROM chain_operations WHERE id=?').get(interrupted.id).status === 'replaced');
  await matrix(true);
  pass('restart recognizes a mined nonce cancellation without granting access');
  await start({ ENABLE_MOCK_BLOCKCHAIN: 'true', CHAIN_ID: '31337' });
  await prepare(a, x, 'grant', 409);
  await read(y, recB, 403);
  await start();
  await matrix(true);
  pass('simulation cannot overwrite real consent or authorize real records');
  if (simulated) {
    const reads = () => fs.statSync(path.join(directory, 'reads')).size;
    const before = reads();
    await read(x, recA, 403);
    await read(x, recB, 403);
    assert.equal(reads(), before);
    pass('revoked and unauthorized access denied before gateway contact');
    fault('tamper');
    await read(y, recB, 500);
    await read(b, recB, 500);
    fault('missing');
    await read(y, recB, 404);
    fault('');
    await start({ IPFS_PROVIDER: 'mock' });
    await matrix(true);
    pass('GCM tamper rejection, missing pin and old provider reads after restart');
    await start();
    fault('outage');
    const form = new FormData();
    form.append('file', new Blob(['synthetic outage'], { type: 'text/plain' }), 'fixture.txt');
    const error = await request(a, 'records/upload', form, 503);
    assert.doesNotMatch(JSON.stringify(error), /secret upstream/);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM records').get().n, 2);
    assert.equal((await request(a, 'chain/operations')).pending.length, 0);
    fault('');
    const { operation } = await request(a, 'records/upload', form, 202);
    await request(a, opPath(operation), { cancel: true });
    assert.equal(db.prepare('SELECT confirmed FROM storage_uploads WHERE cid=?').get(operation.target).confirmed, 0);
    await matrix(true);
    pass('outage cannot publish records, cancelled pins tracked, confirmed records preserved');
  }
}
run().catch(error => {
  console.error(error.shortMessage || error.message, error.stack?.split('\n').filter(line => line.includes('integration.js')));
  process.exitCode = 1;
}).finally(async () => {
  db?.close();
  rpc?.destroy();
  await stop(server);
  proxy?.stop();
  await stop(node);
  fs.rmSync(directory, { recursive: true, force: true });
});
