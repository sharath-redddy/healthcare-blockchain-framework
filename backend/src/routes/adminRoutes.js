// Module 13: Hospital Administrator Governance Routes
//
// Provides comprehensive administrative oversight:
// - User lifecycle management (List, Add Patients/Doctors/Admins with Wallets, Delete/Revoke)
// - Patient-to-Doctor access permissions monitoring
// - Audit logging for all administrative actions
// Enforces strict HOSPITAL_ADMIN role authentication on every endpoint.

const userService = require('../services/userService');
const { ROLES, VALID_ROLES, isValidRole } = require('../constants/roles');
const { isPlausibleAddress } = require('../constants/blockchain');
const { auditService, AUDIT_ACTIONS, AUDIT_RESULTS } = require('../services/auditService');
const { getDb } = require('../database/db');

function resolveAdmin(adminId) {
  if (!adminId) {
    return { error: 'adminId parameter is required for administrative operations.', statusCode: 400 };
  }
  const admin = userService.getUserById(adminId);
  if (!admin) {
    return { error: `Admin user "${adminId}" not found.`, statusCode: 404 };
  }
  if (admin.role !== ROLES.HOSPITAL_ADMIN) {
    return { error: `User "${adminId}" is not authorized as a HOSPITAL_ADMIN.`, statusCode: 403 };
  }
  return { admin };
}

function listUsers({ adminId }) {
  const { admin, error, statusCode } = resolveAdmin(adminId);
  if (error) return { statusCode, body: { error } };

  const users = userService.listUsers();
  return { statusCode: 200, body: { users } };
}

function createUser({ adminId, name, role, walletAddress }) {
  const { admin, error, statusCode } = resolveAdmin(adminId);
  if (error) return { statusCode, body: { error } };

  if (!isValidRole(role)) {
    return {
      statusCode: 400,
      body: { error: `Invalid role "${role}". Must be one of: ${VALID_ROLES.join(', ')}` },
    };
  }

  if (walletAddress && !isPlausibleAddress(walletAddress)) {
    return {
      statusCode: 400,
      body: { error: `"${walletAddress}" is not a valid wallet address (expected 0x + 40 hex characters).` },
    };
  }

  try {
    const user = userService.createUser({ name, role, walletAddress });
    auditService.logEvent({
      action: AUDIT_ACTIONS.ADMIN_USER_CREATED,
      actorId: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      patientId: user.role === ROLES.PATIENT ? user.id : null,
      result: AUDIT_RESULTS.SUCCESS,
      details: `Admin created user ${user.name} (${user.id}) with role ${user.role}`,
    });
    return { statusCode: 201, body: { user } };
  } catch (err) {
    if (err.code === 'ERR_WALLET_COLLISION') {
      return { statusCode: 409, body: { error: err.message } };
    }
    return { statusCode: 400, body: { error: err.message } };
  }
}

function deleteUser({ adminId, userId }) {
  const { admin, error, statusCode } = resolveAdmin(adminId);
  if (error) return { statusCode, body: { error } };

  if (!userId) {
    return { statusCode: 400, body: { error: 'userId is required.' } };
  }

  if (admin.id === userId) {
    return { statusCode: 400, body: { error: 'Administrators cannot delete their own account.' } };
  }

  const targetUser = userService.getUserById(userId);
  if (!targetUser) {
    return { statusCode: 404, body: { error: `User with id "${userId}" not found.` } };
  }

  const deleted = userService.deleteUser(userId);
  if (!deleted) {
    return { statusCode: 500, body: { error: 'Failed to delete user.' } };
  }

  auditService.logEvent({
    action: AUDIT_ACTIONS.ADMIN_USER_DELETED,
    actorId: admin.id,
    actorName: admin.name,
    actorRole: admin.role,
    patientId: targetUser.role === ROLES.PATIENT ? targetUser.id : null,
    result: AUDIT_RESULTS.SUCCESS,
    details: `Admin deleted user ${targetUser.name} (${targetUser.id}, role: ${targetUser.role})`,
  });

  return { statusCode: 200, body: { success: true, deletedUserId: userId } };
}

function listAccessGrants({ adminId }) {
  const { admin, error, statusCode } = resolveAdmin(adminId);
  if (error) return { statusCode, body: { error } };

  const db = getDb();
  const rows = db.prepare(`
    SELECT p.id, p.patient_address, p.provider_address, p.doctor_address, p.is_granted, p.status, p.tx_hash, p.updated_at,
           u_pat.name AS patient_name, u_pat.id AS patient_id,
           u_doc.name AS doctor_name, u_doc.id AS doctor_id, u_doc.role AS doctor_role
    FROM access_permissions p
    LEFT JOIN users u_pat ON lower(u_pat.wallet_address) = lower(p.patient_address)
    LEFT JOIN users u_doc ON lower(u_doc.wallet_address) = lower(p.provider_address) OR lower(u_doc.wallet_address) = lower(p.doctor_address)
    ORDER BY p.updated_at DESC
  `).all();

  const accessGrants = rows.map((r) => ({
    id: r.id,
    patientAddress: r.patient_address,
    doctorAddress: r.doctor_address || r.provider_address,
    patientName: r.patient_name || 'Unknown Patient',
    patientId: r.patient_id || null,
    doctorName: r.doctor_name || 'Unknown Provider',
    doctorId: r.doctor_id || null,
    doctorRole: r.doctor_role || 'DOCTOR',
    isGranted: r.is_granted === 1,
    status: r.status || (r.is_granted === 1 ? 'ACTIVE' : 'REVOKED'),
    txHash: r.tx_hash,
    updatedAt: r.updated_at,
  }));

  return { statusCode: 200, body: { accessGrants } };
}

module.exports = {
  listUsers,
  createUser,
  deleteUser,
  listAccessGrants,
};
