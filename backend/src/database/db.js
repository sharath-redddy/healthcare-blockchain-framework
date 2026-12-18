const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const { migrate } = require('./migrate');
const { openPostgres, connectionConfig } = require('./postgres');

// CLI utilities and the HTTP server must select the same database.
const envPath = path.resolve(__dirname, '../../.env');
if (process.env.NODE_ENV !== 'test' && !process.env.ISOLATED_TEST && fs.existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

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

let dbInstance;

function selectedUrl(env = process.env) {
  if (env.RENDER !== 'true' && (env.NODE_ENV === 'test' || (env.NODE_ENV === 'development' && env.ISOLATED_TEST === '1'))) {
    if (!env.TEST_DATABASE_URL) return null;
    const config = connectionConfig(env.TEST_DATABASE_URL);
    if (!['127.0.0.1', 'localhost'].includes(config.host) || !/^phase5_[a-f0-9]{16,32}$/.test(config.database)) {
      throw new Error('Only isolated local PostgreSQL fixtures are allowed.');
    }
    return env.TEST_DATABASE_URL;
  }
  if (env.DATABASE_URL !== undefined) {
    connectionConfig(env.DATABASE_URL);
    return env.DATABASE_URL;
  }
  if (env.NODE_ENV === 'production' || env.RENDER === 'true' || env.DB_PROVIDER === 'postgres') {
    throw new Error('DATABASE_URL required for hosted storage.');
  }
  return null;
}

function openSqlite(filename) {
  if (filename !== ':memory:') fs.mkdirSync(path.dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.dialect = 'sqlite';
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  if (filename !== ':memory:') db.exec('PRAGMA journal_mode=WAL;');
  return db;
}

function getDb() {
  if (dbInstance) return dbInstance;
  const url = selectedUrl();
  const db = url ? openPostgres(url) : openSqlite(resolveDbPath());
  try {
    migrate(db);
    dbInstance = db;
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

function closeDb() {
  dbInstance?.close();
  dbInstance = undefined;
}

// Reset database tables (used for test isolation)
function resetDatabase() {
  if (process.env.NODE_ENV !== 'test' || process.env.RENDER === 'true' || resolveDbPath() !== ':memory:') throw new Error('Test reset disabled.');
  const db = getDb();
  db.exec(`
    DELETE FROM storage_uploads;
    DELETE FROM chain_operations;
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
  getDb, closeDb, selectedUrl, openSqlite,
  resetDatabase,
  resolveDbPath,
};
