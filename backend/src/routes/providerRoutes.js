// Module 11: Provider Access Routes
//
// Enables registered DOCTOR or HOSPITAL_ADMIN providers to discover and
// inspect records for which they have been granted access.
// Enforces server-side identity, role, and blockchain access checks.

const userService = require('../services/userService');
const recordService = require('../services/recordService');
const { ROLES } = require('../constants/roles');
const blockchainService = require('../services/blockchain/blockchainService');
const { auditService, AUDIT_ACTIONS, AUDIT_RESULTS } = require('../services/auditService');
const { getDb } = require('../database/db');

async function getAccessibleRecords({ providerId }) {
  if (!providerId) {
    return { statusCode: 400, body: { error: 'providerId query parameter is required.' } };
  }

  const provider = userService.getUserById(providerId);
  if (!provider) {
    return { statusCode: 404, body: { error: `No user found with id "${providerId}".` } };
  }

  if (provider.role !== ROLES.DOCTOR && provider.role !== ROLES.HOSPITAL_ADMIN) {
    return {
      statusCode: 403,
      body: { error: `User "${providerId}" is not a DOCTOR or HOSPITAL_ADMIN.` },
    };
  }

  if (!provider.walletAddress) {
    return {
      statusCode: 200,
      body: {
        providerId,
        records: [],
        message: 'No wallet linked for this provider. Link a wallet to query blockchain permissions.',
      },
    };
  }

  // If blockchain is unconfigured and not in mock mode, report 503 cleanly
  if (!blockchainService.isMockMode() && !blockchainService.isBlockchainConfigured()) {
    return {
      statusCode: 503,
      body: { error: 'Blockchain check failed: Blockchain is not configured.' },
    };
  }

  const db = getDb();
  const providerWallet = provider.walletAddress.toLowerCase();

  // Atomic 3-way join: find candidate records where the record's patient has an ACTIVE permission for this doctor
  let candidateRecords = [];
  try {
    const stmt = db.prepare(`
      SELECT
        r.*,
        u.name AS patient_name,
        COALESCE(r.patient_address, u.wallet_address) AS effective_patient_address
      FROM records r
      JOIN users u ON u.id = r.patient_id
      JOIN access_permissions ap ON lower(ap.patient_address) = lower(COALESCE(r.patient_address, u.wallet_address))
      WHERE (lower(ap.doctor_address) = ? OR lower(ap.provider_address) = ?)
        AND (ap.status = 'ACTIVE' AND ap.is_granted = 1)
        AND COALESCE(r.patient_address, u.wallet_address) IS NOT NULL
        AND COALESCE(r.patient_address, u.wallet_address) != ''
      ORDER BY r.uploaded_at DESC
    `);
    candidateRecords = stmt.all(providerWallet, providerWallet);
  } catch {
    candidateRecords = [];
  }

  const accessibleRecords = [];
  const checkedPatientWallets = new Map();

  for (const row of candidateRecords) {
    const patientWallet = row.effective_patient_address;
    if (!patientWallet) continue;

    try {
      let hasAccess = false;
      const cacheKey = patientWallet.toLowerCase();
      if (checkedPatientWallets.has(cacheKey)) {
        hasAccess = checkedPatientWallets.get(cacheKey);
      } else {
        hasAccess = await blockchainService.hasAccessOnChain(
          patientWallet,
          provider.walletAddress
        );
        checkedPatientWallets.set(cacheKey, hasAccess);

        auditService.logEvent({
          action: AUDIT_ACTIONS.ACCESS_CHECKED,
          actorId: provider.id,
          actorName: provider.name,
          actorRole: provider.role,
          patientId: row.patient_id,
          result: hasAccess ? AUDIT_RESULTS.SUCCESS : AUDIT_RESULTS.DENIED,
          details: `Access check on-chain for patient ${row.patient_name} (${row.patient_id}): ${hasAccess}`,
        });
      }

      if (hasAccess && await require('../services/blockchain/operations').verifiedRecord(row.id, patientWallet, row.cid)) {
        accessibleRecords.push({
          id: row.id,
          patientId: row.patient_id,
          patientName: row.patient_name,
          patientWalletAddress: row.effective_patient_address,
          originalFilename: row.original_filename,
          mimeType: row.mime_type,
          sizeBytes: row.size_bytes,
          cid: row.cid,
          ipfsMode: row.ipfs_mode,
          txHash: row.tx_hash,
          explorerUrl: require('../services/blockchain/operations').explorer(row.tx_hash),
          onChainRecordId: row.on_chain_record_id,
          uploadedAt: row.uploaded_at,
          createdAt: row.created_at,
        });
      }
    } catch (err) {
      return {
        statusCode: 503,
        body: {
          error: `Blockchain check failed: ${err.message}`,
        },
      };
    }
  }

  return {
    statusCode: 200,
    body: {
      providerId,
      records: accessibleRecords,
    },
  };
}

module.exports = { getAccessibleRecords };
