// Dedicated demo database only. Never copy or open SQLite here.
const { Client } = require('pg');
const { connectionConfig, openPostgres } = require('../database/postgres');
const { migrate } = require('../database/migrate');
const assert = require('node:assert/strict');

async function check() {
  const value = process.env.DATABASE_URL;
  const config = connectionConfig(value);
  assert.ok(!process.env.CI && config.ssl.rejectUnauthorized &&
    config.host.endsWith('.neon.tech') && config.database === 'healthcare_demo');
  assert.equal(process.env.CONFIRM_EMPTY_NEON_HOST, config.host);
  const client = new Client(config);
  client.on('error', () => { process.exitCode = 1; });
  try {
    await client.connect();
    assert.ok(client.connection.stream.encrypted && client.connection.stream.authorized);
    const inventory = await client.query(`SELECT current_database() AS name,
      (SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace) AS objects`);
    assert.equal(inventory.rows[0].name, config.database);
    assert.equal(Number(inventory.rows[0].objects), 0);
    console.log('Verified TLS and empty academic database.');
  } finally { await client.end(); }
  const db = openPostgres(value);
  let version;
  try {
    migrate(db);
    version = db.prepare('SELECT * FROM schema_migrations ORDER BY version').all();
    assert.ok(version.length);
  } finally { db.close(); }
  const second = openPostgres(value);
  try {
    assert.deepEqual(second.prepare('SELECT * FROM schema_migrations ORDER BY version').all(), version);
    migrate(second);
    assert.deepEqual(second.prepare('SELECT * FROM schema_migrations ORDER BY version').all(), version);
    assert.equal(second.prepare('SELECT count(*) AS n FROM users').get().n, 0);
    console.log('Schema version', version.length, 'verified after reconnect and migration replay.');
  } finally { second.close(); }
}
check().catch(() => {
  console.error('Neon verification incomplete. Check the dedicated host, empty database, TLS and schema status.');
  process.exitCode = 1;
});
