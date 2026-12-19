// Synthetic fixture for a hosted build. No live providers or supplied credentials.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { site, settings } = require('../hosted');
const secret = () => randomBytes(32).toString('hex');
const invite = secret();
const origin = 'https://fixture.onrender.com';
Object.assign(process.env, { NODE_ENV: 'test', ISOLATED_TEST: '1', DB_PATH: ':memory:',
  ALLOWED_ORIGINS: origin, IPFS_PROVIDER: 'mock', MASTER_ENCRYPTION_KEY: secret() });
for (const name of ['TEST_DATABASE_URL', 'DATABASE_URL', 'RENDER']) delete process.env[name];

test('only the intended hosted environment is accepted', () => {
  const config = {
    RENDER: 'true', RENDER_EXTERNAL_URL: origin, RENDER_GIT_BRANCH: 'enhancement/cloud-deployment',
    NODE_ENV: 'production', CHAIN_ID: '421614', CONTRACT_ADDRESS: '0x' + secret().slice(0, 40),
    DEPLOYMENT_TX_HASH: '0x' + secret(), IPFS_PROVIDER: 'pinata', PINATA_FREE_PLAN_CONFIRMED: 'true',
    ENABLE_MOCK_BLOCKCHAIN: 'false', MASTER_ENCRYPTION_KEY: secret(), REGISTRATION_CODE: invite,
    DATABASE_URL: 'postgresql://test:' + secret() + '@fixture.neon.tech/healthcare_demo?sslmode=require',
  };
  assert.equal(settings(config), origin);
  for (const override of [{ NODE_ENV: 'test' }, { RENDER_EXTERNAL_URL: 'http://fixture.onrender.com' },
    { RENDER_GIT_BRANCH: 'main' }, { ENABLE_MOCK_BLOCKCHAIN: 'true' }, { CHAIN_ID: '1' },
    { MASTER_ENCRYPTION_KEY: '' }, { REGISTRATION_CODE: '' }, { ADMIN_BOOTSTRAP_TOKEN: secret() },
    { IPFS_PROVIDER: 'mock' }, { PINATA_FREE_PLAN_CONFIRMED: 'false' }, { DATABASE_URL: '' },
    { DATABASE_URL: config.DATABASE_URL.replace('require', 'disable') }, { DB_PATH: ':memory:' }]) {
    assert.throws(() => settings({ ...config, ...override }));
  }
});

test('same-origin shell, static allowlist, invitation gate, authenticated session and secure cookie', async t => {
  const server = require('../server').createServer({ site: site(invite) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); process.env.NODE_ENV = 'test'; });
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (path, body, from = origin) => fetch(base + '/api/auth/' + path, {
    method: 'POST', headers: { Origin: from, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  for (const route of ['/', '/portal/doctor/login', '/patient/dashboard', '/reviewer.html', '/reviewer-offline.html']) {
    const r = await fetch(base + route);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.ok(!(await r.text()).includes(invite));
  }
  assert.equal(await (await fetch(base + '/healthz')).text(), 'ok');
  for (const path of ['/.env', '/src/render.js', '/deployed-contract', '/assets/private.map', '/package.json']) {
    assert.equal((await fetch(base + path)).status, 404);
  }
  assert.equal((await fetch(base + '/api/records')).status, 401);
  const user = { name: 'Synthetic', role: 'PATIENT', email: 'synthetic@example.invalid', password: 'Zp1!' + secret() };
  assert.equal((await post('bootstrap-admin', {})).status, 403);
  assert.equal((await post('register', user)).status, 403);
  assert.equal((await post('register', { ...user, invite }, 'https://example.invalid')).status, 403);
  assert.equal((await post('register', { ...user, invite })).status, 201);
  process.env.NODE_ENV = 'production';
  const login = await post('login', { email: user.email, password: user.password, expectedRole: 'PATIENT' });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie');
  for (const attribute of ['Secure', 'HttpOnly', 'SameSite=Lax']) assert.ok(cookie.includes(attribute));
  assert.equal((await fetch(base + '/api/auth/me', { headers: { Cookie: cookie.split(';')[0] } })).status, 200);
});
