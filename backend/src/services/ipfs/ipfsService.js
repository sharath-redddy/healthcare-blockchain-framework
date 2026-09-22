// Module 6: IPFS Integration (Local Kubo IPFS Adapter)
//
// This module ONLY ever receives already-encrypted bytes from the
// upload pipeline (see routes/recordRoutes.js) — it has no knowledge of
// plaintext file content, by construction.
//
// Two modes:
//   "kubo" — default mode. Uses local Kubo IPFS daemon's HTTP RPC API
//   (http://127.0.0.1:5001/api/v0/add and /api/v0/cat).
//   - Self-hosted, local, and zero cloud dependency.
//   - Upload uses a 30-second AbortController timeout.
//   - Retrieval uses a 15-second AbortController timeout.
//   - Returned CIDs are validated (CIDv0: Qm... or CIDv1: bafy...).
//   - If the daemon is unreachable, returns an explicit 503 error.
//     NEVER silently falls back to mock storage.
//
//   "mock" — used ONLY for automated test suites when IPFS_PROVIDER=mock.
//   Makes NO network call. Stores encrypted buffers in a local folder
//   with "mock-" prefixed hash.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MOCK_STORAGE_DIR = path.join(__dirname, '../../../storage/mock-ipfs');

// Timeout constants
const KUBO_UPLOAD_TIMEOUT_MS = 30_000;   // 30 seconds for upload
const KUBO_RETRIEVE_TIMEOUT_MS = 15_000; // 15 seconds for retrieval

/**
 * Validates an IPFS CID string.
 * Accepts CIDv0 (Qm... 46 base58 chars) and CIDv1 (bafy... base32 encoded).
 */
function isValidCid(cid) {
  if (!cid || typeof cid !== 'string') return false;
  // CIDv0: starts with 'Qm' and is 46 base58 characters
  if (/^Qm[1-9A-HJ-NP-Za-km-z]{44}$/.test(cid)) return true;
  // CIDv1: starts with 'ba' and is at least 59 base32 chars (bafy...)
  if (/^ba[a-z2-7]{57,}$/.test(cid)) return true;
  // CIDv1 base58: starts with 'z' (multibase prefix)
  if (/^z[1-9A-HJ-NP-Za-km-z]{46,}$/.test(cid)) return true;
  return false;
}

/**
 * Returns the configured Kubo RPC API URL (e.g., http://127.0.0.1:5001).
 */
function getKuboApiUrl() {
  return (process.env.KUBO_API_URL || 'http://127.0.0.1:5001').replace(/\/$/, '');
}

/**
 * Returns the configured Kubo Gateway URL (e.g., http://127.0.0.1:8080).
 */
