const fs = require('node:fs');
const path = require('node:path');
const { timingSafeEqual, createHash } = require('node:crypto');
const dist = path.resolve(__dirname, '../../frontend/dist');
const digest = value => createHash('sha256').update(value).digest();

function settings(env) {
  const origin = env.RENDER_EXTERNAL_URL;
  const database = require('./database/postgres').connectionConfig(env.DATABASE_URL);
  if (env.RENDER !== 'true' || env.NODE_ENV !== 'production' || env.ISOLATED_TEST ||
      env.RENDER_GIT_BRANCH !== 'enhancement/cloud-deployment' ||
      !/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(origin) ||
      !database.ssl.rejectUnauthorized || !database.host.endsWith('.neon.tech') ||
      database.database !== 'healthcare_demo' || env.NODE_TLS_REJECT_UNAUTHORIZED === '0' ||
      env.IPFS_PROVIDER !== 'pinata' || env.PINATA_FREE_PLAN_CONFIRMED !== 'true' ||
      env.ENABLE_MOCK_BLOCKCHAIN !== 'false' || env.CHAIN_ID !== '421614' ||
      !/^0x[\da-f]{40}$/i.test(env.CONTRACT_ADDRESS) || /^0x0+$/i.test(env.CONTRACT_ADDRESS) ||
      !/^0x[\da-f]{64}$/i.test(env.DEPLOYMENT_TX_HASH) || /^0x0+$/i.test(env.DEPLOYMENT_TX_HASH) ||
      !/^[\da-f]{64}$/i.test(env.MASTER_ENCRYPTION_KEY) || new Set(env.MASTER_ENCRYPTION_KEY).size < 8 ||
      !/^[a-zA-Z0-9_-]{32,128}$/.test(env.REGISTRATION_CODE) ||
      env.REGISTRATION_CODE === env.MASTER_ENCRYPTION_KEY ||
      env.ADMIN_BOOTSTRAP_TOKEN || env.ARBITRUM_SEPOLIA_DEPLOYER_KEY || env.PRIVATE_KEY ||
      env.MAX_UPLOAD_SIZE_BYTES || env.TEST_DATABASE_URL || env.DB_PATH) {
    throw new Error('Unsafe deployment configuration.');
  }
  return origin;
}

function site(invite) {
  const expected = digest(invite);
  const pages = new Map();
  function add(name, type) {
    pages.set('/' + name, { bytes: fs.readFileSync(path.join(dist, name)), type });
  }
  for (const file of ['index.html', 'reviewer.html', 'reviewer-offline.html']) add(file, 'text/html');
  for (const file of fs.readdirSync(path.join(dist, 'assets'))) {
    if (/^[\w-]+\.(js|css)$/.test(file)) {
      add('assets/' + file, file.endsWith('.js') ? 'text/javascript' : 'text/css');
    }
  }
  const spa = /^\/(?:portal\/(?:patient|doctor|admin)(?:\/(?:login|register))?|(?:patient|doctor|admin)\/dashboard)?$/;
  return {
    invited(code) {
      return typeof code === 'string' && timingSafeEqual(digest(code), expected);
    },
    serve(req, res, pathname) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; connect-src 'self'; img-src 'self' blob: data:; font-src 'self' https://fonts.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com");
      if (pathname.startsWith('/api/')) return false;
      if (!['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(405).end();
      } else if (pathname === '/healthz') {
        res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
      } else {
        const asset = pages.get(spa.test(pathname) ? '/index.html' : pathname);
        if (!asset) res.writeHead(404).end();
        else {
          if (pathname === '/reviewer-offline.html') {
            res.setHeader('Content-Disposition', 'attachment; filename="reviewer-offline.html"');
          }
          if (pathname.startsWith('/assets/')) res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
          res.writeHead(200, { 'Content-Type': asset.type + '; charset=utf-8', 'Content-Length': asset.bytes.length });
          res.end(req.method === 'HEAD' ? undefined : asset.bytes);
        }
      }
      return true;
    },
  };
}
module.exports = { settings, site, dist };
