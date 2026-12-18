// Test-process preload only. No Pinata request leaves this process.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { CID } from 'multiformats/cid';
import { sha256 } from 'multiformats/hashes/sha2';

const folder = process.env.SIMULATION_DIRECTORY;
const original = globalThis.fetch;
const gateway = 'https://fixture.mypinata.cloud/ipfs/';
globalThis.fetch = async (url, options) => {
  if (String(url).startsWith('http://127.0.0.1:')) return original(url, options);
  assert.equal(options.redirect, 'error');
  const fault = fs.readFileSync(path.join(folder, 'fault'), 'utf8');
  if (url === 'https://uploads.pinata.cloud/v3/files') {
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer ' + process.env.PINATA_JWT);
    assert.equal(options.body.get('network'), 'public');
    const file = options.body.get('file');
    assert.match(file.name, /^[0-9a-f-]{36}\.json$/);
    assert.equal(file.type, 'application/json');
    const data = Buffer.from(await file.arrayBuffer());
    const parsed = JSON.parse(data);
    assert.deepEqual(Object.keys(parsed), ['encryptedV1']);
    assert.ok(!Buffer.from(parsed.encryptedV1, 'base64').includes('synthetic'));
    if (fault === 'outage') return new Response('secret upstream detail', { status: 503 });
    const cid = CID.createV1(0x55, await sha256.digest(data)).toString();
    fs.writeFileSync(path.join(folder, cid), data);
    return Response.json({ data: { cid } });
  }
  assert.ok(url.startsWith(gateway));
  assert.equal(options.headers, undefined);
  const cid = url.slice(gateway.length);
  assert.match(cid, /^b[a-z2-7]+$/);
  fs.appendFileSync(path.join(folder, 'reads'), 'r');
  if (fault === 'missing') return new Response(null, { status: 404 });
  const bytes = fs.readFileSync(path.join(folder, cid));
  if (fault === 'tamper') {
    const raw = Buffer.from(JSON.parse(bytes).encryptedV1, 'base64');
    raw[28] ^= 1;
    return Response.json({ encryptedV1: raw.toString('base64') });
  }
  return new Response(bytes);
};
