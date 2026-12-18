// Only test networks. RPC is read-only and never receives a signing key.
const { abi: HEALTHCARE_RECORDS_ABI, runtimeHash, creationHash } = require('./contract.json');
const CHAIN_ID = Number(process.env.CHAIN_ID ?? 31337);
const ARBITRUM = CHAIN_ID === 421614;
const PUBLIC_RPC = 'https://sepolia-rollup.arbitrum.io/rpc';
const RPC_URL = process.env.RPC_URL || (ARBITRUM ? PUBLIC_RPC : '');
const CONTRACT_ADDRESS = (process.env.CONTRACT_ADDRESS || '').toLowerCase();
const DEPLOYMENT_HASH = (process.env.DEPLOYMENT_TX_HASH || '').toLowerCase();
const loopback = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(RPC_URL);
const simulation = ARBITRUM && loopback && process.env.ISOLATED_TEST === '1' && process.env.NODE_ENV !== 'production';

function isPlausibleAddress(value) {
  return typeof value === 'string' && /^0x[a-fA-F0-9]{40}$/.test(value);
}
function isBlockchainConfigured() {
  if (!isPlausibleAddress(CONTRACT_ADDRESS) || /^0x0+$/.test(CONTRACT_ADDRESS)) return false;
  if (CHAIN_ID === 31337) return loopback;
  return ARBITRUM && (RPC_URL === PUBLIC_RPC || simulation) && /^0x[a-f0-9]{64}$/.test(DEPLOYMENT_HASH);
}

module.exports = {
  RPC_URL, runtimeHash, creationHash, CHAIN_ID, ARBITRUM, simulation, DEPLOYMENT_HASH,
  CONTRACT_ADDRESS, HEALTHCARE_RECORDS_ABI, isPlausibleAddress, isBlockchainConfigured,
};
