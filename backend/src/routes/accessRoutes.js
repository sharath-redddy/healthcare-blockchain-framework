// Module 9: Patient-Centric Grant/Revoke Access
//
// All validation (patient exists, provider exists, provider has a real
// healthcare role, wallet addresses are well-formed) happens against
// OUR OWN user records (userService) — never trusting a role string the
// client might supply alongside the request. Only after that passes do
// we attempt the on-chain call via blockchainService. Access status is
// read directly from the chain (or reported as "not yet linked" if
// wallets aren't set) — there is no separate in-memory permission store
// pretending to be the source of truth.

const userService = require('../services/userService');
const { ROLES } = require('../constants/roles');
const { isPlausibleAddress } = require('../constants/blockchain');
const operations = require('../services/blockchain/operations');
const blockchainService = require('../services/blockchain/blockchainService');
const { auditService, AUDIT_ACTIONS, AUDIT_RESULTS } = require('../services/auditService');
const { getDb } = require('../database/db');
const crypto = require('crypto');

function resolvePatient(patientId) {
  const patient = userService.getUserById(patientId);
  if (!patient) return { error: `No user found with id "${patientId}".` };
  if (patient.role !== ROLES.PATIENT) {
    return { error: `User "${patientId}" is not a PATIENT.` };
  }
  return { patient };
}

function resolveProvider(providerId) {
  const provider = userService.getUserById(providerId);
  if (!provider) return { error: `No user found with id "${providerId}".` };
  if (provider.role !== ROLES.DOCTOR && provider.role !== ROLES.HOSPITAL_ADMIN) {
    return { error: `User "${providerId}" is not a DOCTOR or HOSPITAL_ADMIN.` };
  }
  return { provider };
}

function validateGrantRevokeInput({ patientId, providerId }) {
  if (!patientId) return 'patientId is required.';
  if (!providerId) return 'providerId is required.';

  const { patient, error: patientError } = resolvePatient(patientId);
  if (patientError) return patientError;

  const { provider, error: providerError } = resolveProvider(providerId);
  if (providerError) return providerError;

  if (!patient.walletAddress || !isPlausibleAddress(patient.walletAddress)) {
    return `Patient "${patientId}" has no valid linked wallet address. Link one first via POST /api/users/${patientId}/wallet.`;
  }
  if (!provider.walletAddress || !isPlausibleAddress(provider.walletAddress)) {
    return `Provider "${providerId}" has no valid linked wallet address. Link one first via POST /api/users/${providerId}/wallet.`;
  }

  return null;
}

async function grantAccess({ patientId, providerId }) {
  const validationError = validateGrantRevokeInput({ patientId, providerId });
  if (validationError) {
    return { statusCode: 400, body: { error: validationError } };
  }

  const patient = userService.getUserById(patientId);
  const provider = userService.getUserById(providerId);

  if (!blockchainService.isMockMode()) {
    return operations.prepare('grantAccess', patient, provider);
  }

  if (getDb().prepare('SELECT 1 FROM chain_operations LIMIT 1').get()) {
    return { statusCode: 409, body: { error: 'Use a separate demo database for mock permissions.' } };
  }
  try {
    const { txHash } = await blockchainService.grantAccessOnChain(
      provider.walletAddress,
      patient.walletAddress
    );

    // Sync to SQLite access_permissions table
    try {
      const db = getDb();
      const p = patient.walletAddress.toLowerCase();
      const d = provider.walletAddress.toLowerCase();
      const stmt = db.prepare(`
        INSERT INTO access_permissions (id, patient_address, provider_address, doctor_address, is_granted, status, tx_hash, updated_at)
        VALUES (?, ?, ?, ?, 1, 'ACTIVE', ?, ?)
        ON CONFLICT(patient_address, provider_address) DO UPDATE SET
          doctor_address = excluded.doctor_address,
          is_granted = 1,
          status = 'ACTIVE',
          tx_hash = excluded.tx_hash,
          updated_at = excluded.updated_at
      `);
      stmt.run(crypto.randomUUID(), p, d, d, txHash || null, new Date().toISOString());
    } catch {}

    auditService.logEvent({
      action: AUDIT_ACTIONS.ACCESS_GRANTED,
      actorId: patient.id,
      actorName: patient.name,
      actorRole: patient.role,
      patientId: patient.id,
      result: AUDIT_RESULTS.SUCCESS,
      txHash,
      details: `Granted access to ${provider.role.toLowerCase()} ${provider.name} (${provider.id})`,
    });
    return { statusCode: 200, body: { mode: 'mock', patientId, providerId, accessGranted: true, txHash } };
  } catch (err) {
    // Blockchain unavailable/unconfigured — a clear 503, never a fake success.
    auditService.logEvent({
      action: AUDIT_ACTIONS.ACCESS_GRANTED,
      actorId: patient.id,
      actorName: patient.name,
      actorRole: patient.role,
      patientId: patient.id,
      result: AUDIT_RESULTS.FAILED,
      details: `Failed to grant access on-chain: ${err.message}`,
    });
    return { statusCode: 503, body: { error: err.message } };
  }
}

