// All writes are confined to a fresh temp directory and generated loopback databases.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const directory = fs.mkdtempSync(path.join(tmpdir(), 'database-fixture-'));
const file = path.join(directory, 'source.sqlite');
Object.assign(process.env, { NODE_ENV: 'test', DB_PATH: file, ISOLATED_TEST: '1',
  MASTER_ENCRYPTION_KEY: randomBytes(32).toString('hex'), LEGACY_MASTER_ENCRYPTION_KEY: '' });
delete process.env.DATABASE_URL;
delete process.env.TEST_DATABASE_URL;
const { openSqlite, selectedUrl } = require('../database/db');
const { connectionConfig, openPostgres } = require('../database/postgres');
const { migrate, transaction } = require('../database/migrate');
const { snapshot, fingerprints, transfer } = require('../database/transfer');
const { fixture } = require('./postgresFixture');
const { encryptMedicalFile } = require('../services/crypto/aesService');
const { hashToken } = require('../services/authService');
const { verifyStoredKeys } = require('../services/crypto/keyManager');
const token = randomBytes(32).toString('hex');
const encrypted = encryptMedicalFile(Buffer.from('synthetic phase five'));
const now = new Date().toISOString();
const pgTest = process.env.PG_TEST_ADMIN ? test : test.skip;
const digest = filename => createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
after(() => fs.rmSync(directory, { recursive: true, force: true }));

function seed(db) {
  const wrapped = encrypted.wrappedFileKey;
  db.prepare("INSERT INTO users(id,name,role,created_at,wallet_address) VALUES('p','Synthetic','PATIENT',?,'wallet')").run(now);
  db.prepare("INSERT INTO sessions VALUES('s','p',?,?,?,?,NULL,NULL)").run(hashToken(token), now,
    new Date(Date.now() + 3600000).toISOString(), now);
  db.prepare("INSERT INTO password_reset_tokens VALUES('t','p',?,?,0,?)").run(hashToken('fixture'), now, now);
  db.exec("INSERT INTO storage_uploads(id,provider,cid) VALUES('u','mock','cid')");
  db.prepare(`INSERT INTO records(id,patient_id,cid,ipfs_mode,wrapped_file_key,uploaded_at,created_at)
    VALUES('r','p','cid','mock',?,?,?)`).run(wrapped, now, now);
  db.prepare("INSERT INTO public_keys VALUES('p','synthetic',?)").run(now);
  db.prepare("INSERT INTO dev_private_keys VALUES('p',?,?)").run(wrapped, now);
  db.prepare("INSERT INTO audit_events(id,timestamp,action) VALUES('a',?,'RECORD_CREATED')").run(now);
  db.prepare("INSERT INTO access_permissions(id,patient_address,provider_address,updated_at) VALUES('g','wallet','doc',?)").run(now);
  db.prepare(`INSERT INTO chain_operations(id,patient_id,patient,target,method,chain_id,contract,start_block,anchor,payload)
    VALUES ('pending','p','wallet','other','addRecord',31337,'test',1,'test',?)`).run(JSON.stringify({ wrappedFileKey: wrapped }));
  assert.equal(db.prepare('SELECT confirmed FROM storage_uploads').get().confirmed, 1);
}

function checkTransactions(db) {
  const before = fingerprints(db);
  migrate(db);
  migrate(db);
  assert.deepEqual(fingerprints(db), before);
  assert.equal(db.prepare('SELECT count(*) n FROM schema_migrations').get().n, 1);
  assert.throws(() => transaction(db, () => {
    db.exec("UPDATE access_permissions SET status='REVOKED'");
    db.exec("INSERT INTO sessions VALUES ('bad','unknown','bad','x','x','x',NULL,NULL)");
  }));
  assert.deepEqual(fingerprints(db), before);
  assert.throws(() => db.exec("INSERT INTO users(id,name,role,created_at,wallet_address) VALUES('q','Q','PATIENT','x','WALLET')"));
  assert.throws(() => db.exec("INSERT INTO access_permissions(id,patient_address,provider_address,updated_at) VALUES('g2','wallet','doc','now')"));
  verifyStoredKeys(db);
}

function childEnv(url, filename) {
  const env = { ...process.env, DB_PATH: filename, TEST_DATABASE_URL: url || '',
    FIXTURE_TOKEN: token, FIXTURE_BYTES: encrypted.encryptedPayload.toString('base64') };
  delete env.PG_TEST_ADMIN;
  delete env.PGPASSWORD;
  return env;
}

async function processes(db, url, filename) {
  const env = childEnv(url, filename);
  const child = code => promisify(execFile)(process.execPath, ['-e', code], { cwd: __dirname, env });
  const setup = `
    const db = require('../database/db').getDb();
    const { transaction } = require('../database/migrate');
    const assert = require('node:assert/strict');
    assert.equal(db.dialect, process.env.TEST_DATABASE_URL ? 'postgres' : 'sqlite');
  `;
  await Promise.all([0, 1, 2].map(() => child(setup + `
    for (let i=0;i<5;i++) transaction(db, () => {
      const n = db.prepare("SELECT failed_login_attempts n FROM users WHERE id='p'").get().n;
      db.prepare("UPDATE users SET failed_login_attempts=? WHERE id='p'").run(n+1);
    });
  `)));
  assert.equal(db.prepare('SELECT failed_login_attempts n FROM users').get().n, 15);
  const validate = setup + `
    const { validateSession } = require('../services/authService');
    const { decryptMedicalFile } = require('../services/crypto/aesService');
    const { wrapped_file_key } = db.prepare('SELECT wrapped_file_key FROM records').get();
    const data = decryptMedicalFile(Buffer.from(process.env.FIXTURE_BYTES, 'base64'), wrapped_file_key);
    assert.equal(data.toString(),'synthetic phase five');
  `;
  await child(validate + "assert.equal(validateSession(process.env.FIXTURE_TOKEN).id,'p')");
  db.exec("UPDATE sessions SET expires_at='2000-01-01T00:00:00Z'");
  await child(validate + 'assert.equal(validateSession(process.env.FIXTURE_TOKEN),null)');
  assert.equal(db.prepare('SELECT count(*) n FROM sessions').get().n, 0);
}

