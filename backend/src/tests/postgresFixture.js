// Accept only a loopback maintenance database. Never use DATABASE_URL for tests.
const { Client } = require('pg');
const { randomBytes } = require('node:crypto');
const { connectionConfig } = require('../database/postgres');

async function fixture(work) {
  const config = connectionConfig(process.env.PG_TEST_ADMIN);
  if (config.host !== '127.0.0.1' || config.database !== 'postgres') throw new Error('Local postgres admin required.');
  const admin = new Client(config);
  await admin.connect();
  const name = 'phase5_' + randomBytes(12).toString('hex');
  try {
    await admin.query('CREATE DATABASE ' + name);
    try {
      const url = new URL(process.env.PG_TEST_ADMIN);
      url.pathname = '/' + name;
      return await work(url.href);
    } finally {
      // Only the newly generated database created above can be dropped.
      await admin.query('DROP DATABASE ' + name + ' WITH (FORCE)');
    }
  } finally { await admin.end(); }
}
module.exports = { fixture };
