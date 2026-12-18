// Persistent Relational SQL Database Layer using Node.js Native node:sqlite
//
// Automatically initializes the SQLite database, enables WAL mode,
// enforces foreign keys, and ensures required tables exist.

const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

// Load DB_PATH from .env only if not running tests
function loadEnv() {
  if (process.env.NODE_ENV === 'test') return;
  const envPath = path.resolve(__dirname, '../../.env');
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#')) {
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx !== -1) {
          const key = trimmed.slice(0, eqIdx).trim();
          const val = trimmed.slice(eqIdx + 1).trim();
          if (key === 'DB_PATH' && !process.env[key] && val) {
            process.env[key] = val;
          }
        }
      }
    }
  }
}
loadEnv();

// Resolve target database location
function resolveDbPath() {
  if (process.env.DB_PATH) {
    if (process.env.DB_PATH === ':memory:') return ':memory:';
    return path.resolve(process.cwd(), process.env.DB_PATH);
  }
  // If running in test mode and no explicit DB_PATH, use in-memory database for speed and isolation
  if (process.env.NODE_ENV === 'test') {
    return ':memory:';
  }
  // Default persistent location for development and production
  return path.resolve(__dirname, '../../database/healthcare.sqlite');
}

let dbInstance = null;

function getDb() {
  if (dbInstance) return dbInstance;

  const dbPath = resolveDbPath();
  const isMemory = dbPath === ':memory:';

  if (!isMemory) {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(dbPath);

  // 1. Mandatory Pragmas: Foreign Keys and WAL mode
  db.exec('PRAGMA foreign_keys = ON;');
  if (!isMemory) {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  // 2. Schema Auto-Creation on Startup
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      wallet_address TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
    CREATE INDEX IF NOT EXISTS idx_users_wallet ON users(wallet_address);

    CREATE TABLE IF NOT EXISTS records (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL,
      patient_address TEXT,
      original_filename TEXT,
      mime_type TEXT,
      size_bytes INTEGER,
      cid TEXT NOT NULL,
      ipfs_mode TEXT NOT NULL,
      wrapped_file_key TEXT NOT NULL,
      tx_hash TEXT,
      on_chain_record_id TEXT,
      uploaded_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_records_patient_id ON records(patient_id);
    CREATE INDEX IF NOT EXISTS idx_records_cid ON records(cid);

    CREATE TABLE IF NOT EXISTS access_permissions (
      id TEXT PRIMARY KEY,
      patient_address TEXT NOT NULL,
      provider_address TEXT NOT NULL,
      doctor_address TEXT,
      is_granted INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      tx_hash TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(patient_address, provider_address)
    );
    CREATE INDEX IF NOT EXISTS idx_permissions_pair ON access_permissions(patient_address, provider_address);

    CREATE TABLE IF NOT EXISTS public_keys (
      user_id TEXT PRIMARY KEY,
      public_key_pem TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dev_private_keys (
      user_id TEXT PRIMARY KEY,
      encrypted_private_key TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      action TEXT NOT NULL,
      actor_id TEXT,
      actor_name TEXT,
      actor_role TEXT,
      patient_id TEXT,
      record_id TEXT,
      result TEXT,
      tx_hash TEXT,
      details TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_audit_patient ON audit_events(patient_id);
  `);

  // Migrate existing databases to include doctor_address and status columns if missing
  try {
    const cols = db.prepare('PRAGMA table_info(access_permissions)').all().map((c) => c.name);
    if (!cols.includes('doctor_address')) {
      db.exec('ALTER TABLE access_permissions ADD COLUMN doctor_address TEXT;');
    }
    if (!cols.includes('status')) {
      db.exec("ALTER TABLE access_permissions ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE';");
    }
  } catch {}

  // Migrate users table to include authentication & account security columns if missing
  try {
    const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
    if (!userCols.includes('email')) {
      db.exec('ALTER TABLE users ADD COLUMN email TEXT;');
    }
    if (!userCols.includes('password_hash')) {
      db.exec('ALTER TABLE users ADD COLUMN password_hash TEXT;');
    }
    if (!userCols.includes('email_verified')) {
      db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;');
    }
    if (!userCols.includes('account_status')) {
      db.exec("ALTER TABLE users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'ACTIVE';");
    }
    if (!userCols.includes('failed_login_attempts')) {
      db.exec('ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0;');
    }
    if (!userCols.includes('locked_until')) {
      db.exec('ALTER TABLE users ADD COLUMN locked_until TEXT;');
    }
    if (!userCols.includes('last_login_at')) {
      db.exec('ALTER TABLE users ADD COLUMN last_login_at TEXT;');
    }
    if (!userCols.includes('updated_at')) {
      db.exec('ALTER TABLE users ADD COLUMN updated_at TEXT;');
    }
    if (!userCols.includes('doctor_id')) {
      db.exec('ALTER TABLE users ADD COLUMN doctor_id TEXT;');
    }
  } catch {}

  // Create unique index on non-null email addresses (case-insensitive)
  try {
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_unique_email
      ON users(lower(email))
      WHERE email IS NOT NULL AND email != '';
    `);
  } catch {}

  // Create unique index on non-null doctor_id (case-insensitive)
  try {
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_doctor_id
      ON users(upper(doctor_id))
      WHERE doctor_id IS NOT NULL AND doctor_id != '';
    `);
  } catch {}

  // Safe backfill: Assign unique Doctor ID to any existing doctors missing one
  try {
    const existingDoctors = db.prepare("SELECT id FROM users WHERE role = 'DOCTOR' AND (doctor_id IS NULL OR doctor_id = '')").all();
    if (existingDoctors.length > 0) {
      const crypto = require('crypto');
      for (const doc of existingDoctors) {
        let generatedId;
        let collision = true;
        while (collision) {
          generatedId = 'DOC-' + crypto.randomBytes(3).toString('hex').toUpperCase();
          const check = db.prepare('SELECT id FROM users WHERE upper(doctor_id) = ?').get(generatedId);
          if (!check) collision = false;
        }
        db.prepare('UPDATE users SET doctor_id = ? WHERE id = ?').run(generatedId, doc.id);
      }
    }
  } catch {}

  // Create persistent sessions table (stores SHA-256 token_hash, NEVER raw token)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        last_activity_at TEXT NOT NULL,
        ip_address TEXT,
        user_agent TEXT,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
    `);
  } catch {}

  // Create password reset tokens table (stores SHA-256 token_hash, single-use)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_reset_user ON password_reset_tokens(user_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_reset_token_hash ON password_reset_tokens(token_hash);
    `);
  } catch {}

  // Safe migration for duplicate wallet addresses:
  // Deduplicate colliding wallets by retaining the earliest registered user and clearing others to NULL.
  try {
    const duplicateRows = db.prepare(`
      SELECT lower(wallet_address) as wallet, COUNT(*) as cnt
      FROM users
      WHERE wallet_address IS NOT NULL AND wallet_address != ''
      GROUP BY lower(wallet_address)
      HAVING cnt > 1
    `).all();

    for (const dup of duplicateRows) {
      const usersWithWallet = db.prepare(`
        SELECT id, created_at FROM users
        WHERE lower(wallet_address) = ?
        ORDER BY created_at ASC
      `).all(dup.wallet);

      if (usersWithWallet.length > 1) {
        const keepId = usersWithWallet[0].id;
        db.prepare('UPDATE users SET wallet_address = NULL WHERE lower(wallet_address) = ? AND id != ?')
          .run(dup.wallet, keepId);
      }
    }
  } catch {}

  // Create partial unique index on non-null wallet addresses to strictly prevent future collisions
  try {
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_unique_wallet
      ON users(lower(wallet_address))
      WHERE wallet_address IS NOT NULL AND wallet_address != '';
    `);
  } catch {}

  // A durable intent is separate from published records and permissions.
  db.exec(`
    CREATE TABLE IF NOT EXISTS storage_uploads (
      id TEXT PRIMARY KEY, provider TEXT NOT NULL, cid TEXT,
      started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      confirmed INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS uploads_by_cid ON storage_uploads(cid);
    CREATE TRIGGER IF NOT EXISTS confirm_storage_upload AFTER INSERT ON records
      BEGIN
        UPDATE storage_uploads SET confirmed=1 WHERE cid=NEW.cid;
      END;

    CREATE TABLE IF NOT EXISTS chain_operations (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      patient TEXT NOT NULL, target TEXT NOT NULL,
      method TEXT NOT NULL, chain_id INTEGER NOT NULL, contract TEXT NOT NULL,
      start_block INTEGER NOT NULL, anchor TEXT NOT NULL, nonce INTEGER,
      status TEXT NOT NULL DEFAULT 'prepared', tx_hash TEXT UNIQUE,
      block_number INTEGER, block_hash TEXT, record_id TEXT,
      payload TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_open_consent ON chain_operations(patient_id, provider_id)
      WHERE status IN ('prepared','pending');
    CREATE INDEX IF NOT EXISTS chain_by_patient ON chain_operations(patient_id, status);
  `);
  dbInstance = db;
  return dbInstance;
}

// Reset database tables (used for test isolation)
function resetDatabase() {
  const db = getDb();
  db.exec(`
    DELETE FROM audit_events;
    DELETE FROM dev_private_keys;
    DELETE FROM public_keys;
    DELETE FROM access_permissions;
    DELETE FROM records;
    DELETE FROM password_reset_tokens;
    DELETE FROM sessions;
    DELETE FROM users;
  `);
}

module.exports = {
  getDb,
  resetDatabase,
  resolveDbPath,
};
