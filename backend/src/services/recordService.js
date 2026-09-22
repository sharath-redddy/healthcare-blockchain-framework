// Module 4 / Module 6: Record metadata service (Persistent SQLite Implementation)
//
// Replaces in-memory Map with persistent relational SQL database (via node:sqlite).
// Stores CID, patient reference, wrapped key, and blockchain tx metadata safely.
// Raw file bytes and plaintext cryptographic keys are NEVER stored in this database.

const MedicalRecord = require('../models/Record');
const { getDb } = require('../database/db');

function rowToRecord(row) {
  if (!row) return null;
  return new MedicalRecord({
    id: row.id,
    patientId: row.patient_id,
    patientAddress: row.patient_address,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    cid: row.cid,
    ipfsMode: row.ipfs_mode,
    wrappedFileKey: row.wrapped_file_key,
    txHash: row.tx_hash,
    onChainRecordId: row.on_chain_record_id,
    uploadedAt: row.uploaded_at,
    createdAt: row.created_at,
  });
}

function createRecord(data) {
  const record = new MedicalRecord(data);
  const db = getDb();

  // If patient_address not explicitly passed, attempt to look up from users table
  let patientAddress = record.patientAddress;
  if (!patientAddress && record.patientId) {
    try {
      const userRow = db.prepare('SELECT wallet_address FROM users WHERE id = ?').get(record.patientId);
      if (userRow && userRow.wallet_address) {
        patientAddress = userRow.wallet_address;
        record.patientAddress = patientAddress;
      }
    } catch {
      // Ignored if user not yet created or in test fixture
    }
  }

  const stmt = db.prepare(`
    INSERT INTO records (
      id, patient_id, patient_address, original_filename, mime_type,
      size_bytes, cid, ipfs_mode, wrapped_file_key, tx_hash,
      on_chain_record_id, uploaded_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    record.id,
    record.patientId,
    patientAddress || null,
    record.originalFilename,
    record.mimeType,
    record.sizeBytes,
    record.cid,
    record.ipfsMode,
    record.wrappedFileKey,
    record.txHash || null,
    record.onChainRecordId || null,
    record.uploadedAt,
    record.createdAt || record.uploadedAt
  );

  return record;
}

function getRecordById(id) {
  if (!id) return null;
  const db = getDb();
  const stmt = db.prepare('SELECT * FROM records WHERE id = ?');
  const row = stmt.get(id);
  return rowToRecord(row);
}

function listRecordsByPatient(patientId) {
  if (!patientId) return [];
  const db = getDb();
  const stmt = db.prepare('SELECT * FROM records WHERE patient_id = ? ORDER BY uploaded_at DESC');
  const rows = stmt.all(patientId);
  return rows.map(rowToRecord);
}

// Test-only helper for isolating test runs.
function clearRecords() {
  const db = getDb();
  db.prepare('DELETE FROM records').run();
}

module.exports = { createRecord, getRecordById, listRecordsByPatient, clearRecords };
