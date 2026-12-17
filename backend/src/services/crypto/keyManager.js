// Production keys come from the environment. Local first-run keys are
// generated only for empty stores and never overwrite a previous key.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const KEY_LENGTH_BYTES = 32;
let cachedMasterKey;

function parseKey(value) {
  if (!/^[a-fA-F0-9]{64}$/.test(value)) throw new Error('Expected a 64-character hex encryption key.');
  return Buffer.from(value, 'hex');
}

function getMasterKey() {
  if (cachedMasterKey) return cachedMasterKey;
  const env = process.env;
  const root = path.resolve(__dirname, '../../..');
  if (!env.MASTER_ENCRYPTION_KEY && (!env.NODE_ENV || env.NODE_ENV === 'development') && fs.existsSync(path.join(root, '.env'))) {
    process.loadEnvFile(path.join(root, '.env'));
  }
  if (env.MASTER_ENCRYPTION_KEY) {
    cachedMasterKey = parseKey(env.MASTER_ENCRYPTION_KEY);
    if (env.NODE_ENV === 'production' &&
        crypto.createHash('sha256').update(cachedMasterKey).digest('hex') === '752637a492c4d07b6f26cec1c468bdc51c0a6d47ecc43cfcfdcaa993d2d15a5e') {
      cachedMasterKey = undefined;
      throw new Error('Replace the former example key. Use LEGACY_MASTER_ENCRYPTION_KEY for recovery.');
    }
  } else if (env.NODE_ENV === 'test' && (!env.DB_PATH || env.DB_PATH === ':memory:')) {
    cachedMasterKey = crypto.randomBytes(KEY_LENGTH_BYTES);
  } else if (!env.NODE_ENV || env.NODE_ENV === 'development') {
    const file = path.join(root, '.local-master.key');
    if (!fs.existsSync(file)) {
      const db = require('../../database/db').getDb();
      if (db.prepare('SELECT 1 FROM records UNION ALL SELECT 1 FROM dev_private_keys UNION ALL SELECT 1 FROM chain_operations WHERE payload IS NOT NULL LIMIT 1').get()) {
        throw new Error('Encrypted data exists. Restore the original master key before startup.');
      }
      fs.writeFileSync(file, crypto.randomBytes(KEY_LENGTH_BYTES).toString('hex'), { flag: 'wx', mode: 0o600 });
    }
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || (process.platform !== 'win32' && (stat.mode & 0o077))) {
      throw new Error('Local master key must be a private regular file (chmod 600).');
    }
    cachedMasterKey = parseKey(fs.readFileSync(file, 'utf8').trim());
  } else {
    throw new Error('MASTER_ENCRYPTION_KEY is required.');
  }
  return cachedMasterKey;
}

// Never write using the previous key. GCM authenticates each attempted read.
function decryptEnvelope(raw) {
  const keys = [getMasterKey()];
  if (process.env.LEGACY_MASTER_ENCRYPTION_KEY) keys.push(parseKey(process.env.LEGACY_MASTER_ENCRYPTION_KEY));
  for (const key of keys) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
      decipher.setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
    } catch { /* try the configured previous key */ }
  }
  throw new Error('Cannot authenticate encrypted data. Check the original master key.');
}

function verifyStoredKeys() {
  getMasterKey();
  if (process.env.LEGACY_MASTER_ENCRYPTION_KEY) parseKey(process.env.LEGACY_MASTER_ENCRYPTION_KEY);
  const db = require('../../database/db').getDb();
  const rows = db.prepare('SELECT wrapped_file_key AS data FROM records UNION ALL SELECT encrypted_private_key FROM dev_private_keys');
  for (const { payload } of db.prepare('SELECT payload FROM chain_operations WHERE payload IS NOT NULL').iterate()) {
    decryptEnvelope(Buffer.from(JSON.parse(payload).wrappedFileKey, 'base64')).fill(0);
  }
  for (const row of rows.iterate()) decryptEnvelope(Buffer.from(row.data, 'base64')).fill(0);
}

function _resetForTests() { cachedMasterKey = undefined; }
module.exports = { getMasterKey, decryptEnvelope, verifyStoredKeys, _resetForTests, KEY_LENGTH_BYTES };
