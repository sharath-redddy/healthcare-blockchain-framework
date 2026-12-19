const { File, crypto, TextDecoder } = globalThis;
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession, lifetime, maxBytes, maxUploads, sample } from '../src/reviewer/session.js';

const file = (text = sample) => new File([text], 'fictional.txt');

test('patient and doctor grants are scoped and revocable, even with a previously listed ID', async () => {
  const session = await createSession();
  const a = session.profile('Patient'), b = session.profile('Patient', 1);
  const x = session.profile('Doctor'), y = session.profile('Doctor', 1);
  const one = a.list()[0].id, two = b.list()[0].id;
  await assert.rejects(b.read(one), /denied/);
  await assert.rejects(x.read(one), /denied/);
  assert.equal(x.list()[0].title, 'Private record');
  a.consent(0, true);
  b.consent(1, true);
  assert.match(await x.read(one), /Haemoglobin/);
  await assert.rejects(x.read(two), /denied/);
  await assert.rejects(y.read(one), /denied/);
  a.consent(0, false);
  await assert.rejects(x.read(one), /denied/);
  assert.match(await y.read(two), /Ankle/);
});

test('separate sessions have independent records, grants, IDs and reset', async () => {
  const [first, second] = await Promise.all([createSession(), createSession()]);
  const a = first.profile('Patient'), b = second.profile('Patient');
  a.consent(0, true);
  assert.deepEqual(b.permissions(), [false, false]);
  await a.upload(file());
  assert.equal(b.list().length, 1);
  await assert.rejects(b.read(a.list()[0].id), /denied/);
  first.close();
  assert.throws(() => a.list(), /ended/);
  assert.equal(b.list().length, 1);
});

test('read-only administrator sees bounded metadata, no document or account operations', async () => {
  const session = await createSession();
  const admin = session.profile('Administrator');
  assert.deepEqual(Object.keys(admin), ['summary']);
  assert.deepEqual(Object.keys(session.profile('Doctor')).sort(), ['list', 'read']);
  assert.throws(() => session.profile('HOSPITAL_ADMIN'));
  const patient = session.profile('Patient');
  await patient.upload(file('synthetic secret'));
  for (let i = 0; i < 45; i++) patient.consent(0, i % 2 === 0);
  assert.equal(admin.summary().events.length, 30);
  assert.ok(admin.summary().events.every(e => /^SIM-/.test(e.id)));
  assert.doesNotMatch(JSON.stringify(admin.summary()), /synthetic secret|fictional.txt/);
  admin.summary().events.length = 0;
  assert.equal(admin.summary().events.length, 30);
});

test('AES-GCM uses a non-exportable key and fresh IVs, with no plaintext in ciphertext', async t => {
  const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
  const ivs = new Set();
  t.mock.method(crypto.subtle, 'encrypt', async (params, key, input) => {
    assert.equal(key.extractable, false);
    assert.equal(key.algorithm.length, 256);
    assert.equal(params.name, 'AES-GCM');
    ivs.add(String(params.iv));
    const output = await encrypt(params, key, input);
    assert.ok(!new TextDecoder().decode(output).includes(new TextDecoder().decode(input)));
    return output;
  });
  const session = await createSession();
  const a = session.profile('Patient');
  await a.upload(file());
  assert.equal(ivs.size, 3);
  assert.equal(await a.read(a.list()[1].id), sample);
});

test('file format, size, concurrent upload and total caps', async () => {
  const session = await createSession();
  const a = session.profile('Patient');
  for (const bad of [file(''), file('x'.repeat(maxBytes + 1)), file('\0'), new File(['x'], 'a.html')]) {
    await assert.rejects(a.upload(bad));
  }
  const first = a.upload(file('x'.repeat(maxBytes)));
  await assert.rejects(a.upload(file()), /limit/);
  await first;
  for (let i = 1; i < maxUploads; i++) await a.upload(file());
  await assert.rejects(session.profile('Patient', 1).upload(file()), /limit/);
});

test('expiry closes every role and invalidates in-flight operations', async t => {
  const start = Date.now();
  t.mock.method(Date, 'now', () => start);
  const session = await createSession();
  const patient = session.profile('Patient');
  const admin = session.profile('Administrator');
  const read = patient.read(patient.list()[0].id);
  const upload = patient.upload(file());
  Date.now.mock.mockImplementation(() => start + lifetime);
  await Promise.all([assert.rejects(read, /ended/), assert.rejects(upload, /ended/)]);
  assert.throws(() => patient.consent(0, true), /ended/);
  assert.throws(() => admin.summary(), /ended/);
  assert.throws(() => session.profile('Doctor'), /ended/);
});
