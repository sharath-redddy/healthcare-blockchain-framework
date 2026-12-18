// Load environment variables from .env if present
const fs = require('fs');
const path = require('path');
const envPath = path.join(__dirname, '../.env');
if (!process.env.ISOLATED_TEST && fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#')) {
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx !== -1) {
        const key = trimmed.slice(0, eqIdx).trim();
        const val = trimmed.slice(eqIdx + 1).trim();
        if (!process.env[key] && val) {
          process.env[key] = val;
        }
      }
    }
  }
}

const { createServer } = require('./server');

const PORT = process.env.PORT || 4000;

require('./services/crypto/keyManager').verifyStoredKeys();
require('./services/ipfs/ipfsService').checkConfig();
const server = createServer();
require('./services/blockchain/operations').recover().catch(() => {
  console.warn('Chain recovery deferred. Recheck pending operations in the patient portal.');
});
const host = process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1';
server.listen(PORT, host, () => {
  console.log(`Healthcare backend listening on http://localhost:${PORT}`);
  console.log('Module 2: User & Role Management endpoints:');
  console.log('  GET  /api/roles   - list supported roles');
  console.log('  POST /api/users   - register a user with a role');
  console.log('  GET  /api/users   - list registered users (persistent SQLite storage)');
});
