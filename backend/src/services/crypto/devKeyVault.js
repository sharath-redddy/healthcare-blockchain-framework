// Module 10 — LOCAL DEVELOPMENT / PROTOTYPE ONLY (Persistent SQLite Implementation)
//
// Stores generated private keys securely in the database for prototype convenience.
// MANDATORY SECURITY RULE: Private keys are NEVER stored in plaintext in the database.
// They are encrypted using AES-256-GCM envelope encryption under the master key.

const { getMasterKey } = require('./keyManager');
const { encryptBuffer, decryptBuffer } = require('./aesService');
const { getDb } = require('../../database/db');

const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function storePrivateKey(userId, privateKeyPem) {
  const masterKey = getMasterKey();
  const { iv, authTag, ciphertext } = encryptBuffer(
    Buffer.from(privateKeyPem, 'utf8'),
    masterKey
  );
  const encryptedPayload = Buffer.concat([iv, authTag, ciphertext]).toString('base64');

  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO dev_private_keys (user_id, encrypted_private_key, created_at)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      encrypted_private_key = excluded.encrypted_private_key,
      created_at = excluded.created_at
  `);
  stmt.run(userId, encryptedPayload, new Date().toISOString());
}

function getPrivateKey(userId) {
  if (!userId) return null;
  const db = getDb();
  const stmt = db.prepare('SELECT encrypted_private_key FROM dev_private_keys WHERE user_id = ?');
  const row = stmt.get(userId);
  if (!row || !row.encrypted_private_key) return null;

  try {
    const raw = Buffer.from(row.encrypted_private_key, 'base64');
    const iv = raw.subarray(0, IV_LENGTH);
    const authTag = raw.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
    const ciphertext = raw.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
    const masterKey = getMasterKey();
    const decrypted = decryptBuffer({ iv, authTag, ciphertext }, masterKey);
    return decrypted.toString('utf8');
  } catch (err) {
    console.error(`Failed to decrypt private key for user ${userId}:`, err.message);
    return null;
  }
}

function clearVault() {
  const db = getDb();
  db.prepare('DELETE FROM dev_private_keys').run();
}

module.exports = { storePrivateKey, getPrivateKey, clearVault };
