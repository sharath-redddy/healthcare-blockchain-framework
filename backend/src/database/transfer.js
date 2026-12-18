// Operate only on an explicit SQLite snapshot and a new empty PostgreSQL
// schema. No upserts, overwrites, deletes, changes to the source, or key rotation.
const { DatabaseSync, backup } = require('node:sqlite');
const { mkdtempSync, chmodSync } = require('node:fs');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const { openPostgres } = require('./postgres');
const { transaction, applyMigrations } = require('./migrate');
const { verifyStoredKeys } = require('../services/crypto/keyManager');

// Insert the upload journal after records to preserve its exact stored flags.
const tables = ['users', 'records', 'access_permissions', 'public_keys', 'dev_private_keys',
  'audit_events', 'sessions', 'password_reset_tokens', 'chain_operations', 'storage_uploads'];

function check(db) {
  if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get()) throw new Error('SQLite integrity check failed.');
}

async function snapshot(file, directory) {
  const source = new DatabaseSync(file, { readOnly: true });
  const destination = join(mkdtempSync(join(directory, 'health-backup-')), 'snapshot.sqlite');
  try {
    await backup(source, destination);
    chmodSync(destination, 0o600);
    const copy = new DatabaseSync(destination, { readOnly: true });
    try { check(copy); } finally { copy.close(); }
    return destination;
  } finally { source.close(); }
}

// Sort row hashes rather than relying on database-specific collation.
function fingerprints(db) {
  const result = {};
  for (const table of tables) {
    const hashes = [];
    for (const row of db.prepare('SELECT * FROM ' + table).iterate()) {
      const text = JSON.stringify(row, Object.keys(row).sort());
      hashes.push(createHash('sha256').update(text).digest('hex'));
    }
    result[table] = hashes.sort();
  }
  return result;
}

function transfer(file, url) {
  const source = new DatabaseSync(file, { readOnly: true });
  try {
    source.exec('BEGIN');
    check(source);
    const names = source.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    if (names.some(({ name }) => !tables.includes(name) && name !== 'schema_migrations')) {
      throw new Error('Unexpected source tables.');
    }
    if (names.some(row => row.name === 'schema_migrations') &&
        source.prepare('SELECT MAX(version) v FROM schema_migrations').get().v !== 1) {
      throw new Error('Unsupported snapshot version.');
    }
    const initial = fingerprints(source);
    const counts = Object.fromEntries(tables.map(t => [t, initial[t].length]));
    if (url === undefined) return counts;
    if (!process.env.MASTER_ENCRYPTION_KEY) throw new Error('Explicit source master key required.');
    verifyStoredKeys(source);
    const dest = openPostgres(url);
    try {
      return transaction(dest, () => {
        if (dest.prepare('SELECT 1 FROM information_schema.tables WHERE table_schema=current_schema() LIMIT 1').get()) {
          throw new Error('Destination must be empty.');
        }
        applyMigrations(dest);
        for (const table of tables) {
          const columns = source.prepare('PRAGMA table_info(' + table + ')').all().map(c => c.name);
          const target = dest.prepare('SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=?').all(table);
          if (columns.length !== target.length || columns.some(c => !/^[a-z_]+$/.test(c) ||
              !target.some(t => t.column_name === c))) throw new Error('Incompatible snapshot columns.');
          const insert = dest.prepare('INSERT INTO ' + table + ' (' + columns.join(',') +
            ') VALUES (' + columns.map(() => '?').join(',') + ')');
          for (const row of source.prepare('SELECT * FROM ' + table).iterate()) {
            insert.run(...columns.map(c => row[c]));
          }
        }
        if (JSON.stringify(initial) !== JSON.stringify(fingerprints(dest))) throw new Error('Copy verification failed.');
        verifyStoredKeys(dest);
        return counts;
      });
    } finally { dest.close(); }
  } finally { source.close(); }
}

module.exports = { transfer, snapshot, fingerprints };
