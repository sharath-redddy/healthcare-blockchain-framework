const { transaction } = require('../../database/migrate');
// HTTP accepts a transaction hash, never a client receipt. Only the configured
// node can supply evidence for a prepared, session-owned operation.
const { randomUUID } = require('node:crypto');
const { Interface, isHexString, zeroPadValue } = require('ethers');
const { getDb } = require('../../database/db');
const { CONTRACT_ADDRESS, CHAIN_ID, HEALTHCARE_RECORDS_ABI, RPC_URL, ARBITRUM, simulation } = require('../../constants/blockchain');
const chain = require('./blockchainService');
const users = require('../userService');
const records = require('../recordService');
const { auditService, AUDIT_ACTIONS } = require('../auditService');

const abi = new Interface(HEALTHCARE_RECORDS_ABI);
const events = { addRecord: 'RecordAdded', grantAccess: 'AccessGranted', revokeAccess: 'AccessRevoked' };
const roles = { PATIENT: 1, DOCTOR: 2, HOSPITAL_ADMIN: 3 };
const fail = (statusCode, error) => ({ statusCode, body: { error } });
const lower = address => address?.toLowerCase();
const open = op => ['prepared', 'pending'].includes(op.status);
const mismatch = () => fail(409, 'Transaction does not match this operation.');
const unavailable = () => fail(503, 'Blockchain verification unavailable.');

function mode() {
  if (chain.isMockMode()) return 'mock';
  if (CHAIN_ID === 31337 && !RPC_URL && !CONTRACT_ADDRESS) return 'offline';
  if (!chain.isBlockchainConfigured() || (ARBITRUM && process.env.ENABLE_MOCK_BLOCKCHAIN === 'true')) return 'unavailable';
  return ARBITRUM ? 'arbitrumSepolia' : 'hardhat';
}

function live() {
  return ['hardhat', 'arbitrumSepolia'].includes(mode());
}

// Only expose public links for verified journal entries from this deployment.
function explorer(txHash) {
  if (!ARBITRUM || simulation || !live() || !isHexString(txHash, 32)) return null;
  const row = getDb().prepare(`SELECT 1 FROM chain_operations WHERE tx_hash=? AND chain_id=?
    AND contract=? AND status='confirmed' AND block_hash IS NOT NULL`).get(txHash, CHAIN_ID, CONTRACT_ADDRESS);
  return row ? 'https://sepolia.arbiscan.io/tx/' + txHash : null;
}

async function config() {
  let selected = mode();
  if (ARBITRUM && live()) {
    try { await chain.checkNetwork(); }
    catch { selected = 'unavailable'; }
  }
  return { mode: selected, chainId: CHAIN_ID, contract: CONTRACT_ADDRESS };
}

function describe(op) {
  return {
    id: op.id, method: op.method, patient: op.patient, target: op.target,
    chainId: op.chain_id, contract: op.contract, status: op.status, txHash: op.tx_hash,
  };
}

function pending(op) {
  return { statusCode: 202, body: { operation: describe(op) } };
}

function get(id) {
  return getDb().prepare('SELECT * FROM chain_operations WHERE id = ?').get(id);
}

function list(patientId) {
  return getDb().prepare(`SELECT * FROM chain_operations
    WHERE patient_id = ? AND status IN ('prepared','pending') ORDER BY start_block, id`).all(patientId);
}

function identitiesMatch(op) {
  const patient = users.getUserById(op.patient_id);
  if (patient?.role !== 'PATIENT' || patient.accountStatus !== 'ACTIVE' ||
      lower(patient.walletAddress) !== op.patient) return false;
  if (!op.provider_id) return true;
  const provider = users.getUserById(op.provider_id);
  return provider?.accountStatus === 'ACTIVE' && lower(provider.walletAddress) === op.target &&
    ['DOCTOR', 'HOSPITAL_ADMIN'].includes(provider.role);
}

