const { transfer, snapshot } = require('../database/transfer');
const { getDb, closeDb } = require('../database/db');

async function run([command, file, option, ...extra]) {
  if (extra.length) throw new Error();
  if (command === 'migrate' && !file) {
    try {
      const db = getDb();
      console.log(db.dialect, db.prepare('SELECT version, applied_at FROM schema_migrations').all());
    } finally { closeDb(); }
  } else if (command === 'backup' && file && option) {
    console.log('Verified private SQLite snapshot', await snapshot(file, option));
  } else if (command === 'copy' && file && !option) {
    console.log('Read-only source inventory', transfer(file));
  } else if (command === 'copy' && file && option === '--apply' && process.env.MIGRATION_DATABASE_URL) {
    console.log('Verified copy', transfer(file, process.env.MIGRATION_DATABASE_URL));
  } else throw new Error();
}
run(process.argv.slice(2)).catch(() => {
  console.error('Database operation failed. Check arguments, source integrity, keys and target configuration. See docs/database.md.');
  process.exitCode = 1;
});
