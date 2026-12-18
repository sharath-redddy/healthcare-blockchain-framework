// Only the record service supplies medical data, after AES-GCM encryption.
// Read using the provider persisted on each record, independently of new writes.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { MAX_UPLOAD_SIZE_BYTES } = require('../../constants/fileValidation');
const { isValidCid } = require('./cid.mjs');

const mockDir = path.join(__dirname, '../../../storage/mock-ipfs');
const maxBytes = Math.max(MAX_UPLOAD_SIZE_BYTES, 5 * 1024 * 1024) + 28;
const prefix = '{"encryptedV1":"';
const uploadUrl = 'https://uploads.pinata.cloud/v3/files';

class StorageError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}
const invalid = () => new StorageError(502, 'Invalid encrypted storage response.');
const configError = () => new StorageError(503, 'Encrypted storage configuration unavailable.');

function getMode() {
  const mode = process.env.IPFS_PROVIDER?.trim().toLowerCase();
  const hosted = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
  if (!mode && !hosted && process.env.IPFS_PROVIDER === undefined) return 'mock';
  if (!['mock', 'kubo', 'pinata'].includes(mode) || (hosted && mode === 'mock')) throw configError();
  return mode;
}

function getKuboApiUrl() {
  return (process.env.KUBO_API_URL || 'http://127.0.0.1:5001').replace(/\/$/, '');
}

function getKuboGatewayUrl() {
  return (process.env.KUBO_GATEWAY_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
}

function gateway() {
  const url = process.env.PINATA_GATEWAY_URL || '';
  if (!/^https:\/\/(?:[a-z0-9-]+\.mypinata\.cloud|gateway\.pinata\.cloud)(?:\/ipfs)?\/?$/i.test(url)) throw configError();
  return url.replace(/(?:\/ipfs)?\/?$/i, '') + '/ipfs/';
}

function checkConfig() {
  const mode = getMode();
  if (mode === 'pinata') {
    gateway();
    if (process.env.PINATA_FREE_PLAN_CONFIRMED !== 'true' || !process.env.PINATA_JWT?.trim()) throw configError();
  }
  return mode;
}

async function readLimited(response, limit) {
  const chunks = [];
  let length = 0;
  if (!response.body) throw invalid();
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > limit) throw invalid();
    chunks.push(chunk);
  }
  if (!length) throw invalid();
  return Buffer.concat(chunks);
}

// Do not repeat a POST that might have succeeded remotely. Retry only
// idempotent reads. Never include response bodies, credentials or URLs in errors.
async function request(url, options, limit, upload = false, verifying = false) {
  const attempts = upload ? 1 : 3;
  for (let n = 0; n < attempts; n++) {
    try {
      const response = await fetch(url, {
        ...options, redirect: 'error', signal: AbortSignal.timeout(upload ? 30000 : 10000),
      });
      if (response.ok) return await readLimited(response, limit);
      await response.body?.cancel();
      const status = response.status;
      if ([401, 403].includes(status)) throw new StorageError(503, 'Storage authorization failed.');
      if ([402, 413, 429, 507].includes(status)) throw new StorageError(503, 'Storage limit reached.');
      if (status === 404 && (!verifying || n === attempts - 1)) {
        throw new StorageError(verifying ? 502 : 404, 'Encrypted object unavailable.');
      }
      if (status < 500 && status !== 408 && status !== 404) throw invalid();
    } catch (err) {
      if (err instanceof StorageError) throw err;
      if (n === attempts - 1) {
        if (['TimeoutError', 'AbortError'].includes(err.name)) throw new StorageError(504, 'Storage request timed out.');
        throw new StorageError(503, url.startsWith(getKuboApiUrl()) ?
          'Local Kubo IPFS node is unreachable.' : 'Encrypted storage unavailable.');
      }
    }
    if (n + 1 < attempts) await delay(250 * 2 ** n);
  }
  throw new StorageError(503, 'Encrypted storage unavailable.');
}

function decodePinata(bytes) {
  // Older pins are raw IV + GCM tag + ciphertext.
  if (bytes.subarray(0, prefix.length).toString() !== prefix) return bytes;
  const value = bytes.toString('utf8').slice(prefix.length, -2);
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length <= 28 || !bytes.equals(encodePinata(decoded))) throw invalid();
  return decoded;
}

function encodePinata(bytes) {
  return Buffer.from(JSON.stringify({ encryptedV1: bytes.toString('base64') }));
}

function mockCidFor(bytes) {
  return 'mock-' + crypto.createHash('sha256').update(bytes).digest('hex');
}

async function retrieveEncryptedFile(cid, mode, verifying = false) {
  if (mode === 'mock') {
    if (typeof cid !== 'string' || !/^mock-[0-9a-f]{64}$/.test(cid)) {
      throw new StorageError(400, 'Invalid or unsafe CID format.');
    }
    try {
      const bytes = fs.readFileSync(path.join(mockDir, cid + '.bin'));
      if (mockCidFor(bytes) !== cid) throw invalid();
      return bytes;
    } catch (err) {
      if (err instanceof StorageError) throw err;
      throw new StorageError(404, 'Encrypted object unavailable.');
    }
  }
  if (!isValidCid(cid)) throw invalid();
  if (mode === 'pinata') {
    const raw = await request(gateway() + cid, {}, Math.ceil(maxBytes / 3) * 4 + 64, false, verifying);
    const bytes = decodePinata(raw);
    if (bytes.length <= 28 || bytes.length > maxBytes) throw invalid();
    return bytes;
  }
  if (mode !== 'kubo') throw configError();
  try {
    return await request(getKuboApiUrl() + '/api/v0/cat?arg=' + cid, { method: 'POST' }, maxBytes);
  } catch (err) {
    if (![404, 503].includes(err.statusCode)) throw err;
    return request(getKuboGatewayUrl() + '/ipfs/' + cid, {}, maxBytes);
  }
}

async function uploadEncryptedFile(bytes, _filename, journal) {
  const mode = checkConfig();
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > maxBytes) throw invalid();
  if (mode === 'mock') {
    const cid = mockCidFor(bytes);
    fs.mkdirSync(mockDir, { recursive: true });
    fs.writeFileSync(path.join(mockDir, cid + '.bin'), bytes, { mode: 0o600 });
    journal?.stored(cid);
    return { cid, mode };
  }
  const pinata = mode === 'pinata';
  const body = new FormData();
  const headers = {};
  const name = journal?.id || crypto.randomUUID();
  if (pinata) {
    if (!require('../crypto/aesService').isEncryptedOutput(bytes)) throw invalid();
    headers.Authorization = 'Bearer ' + process.env.PINATA_JWT.trim();
    body.append('network', 'public');
    body.append('file', new Blob([encodePinata(bytes)], { type: 'application/json' }), name + '.json');
  } else {
    body.append('file', new Blob([bytes]), name + '.enc');
  }
  const url = pinata ? uploadUrl : getKuboApiUrl() + '/api/v0/add?pin=true';
  const result = await request(url, { method: 'POST', headers, body }, 65536, true);
  let data;
  try { data = JSON.parse(result); } catch { throw invalid(); }
  const cid = pinata ? data?.data?.cid : data?.Hash;
  if (!isValidCid(cid)) throw invalid();
  journal?.stored(cid);
  const check = await retrieveEncryptedFile(cid, mode, true);
  if (!check.equals(bytes)) throw invalid();
  return { cid, mode };
}

module.exports = { uploadEncryptedFile, retrieveEncryptedFile, getMode, checkConfig,
  isValidCid, getKuboApiUrl, getKuboGatewayUrl, StorageError };
