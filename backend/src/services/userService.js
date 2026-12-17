// Module 2: User & Role Management (Persistent SQLite Implementation)
//
// Replaces ephemeral in-memory storage with a persistent relational SQL
// database (via node:sqlite). User profiles and linked wallet addresses
// are stored safely on disk and survive server restarts.

const User = require('../models/User');
const { getDb } = require('../database/db');
const crypto = require('crypto');

function generateUniqueDoctorId(db) {
  let doctorId;
  let collision = true;
  while (collision) {
    doctorId = 'DOC-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const existing = db.prepare('SELECT id FROM users WHERE upper(doctor_id) = ?').get(doctorId);
    if (!existing) collision = false;
  }
  return doctorId;
}

function rowToUser(row) {
  if (!row) return null;
  return new User({
    id: row.id,
    name: row.name,
    role: row.role,
    walletAddress: row.wallet_address,
    email: row.email,
    passwordHash: row.password_hash,
    emailVerified: row.email_verified,
    accountStatus: row.account_status,
    failedLoginAttempts: row.failed_login_attempts,
    lockedUntil: row.locked_until,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    doctorId: row.doctor_id,
  });
}

function createUser({ name, role, walletAddress = null, email = null, passwordHash = null, doctorId = null }) {
  const db = getDb();
  if (walletAddress) {
    const existing = db.prepare('SELECT id, name, role FROM users WHERE lower(wallet_address) = lower(?)').get(walletAddress);
    if (existing) {
      const err = new Error(`Wallet address "${walletAddress}" is already linked to user "${existing.name}" (${existing.role}). Each user must have a unique wallet address.`);
      err.code = 'ERR_WALLET_COLLISION';
      throw err;
    }
  }

  if (email) {
    const normalizedEmail = email.trim().toLowerCase();
    const existingEmail = db.prepare('SELECT id, name, role FROM users WHERE lower(email) = ?').get(normalizedEmail);
    if (existingEmail) {
      const err = new Error(`Email address "${normalizedEmail}" is already registered.`);
      err.code = 'ERR_EMAIL_COLLISION';
      throw err;
    }
  }

  let finalDoctorId = null;
  if (role === 'DOCTOR') {
    finalDoctorId = doctorId ? String(doctorId).trim().toUpperCase() : generateUniqueDoctorId(db);
  }

  const user = new User({ name, role, walletAddress, email, passwordHash, doctorId: finalDoctorId });
  const stmt = db.prepare(`
    INSERT INTO users (
      id, name, role, wallet_address, email, password_hash,
      email_verified, account_status, failed_login_attempts,
      locked_until, last_login_at, created_at, updated_at, doctor_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    user.id,
    user.name,
    user.role,
    user.walletAddress,
    user.email,
    user.passwordHash,
    user.emailVerified ? 1 : 0,
    user.accountStatus,
    user.failedLoginAttempts,
    user.lockedUntil,
    user.lastLoginAt,
    user.createdAt,
    user.updatedAt,
    user.doctorId
  );
  return user;
}

function getUserById(id) {
  if (!id) return null;
  const db = getDb();
  const stmt = db.prepare(
    'SELECT * FROM users WHERE id = ?'
  );
  const row = stmt.get(id);
  return rowToUser(row);
}

function getUserByEmail(email) {
  if (!email) return null;
  const db = getDb();
  const normalized = email.trim().toLowerCase();
  const stmt = db.prepare(
    'SELECT * FROM users WHERE lower(email) = ?'
  );
  const row = stmt.get(normalized);
  return rowToUser(row);
}

function listUsers() {
  const db = getDb();
  const stmt = db.prepare(
    'SELECT id, name, role, wallet_address, created_at FROM users ORDER BY created_at ASC'
  );
  const rows = stmt.all();
  return rows.map(rowToUser);
}

// Module 9 / Access Control: Retrieves strictly registered DOCTOR accounts
// with linked wallet addresses for access grant selection.
function listDoctorsWithWallets() {
  const db = getDb();
  const stmt = db.prepare(
    "SELECT id, name, role, wallet_address, created_at FROM users WHERE role = 'DOCTOR' AND wallet_address IS NOT NULL AND wallet_address != '' ORDER BY name ASC"
  );
  const rows = stmt.all();
  return rows.map(rowToUser);
}

// Module 9: links/updates a user's wallet address (format already
// validated by the caller — see routes/userRoutes.js linkWallet).
function updateWalletAddress(userId, walletAddress) {
  const user = getUserById(userId);
  if (!user) return null;
  const db = getDb();

  if (walletAddress) {
    const existing = db.prepare('SELECT id, name, role FROM users WHERE lower(wallet_address) = lower(?) AND id != ?').get(walletAddress, userId);
    if (existing) {
      const err = new Error(`Wallet address "${walletAddress}" is already linked to user "${existing.name}" (${existing.role}). Each user must have a unique wallet address.`);
      err.code = 'ERR_WALLET_COLLISION';
      throw err;
    }
  }

  if (user.walletAddress && user.walletAddress.toLowerCase() !== walletAddress?.toLowerCase() &&
      db.prepare(`SELECT 1 FROM chain_operations o WHERE (patient_id=? OR provider_id=?) AND
        (status IN ('prepared','pending') OR (status='confirmed' AND (method='addRecord' OR
          EXISTS (SELECT 1 FROM access_permissions a WHERE a.tx_hash=o.tx_hash AND a.is_granted=1))))`)
        .get(userId, userId)) {
    throw new Error('This wallet has registered records, active permissions or pending operations.');
  }

  const stmt = db.prepare('UPDATE users SET wallet_address = ? WHERE id = ?');
  stmt.run(walletAddress, userId);
  user.walletAddress = walletAddress;

  // Guarantee record-owned patient_address synchronization:
  // If this user is a PATIENT, backfill any existing records owned by this patient
  if (user.role === 'PATIENT' && walletAddress) {
    try {
      db.prepare("UPDATE records SET patient_address = ? WHERE patient_id = ? AND (patient_address IS NULL OR patient_address = '')").run(walletAddress, userId);
    } catch {}
  }

  return user;
}

// Module 13 / Admin Governance: Deletes a user and cascades related records,
// keypairs, and access permissions.
function deleteUser(userId) {
  const user = getUserById(userId);
  if (!user) return false;
  const db = getDb();
  if (user.walletAddress) {
    const w = user.walletAddress.toLowerCase();
    try {
      db.prepare(
        'DELETE FROM access_permissions WHERE lower(patient_address) = ? OR lower(provider_address) = ? OR lower(doctor_address) = ?'
      ).run(w, w, w);
    } catch {}
  }
  try {
    db.prepare('DELETE FROM public_keys WHERE user_id = ?').run(userId);
  } catch {}
  try {
    db.prepare('DELETE FROM dev_private_keys WHERE user_id = ?').run(userId);
  } catch {}
  try {
    db.prepare('DELETE FROM records WHERE patient_id = ?').run(userId);
  } catch {}
  try {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  } catch {}
  try {
    db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(userId);
  } catch {}
  const res = db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  return res.changes > 0;
}

function getDoctorByDoctorId(doctorId) {
  if (!doctorId || typeof doctorId !== 'string') return null;
  const db = getDb();
  const normalized = doctorId.trim().toUpperCase();
  const row = db.prepare("SELECT * FROM users WHERE upper(doctor_id) = ? AND role = 'DOCTOR'").get(normalized);
  return rowToUser(row);
}

// Test-only helper for isolating test runs.
function clearUsers() {
  const db = getDb();
  db.prepare('DELETE FROM users').run();
}

module.exports = {
  createUser,
  getUserById,
  getUserByEmail,
  getDoctorByDoctorId,
  generateUniqueDoctorId,
  listUsers,
  listDoctorsWithWallets,
  updateWalletAddress,
  deleteUser,
  clearUsers,
};
