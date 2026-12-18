const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { fixture } = require('./postgresFixture');
const { testFiles } = require('./runAll');

async function run() {
  const suites = [...testFiles, 'phase2.test.js', 'phase4.test.js',
    'verifyAccessScopingAndAdmin.js', 'verifySqlitePersistence.js'];
  const integration = ['integration', 'storage', 'finality'];
  if (process.env.INTEGRATION_KUBO === 'true') integration.push('kubo');
  const failed = [];
  for (const name of [...suites, ...integration]) {
    await fixture(async url => {
      const chain = integration.includes(name);
      const args = chain ? ['scripts/integration.js'] : [path.join(__dirname, name)];
      if (name === 'finality') args.push('--finality');
      if (name === 'storage') args.push('--simulate-pinata');
      const env = { ...process.env, NODE_ENV: 'test', ISOLATED_TEST: '1',
        TEST_DATABASE_URL: url, DB_PATH: ':memory:', IPFS_PROVIDER: 'mock',
        MASTER_ENCRYPTION_KEY: '', LEGACY_MASTER_ENCRYPTION_KEY: '', ADMIN_BOOTSTRAP_TOKEN: '',
        RPC_URL: '', PRIVATE_KEY: '', CONTRACT_ADDRESS: '', ENABLE_MOCK_BLOCKCHAIN: 'false',
        INTEGRATION_KUBO: String(name === 'kubo') };
      delete env.DATABASE_URL;
      delete env.PG_TEST_ADMIN;
      delete env.PGPASSWORD;
      console.log('PostgreSQL fixture:', name);
      const result = spawnSync(process.execPath, args, {
        cwd: path.resolve(__dirname, chain ? '../../../blockchain' : '../..'),
        stdio: 'inherit', env, timeout: 180000,
      });
      if (result.status !== 0) failed.push(name);
    });
  }
  if (failed.length) throw new Error('Failed PostgreSQL fixtures: ' + failed.join(', '));
  console.log('PostgreSQL fixtures passed:', suites.length + integration.length);
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
