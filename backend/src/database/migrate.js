const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { randomBytes } = require('node:crypto');
const sql = file => readFileSync(join(__dirname, file + '.sql'), 'utf8');

// Only add known legacy columns. Never resolve conflicting wallet identities
// by silently unlinking a user. The unique index must succeed or roll back.
function upgradeLegacy(db) {
  const additions = {
    users: {
      email: 'TEXT', password_hash: 'TEXT', email_verified: 'INTEGER NOT NULL DEFAULT 0',
      account_status: "TEXT NOT NULL DEFAULT 'ACTIVE'", failed_login_attempts: 'INTEGER NOT NULL DEFAULT 0',
      locked_until: 'TEXT', last_login_at: 'TEXT', updated_at: 'TEXT', doctor_id: 'TEXT',
    },
    access_permissions: { doctor_address: 'TEXT', status: "TEXT NOT NULL DEFAULT 'ACTIVE'" },
  };
  for (const [table, definitions] of Object.entries(additions)) {
    const columns = db.prepare('PRAGMA table_info(' + table + ')').all();
    if (!columns.length) continue;
    for (const [name, type] of Object.entries(definitions)) {
      if (!columns.some(c => c.name === name)) db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + name + ' ' + type);
    }
  }
}

const migrations = [
  db => {
    if (db.dialect === 'sqlite') upgradeLegacy(db);
    db.exec(sql('001-schema'));
    db.exec(sql('001-' + db.dialect));
    const doctors = db.prepare("SELECT id FROM users WHERE role='DOCTOR' AND (doctor_id IS NULL OR doctor_id='')").all();
    for (const doctor of doctors) {
      let id;
      do { id = 'DOC-' + randomBytes(3).toString('hex').toUpperCase(); }
      while (db.prepare('SELECT 1 FROM users WHERE upper(doctor_id)=?').get(id));
      db.prepare('UPDATE users SET doctor_id=? WHERE id=?').run(id, doctor.id);
    }
  },
];

function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    if (result?.then) throw new Error('Asynchronous transaction callback.');
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function applyMigrations(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  const applied = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all();
  if (applied.length > migrations.length || applied.some((row, i) => row.version !== i + 1)) {
    throw new Error('Unsupported database schema version.');
  }
  for (let i = applied.length; i < migrations.length; i++) {
    migrations[i](db);
    db.prepare('INSERT INTO schema_migrations(version,applied_at) VALUES (?,?)').run(i + 1, new Date().toISOString());
  }
}

function migrate(db) {
  transaction(db, () => applyMigrations(db));
}

module.exports = { migrate, transaction, applyMigrations };
