// Module 10: Public Key Registry (Persistent SQLite Implementation)
//
// Public keys are safe to store and return via API.
// Persisted in SQLite so that users do not lose their encryption identity
// across server restarts.

const { getDb } = require('../../database/db');

function setPublicKey(userId, publicKeyPem) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO public_keys (user_id, public_key_pem, created_at)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      public_key_pem = excluded.public_key_pem,
      created_at = excluded.created_at
  `);
  stmt.run(userId, publicKeyPem, new Date().toISOString());
}

function getPublicKey(userId) {
  if (!userId) return null;
  const db = getDb();
  const stmt = db.prepare('SELECT public_key_pem FROM public_keys WHERE user_id = ?');
  const row = stmt.get(userId);
  return row ? row.public_key_pem : null;
}

function clearRegistry() {
  const db = getDb();
  db.prepare('DELETE FROM public_keys').run();
}

module.exports = { setPublicKey, getPublicKey, clearRegistry };
