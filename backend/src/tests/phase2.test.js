// Private in-memory fixtures, no RPC, external storage, or real credentials.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { Wallet } = require('ethers');
Object.assign(process.env, {
  NODE_ENV: 'test', DB_PATH: ':memory:', IPFS_PROVIDER: 'mock', ENABLE_MOCK_BLOCKCHAIN: 'true',
  MASTER_ENCRYPTION_KEY: '', LEGACY_MASTER_ENCRYPTION_KEY: '', ALLOWED_ORIGINS: '',
});
delete process.env.ADMIN_BOOTSTRAP_TOKEN;
const { createServer } = require('../server');
const auth = require('../services/authService');
const users = require('../services/userService');
const db = require('../database/db').getDb();
const { sessionFor, proveWallet } = require('./sessionFixture');
const { uploadRecord } = require('../routes/recordRoutes');
const keyManager = require('../services/crypto/keyManager');
const aes = require('../services/crypto/aesService');
const random = () => randomBytes(32).toString('hex');
const password = () => 'Aa1!' + random();
const synthetic = (role = 'PATIENT') => ({
  name: 'Synthetic', email: random().slice(0, 10) + '@example.invalid', role, password: password(),
});

const servers = [];
after(() => servers.forEach(server => server.close()));
async function start() {
  const server = createServer();
  servers.push(server);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + server.address().port;
}
const post = (request, url, body, headers = {}) => request(url, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});
const patient = users.createUser(synthetic());
const doctor = users.createUser(synthetic('DOCTOR'));
const other = users.createUser(synthetic());
const own = sessionFor(patient);
const stranger = sessionFor(other);

test('session required for clinical data, permissions, wallet, keys, directory and audit', async () => {
  const url = await start();
  for (const path of ['users', 'users/doctors', 'records', 'records/id/encrypted-file',
    'records/id/retrieve', 'provider/accessible-records', 'access/a/b', 'audit', 'users/a/public-key']) {
    assert.equal((await fetch(url + '/api/' + path)).status, 401, path);
  }
  for (const path of ['users', 'records/upload', 'access/grant', 'access/revoke',
    'users/id/keys', 'users/id/wallet', 'auth/challenge', 'auth/verify']) {
    assert.equal((await post(fetch, url + '/api/' + path, {})).status, 401, path);
  }
  assert.equal((await fetch(url + '/api/audit', { headers: { Cookie: 'medchain_session=%zz' } })).status, 401);
});

test('only the owner can upload, download ciphertext, generate keys and manage consent', async () => {
  const url = await start();
  const { body: { record } } = await uploadRecord({
    patientId: patient.id, filename: 'sample.txt', mimeType: 'text/plain', fileBuffer: Buffer.from('synthetic'),
  });
  const path = url + '/api/records/' + record.id;
  assert.equal((await own(path + '/encrypted-file')).status, 200);
  assert.equal((await stranger(path + '/encrypted-file')).status, 403);
  assert.equal((await stranger(path + '/retrieve?requesterId=' + patient.id)).status, 403);
  assert.equal((await stranger(url + '/api/access/' + patient.id + '/' + doctor.id)).status, 403);
  assert.equal((await post(stranger, url + '/api/users/' + patient.id + '/keys', {})).status, 403);
  for (const role of ['DOCTOR', 'HOSPITAL_ADMIN']) {
    const actor = users.createUser(synthetic(role));
    const request = sessionFor(actor);
    for (const action of ['records/upload', 'access/grant', 'access/revoke']) {
      assert.equal((await post(request, url + '/api/' + action, { patientId: patient.id })).status, 403);
    }
    assert.equal((await request(url + '/api/provider/accessible-records?providerId=' + doctor.id)).status, 403);
    users.deleteUser(actor.id);
  }
});

test('bootstrap requires opt-in, stays local, runs once and cannot be bypassed by legacy registration', async () => {
  const url = await start();
  const account = synthetic('HOSPITAL_ADMIN');
  assert.equal(db.prepare("SELECT count(*) n FROM users WHERE role = 'HOSPITAL_ADMIN'").get().n, 0);
  assert.equal((await post(own, url + '/api/users', account)).status, 403);
  assert.equal((await post(fetch, url + '/api/auth/bootstrap-admin', account)).status, 403);
  const token = random();
  process.env.ADMIN_BOOTSTRAP_TOKEN = token;
  try {
    process.env.NODE_ENV = 'production';
    await assert.rejects(auth.bootstrapAdmin({ ...account, bootstrapToken: token }), { statusCode: 403 });
    process.env.NODE_ENV = 'test';
    await assert.rejects(auth.bootstrapAdmin({ ...account, bootstrapToken: random() }), { statusCode: 403 });

    const payload = { ...account, bootstrapToken: token };
    assert.equal((await post(fetch, url + '/api/auth/bootstrap-admin', payload)).status, 201);
    assert.equal((await post(fetch, url + '/api/auth/bootstrap-admin', payload)).status, 403);
  } finally {
    process.env.NODE_ENV = 'test';
    delete process.env.ADMIN_BOOTSTRAP_TOKEN;
  }
});

