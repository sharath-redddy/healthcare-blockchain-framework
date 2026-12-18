const { randomUUID } = require('node:crypto');
const { getDb } = require('../../database/db');

// Reserve a non-identifying filename before contacting the provider. If a
// response is lost, this ID can be looked up manually in the Pinata dashboard.
function begin(mode) {
  const id = randomUUID();
  const db = getDb();
  db.prepare('INSERT INTO storage_uploads(id, provider) VALUES (?, ?)').run(id, mode);
  return {
    id,
    stored(cid) {
      db.prepare('UPDATE storage_uploads SET cid=? WHERE id=?').run(cid, id);
    },
  };
}

// A report only. No remote deletion, even for a missing local reference.
// Preserve confirmation history across account and record deletion.
function review() {
  return getDb().prepare(`SELECT id, provider, cid, started_at FROM storage_uploads s
    WHERE confirmed=0 AND started_at <= ?
    AND NOT EXISTS (SELECT 1 FROM records r WHERE r.cid=s.cid)
    AND NOT EXISTS (SELECT 1 FROM storage_uploads f WHERE f.cid=s.cid AND f.confirmed=1)
    AND NOT EXISTS (SELECT 1 FROM chain_operations o WHERE o.method='addRecord'
      AND o.target=s.cid AND o.status IN ('prepared','pending','confirmed'))
    ORDER BY started_at`).all(new Date(Date.now() - 86400000).toISOString().slice(0, 19).replace('T', ' '));
}
module.exports = { begin, review };
