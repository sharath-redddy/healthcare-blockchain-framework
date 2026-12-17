// Read-only RPC connection. The in-memory simulator is an explicit opt-in.
const {
  RPC_URL,
  CHAIN_ID, runtimeHash,
  CONTRACT_ADDRESS,
  HEALTHCARE_RECORDS_ABI,
  isBlockchainConfigured,
} = require('../../constants/blockchain');

let ethers;
try {
  // eslint-disable-next-line global-require
  ethers = require('ethers');
} catch {
  ethers = null; // not installed yet — see backend/package.json
}

const { randomUUID } = require('crypto');
const { getDb } = require('../../database/db');

let cachedProvider = null;

let cachedContract = null;

let mockModeEnabled = process.env.ENABLE_MOCK_BLOCKCHAIN === 'true';
const mockAccess = new Map(); // "patientAddr:providerAddr" -> boolean
const mockRecords = new Map(); // recordId -> { id, patient, cid, timestamp }
let mockRecordCounter = 0;

function enableMockMode() {
  mockModeEnabled = true;
}

function disableMockMode() {
  mockModeEnabled = false;
  mockAccess.clear();
  mockRecords.clear();
  mockRecordCounter = 0;
  try {
    const db = getDb();
    db.prepare("DELETE FROM access_permissions WHERE tx_hash IS NULL OR tx_hash LIKE '0xmock-%'").run();
  } catch {}
}

function isMockMode() {
  return mockModeEnabled || process.env.ENABLE_MOCK_BLOCKCHAIN === 'true';
}

function setMockAccess(patientAddress, providerAddress, granted) {
  const p = patientAddress.toLowerCase();
  const d = providerAddress.toLowerCase();
  const key = `${p}:${d}`;
  mockAccess.set(key, Boolean(granted));
  try {
    const db = getDb();
    const stmt = db.prepare(`
      INSERT INTO access_permissions (id, patient_address, provider_address, doctor_address, is_granted, status, tx_hash, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(patient_address, provider_address) DO UPDATE SET
        doctor_address = excluded.doctor_address,
        is_granted = excluded.is_granted,
        status = excluded.status,
        updated_at = excluded.updated_at
    `);
    stmt.run(randomUUID(), p, d, d, granted ? 1 : 0, granted ? 'ACTIVE' : 'REVOKED', null, new Date().toISOString());
  } catch {}
}

function assertReady() {
  if (isMockMode()) return;
  if (!ethers) {
    throw new Error(
      "Blockchain features require 'ethers' to be installed. Run 'npm install' in backend/."
    );
  }
  if (!isBlockchainConfigured()) {
    throw new Error(
      'Blockchain is not configured. Set RPC_URL, CHAIN_ID and CONTRACT_ADDRESS in ' +
        'backend/.env for local Hardhat. See README.md.'
    );
  }
}

function getProvider() {
  assertReady();
  if (!cachedProvider) {
    cachedProvider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID, { cacheTimeout: -1 });
  }
  return cachedProvider;
}

async function checkNetwork() {
  const rpc = getProvider();
  const [id, code] = await Promise.all([
    rpc.send('eth_chainId', []), rpc.getCode(CONTRACT_ADDRESS),
  ]);
  if (Number(id) !== CHAIN_ID || ethers.keccak256(code) !== runtimeHash) {
    throw new Error('Unexpected chain or contract code.');
  }
  return rpc;
}

function getContract() {
  assertReady();
  if (!cachedContract) {
    cachedContract = new ethers.Contract(CONTRACT_ADDRESS, HEALTHCARE_RECORDS_ABI, getProvider());
  }
  return cachedContract;
}

async function addRecordOnChain(cid, patientAddress = '0x0000000000000000000000000000000000000001') {
  if (isMockMode()) {
    mockRecordCounter++;
    const recordId = mockRecordCounter;
    mockRecords.set(recordId, {
      id: recordId,
      patient: patientAddress,
      cid,
      timestamp: Math.floor(Date.now() / 1000),
    });
    return { txHash: `0xmock-tx-record-${recordId}-${Date.now().toString(16)}`, recordId };
  }
  assertReady();
  throw new Error('A patient-signed transaction is required.');
}

