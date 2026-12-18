// All network calls in this suite are intercepted. Never read live credentials.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
Object.assign(process.env, { NODE_ENV: 'test', DB_PATH: ':memory:' });
const storage = require('../services/ipfs/ipfsService');
const aes = require('../services/crypto/aesService');
const journal = require('../services/ipfs/uploadJournal');
const { getDb } = require('../database/db');
const cid = 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG';
const fixture = Buffer.from('synthetic storage fixture');
const { encryptedPayload, wrappedFileKey } = aes.encryptMedicalFile(fixture);
const upload = () => storage.uploadEncryptedFile(encryptedPayload);
const read = () => storage.retrieveEncryptedFile(cid, 'pinata');
const original = global.fetch;

beforeEach(() => {
  Object.assign(process.env, {
    NODE_ENV: 'test', RENDER: 'false', IPFS_PROVIDER: 'pinata', PINATA_FREE_PLAN_CONFIRMED: 'true',
    PINATA_JWT: randomBytes(32).toString('hex'), PINATA_GATEWAY_URL: 'https://fixture.mypinata.cloud/ipfs/',
  });
  global.fetch = () => assert.fail('Unexpected network request');
});
afterEach(() => { global.fetch = original; });

test('unknown provider and production defaults fail closed', async () => {
  process.env.IPFS_PROVIDER = 'unknown';
  assert.throws(storage.checkConfig);
  await assert.rejects(storage.retrieveEncryptedFile(cid, 'unknown'));
  process.env.NODE_ENV = 'production';
  delete process.env.IPFS_PROVIDER;
  assert.throws(storage.checkConfig);
  process.env.IPFS_PROVIDER = 'mock';
  assert.throws(storage.checkConfig);
  process.env.IPFS_PROVIDER = 'kubo';
  assert.equal(storage.checkConfig(), 'kubo');
});

test('explicit free plan, JWT and trusted HTTPS gateway required before transfer', async () => {
  let calls = 0;
  global.fetch = () => { calls++; };
  delete process.env.PINATA_FREE_PLAN_CONFIRMED;
  await assert.rejects(upload);
  process.env.PINATA_FREE_PLAN_CONFIRMED = 'true';
  for (const url of ['http://a.mypinata.cloud','https://a.mypinata.cloud.example.org','https://u:p@a.mypinata.cloud']) {
    process.env.PINATA_GATEWAY_URL = url;
    await assert.rejects(upload);
  }
  process.env.PINATA_GATEWAY_URL = 'https://fixture.mypinata.cloud';
  delete process.env.PINATA_JWT;
  await assert.rejects(upload);
  assert.equal(calls, 0);
});

test('Pinata rejects raw bytes and modified encryption output before upload', async () => {
  let calls = 0;
  global.fetch = () => { calls++; };
  await assert.rejects(storage.uploadEncryptedFile(Buffer.alloc(128)));
  const data = aes.encryptMedicalFile(fixture).encryptedPayload;
  data[29] ^= 1;
  await assert.rejects(storage.uploadEncryptedFile(data));
  assert.equal(calls, 0);
});

test('invalid CID and malformed provider responses cannot confirm a pin', async () => {
  for (const value of [cid + '/file', 'ba' + 'a'.repeat(57), 'mock-123', '../x', null]) {
    assert.equal(storage.isValidCid(value), false);
    global.fetch = async () => Response.json({ data: { cid: value } });
    await assert.rejects(upload, { statusCode: 502 });
  }
  for (const value of ['{', 'a'.repeat(65537)]) {
    global.fetch = async () => new Response(value);
    await assert.rejects(upload, { statusCode: 502 });
  }
});

test('legacy binary pins decrypt via the recorded provider without JWT forwarding', async () => {
  process.env.IPFS_PROVIDER = 'mock';
  let seen;
  global.fetch = async (url, options) => {
    seen = [url, options.headers, options.redirect];
    return new Response(encryptedPayload);
  };
  assert.deepEqual(aes.decryptMedicalFile(await read(), wrappedFileKey), fixture);
  assert.deepEqual(seen, ['https://fixture.mypinata.cloud/ipfs/' + cid, undefined, 'error']);
});

test('invalid credentials, quotas and missing objects are safe and terminal', async () => {
  for (const status of [401,403,402,413,429,507,404]) {
    let count = 0;
    global.fetch = async () => {
      count++;
      return new Response('sensitive details', { status });
    };
    await assert.rejects(status === 404 ? read : upload, err =>
      err.statusCode === (status === 404 ? 404 : 503) && !err.message.includes('sensitive'));
    assert.equal(count, 1);
  }
});

test('timeout does not repeat a potentially successful upload', async () => {
  let count = 0;
  global.fetch = async (url, options) => {
    count++;
    assert.ok(options.signal instanceof AbortSignal);
    throw new DOMException('private network details', 'TimeoutError');
  };
  await assert.rejects(upload, { statusCode: 504 });
  assert.equal(count, 1);
});

test('bounded reads recover transient failure and terminate on sustained outage', async () => {
  let count = 0;
  global.fetch = async () => ++count === 2 ? new Response(encryptedPayload) : new Response(null, { status: 503 });
  assert.deepEqual(await read(), encryptedPayload);
  assert.equal(count, 2);
  await assert.rejects(read, { statusCode: 503 });
  assert.equal(count, 5);
});

test('gateway bytes must match before publishing the CID', async () => {
  let calls = 0;
  global.fetch = async () => ++calls === 1 ? Response.json({ data: { cid } }) : new Response(randomBytes(128));
  await assert.rejects(upload, { statusCode: 502 });
  assert.equal(calls, 2);
});

test('orphan report excludes fresh, confirmed and pending uploads, deletes nothing', () => {
  const db = getDb();
  const patient = require('../services/userService').createUser({ name: 'Synthetic', role: 'PATIENT' });
  const items = Array.from({ length: 5 }, () => journal.begin('pinata'));
  for (const item of items.slice(1)) item.stored(item.id);
  db.prepare("UPDATE storage_uploads SET started_at=datetime('now','-2 days') WHERE id<>?").run(items[4].id);
  db.prepare('UPDATE storage_uploads SET confirmed=1 WHERE id=?').run(items[1].id);
  db.prepare(`INSERT INTO chain_operations(id,patient_id,patient,target,method,chain_id,contract,start_block,anchor)
    VALUES ('pending',?,'test',?,'addRecord',31337,'test',1,'test')`).run(patient.id, items[2].id);
  assert.deepEqual(new Set(journal.review().map(row => row.id)), new Set([items[0].id, items[3].id]));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM storage_uploads').get().n, 5);
});