test('cookies, inactivity, account disablement and password changes invalidate access', async () => {
  const url = await start();
  const account = synthetic();
  const user = await auth.register(account);
  const wrongPortal = await post(fetch, url + '/api/auth/login', { ...account, expectedRole: 'DOCTOR' });
  assert.equal(wrongPortal.status, 403);
  assert.equal(wrongPortal.headers.get('set-cookie'), null);
  assert.equal(db.prepare('SELECT count(*) n FROM sessions WHERE user_id = ?').get(user.id).n, 0);
  const login = await post(fetch, url + '/api/auth/login', account);
  assert.equal(login.status, 200);
  assert.match(login.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
  assert.equal((await login.json()).token, undefined);
  const me = () => fetch(url + '/api/auth/me', { headers: { Cookie: login.headers.get('set-cookie').split(';')[0] } });
  assert.equal((await me()).status, 200);
  db.prepare('UPDATE sessions SET last_activity_at = ? WHERE user_id = ?').run(new Date(0).toISOString(), user.id);
  assert.equal((await me()).status, 401);
  const { token } = await auth.login(account);
  await auth.changePassword({ userId: user.id, currentPassword: account.password, newPassword: password() });
  assert.equal(auth.validateSession(token), null);
  const request = sessionFor(user);
  db.prepare("UPDATE users SET account_status = 'DISABLED' WHERE id = ?").run(user.id);
  assert.equal((await request(url + '/api/auth/me')).status, 401);
});

test('exact origin, private caching, request limits and bounded login attempts', async () => {
  const url = await start();
  const path = url + '/api/auth/login';
  const origin = 'http://localhost:5173';
  const preflight = await fetch(path, { method: 'OPTIONS', headers: { origin } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
  for (const bad of ['null', 'https://other.invalid']) {
    const denied = await post(fetch, path, {}, { origin: bad });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
  }
  const large = await post(fetch, path, { data: 'a'.repeat(32768) });
  assert.equal(large.status, 413);
  assert.equal(large.headers.get('cache-control'), 'no-store');
  for (let i = 1; i < 40; i++) assert.equal((await post(fetch, path, {})).status, 401);
  const limited = await post(fetch, path, {}, { 'X-Forwarded-For': '127.0.0.2' });
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.has('retry-after'));
});

test('uniform recovery response, protected delivery and atomic single-use reset', async () => {
  const url = await start();
  const account = synthetic();
  await auth.register(account);
  const { token } = await auth.login(account);
  const request = async email => (await post(fetch, url + '/api/auth/reset-password-request', { email })).json();
  const response = await request(account.email);
  assert.deepEqual(response, await request(synthetic().email));
  const admin = users.createUser(synthetic('HOSPITAL_ADMIN'));
  assert.deepEqual(response, await request(admin.email));
  assert.deepEqual(Object.keys(response), ['message']);
  let secret;
  await auth.requestPasswordReset(account.email, value => { secret = value; });
  assert.match(secret, /^[a-f0-9]{64}$/);
  await request(account.email);
  const results = await Promise.all([1, 2].map(() => post(fetch, url + '/api/auth/reset-password',
    { token: secret, newPassword: password() })));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
  assert.equal(auth.validateSession(token), null);
});

test('signature is session-, account-, purpose- and address-bound and consumed once', async () => {
  const url = await start();
  const wallet = Wallet.createRandom();
  const account = synthetic();
  const user = await auth.register(account);
  const first = sessionFor(user), second = sessionFor(user);
  const link = (request, address = wallet.address) =>
    post(request, url + '/api/users/' + user.id + '/wallet', { walletAddress: address });
  assert.equal((await link(first)).status, 403);
  await proveWallet(first, url, wallet, 'provision');
  assert.equal((await link(first)).status, 403);
  await proveWallet(first, url, wallet);
  assert.equal((await link(second)).status, 403);
  assert.equal((await link(stranger)).status, 403);
  assert.equal((await link(first, Wallet.createRandom().address)).status, 403);
  const result = await link(first);
  assert.equal(result.status, 200);
  assert.doesNotMatch(await result.text(), /passwordHash|argon2|lockedUntil/);
  assert.equal((await link(first)).status, 403);
  const admin = sessionFor(users.createUser(synthetic('HOSPITAL_ADMIN')));
  assert.equal((await post(admin, url + '/api/admin/link-wallet', { walletAddress: wallet.address })).status, 403);
  assert.equal((await post(admin, url + '/api/admin/users', { ...synthetic(), walletAddress: wallet.address })).status, 403);
});

test('production key is mandatory, exact length and supports prior encrypted envelopes', () => {
  const oldKey = random();
  const set = key => { process.env.MASTER_ENCRYPTION_KEY = key; keyManager._resetForTests(); };
  process.env.NODE_ENV = 'production';
  try {
    for (const bad of ['', oldKey + 'zz', 'x'.repeat(64), oldKey.slice(1)]) {
      set(bad);
      assert.throws(keyManager.getMasterKey);
    }
    set(oldKey);
    const input = Buffer.from('synthetic record');
    const { encryptedPayload, wrappedFileKey } = aes.encryptMedicalFile(input);
    set(oldKey);
    assert.deepEqual(aes.decryptMedicalFile(encryptedPayload, wrappedFileKey), input);
    set(random());
    assert.throws(() => aes.decryptMedicalFile(encryptedPayload, wrappedFileKey));
    process.env.LEGACY_MASTER_ENCRYPTION_KEY = oldKey;
    assert.deepEqual(aes.decryptMedicalFile(encryptedPayload, wrappedFileKey), input);
    const fresh = aes.encryptMedicalFile(input);
    delete process.env.LEGACY_MASTER_ENCRYPTION_KEY;
    assert.deepEqual(aes.decryptMedicalFile(fresh.encryptedPayload, fresh.wrappedFileKey), input);
  } finally {
    process.env.NODE_ENV = 'test';
    set('');
    delete process.env.LEGACY_MASTER_ENCRYPTION_KEY;
  }
});

test('contradictory or unverifiable grants cannot reveal patient data', async () => {
  const url = await start();
  const a = users.createUser({ ...synthetic(), walletAddress: Wallet.createRandom().address });
  const b = users.createUser({ ...synthetic('DOCTOR'), walletAddress: Wallet.createRandom().address });
  const asDoctor = sessionFor(b);
  const chain = require('../services/blockchain/blockchainService');
  const { body: { record } } = await uploadRecord({
    patientId: a.id, filename: 'test.txt', mimeType: 'text/plain', fileBuffer: Buffer.from('synthetic'),
  });
  chain.setMockAccess(a.walletAddress, b.walletAddress, true);
  const path = url + '/api/provider/authorized-patients';
  assert.equal((await (await asDoctor(path)).json()).authorizedPatients.length, 1);
  const original = chain.hasAccessOnChain;
  try {
    chain.hasAccessOnChain = async () => { throw new Error('offline'); };
    assert.deepEqual((await (await asDoctor(path)).json()).authorizedPatients, []);
  } finally {
    chain.hasAccessOnChain = original;
  }
  db.prepare("UPDATE access_permissions SET status = 'REVOKED' WHERE patient_address = ?")
    .run(a.walletAddress.toLowerCase());
  assert.equal((await asDoctor(url + '/api/records/' + record.id + '/retrieve')).status, 403);
  const listing = await asDoctor(url + '/api/provider/accessible-records');
  assert.deepEqual((await listing.json()).records, []);
});

test('wallet proof expires and cannot cross an origin or a chain setting', async () => {
  const url = await start();
  const wallet = Wallet.createRandom();
  const address = url + '/api/users/' + patient.id + '/wallet';
  const body = { walletAddress: wallet.address };
  await proveWallet(own, url, wallet);
  assert.equal((await post(own, address, body, { origin: 'http://localhost:5173' })).status, 403);
  const original = process.env.CHAIN_ID;
  const now = Date.now;
  try {
    process.env.CHAIN_ID = original === '1' ? '2' : '1';
    assert.equal((await post(own, address, body)).status, 403);
    if (original === undefined) delete process.env.CHAIN_ID;
    else process.env.CHAIN_ID = original;
    Date.now = () => now() + 301000;
    assert.equal((await post(own, address, body)).status, 403);
  } finally {
    Date.now = now;
    if (original === undefined) delete process.env.CHAIN_ID;
    else process.env.CHAIN_ID = original;
  }
});
