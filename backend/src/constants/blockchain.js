// The application only reads from RPC. Signatures stay in the user's wallet.
const { abi: HEALTHCARE_RECORDS_ABI, runtimeHash } = require('./contract.json');
const RPC_URL = process.env.RPC_URL || '';
const CHAIN_ID = Number(process.env.CHAIN_ID || 31337);
const CONTRACT_ADDRESS = (process.env.CONTRACT_ADDRESS || '').toLowerCase();

function isPlausibleAddress(value) {
  return typeof value === 'string' && /^0x[a-fA-F0-9]{40}$/.test(value);
}

function isBlockchainConfigured() {
  return Boolean(RPC_URL && isPlausibleAddress(CONTRACT_ADDRESS) && CHAIN_ID === 31337);
}

module.exports = {
  RPC_URL,
  runtimeHash,
  CHAIN_ID,
  CONTRACT_ADDRESS,
  HEALTHCARE_RECORDS_ABI,
  isPlausibleAddress,
  isBlockchainConfigured,
};
