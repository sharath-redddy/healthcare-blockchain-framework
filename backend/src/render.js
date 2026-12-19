// Render-only entry point. Local npm start retains the existing API.
const fs = require('node:fs');
const path = require('node:path');
const { settings, site, dist } = require('./hosted');

async function start() {
  process.env.ALLOWED_ORIGINS = settings(process.env);
  const chain = require('./services/blockchain/blockchainService');
  const storage = require('./services/ipfs/ipfsService');
  const { getMasterKey, verifyStoredKeys } = require('./services/crypto/keyManager');
  if (fs.readFileSync(path.join(dist, 'deployed-contract'), 'utf8') !== process.env.CONTRACT_ADDRESS ||
      storage.checkConfig() !== 'pinata' || !chain.isBlockchainConfigured()) throw new Error();
  getMasterKey();
  const frontend = site(process.env.REGISTRATION_CODE);
  await chain.checkNetwork();
  verifyStoredKeys();
  const server = require('./server').createServer({ site: frontend });
  server.listen(Number(process.env.PORT), '0.0.0.0', () => console.log('Academic service ready.'));
  require('./services/blockchain/operations').recover().catch(() => console.warn('Check pending operations.'));
  process.once('SIGTERM', () => server.close(() => {
    require('./database/db').closeDb();
    process.exit(0);
  }));
}
start().catch(() => {
  console.error('Startup blocked. Check hosted configuration, finalized deployment, database and encryption key.');
  process.exit(1);
});