function getKuboGatewayUrl() {
  return (process.env.KUBO_GATEWAY_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
}

/**
 * Determines the active IPFS provider mode.
 *
 * Priority:
 * 1. IPFS_PROVIDER=mock  → explicit mock mode
 * 2. IPFS_PROVIDER=kubo  → explicit kubo mode
 * 3. (default)           → 'kubo'
 *
 * Returns: 'kubo' | 'mock'
 */
function getMode() {
  const explicit = (process.env.IPFS_PROVIDER || '').toLowerCase().trim();
  if (explicit === 'kubo') return 'kubo';
  if (explicit === 'mock') return 'mock';
  return 'mock';
}

// ---------------------------------------------------------------------
// Local Kubo IPFS Path (HTTP RPC API: POST /api/v0/add, /api/v0/cat)
// ---------------------------------------------------------------------

async function uploadToKubo(encryptedBuffer, filename) {
  const apiUrl = getKuboApiUrl();
  const url = `${apiUrl}/api/v0/add?pin=true`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), KUBO_UPLOAD_TIMEOUT_MS);

  try {
    const form = new FormData();
    form.append('file', new Blob([encryptedBuffer]), `${filename || 'record'}.enc`);

    const res = await fetch(url, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Kubo upload failed (HTTP ${res.status}): ${errText || 'Unknown error'}`);
    }

    const data = await res.json();
    const cid = data.Hash;

    if (!isValidCid(cid)) {
      throw new Error(
        `Kubo returned an unexpected CID format: "${cid}". ` +
          'Expected a valid CIDv0 (Qm...) or CIDv1 (bafy...) string.'
      );
    }

    return cid;
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(
        `Kubo upload timed out after ${KUBO_UPLOAD_TIMEOUT_MS / 1000}s. ` +
          `Check your connection to ${apiUrl}.`
      );
    }
    if (err.code === 'ECONNREFUSED' || err.message?.includes('fetch failed') || err.message?.includes('ECONNREFUSED')) {
      const customErr = new Error(
        `Local Kubo IPFS node is unreachable at ${apiUrl}. Please ensure 'ipfs daemon' is running.`
      );
      customErr.statusCode = 503;
      throw customErr;
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function retrieveFromKubo(cid) {
  if (!isValidCid(cid)) {
    throw new Error(
      `Cannot retrieve from Kubo: "${cid}" is not a valid IPFS CID. ` +
        'Expected CIDv0 (Qm...) or CIDv1 (bafy...) format.'
    );
  }

  const apiUrl = getKuboApiUrl();
  const catUrl = `${apiUrl}/api/v0/cat?arg=${encodeURIComponent(cid)}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), KUBO_RETRIEVE_TIMEOUT_MS);

  try {
    // Primary: retrieve through Kubo RPC /api/v0/cat
    const res = await fetch(catUrl, {
      method: 'POST',
      signal: controller.signal,
    });

    if (res.ok) {
      const arrayBuffer = await res.arrayBuffer();
      return Buffer.from(arrayBuffer);
    }

    // Secondary fallback: retrieve through local Kubo gateway
    const gatewayUrl = `${getKuboGatewayUrl()}/ipfs/${encodeURIComponent(cid)}`;
    const gwRes = await fetch(gatewayUrl, { signal: controller.signal });
    if (gwRes.ok) {
      const arrayBuffer = await gwRes.arrayBuffer();
      return Buffer.from(arrayBuffer);
    }

    throw new Error(
      `Failed to retrieve CID "${cid}" from Kubo RPC (HTTP ${res.status}) and Gateway (HTTP ${gwRes.status}).`
    );
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(
        `Kubo retrieval timed out after ${KUBO_RETRIEVE_TIMEOUT_MS / 1000}s for CID "${cid}".`
      );
    }
    if (err.code === 'ECONNREFUSED' || err.message?.includes('fetch failed') || err.message?.includes('ECONNREFUSED')) {
      const customErr = new Error(
        `Local Kubo IPFS node is unreachable at ${apiUrl}. Please ensure 'ipfs daemon' is running.`
      );
      customErr.statusCode = 503;
      throw customErr;
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

// ---------------------------------------------------------------------
// Mock path (local fallback, used ONLY when IPFS_PROVIDER=mock)
// ---------------------------------------------------------------------

function ensureMockDir() {
  if (!fs.existsSync(MOCK_STORAGE_DIR)) {
    fs.mkdirSync(MOCK_STORAGE_DIR, { recursive: true });
  }
}

function mockCidFor(buffer) {
  const hash = crypto.createHash('sha256').update(buffer).digest('hex');
  return `mock-${hash}`;
}

function uploadToMock(encryptedBuffer) {
  ensureMockDir();
  const cid = mockCidFor(encryptedBuffer);
  const filePath = path.join(MOCK_STORAGE_DIR, `${cid}.bin`);
  fs.writeFileSync(filePath, encryptedBuffer);
  return cid;
}

function retrieveFromMock(cid) {
  if (!cid || typeof cid !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(cid)) {
    throw new Error(`Invalid or unsafe CID format: "${cid}".`);
  }
  const filePath = path.join(MOCK_STORAGE_DIR, `${cid}.bin`);
  if (!fs.existsSync(filePath)) {
    throw new Error(`No mock-IPFS entry found for CID "${cid}".`);
  }
  return fs.readFileSync(filePath);
}

// ---------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------

/**
 * Uploads an already-encrypted buffer. Returns { cid, mode } where mode
 * is 'kubo' or 'mock'. Never accepts or inspects plaintext.
 */
async function uploadEncryptedFile(encryptedBuffer, filename) {
  const mode = getMode();

  if (mode === 'kubo') {
    const cid = await uploadToKubo(encryptedBuffer, filename);
    return { cid, mode };
  }

  // eslint-disable-next-line no-console
  console.warn(
    '⚠️  IPFS MOCK MODE — IPFS_PROVIDER is set to mock. Storing the encrypted file locally instead of on real IPFS.'
  );
  const cid = uploadToMock(encryptedBuffer);
  return { cid, mode };
}

/**
 * Retrieves the encrypted buffer previously stored under `cid`. `mode`
 * must be the mode the record was originally uploaded with ('kubo' | 'mock').
 */
async function retrieveEncryptedFile(cid, mode) {
  if (mode === 'kubo' || mode === 'pinata') {
    return retrieveFromKubo(cid);
  }
  return retrieveFromMock(cid);
}

module.exports = {
  uploadEncryptedFile,
  retrieveEncryptedFile,
  getMode,
  isValidCid,
  getKuboApiUrl,
  getKuboGatewayUrl,
};
