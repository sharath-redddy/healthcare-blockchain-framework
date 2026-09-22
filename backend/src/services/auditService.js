// Module 13: Audit Trail Service (Persistent SQLite Implementation)
//
// Records security- and access-relevant operations immutably in SQLite.
// Contains zero sensitive medical file content or cryptographic keys.
// Supports role-filtered querying for Patients, Providers, and Admins.

const { randomUUID } = require('crypto');
const { getDb } = require('../database/db');

const AUDIT_ACTIONS = {
  RECORD_CREATED: 'RECORD_CREATED',
  RECORD_UPLOADED: 'RECORD_UPLOADED',
  RECORD_REGISTERED: 'RECORD_REGISTERED',
  ACCESS_GRANTED: 'ACCESS_GRANTED',
  ACCESS_REVOKED: 'ACCESS_REVOKED',
  ACCESS_CHECKED: 'ACCESS_CHECKED',
  RECORD_RETRIEVED: 'RECORD_RETRIEVED',
  RECORD_DECRYPTED: 'RECORD_DECRYPTED',
  ACCESS_DENIED: 'ACCESS_DENIED',
  ADMIN_USER_CREATED: 'ADMIN_USER_CREATED',
  ADMIN_USER_DELETED: 'ADMIN_USER_DELETED',
  REGISTER_SUCCESS: 'REGISTER_SUCCESS',
  REGISTER_FAILED: 'REGISTER_FAILED',
  LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  LOGIN_FAILED: 'LOGIN_FAILED',
  LOGOUT: 'LOGOUT',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  PASSWORD_RESET_REQUESTED: 'PASSWORD_RESET_REQUESTED',
  PASSWORD_RESET_COMPLETED: 'PASSWORD_RESET_COMPLETED',
  ADMIN_PASSWORD_RESET_BLOCKED: 'ADMIN_PASSWORD_RESET_BLOCKED',
  PASSWORD_CHANGED: 'PASSWORD_CHANGED',
  WALLET_LINKED: 'WALLET_LINKED',
};

const AUDIT_RESULTS = {
  SUCCESS: 'SUCCESS',
  DENIED: 'DENIED',
  FAILED: 'FAILED',
};

function rowToEvent(row) {
  if (!row) return null;
  return {
    id: row.id,
    timestamp: row.timestamp,
    action: row.action,
    actorId: row.actor_id,
    actorName: row.actor_name,
    actorRole: row.actor_role,
    patientId: row.patient_id,
    recordId: row.record_id,
    result: row.result,
    txHash: row.tx_hash,
    details: row.details,
  };
}

class AuditService {
  logEvent({
    action,
    actorId = null,
    actorName = 'Unknown',
    actorRole = 'UNKNOWN',
    patientId = null,
    recordId = null,
    result = AUDIT_RESULTS.SUCCESS,
    txHash = null,
    details = '',
  }) {
    if (!action || !AUDIT_ACTIONS[action]) {
      throw new Error(`Invalid audit action: "${action}".`);
    }

    const event = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      action,
      actorId,
      actorName,
      actorRole,
      patientId,
      recordId,
      result,
      txHash,
      details,
    };

    const db = getDb();
    const stmt = db.prepare(`
      INSERT INTO audit_events (
        id, timestamp, action, actor_id, actor_name, actor_role,
        patient_id, record_id, result, tx_hash, details
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      event.id,
      event.timestamp,
      event.action,
      event.actorId,
      event.actorName,
      event.actorRole,
      event.patientId,
      event.recordId,
      event.result,
      event.txHash,
      event.details
    );

    return event;
  }

  getEventsForPatient(patientId) {
    if (!patientId) return [];
    const db = getDb();
    const stmt = db.prepare('SELECT * FROM audit_events WHERE patient_id = ? ORDER BY timestamp ASC');
    const rows = stmt.all(patientId);
    return rows.map(rowToEvent);
  }

  getEventsForProvider(providerId) {
    if (!providerId) return [];
    const db = getDb();
    const stmt = db.prepare('SELECT * FROM audit_events WHERE actor_id = ? ORDER BY timestamp ASC');
    const rows = stmt.all(providerId);
    return rows.map(rowToEvent);
  }

  getAllEvents() {
    const db = getDb();
    const stmt = db.prepare('SELECT * FROM audit_events ORDER BY timestamp ASC');
    const rows = stmt.all();
    return rows.map(rowToEvent);
  }

  clearEvents() {
    const db = getDb();
    db.prepare('DELETE FROM audit_events').run();
  }
}

const auditService = new AuditService();

module.exports = {
  auditService,
  AUDIT_ACTIONS,
  AUDIT_RESULTS,
};
