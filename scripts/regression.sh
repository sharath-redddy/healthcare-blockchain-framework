#!/usr/bin/env bash
# Run only in a disposable checkout. Original suites share loopback ports.
set -euo pipefail
: "${PG_TEST_ADMIN:?Provide the isolated PostgreSQL maintenance URL}"
unset DATABASE_URL TEST_DATABASE_URL RENDER FIXTURE_CHAIN_ID INTEGRATION_KUBO
unset PINATA_JWT PRIVATE_KEY ARBITRUM_SEPOLIA_DEPLOYER_KEY MASTER_ENCRYPTION_KEY LEGACY_MASTER_ENCRYPTION_KEY
unset CONTRACT_ADDRESS DEPLOYMENT_TX_HASH RPC_URL ADMIN_BOOTSTRAP_TOKEN ENABLE_MOCK_BLOCKCHAIN
export ISOLATED_TEST=1 HARDHAT_NETWORK=hardhat CHAIN_ID=31337
(
  cd backend
  npm test
  npm run test:storage
  npm run test:db
  for test in verifySqlitePersistence verifyAccessScopingAndAdmin realIpfsAndWallet.test; do
    NODE_ENV=test DB_PATH=:memory: node "src/tests/$test.js"
  done
)
(
  cd blockchain
  npm test
  npm run test:integration
  INTEGRATION_KUBO=true npm run test:integration
  npm run test:storage
  npm run test:finality
)
(cd backend && INTEGRATION_KUBO=true npm run test:pg)
