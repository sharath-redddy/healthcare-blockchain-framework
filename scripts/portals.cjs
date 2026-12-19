// Smoke test real portal sessions against synthetic, in-memory accounts.
const { chromium } = require('playwright');
const { randomBytes } = require('node:crypto');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '../frontend');
delete process.env.TEST_DATABASE_URL;
delete process.env.DATABASE_URL;
Object.assign(process.env, {
  DB_PATH: ':memory:', NODE_ENV: 'test', IPFS_PROVIDER: 'mock', ENABLE_MOCK_BLOCKCHAIN: 'true',
  CHAIN_ID: '31337', ADMIN_BOOTSTRAP_TOKEN: randomBytes(32).toString('hex'),
  MASTER_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
});
const auth = require('../backend/src/services/authService');
const server = require('../backend/src/server').createServer();

async function run() {
  const password = 'Zz1!' + randomBytes(22).toString('hex');
  await new Promise(resolve => server.listen(4000, '127.0.0.1', resolve));
  const { preview } = await import('../frontend/node_modules/vite/dist/node/index.js');
  const site = await preview({ root, preview: { host: '127.0.0.1', port: 4173, strictPort: true } });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const role of ['patient', 'doctor', 'admin']) {
      const email = role + '@demo.invalid';
      const user = { name: 'Synthetic ' + role, email, password, role: role.toUpperCase() };
      if (role === 'admin') await auth.bootstrapAdmin({ ...user, bootstrapToken: process.env.ADMIN_BOOTSTRAP_TOKEN });
      else {
        const account = await auth.register(user);
        if (role === 'doctor') {
          assert.equal(require('../backend/src/routes/keyRoutes').generateKeysForUser(account.id).statusCode, 201);
        }
      }
      const page = await browser.newPage();
      await page.route('https://**/*', route => route.abort());
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('response', response => {
        if (response.status() >= 400 && !response.url().endsWith('/auth/me')) errors.push(response.status());
      });
      page.setDefaultTimeout(20000);
      await page.goto('http://localhost:4173/portal/' + role + '/login');
      await page.locator('input[type=email]').fill(email);
      await page.locator('input[type=password]').fill(password);
      await page.locator('button[type=submit]').click();
      await page.waitForURL('**/' + role + '/dashboard');
      await page.locator('.logout-btn').waitFor();
      await page.reload();
      await page.locator('.logout-btn').click();
      await page.waitForURL('http://localhost:4173/');
      assert.deepEqual(errors, []);
      console.log(role, 'portal sign-in, reload and sign-out passed');
      await page.close();
    }
  } finally {
    await browser.close();
    site.httpServer.close();
    server.close();
  }
}
run().catch(err => { console.error(err.message.slice(0, 300)); process.exit(1); });
