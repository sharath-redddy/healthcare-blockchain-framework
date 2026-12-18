const { workerData: { config, port } } = require('node:worker_threads');
const { Pool, types } = require('pg');
types.setTypeParser(20, value => {
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : value;
});
const pool = new Pool(config);
pool.on('error', () => console.warn('Idle PostgreSQL connection closed.'));
let client;
let failed = false;

function release(destroy) {
  if (client) {
    client.release(destroy);
    client = undefined;
  }
}

async function execute(sql, params, exec) {
  if (sql === null) {
    release(true);
    await pool.end();
    return {};
  }
  if (sql === 'BEGIN IMMEDIATE') {
    if (client || failed) throw new Error();
    client = await pool.connect();
    client.on('error', onError);
    try {
      // Transaction-local settings and locks work through Neon transaction pooling.
      await client.query("BEGIN; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='12s'; SET LOCAL idle_in_transaction_session_timeout='30s'; SELECT pg_advisory_xact_lock(29487451)");
      return {};
    } catch (error) {
      release(true);
      throw error;
    }
  }
  if (sql === 'ROLLBACK' || sql === 'COMMIT') {
    if (!client) {
      if (sql === 'COMMIT') throw new Error();
      failed = false;
      return {};
    }
    try {
      if (failed && sql === 'COMMIT') throw new Error();
      const result = await client.query(sql);
      if (result.command !== sql) throw new Error();
      client.off('error', onError);
      release(false);
      failed = false;
      return {};
    } catch (err) {
      release(true);
      throw err;
    }
  }
  if (failed) throw new Error();
  const result = await (client || pool).query(sql, params);
  return exec ? {} : { rows: result.rows, changes: result.rowCount };
}

function onError() { failed = true; }
port.on('message', async ({ sql, params, signal, exec }) => {
  try {
    port.postMessage(await execute(sql, params, exec));
  } catch (error) {
    if (client) failed = true;
    // Server messages and constraint details can contain patient data.
    port.postMessage({ error: error.code || 'DATABASE_ERROR' });
  } finally {
    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0);
  }
});