async function revokeAccess({ patientId, providerId }) {
  const validationError = validateGrantRevokeInput({ patientId, providerId });
  if (validationError) {
    return { statusCode: 400, body: { error: validationError } };
  }

  const patient = userService.getUserById(patientId);
  const provider = userService.getUserById(providerId);

  if (!blockchainService.isMockMode()) {
    return operations.prepare('revokeAccess', patient, provider);
  }

  if (getDb().prepare('SELECT 1 FROM chain_operations LIMIT 1').get()) {
    return { statusCode: 409, body: { error: 'Use a separate demo database for mock permissions.' } };
  }
  try {
    const { txHash } = await blockchainService.revokeAccessOnChain(
      provider.walletAddress,
      patient.walletAddress
    );

    // Sync to SQLite access_permissions table
    try {
      const db = getDb();
      const p = patient.walletAddress.toLowerCase();
      const d = provider.walletAddress.toLowerCase();
      const stmt = db.prepare(`
        UPDATE access_permissions
        SET is_granted = 0, status = 'REVOKED', tx_hash = ?, updated_at = ?
        WHERE lower(patient_address) = ? AND (lower(provider_address) = ? OR lower(doctor_address) = ?)
      `);
      stmt.run(txHash || null, new Date().toISOString(), p, d, d);
    } catch {}

    auditService.logEvent({
      action: AUDIT_ACTIONS.ACCESS_REVOKED,
      actorId: patient.id,
      actorName: patient.name,
      actorRole: patient.role,
      patientId: patient.id,
      result: AUDIT_RESULTS.SUCCESS,
      txHash,
      details: `Revoked access from ${provider.role.toLowerCase()} ${provider.name} (${provider.id})`,
    });
    return { statusCode: 200, body: { mode: 'mock', patientId, providerId, accessGranted: false, txHash } };
  } catch (err) {
    auditService.logEvent({
      action: AUDIT_ACTIONS.ACCESS_REVOKED,
      actorId: patient.id,
      actorName: patient.name,
      actorRole: patient.role,
      patientId: patient.id,
      result: AUDIT_RESULTS.FAILED,
      details: `Failed to revoke access on-chain: ${err.message}`,
    });
    return { statusCode: 503, body: { error: err.message } };
  }
}

async function getAccessStatus({ patientId, providerId }) {
  if (!patientId || !providerId) {
    return { statusCode: 400, body: { error: 'patientId and providerId are both required.' } };
  }

  const { patient, error: patientError } = resolvePatient(patientId);
  if (patientError) return { statusCode: 404, body: { error: patientError } };

  const { provider, error: providerError } = resolveProvider(providerId);
  if (providerError) return { statusCode: 404, body: { error: providerError } };

  if (!patient.walletAddress || !provider.walletAddress) {
    // Normal pre-linking state, not an error: nothing on-chain to check yet.
    return {
      statusCode: 200,
      body: { patientId, providerId, accessGranted: false, chainChecked: false },
    };
  }

  try {
    const granted = await blockchainService.hasAccessOnChain(patient.walletAddress, provider.walletAddress);
    return {
      statusCode: 200,
      body: { patientId, providerId, accessGranted: granted, chainChecked: true },
    };
  } catch (err) {
    return { statusCode: 503, body: { error: err.message } };
  }
}

function getDoctorPublicInfo(doctorId) {
  if (!doctorId || typeof doctorId !== 'string') {
    return { statusCode: 400, body: { error: 'Doctor ID is required.' } };
  }
  const doctor = userService.getDoctorByDoctorId(doctorId);
  if (!doctor) {
    return { statusCode: 404, body: { error: `No registered doctor found with ID "${doctorId}".` } };
  }
  return {
    statusCode: 200,
    body: {
      doctor: {
        id: doctor.id,
        name: doctor.name,
        doctorId: doctor.doctorId,
        role: doctor.role,
        hasWallet: Boolean(doctor.walletAddress),
        walletAddress: doctor.walletAddress,
        status: doctor.accountStatus || 'ACTIVE',
      },
    },
  };
}

async function grantAccessByDoctorId({ patientId, doctorId }) {
  if (!patientId || !doctorId) {
    return { statusCode: 400, body: { error: 'patientId and doctorId are both required.' } };
  }
  const doctor = userService.getDoctorByDoctorId(doctorId);
  if (!doctor) {
    return { statusCode: 404, body: { error: `No registered doctor found with ID "${doctorId}".` } };
  }
  return grantAccess({ patientId, providerId: doctor.id });
}