// Linking requires both the session-bound challenge and the matching registration.
async function validateRole(address, role) {
  if (['offline', 'mock'].includes(mode())) return null;
  if (!live()) return unavailable();
  const name = { PATIENT: 'Patient', DOCTOR: 'Doctor', HOSPITAL_ADMIN: 'Hospital' }[role];
  const denied = fail(409, 'Confirm the matching wallet role on the selected test network first.');
  if (!name) return denied;
  try {
    const rpc = await chain.checkNetwork();
    const contract = chain.getContract();
    if (Number(await contract.getRole(address)) !== roles[role]) return denied;
    // Roles are immutable. Locate the first registration using bounded
    // historical reads rather than requesting the entire chain's logs.
    let from = ARBITRUM ? await chain.verifyDeployment(rpc) : 0;
    let to = await rpc.getBlockNumber();
    while (ARBITRUM && to - from >= 2000) {
      const mid = Math.floor((from + to) / 2);
      if (Number(await contract.getRole(address, { blockTag: mid })) === 0) from = mid + 1;
      else to = mid;
    }
    const logs = await contract.queryFilter(contract.filters[name + 'Registered'](address), from, to);
    if (logs.length !== 1) return denied;
    const [log] = logs;
    const [tx, receipt, block] = await Promise.all([log.getTransaction(), log.getTransactionReceipt(), log.getBlock()]);
    if (log.removed || receipt.status !== 1 || block.hash !== receipt.blockHash ||
        receipt.blockHash !== log.blockHash || block.transactions[receipt.index] !== tx.hash ||
        tx.hash !== receipt.hash || lower(tx.from) !== lower(address) || lower(tx.to) !== CONTRACT_ADDRESS ||
        tx.chainId !== BigInt(CHAIN_ID) || tx.data !== abi.encodeFunctionData('register' + name) ||
        !receipt.logs.some(item => item.index === log.index && lower(item.address) === CONTRACT_ADDRESS &&
          item.topics[0] === log.topics[0] && item.topics[1] === zeroPadValue(lower(address), 32))) return denied;
    return null;
  } catch { return unavailable(); }
}

