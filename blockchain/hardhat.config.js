const path = require('node:path');
const fs = require('node:fs');
const env = path.join(__dirname, '.env');
if (!process.env.ISOLATED_TEST && fs.existsSync(env)) process.loadEnvFile(env);
require('@nomicfoundation/hardhat-toolbox');

// No signing material in Hardhat config. The explicit deploy command loads
// the dedicated disposable signer only after checking the chain.
module.exports = {
  solidity: '0.8.24',
  paths: { sources: './contracts', tests: './test', scripts: './scripts' },
  networks: {
    hardhat: process.env.ISOLATED_TEST === '1' && process.env.FIXTURE_CHAIN_ID === '421614'
      ? { chainId: 421614 } : {},
    arbitrumSepolia: {
      chainId: 421614, url: 'https://sepolia-rollup.arbitrum.io/rpc',
      accounts: [], timeout: 20000,
    },
  },
  etherscan: { apiKey: process.env.ETHERSCAN_API_KEY || '' },
};