test('hosted mode fails closed, remote TLS is mandatory, pool and timeouts are bounded', () => {
  assert.equal(selectedUrl({}), null);
  for (const env of [{ NODE_ENV: 'production' }, { RENDER: 'true' }, { DATABASE_URL: '' },
    { DB_PROVIDER: 'postgres' }, { DATABASE_URL: 'invalid' }]) assert.throws(() => selectedUrl(env));
  const url = 'postgresql://fixture:' + randomBytes(10).toString('hex') + '@example.invalid/test';
  assert.throws(() => connectionConfig(url + '?sslmode=disable'));
  const config = connectionConfig(url + '?sslmode=require&channel_binding=require');
  assert.equal(config.ssl.rejectUnauthorized, true);
  assert.equal(config.max, 1);
  assert.ok(config.connectionTimeoutMillis > 0 && config.query_timeout > 0);
  assert.throws(() => selectedUrl({ NODE_ENV: 'test', TEST_DATABASE_URL: url }));
});

test('SQLite legacy collision rolls back DDL and preserves both owners', () => {
  const db = openSqlite(':memory:');
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,role TEXT,wallet_address TEXT,created_at TEXT);
    INSERT INTO users VALUES ('a','a','PATIENT','wallet','x'),('b','b','PATIENT','Wallet','x')`);
  assert.throws(() => migrate(db));
  assert.equal(db.prepare('SELECT count(wallet_address) n FROM users').get().n, 2);
  assert.equal(db.prepare('PRAGMA table_info(users)').all().length, 5);
  db.exec("UPDATE users SET wallet_address='distinct',role='DOCTOR' WHERE id='b'");
  migrate(db);
  assert.match(db.prepare("SELECT doctor_id FROM users WHERE id='b'").get().doctor_id, /^DOC-[A-F0-9]{6}$/);
  db.close();
});

let copy;
test('SQLite migration, constraints, atomicity, consistent backup, restore, competing writers and restart', async () => {
  const db = openSqlite(file);
  migrate(db);
  seed(db);
  checkTransactions(db);
  copy = await snapshot(file, directory);
  const inventory = transfer(copy);
  assert.equal(Object.keys(inventory).length, 10);
  assert.ok(Object.values(inventory).every(n => n === 1));
  const restored = path.join(directory, 'restored.sqlite');
  fs.copyFileSync(copy, restored);
  const fresh = openSqlite(restored);
  assert.deepEqual(fingerprints(fresh), fingerprints(db));
  await processes(fresh, null, restored);
  fresh.close();
  db.close();
});

pgTest('PostgreSQL transactional import, all-table equality, nonempty refusal, concurrency and restart', () =>
  fixture(async url => {
    const initial = digest(copy);
    assert.deepEqual(transfer(copy, url), transfer(copy));
    assert.equal(digest(copy), initial);
    const db = openPostgres(url);
    checkTransactions(db);
    assert.throws(() => transfer(copy, url), /empty/);
    assert.equal(db.prepare('SELECT count(*) n FROM records').get().n, 1);
    await processes(db, url, ':memory:');
    db.close();
  }));

pgTest('partial import failure rolls back schema and data', () => fixture(async url => {
  const bad = path.join(directory, 'bad.sqlite');
  fs.copyFileSync(copy, bad);
  const db = openSqlite(bad);
  db.exec('ALTER TABLE storage_uploads ADD COLUMN unexpected TEXT');
  db.close();
  assert.throws(() => transfer(bad, url), /Incompatible/);
  const target = openPostgres(url);
  assert.equal(target.prepare("SELECT count(*) n FROM information_schema.tables WHERE table_schema=current_schema()").get().n, 0);
  target.close();
}));

pgTest('PostgreSQL pg_dump and pg_restore into separate fresh database', () => fixture(async url => {
  transfer(copy, url);
  const archive = path.join(directory, 'backup.dump');
  const config = connectionConfig(url);
  const env = { ...process.env, PGHOST: config.host, PGPORT: String(config.port), PGUSER: config.user,
    PGPASSWORD: config.password, PGDATABASE: config.database, PGSSLMODE: config.ssl ? 'verify-full' : 'disable' };
  execFileSync('pg_dump', ['--format=custom','--file',archive], { env });
  await fixture(async restored => {
    env.PGDATABASE = connectionConfig(restored).database;
    execFileSync('pg_restore', ['--single-transaction','--no-owner','--no-acl','--dbname',env.PGDATABASE,archive], { env });
    const a = openPostgres(url), b = openPostgres(restored);
    migrate(b);
    assert.deepEqual(fingerprints(a), fingerprints(b));
    verifyStoredKeys(b);
    a.close();
    b.close();
  });
}));