async function revokeAccessByDoctorId({ patientId, doctorId }) {
  if (!patientId || !doctorId) {
    return { statusCode: 400, body: { error: 'patientId and doctorId are both required.' } };
  }
  const doctor = userService.getDoctorByDoctorId(doctorId);
  if (!doctor) {
    return { statusCode: 404, body: { error: `No registered doctor found with ID "${doctorId}".` } };
  }
  return revokeAccess({ patientId, providerId: doctor.id });
}

async function getPatientAuthorizedDoctors(patientId) {
  if (!patientId) {
    return { statusCode: 400, body: { error: 'patientId is required.' } };
  }
  const patient = userService.getUserById(patientId);
  if (!patient) {
    return { statusCode: 404, body: { error: 'Patient not found.' } };
  }

  if (!patient.walletAddress) {
    return { statusCode: 200, body: { authorizedDoctors: [] } };
  }

  const db = getDb();
  const patientWallet = patient.walletAddress.toLowerCase();
  const rows = db.prepare(`
    SELECT ap.*, u.id AS doctor_user_id, u.name AS doctor_name, u.doctor_id, u.wallet_address AS doctor_wallet
    FROM access_permissions ap
    LEFT JOIN users u ON lower(u.wallet_address) = lower(ap.doctor_address) AND u.role = 'DOCTOR'
    WHERE lower(ap.patient_address) = ?
    ORDER BY ap.updated_at DESC
  `).all(patientWallet);

  const authorizedDoctors = [];
  for (const row of rows) {
    let status = 'REVOKED';
    if (row.status === 'ACTIVE' && row.is_granted === 1) {
      try {
        const active = await blockchainService.hasAccessOnChain(patient.walletAddress, row.doctor_wallet || row.doctor_address);
        status = active ? 'ACTIVE' : 'REVOKED';
      } catch { status = 'UNVERIFIED'; }
    }
    authorizedDoctors.push({
      doctorId: row.doctor_id || ('DOC-' + (row.doctor_address ? row.doctor_address.slice(2, 8).toUpperCase() : 'UNKNOWN')),
      doctorUserId: row.doctor_user_id,
      doctorName: row.doctor_name || 'Dr. ' + (row.doctor_address ? row.doctor_address.slice(0, 8) + '...' : 'Unknown'),
      doctorAddress: row.doctor_address,
      status,
      grantedAt: row.updated_at,
      txHash: row.tx_hash,
    });
  }

  return { statusCode: 200, body: { authorizedDoctors } };
}

async function getAuthorizedPatientsForDoctor(providerId) {
  if (!providerId) {
    return { statusCode: 400, body: { error: 'providerId is required.' } };
  }
  const doctor = userService.getUserById(providerId);
  if (!doctor || doctor.role !== ROLES.DOCTOR) {
    return { statusCode: 403, body: { error: 'Only registered doctors can view authorized patients.' } };
  }

  if (!doctor.walletAddress) {
    return { statusCode: 200, body: { authorizedPatients: [] } };
  }

  const db = getDb();
  const doctorWallet = doctor.walletAddress.toLowerCase();
  const rows = db.prepare(`
    SELECT DISTINCT u.id AS patient_id, u.name AS patient_name, ap.patient_address, ap.updated_at, ap.status, ap.tx_hash,
           (SELECT COUNT(*) FROM records r WHERE r.patient_id = u.id) AS record_count
    FROM access_permissions ap
    JOIN users u ON lower(u.wallet_address) = lower(ap.patient_address) AND u.role = 'PATIENT'
    WHERE (lower(ap.doctor_address) = ? OR lower(ap.provider_address) = ?)
      AND (ap.status = 'ACTIVE' AND ap.is_granted = 1)
    ORDER BY ap.updated_at DESC
  `).all(doctorWallet, doctorWallet);

  const authorizedPatients = [];
  for (const row of rows) {
    let hasAccess = false;
    if (blockchainService.isMockMode() || blockchainService.isBlockchainConfigured()) {
      try {
        hasAccess = await blockchainService.hasAccessOnChain(row.patient_address, doctor.walletAddress);
      } catch {
        hasAccess = false;
      }
    }
    if (hasAccess) {
      authorizedPatients.push({
        patientId: row.patient_id,
        patientName: row.patient_name,
        patientAddress: row.patient_address,
        grantedAt: row.updated_at,
        recordCount: row.record_count,
        txHash: row.tx_hash,
      });
    }
  }

  return { statusCode: 200, body: { authorizedPatients } };
}

module.exports = {
  grantAccess,
  revokeAccess,
  getAccessStatus,
  getDoctorPublicInfo,
  grantAccessByDoctorId,
  revokeAccessByDoctorId,
  getPatientAuthorizedDoctors,
  getAuthorizedPatientsForDoctor,
};