async function prepare(method, patient, provider, payload) {
  if (!live()) return unavailable();
  if (!patient.walletAddress) return fail(409, 'Link your patient wallet first.');
  const target = provider ? lower(provider.walletAddress) : payload.cid;
  const db = getDb();
  try {
    const rpc = await chain.checkNetwork();
    const contract = chain.getContract();
    const block = await rpc.getBlock('latest');
    const wallet = lower(patient.walletAddress);
    const roleBlock = ARBITRUM ? { blockTag: await chain.finalizedHeight(rpc) } : {};
    if (Number(await contract.getRole(wallet, roleBlock)) !== roles.PATIENT) {
      return fail(409, 'Register the linked patient wallet and wait for network finality.');
    }
    if (provider && Number(await contract.getRole(target, roleBlock)) !== roles[provider.role]) {
      return fail(409, 'The provider role has not been confirmed on this network yet.');
    }
    return transaction(getDb(), () => {
      const id = randomUUID();
      if (!identitiesMatch({ patient_id: patient.id, patient: wallet, provider_id: provider?.id, target })) return mismatch();
      if (provider && list(patient.id).some(row => row.provider_id === provider.id)) {
        return fail(409, 'Resolve the outstanding transaction for this provider first.');
      }
      db.prepare(`INSERT INTO chain_operations
        (id, patient_id, provider_id, patient, target, method, chain_id, contract, start_block, anchor, payload)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, patient.id, provider?.id || null, wallet,
          target, method, CHAIN_ID, CONTRACT_ADDRESS, block.number, block.hash, payload ? JSON.stringify(payload) : null);
      return pending(get(id));
    });
  } catch { return unavailable(); }
}

// Find a mined transaction even if the browser closed before posting its hash.
async function discover(rpc, op, height = null) {
  const topics = [abi.getEvent(events[op.method]).topicHash];
  if (op.provider_id) topics.push(zeroPadValue(op.patient, 32), zeroPadValue(op.target, 32));
  else topics.push(null, zeroPadValue(op.patient, 32));
  height ??= await rpc.getBlockNumber();
  // Scan the newest matching indexed events first. Bound work on public RPC.
  const floor = op.start_block + 1;
  for (let page = 0; height >= floor; page++) {
    if (page >= 12) {
      const err = new Error('Search window exceeded.');
      err.code = 'HISTORY_LIMIT';
      throw err;
    }
    const fromBlock = ARBITRUM ? Math.max(floor, height - 1999) : floor;
    const logs = await rpc.getLogs({ address: op.contract, fromBlock, toBlock: height, topics });
    for (const log of logs.reverse()) {
      if (log.removed || (!op.provider_id && abi.parseLog(log).args.cid !== op.target)) continue;
      return log.transactionHash;
    }
    height = fromBlock - 1;
  }
  return null;
}

function end(op, status, hash, error) {
  const row = getDb().prepare(`UPDATE chain_operations SET status = ?, tx_hash = ?, payload = NULL
    WHERE id = ? AND status IN ('prepared','pending') AND COALESCE(tx_hash,'')=?`).run(status, hash, op.id, op.tx_hash || '');
  if (!row.changes) return mismatch();
  return error ? fail(409, error) : { statusCode: 200, body: { status } };
}

function publish(op, receipt, recordId, nonce) {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const current = get(op.id);
    if (!current || !open(current) || !identitiesMatch(current) ||
        (current.tx_hash && current.tx_hash !== receipt.hash && current.nonce !== nonce)) {
      db.exec('ROLLBACK');
      return mismatch();
    }
    const patient = users.getUserById(op.patient_id);
    const txHash = receipt.hash;
    let record;
    const granted = op.method === 'grantAccess';
    if (op.method === 'addRecord') {
      record = records.createRecord({ ...JSON.parse(op.payload), txHash, onChainRecordId: recordId });
    } else {
      db.prepare(`INSERT INTO access_permissions
        (id, patient_address, provider_address, doctor_address, is_granted, status, tx_hash, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(patient_address, provider_address) DO UPDATE SET
          doctor_address = excluded.doctor_address, is_granted = excluded.is_granted,
          status = excluded.status, tx_hash = excluded.tx_hash, updated_at = excluded.updated_at`)
        .run(randomUUID(), op.patient, op.target, op.target, Number(granted),
          granted ? 'ACTIVE' : 'REVOKED', txHash, new Date().toISOString());
    }
    db.prepare(`UPDATE chain_operations SET status='confirmed', tx_hash=?, block_number=?,
      block_hash=?, record_id=?, payload=NULL WHERE id=?`)
      .run(txHash, receipt.blockNumber, receipt.blockHash, record?.id || null, op.id);
    const actions = record ? ['RECORD_CREATED', 'RECORD_UPLOADED', 'RECORD_REGISTERED']
      : [granted ? 'ACCESS_GRANTED' : 'ACCESS_REVOKED'];
    for (const action of actions) {
      auditService.logEvent({
        action: AUDIT_ACTIONS[action], actorId: patient.id, actorName: patient.name, actorRole: patient.role,
        patientId: patient.id, recordId: record?.id, txHash, details: 'Verified ' + op.method + ' on chain ' + CHAIN_ID,
      });
    }
    db.exec('COMMIT');
    const result = record ? { record: record.toPublicMetadata() }
      : { patientId: patient.id, providerId: op.provider_id, accessGranted: granted };
    return { statusCode: 200, body: { status: 'confirmed', mode: mode(), txHash, explorerUrl: explorer(txHash), ...result } };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

async function confirm(patientId, id, input) {
  const op = get(id);
  if (!op || op.patient_id !== patientId) return fail(404, 'Unknown operation.');
  if (!live() || op.chain_id !== CHAIN_ID || op.contract !== CONTRACT_ADDRESS ||
      !identitiesMatch(op) || !open(op)) return mismatch();
  if (Object.keys(input).some(key => !['txHash', 'cancel'].includes(key)) ||
      ('txHash' in input && !isHexString(input.txHash, 32))) return fail(400, 'Expected only a transaction hash.');
  if (input.cancel && (input.txHash || op.tx_hash)) return mismatch();
  const replacing = op.tx_hash && input.txHash && lower(input.txHash) !== op.tx_hash;
  try {
    const rpc = await chain.checkNetwork();
    const anchor = await rpc.getBlock(op.start_block);
    if (!anchor || (!ARBITRUM && anchor.hash !== op.anchor)) return mismatch();
    // The public head at preparation may reorg. Keep the original height
    // cutoff and only accept later finalized evidence on the pinned deployment.
    const finalized = ARBITRUM ? await chain.finalizedHeight(rpc) : null;
    // An explicit speed-up can replace a vanished transaction only if it
    // spends exactly the same nonce and passes all original intent checks.
    if (replacing && (op.nonce === null || await rpc.getTransaction(op.tx_hash))) return mismatch();
    let hash = lower(input.txHash) || op.tx_hash || await discover(rpc, op);
    if (!hash) {
      if (input.cancel === true && get(id)?.status === 'prepared') return end(op, 'cancelled', null);
      return pending(op);
    }
    let tx = await rpc.getTransaction(hash);
    // A wallet can speed up or cancel a pending transaction by reusing its
    // nonce. Only follow a mined replacement signed by this same patient.
    if (!tx && !replacing && op.tx_hash && op.nonce !== null) {
      if (await rpc.getTransactionCount(op.patient, finalized ?? 'latest') <= op.nonce) return pending(op);
      const replacement = await discover(rpc, op, finalized);
      tx = replacement && await rpc.getTransaction(replacement);
      if (!tx || tx.nonce !== op.nonce) {
        return end(op, 'replaced', hash, 'Transaction replaced without a matching confirmation.');
      }
      hash = replacement;
    }
    if (!tx || (replacing && tx.nonce !== op.nonce) || tx.hash !== hash || lower(tx.from) !== op.patient || lower(tx.to) !== op.contract ||
        tx.chainId !== BigInt(CHAIN_ID) || tx.value !== 0n ||
        tx.data !== abi.encodeFunctionData(op.method, [op.target]) ||
        (tx.blockNumber !== null && tx.blockNumber <= op.start_block)) return mismatch();

    const db = getDb();
    if (db.prepare('SELECT 1 FROM chain_operations WHERE tx_hash=? AND id<>?').get(hash, id)) return mismatch();
    const receipt = await rpc.getTransactionReceipt(hash);
    if (!receipt || (ARBITRUM && receipt.blockNumber > finalized)) {
      const saved = db.prepare(`UPDATE chain_operations SET status='pending', tx_hash=?, nonce=?
        WHERE id=? AND status IN ('prepared','pending') AND (tx_hash IS NULL OR tx_hash=?)`).run(hash, tx.nonce, id, op.tx_hash || hash);
      return saved.changes ? pending(get(id)) : mismatch();
    }
    const block = await rpc.getBlock(receipt.blockNumber);
    if (!block || receipt.blockNumber <= op.start_block || receipt.hash !== hash ||
        lower(receipt.from) !== op.patient || lower(receipt.to) !== op.contract ||
        receipt.blockHash !== block.hash || block.transactions[receipt.index] !== hash ||
        tx.blockHash !== receipt.blockHash) return mismatch();
    if (ARBITRUM && (await rpc.getBlock(receipt.blockNumber))?.hash !== block.hash) return pending(op);
    if (receipt.status !== 1) return end(op, 'reverted', hash, 'Transaction reverted.');
    const logs = receipt.logs.filter(log => lower(log.address) === op.contract && log.transactionHash === hash &&
      log.blockHash === block.hash && !log.removed && log.topics[0] === abi.getEvent(events[op.method]).topicHash);
    if (logs.length !== 1) return mismatch();
    const { args } = abi.parseLog(logs[0]);
    if (lower(args.patient) !== op.patient) return mismatch();
    const contract = chain.getContract();
    if (op.method === 'addRecord') {
      if (args.cid !== op.target || args.timestamp !== BigInt(block.timestamp)) return mismatch();
      const stored = await contract.getRecord(args.recordId);
      if (lower(stored.patient) !== op.patient || stored.cid !== op.target || stored.timestamp !== args.timestamp) return mismatch();
    } else {
      if (lower(args.provider) !== op.target) return mismatch();
      const state = await contract.hasAccess(op.patient, op.target, ARBITRUM ? { blockTag: finalized } : {});
      if (state !== (op.method === 'grantAccess') ||
          await discover(rpc, { ...op, start_block: receipt.blockNumber - 1 }, finalized) !== hash) {
        return end(op, 'superseded', hash, 'A newer permission decision superseded this transaction.');
      }
    }
    if (ARBITRUM) {
      // A newer soft decision may already contradict the finalized decision.
      // Never report success until both agree.
      if (op.provider_id && await contract.hasAccess(op.patient, op.target) !== (op.method === 'grantAccess')) {
        return pending(op);
      }
      const again = await rpc.getTransactionReceipt(hash);
      if (!again || again.status !== 1 || again.blockHash !== block.hash ||
          (await rpc.getBlock(receipt.blockNumber))?.hash !== block.hash) return pending(op);
    }
    return publish(op, receipt, args.recordId?.toString(), tx.nonce);
  } catch (error) {
    if (error.code === 'HISTORY_LIMIT') {
      return fail(409, 'Automatic history search limit reached. Check the wallet hash or review the journal before retrying.');
    }
    return unavailable();
  }
}

// A simulation, a different deployment or a reset Hardhat chain cannot
// authorize a provider to read a previously registered file.
async function verifiedRecord(id, wallet, cid) {
  const op = getDb().prepare("SELECT * FROM chain_operations WHERE record_id=? AND status='confirmed'").get(id);
  if (chain.isMockMode()) return !op;
  if (!op || op.contract !== CONTRACT_ADDRESS || op.chain_id !== CHAIN_ID ||
      op.patient !== lower(wallet) || op.target !== cid || !identitiesMatch(op)) return false;
  const block = await chain.getProvider().getBlock(op.block_number);
  return block?.hash === op.block_hash;
}

async function recover() {
  if (!live()) return;
  const rows = getDb().prepare("SELECT id, patient_id FROM chain_operations WHERE status IN ('prepared','pending')").all();
  for (const row of rows) await confirm(row.patient_id, row.id, {});
}

module.exports = { live, explorer, validateRole, verifiedRecord, recover, mode, config, prepare, confirm, list, describe };
