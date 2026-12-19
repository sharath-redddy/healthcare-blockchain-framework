// Render-only entry point. Local npm start retains the existing API.
const fs = require('node:fs');
const path = require('node:path');
const { settings, site, dist } = require('./hosted');

// Log only fixed stage names and allowlisted codes. Provider errors can contain secrets.
let stage = 'hosted settings';
async function start() {
  process.env.ALLOWED_ORIGINS = settings(process.env);
  stage = 'dependencies';
  const chain = require('./services/blockchain/blockchainService');
  const storage = require('./services/ipfs/ipfsService');
  const { getMasterKey, verifyStoredKeys } = require('./services/crypto/keyManager');
  stage = 'frontend contract';
  if (fs.readFileSync(path.join(dist, 'deployed-contract'), 'utf8') !== process.env.CONTRACT_ADDRESS) throw new Error();
  stage = 'Pinata configuration';
  if (storage.checkConfig() !== 'pinata') throw new Error();
  stage = 'chain configuration';
  if (!chain.isBlockchainConfigured()) throw new Error();
  stage = 'master key';
  getMasterKey();
  stage = 'static files';
  const frontend = site(process.env.REGISTRATION_CODE);
  stage = 'Arbitrum verification';
  await chain.checkNetwork();
  stage = 'PostgreSQL connection and migrations';
  const db = require('./database/db').getDb();
  stage = 'stored key verification';
  verifyStoredKeys(db);
  stage = 'HTTP server';
  const server = require('./server').createServer({ site: frontend });
  server.listen(Number(process.env.PORT), '0.0.0.0', () => console.log('Academic service ready.'));
  require('./services/blockchain/operations').recover().catch(() => console.warn('Check pending operations.'));
  process.once('SIGTERM', () => server.close(() => {
    require('./database/db').closeDb();
    process.exit(0);
  }));
}
start().catch(error => {
  const codes = ['ETIMEDOUT', 'ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET', 'NETWORK_ERROR',
    'TIMEOUT', 'BAD_DATA', 'SERVER_ERROR', 'MODULE_NOT_FOUND', '28P01', '42P01', '42501'];
  const code = codes.includes(error?.code) ? error.code : 'failed';
  const status = error?.response?.statusCode;
  const suffix = Number.isInteger(status) && status >= 400 && status <= 599 ? ' HTTP ' + status : '';
  console.error('Startup blocked at ' + stage + ' (' + code + suffix + ').');
  process.exit(1);
});