async function grantAccessOnChain(providerAddress, patientAddress = null) {
  if (isMockMode()) {
    if (patientAddress) {
      setMockAccess(patientAddress, providerAddress, true);
    }
    return { txHash: `0xmock-tx-grant-${Date.now().toString(16)}` };
  }
  assertReady();
  throw new Error('A patient-signed transaction is required.');
}

async function revokeAccessOnChain(providerAddress, patientAddress = null) {
  if (isMockMode()) {
    if (patientAddress) {
      setMockAccess(patientAddress, providerAddress, false);
    }
    return { txHash: `0xmock-tx-revoke-${Date.now().toString(16)}` };
  }
  assertReady();
  throw new Error('A patient-signed transaction is required.');
}

async function hasAccessOnChain(patientAddress, providerAddress) {
  if (isMockMode()) {
    const p = patientAddress.toLowerCase();
    const d = providerAddress.toLowerCase();
    const key = `${p}:${d}`;
    if (mockAccess.has(key)) {
      return mockAccess.get(key) === true;
    }
    try {
      const db = getDb();
      const row = db.prepare(
        "SELECT is_granted, status FROM access_permissions WHERE patient_address = ? AND (provider_address = ? OR doctor_address = ?) AND status = 'ACTIVE' AND is_granted = 1 AND (tx_hash IS NULL OR tx_hash LIKE '0xmock-%')"
      ).get(p, d, d);
      if (row) {
        const granted = row.status === 'ACTIVE' && row.is_granted === 1;
        mockAccess.set(key, granted);
        return granted;
      }
    } catch {}
    return false;
  }
  await checkNetwork();
  const contract = getContract();
  const op = getDb().prepare(`SELECT o.block_number, o.block_hash FROM chain_operations o
    JOIN access_permissions a ON a.tx_hash=o.tx_hash
    JOIN users p ON p.id=o.patient_id AND lower(p.wallet_address)=o.patient
    JOIN users d ON d.id=o.provider_id AND lower(d.wallet_address)=o.target
    WHERE o.method='grantAccess' AND o.status='confirmed' AND o.patient=? AND o.target=?
      AND o.contract=? AND o.chain_id=? AND a.status='ACTIVE' AND a.is_granted=1`)
    .get(patientAddress.toLowerCase(), providerAddress.toLowerCase(), CONTRACT_ADDRESS, CHAIN_ID);
  if (!op || (await getProvider().getBlock(op.block_number))?.hash !== op.block_hash) return false;
  return contract.hasAccess(patientAddress, providerAddress);
}

async function getRoleOnChain(address) {
  if (isMockMode()) return 1;
  await checkNetwork();
  const contract = getContract();
  const role = await contract.getRole(address);
  return Number(role); // 0 None, 1 Patient, 2 Doctor, 3 Hospital
}

async function getRecordOnChain(recordId) {
  if (isMockMode()) {
    const r = mockRecords.get(Number(recordId));
    if (!r) throw new Error('Record does not exist');
    return r;
  }
  await checkNetwork();
  const contract = getContract();
  const [id, patient, cid, timestamp] = await contract.getRecord(recordId);
  return { id: Number(id), patient, cid, timestamp: Number(timestamp) };
}

async function getPatientRecordIdsOnChain(patientAddress) {
  if (mockModeEnabled) {
    const ids = [];
    mockRecords.forEach((r, id) => {
      if (r.patient.toLowerCase() === patientAddress.toLowerCase()) {
        ids.push(id);
      }
    });
    return ids;
  }
  await checkNetwork();
  const contract = getContract();
  const ids = await contract.getPatientRecordIds(patientAddress);
  return ids.map((n) => Number(n));
}

// Test-only: lets isolated test scenarios force fresh provider/wallet/contract instances.
function _resetForTests() {
  cachedProvider = null;

  cachedContract = null;
  disableMockMode();
}

module.exports = {
  isBlockchainConfigured,
  checkNetwork,
  getProvider,
  getContract,
  addRecordOnChain,
  grantAccessOnChain,
  revokeAccessOnChain,
  hasAccessOnChain,
  getRoleOnChain,
  getRecordOnChain,
  getPatientRecordIdsOnChain,
  enableMockMode,
  disableMockMode,
  isMockMode,
  setMockAccess,
  _resetForTests,
};
